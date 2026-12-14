const mongoose = require('mongoose');

const invoiceCounterSchema = new mongoose.Schema({
  _id: { type: String, required: true }, // Invoice year in Asia/Kolkata.
  sequence: { type: Number, required: true, default: 0, min: 0, validate: Number.isSafeInteger }
}, { versionKey: false });

module.exports = mongoose.model('InvoiceCounter', invoiceCounterSchema);
