// utils.js
const { simpleParser } = require('mailparser');

/**
 * Parse Received header string into a cleaned object with seenFrom and by portions.
 * This is a heuristic parser — email Received lines are inconsistent across MTAs.
 */
function parseReceivedHeader(receivedHeader) {
  // Try extract parts like "from X ( ... ) by Y ( ... )"
  const result = {
    raw: receivedHeader,
    from: null,
    by: null,
    info: receivedHeader
  };

  try {
    // naive split on " by " (most Received headers include 'by')
    const bySplit = receivedHeader.split(/\bby\b/i);
    if (bySplit.length > 1) {
      result.by = bySplit.slice(1).join(' by ').trim();
      result.from = bySplit[0].replace(/\bfrom\b/i, '').trim();
    } else {
      // fallback: look for 'from'
      const fromSplit = receivedHeader.split(/\bfrom\b/i);
      if (fromSplit.length > 1) {
        result.from = fromSplit[1].trim();
      }
    }
  } catch (e) {
    // leave raw
  }
  return result;
}

/**
 * Build a receiving chain array (most recent first) from header value(s).
 * `received` may be string or array.
 */
function buildReceivingChain(receivedHeaderValue) {
  if (!receivedHeaderValue) return [];
  const arr = Array.isArray(receivedHeaderValue) ? receivedHeaderValue : [receivedHeaderValue];
  // Received headers are added top-to-bottom: top is newest hop (closest to inbox).
  // We'll convert each to parsed object.
  const chain = arr.map(r => parseReceivedHeader(r));
  return chain;
}

/**
 * Try to detect sender ESP by scanning headers for known markers.
 * This is a heuristic approach: check Message-ID domain, Return-Path, Received lines, X-Mailer, From domain.
 */
function detectESP(headersObj) {
  // headersObj is a Map-like object (mailparser headers) OR plain object
  // We'll pull lower-case keys safely.
  const g = (k) => {
    if (!headersObj) return null;
    // mailparser headers: headers.get('x-mailer') -> may return string or array
    if (typeof headersObj.get === 'function') {
      const v = headersObj.get(k);
      if (!v) return null;
      return Array.isArray(v) ? v.join(' ') : v.toString();
    } else {
      const v = headersObj[k] || headersObj[k.toLowerCase()];
      if (!v) return null;
      return Array.isArray(v) ? v.join(' ') : v.toString();
    }
  };

  const messageId = g('message-id') || '';
  const returnPath = g('return-path') || '';
  const xMailer = g('x-mailer') || '';
  const xSender = g('x-sender') || '';
  const from = g('from') || '';
  const received = (() => {
    const r = g('received');
    if (!r) return '';
    return r;
  })();

  const combined = [messageId, returnPath, xMailer, xSender, from, received].join(' ').toLowerCase();

  const patterns = [
    { match: /amazonses|amazonses\.com/, name: 'Amazon SES' },
    { match: /ses\.amazonaws\.com/, name: 'Amazon SES' },
    { match: /mailgun/, name: 'Mailgun' },
    { match: /sendgrid/, name: 'SendGrid' },
    { match: /smtp\.outlook\.com|outlook\.com|office365|microsoft-iis/, name: 'Outlook / Office365' },
    { match: /gmail|googlemail|google.com/, name: 'Gmail / Google' },
    { match: /zoho/, name: 'Zoho Mail' },
    { match: /yahoo/, name: 'Yahoo Mail' },
    { match: /postmark/, name: 'Postmark' },
    { match: /sparkpost/, name: 'SparkPost' },
    { match: /mailchimp|mandrill/, name: 'Mailchimp/Mandrill' },
    { match: /sendinblue/, name: 'SendinBlue' },
    { match: /fastmail/, name: 'Fastmail' },
    { match: /protonmail/, name: 'ProtonMail' },
    { match: /(smtp|mta|mail)\.aliyun|aliyun/, name: 'Aliyun (Alibaba Cloud)' }
  ];

  for (const p of patterns) {
    if (p.match.test(combined)) return p.name;
  }

  // If none matched, fallback to From domain
  try {
    const fromDomainMatch = from.match(/@([^\s>]+)/);
    if (fromDomainMatch) {
      const domain = fromDomainMatch[1].toLowerCase();
      if (domain.includes('gmail')) return 'Gmail / Google';
      if (domain.includes('outlook') || domain.includes('office365') || domain.includes('hotmail') ) return 'Outlook / Microsoft';
      if (domain.includes('yahoo')) return 'Yahoo Mail';
      if (domain.includes('zoho')) return 'Zoho Mail';
      if (domain.includes('amazonaws') || domain.includes('amazonses')) return 'Amazon SES';
      if (domain.includes('sendgrid')) return 'SendGrid';
      // fallback return domain
      return domain;
    }
  } catch (e) {
    console.log(e, "message not found")
  }

  return 'Unknown';
}

module.exports = {
  buildReceivingChain,
  detectESP
};
