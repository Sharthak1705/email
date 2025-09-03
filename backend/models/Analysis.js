// models/Analysis.js
const mongoose = require('mongoose');

const ReceivingHopSchema = new mongoose.Schema(
  {
    raw: { type: String, default: null },
    from: { type: String, default: null },
    by: { type: String, default: null },
    info: { type: String, default: null },
  },
  { _id: false }
);

const AnalysisSchema = new mongoose.Schema(
  {
    to: { type: String, default: null },
    from: { type: String, default: null },
    subject: { type: String, default: null },
    date: { type: Date, default: null },
    messageId: { type: String, default: null },

    // Processed data
    receivingChain: { type: [ReceivingHopSchema], default: [] },
    esp: { type: String, default: 'Unknown' },

    // Raw + summary metadata
    rawHeadersText: { type: String, default: null },
    rawHeadersSummary: {
      type: Map,
      of: String,
      default: {},
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Analysis', AnalysisSchema);
