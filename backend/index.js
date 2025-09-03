// index.js
const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const imapService = require('./imapService');
const mongoose = require('mongoose');
require('dotenv').config();

const Analysis = require('./models/Analysis');

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(bodyParser.json());
app.use(cors({
  origin: process.env.CORS_ORIGIN || '*'
}));

// ----- MongoDB connection -----
if (!process.env.MONGODB_URI) {
  console.warn('MONGODB_URI is not set. Please add it to your .env file.');
}
(async () => {
  try {
    if (process.env.MONGODB_URI) {
      await mongoose.connect(process.env.MONGODB_URI, {
        autoIndex: true,
      });
      console.log('MongoDB connected.');
    } else {
      console.warn('Skipping MongoDB connection (MONGODB_URI missing). Data will not persist.');
    }
  } catch (err) {
    console.error('MongoDB connection error:', err.message || err);
  }
})();

// ----- IMAP watcher -----
if (!process.env.IMAP_USER || !process.env.IMAP_PASS) {
  console.warn('IMAP_USER or IMAP_PASS not set. Please set these in .env');
}

(async () => {
  try {
    await imapService.startIMAPWatcher({
      user: process.env.IMAP_USER,
      pass: process.env.IMAP_PASS,
      host: process.env.IMAP_HOST,
      port: process.env.IMAP_PORT || 993,
      tls: process.env.IMAP_TLS || true
    });
  } catch (err) {
    console.error('IMAP watcher error (continuing):', err.message || err);
  }
})();

// ----- Routes -----
// Generate a test email address + subject
// GET /api/generate -> { token, address, subject }
app.get('/api/generate', (req, res) => {
  if (!process.env.IMAP_USER) {
    return res.status(500).json({ error: 'IMAP_USER not configured on server.' });
  }
  const info = imapService.generateTestAddress(process.env.IMAP_USER);
  res.json(info);
});

// Returns generated items as an ARRAY (matches App.jsx expectations)
app.get('/api/generated', (req, res) => {
  const arr = imapService.getGeneratedMappingsArray();
  res.json(arr);
});

// Return original map as well if you need it elsewhere
app.get('/api/generated/map', (req, res) => {
  res.json(imapService.getGeneratedMappings());
});

// Get last analysis (from Mongo first; fallback to in-memory)
app.get('/api/analysis/latest', async (req, res) => {
  try {
    // Prefer persisted, most recent
    const latest = await Analysis.findOne({}).sort({ createdAt: -1 }).lean();
    if (latest) return res.json(latest);

    const last = imapService.getLastAnalysis();
    if (!last) return res.status(404).json({ error: 'No analysis available yet' });
    res.json(last);
  } catch (err) {
    console.error('Fetch latest analysis error:', err);
    res.status(500).json({ error: 'Failed to fetch latest analysis' });
  }
});

// Alias to match your frontend call (/api/latest-email)
app.get('/api/latest-email', async (req, res) => {
  try {
    const latest = await Analysis.findOne({}).sort({ createdAt: -1 }).lean();
    if (latest) return res.json(latest);

    const last = imapService.getLastAnalysis();
    if (!last) return res.status(404).json({ error: 'No analysis available yet' });
    res.json(last);
  } catch (err) {
    console.error('Fetch latest-email error:', err);
    res.status(500).json({ error: 'Failed to fetch latest email analysis' });
  }
});

// List recent analyses
app.get('/api/analyses', async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit || '20', 10), 100);
    const items = await Analysis.find({})
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();
    res.json(items);
  } catch (err) {
    console.error('List analyses error:', err);
    res.status(500).json({ error: 'Failed to list analyses' });
  }
});

// Get analysis by id
app.get('/api/analysis/:id', async (req, res) => {
  try {
    const item = await Analysis.findById(req.params.id).lean();
    if (!item) return res.status(404).json({ error: 'Not found' });
    res.json(item);
  } catch (err) {
    res.status(400).json({ error: 'Invalid id' });
  }
});

app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
