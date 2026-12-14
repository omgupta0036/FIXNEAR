const mongoose = require('mongoose');

const savedProfessionalSchema = new mongoose.Schema({
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  providerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }
}, { timestamps: true });

savedProfessionalSchema.index({ customerId: 1, providerId: 1 }, { unique: true, name: 'uniq_customer_saved_provider' });
savedProfessionalSchema.index({ customerId: 1, createdAt: -1 }, { name: 'saved_professionals_by_customer' });

module.exports = mongoose.model('SavedProfessional', savedProfessionalSchema);
