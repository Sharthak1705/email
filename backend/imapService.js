// imapService.js
const Imap = require('imap-simple');
const { simpleParser } = require('mailparser');
const { buildReceivingChain, detectESP } = require('./utils');
const { v4: uuidv4 } = require('uuid');
const Analysis = require('./models/Analysis');

let imapConnection = null;
let lastAnalysis = null;

// Store all processed emails (in-memory cache; canonical copy is in MongoDB)
let analyses = [];

// mapping from token => { address, subject }
const generatedMap = {};

// ---- helpers ----
function splitEmail(email) {
  const [local, domain] = email.split('@');
  return { local, domain };
}
function headersToText(parsed) {
  // parsed.headerLines is an array of {key, line}
  if (Array.isArray(parsed?.headerLines)) {
    return parsed.headerLines.map(h => h.line).join('\r\n');
  }
  // fallback: dump keys from parsed.headers Map
  if (parsed?.headers && typeof parsed.headers.forEach === 'function') {
    const lines = [];
    parsed.headers.forEach((v, k) => {
      const val = Array.isArray(v) ? v.join(', ') : String(v);
      lines.push(`${k}: ${val}`);
    });
    return lines.join('\r\n');
  }
  return null;
}

// ---- public API ----
async function startIMAPWatcher(config) {
  const imapConfig = {
    imap: {
      user: config.user,
      password: config.pass,
      host: config.host,
      port: Number(config.port) || 993,
      tls: config.tls === 'true' || config.tls === true,
      authTimeout: 30000,
      tlsOptions: { rejectUnauthorized: false }
    }
  };

  try {
    imapConnection = await Imap.connect(imapConfig);
    await imapConnection.openBox('INBOX');

    // Watch for new emails
    imapConnection.imap.on('mail', async () => {
      try {
        await processNewMail();
      } catch (err) {
        console.error('Error processing new mail event:', err);
      }
    });

    // Initial check at startup
    await processNewMail();

    console.log('IMAP watcher started.');
  } catch (err) {
    console.error('Failed to connect to IMAP:', err);
    throw err;
  }
}

async function processNewMail() {
  if (!imapConnection) return;

  const searchCriteria = ['UNSEEN'];
  const fetchOptions = {
    bodies: ['HEADER.FIELDS (FROM TO SUBJECT DATE MESSAGE-ID RECEIVED RETURN-PATH X-MAILER X-SENDER)'],
    struct: true
  };

  const results = await imapConnection.search(searchCriteria, fetchOptions);
  if (!results || results.length === 0) return;

  for (const res of results) {
    const headerPart = res.parts && res.parts.find(p => p.which && p.which.startsWith('HEADER'));
    const headerBuf = headerPart ? headerPart.body : null;
    if (!headerBuf) continue;

    const subject = (headerBuf.subject && headerBuf.subject[0]) || '';
    if (!subject) continue;

    // Check if subject matches generated test or contains 'HeaderTest'
    let matchedToken = null;
    for (const token of Object.keys(generatedMap)) {
      if (subject.includes(generatedMap[token].subject)) {
        matchedToken = token;
        break;
      }
    }
    if (!matchedToken && !subject.toLowerCase().includes('headertest')) continue;

    const seq = res.attributes && res.attributes.uid;
    const fullFetch = await imapConnection.search([['UID', seq]], { bodies: [''], struct: true });
    const rawPart = fullFetch[0].parts.find(p => p.which === '');
    const raw = rawPart ? rawPart.body : null;
    if (!raw) continue;

    const parsed = await simpleParser(raw);
    const receivedHeader = parsed.headers.get('received');
    const receivingChain = buildReceivingChain(receivedHeader);
    const esp = detectESP(parsed.headers);

    // Mark as seen
    try {
      await imapConnection.addFlags(res.attributes.uid, '\\Seen');
    } catch (e) {
      try {
        await imapConnection.imap.addFlags(res.attributes.uid, '\\Seen');
      } catch (_) {}
    }

    const doc = {
      to: parsed.to ? parsed.to.text : null,
      subject,
      from: parsed.from ? parsed.from.text : null,
      date: parsed.date ? parsed.date : null,
      receivingChain,
      esp,
      messageId: parsed.messageId || null,
      rawHeadersText: headersToText(parsed),
      rawHeadersSummary: {
        'message-id': parsed.messageId || null,
        'return-path': parsed.headers.get('return-path') || null,
        'x-mailer': parsed.headers.get('x-mailer') || null
      }
    };

    // Save to Mongo
    let saved;
    try {
      saved = await Analysis.create(doc);
    } catch (dbErr) {
      console.error('Failed to save analysis to MongoDB:', dbErr);
    }

    lastAnalysis = saved ? saved.toObject() : doc;
    analyses.push(lastAnalysis);

    console.log('Analyzed message:', { subject: lastAnalysis.subject, esp: lastAnalysis.esp });
  }
}

function generateTestAddress(baseEmail) {
  const { local, domain } = splitEmail(baseEmail);
  const token = uuidv4().split('-')[0]; // short token
  const plusAddress = `${local}+${token}@${domain}`;
  const subject = `HeaderTest-${token}`;
  generatedMap[token] = { token, address: plusAddress, subject };
  return { token, address: plusAddress, subject };
}

function getLastAnalysis() {
  return lastAnalysis;
}

function getGeneratedMappings() {
  return generatedMap;
}

function getGeneratedMappingsArray() {
  // Convert {token:{token,address,subject}} to an array for the UI
  return Object.keys(generatedMap).map(t => ({
    token: t,
    address: generatedMap[t].address,
    subject: generatedMap[t].subject,
  }));
}

async function getAnalysisForEmail(email, subject) {
  if (!imapConnection) throw new Error('IMAP not connected');

  // Make sure INBOX is selected
  await imapConnection.openBox('INBOX');

  const searchCriteria = ['UNSEEN'];
  const fetchOptions = {
    bodies: [''],
    struct: true
  };

  const results = await imapConnection.search(searchCriteria, fetchOptions);
  if (!results || results.length === 0) return null;

  for (const res of results) {
    const rawPart = res.parts.find(p => p.which === '');
    const raw = rawPart ? rawPart.body : null;
    if (!raw) continue;

    const parsed = await simpleParser(raw);

    if (parsed.to && parsed.to.value.some(v => v.address === email) && parsed.subject === subject) {
      const receivedHeader = parsed.headers.get('received');
      const receivingChain = buildReceivingChain(receivedHeader);
      const esp = detectESP(parsed.headers);

      // mark as seen
      try { await imapConnection.addFlags(res.attributes.uid, '\\Seen'); } catch(e){}

      const doc = {
        subject,
        from: parsed.from ? parsed.from.text : null,
        date: parsed.date ? parsed.date : null,
        receivingChain,
        esp,
        messageId: parsed.messageId || null,
        rawHeadersText: headersToText(parsed),
        rawHeadersSummary: {
          'message-id': parsed.messageId || null,
          'return-path': parsed.headers.get('return-path') || null,
          'x-mailer': parsed.headers.get('x-mailer') || null
        }
      };

      // Save to Mongo
      try { await Analysis.create(doc); } catch(_) {}

      return doc;
    }
  }
  return null;
}

module.exports = {
  startIMAPWatcher,
  generateTestAddress,
  getLastAnalysis,
  getGeneratedMappings,
  getGeneratedMappingsArray,
  getAnalysisForEmail
};
