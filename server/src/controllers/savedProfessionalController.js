const mongoose = require('mongoose');
const SavedProfessional = require('../models/SavedProfessional');
const User = require('../models/User');
const Service = require('../models/Service');

const validId = (id) => mongoose.Types.ObjectId.isValid(id) && /^[a-f\d]{24}$/i.test(String(id));
const listSavedProfessionals = async (req, res, next) => {
  try {
    const saved = await SavedProfessional.find({ customerId: req.user._id }).sort({ createdAt: -1 }).lean();
    const ids = saved.map((item) => item.providerId);
    const providers = await User.find({ _id: { $in: ids }, role: 'provider' }).select('_id name serviceCategory avatar profilePhoto photoUrl isAvailable emailVerified phoneVerified rating ratingCount bio experienceYears location.address').lean();
    const services = await Service.find({ provider: { $in: ids }, isActive: true }).select('_id provider name category description startingPrice serviceArea isActive').lean();
    const byProvider = new Map();
    for (const service of services) {
      const key = String(service.provider);
      byProvider.set(key, [...(byProvider.get(key) || []), service]);
    }
    const providerById = new Map(providers.map((provider) => [String(provider._id), provider]));
    const data = saved.flatMap((item) => {
      const provider = providerById.get(String(item.providerId));
      if (!provider) return [];
      return [{ savedAt: item.createdAt, provider: { ...provider, services: byProvider.get(String(provider._id)) || [] } }];
    });
    return res.json({ success: true, data: { professionals: data } });
  } catch (error) { return next(error); }
};

const saveProfessional = async (req, res, next) => {
  try {
    const { providerId } = req.params;
    if (!validId(providerId)) return res.status(400).json({ success: false, message: 'Invalid professional ID.' });
    const provider = await User.findOne({ _id: providerId, role: 'provider', isActive: true, emailVerified: true }).select('_id');
    if (!provider) return res.status(404).json({ success: false, message: 'Professional not found.' });
    try { await SavedProfessional.create({ customerId: req.user._id, providerId: provider._id }); }
    catch (error) { if (error.code === 11000) return res.status(200).json({ success: true, message: 'Professional is already saved.', data: { saved: true } }); throw error; }
    return res.status(201).json({ success: true, message: 'Professional saved.', data: { saved: true } });
  } catch (error) { return next(error); }
};

const removeProfessional = async (req, res, next) => {
  try {
    if (!validId(req.params.providerId)) return res.status(400).json({ success: false, message: 'Invalid professional ID.' });
    await SavedProfessional.deleteOne({ customerId: req.user._id, providerId: req.params.providerId });
    return res.json({ success: true, message: 'Professional removed from saved list.', data: { saved: false } });
  } catch (error) { return next(error); }
};

module.exports = { listSavedProfessionals, saveProfessional, removeProfessional };
