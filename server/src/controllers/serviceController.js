const mongoose = require('mongoose');
const Service = require('../models/Service');

const fields = ['name', 'category', 'description', 'startingPrice', 'serviceArea'];
const validBody = (body) => fields.every((key) => body[key] !== undefined);

exports.listServices = async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const query = { isActive: true };
    if (req.query.providerId) {
      if (!mongoose.Types.ObjectId.isValid(req.query.providerId)) return res.status(400).json({ success: false, message: 'Invalid provider ID.' });
      query.provider = req.query.providerId;
    }
    if (req.query.category) query.category = String(req.query.category).toLowerCase();
    const [services, total] = await Promise.all([
      Service.find(query).populate('provider', 'name serviceCategory location hourlyRate isAvailable experienceYears').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
      Service.countDocuments(query)
    ]);
    res.json({ success: true, data: { services, pagination: { page, limit, total, pages: Math.ceil(total / limit) } } });
  } catch (error) { next(error); }
};

exports.listMine = async (req, res, next) => {
  try { const services = await Service.find({ provider: req.user._id }).sort({ createdAt: -1 }); res.json({ success: true, data: { services } }); }
  catch (error) { next(error); }
};

exports.createService = async (req, res, next) => {
  try {
    if (!validBody(req.body)) return res.status(400).json({ success: false, message: 'Name, category, description, starting price and service area are required.' });
    const service = await Service.create({ ...req.body, provider: req.user._id, category: String(req.body.category).toLowerCase() });
    res.status(201).json({ success: true, data: { service } });
  } catch (error) { next(error); }
};

exports.updateService = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ success: false, message: 'Invalid service ID.' });
    const updates = Object.fromEntries(fields.filter((key) => req.body[key] !== undefined).map((key) => [key, key === 'category' ? String(req.body[key]).toLowerCase() : req.body[key]]));
    if (req.body.isActive !== undefined) {
      if (typeof req.body.isActive !== 'boolean') return res.status(400).json({ success: false, message: 'isActive must be true or false.' });
      updates.isActive = req.body.isActive;
    }
    if (!Object.keys(updates).length) return res.status(400).json({ success: false, message: 'Provide at least one service field to update.' });
    const service = await Service.findOneAndUpdate({ _id: req.params.id, provider: req.user._id }, updates, { new: true, runValidators: true });
    if (!service) return res.status(404).json({ success: false, message: 'Service not found.' });
    res.json({ success: true, data: { service } });
  } catch (error) { next(error); }
};

exports.deleteService = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ success: false, message: 'Invalid service ID.' });
    const service = await Service.findOneAndUpdate({ _id: req.params.id, provider: req.user._id }, { isActive: false }, { new: true });
    if (!service) return res.status(404).json({ success: false, message: 'Service not found.' });
    res.json({ success: true, message: 'Service deactivated.', data: { service } });
  } catch (error) { next(error); }
};
