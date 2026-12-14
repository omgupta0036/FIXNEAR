const mongoose = require('mongoose');

const serviceSchema = new mongoose.Schema({
  provider: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, required: true, trim: true, minlength: 3, maxlength: 100 },
  category: { type: String, required: true, enum: ['plumber', 'electrician', 'carpenter', 'painter', 'cleaning', 'appliance_repair', 'ac_repair', 'pest_control', 'other'] },
  description: { type: String, required: true, trim: true, minlength: 10, maxlength: 1000 },
  startingPrice: { type: Number, required: true, min: 1, max: 100000 },
  serviceArea: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

serviceSchema.index({ provider: 1, isActive: 1, createdAt: -1 });
serviceSchema.index({ category: 1, isActive: 1 });
module.exports = mongoose.model('Service', serviceSchema);
