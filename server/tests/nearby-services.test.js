process.env.NODE_ENV = 'development';
process.env.PLATFORM_COMMISSION_RATE_BPS = '1000';
process.env.SMS_PROVIDER = 'mock';
process.env.PHONE_VERIFICATION_MODE = 'email_only';
process.env.DEV_OTP_ACCESS_KEY = 'nearby-services-test-key-32-characters';
process.env.JWT_SECRET = 'nearby-services-test-jwt-secret-32';
process.env.MONGO_SERVER_SELECTION_TIMEOUT_MS = '5000';
process.env.PORT = '0';

const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const User = require('../src/models/User');
const Service = require('../src/models/Service');

let mongod;
let appServer;
let assertions = 0;
const check = (label, condition) => { assert.ok(condition, label); assertions += 1; console.log(`[PASS] ${label}`); };
const makeProvider = async ({ name, registrationCategory = 'plumber', isAvailable = true, isActive = true, emailVerified = true, coordinates = [77.56, 28.35] }) => User.create({
  name,
  email: `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Math.random().toString(36).slice(2, 8)}@nearby.test`,
  password: 'TestPass123!',
  phone: `${Math.floor(6000000000 + Math.random() * 3999999999)}`,
  role: 'provider',
  serviceCategory: registrationCategory,
  hourlyRate: 700,
  isAvailable,
  isActive,
  emailVerified,
  phoneVerified: true,
  location: { type: 'Point', ...(coordinates ? { coordinates } : {}), address: 'Greater Noida' }
});
const addService = (provider, { name = 'Plumbing Repair', category = 'plumber', isActive = true, serviceArea = 'Greater Noida', startingPrice = 850 } = {}) => Service.create({
  provider: provider._id,
  name,
  category,
  description: 'Residential repair and maintenance service.',
  startingPrice,
  serviceArea,
  isActive
});
const search = async (query = 'category=plumber') => {
  const response = await fetch(`http://127.0.0.1:${appServer.address().port}/api/providers/nearby?lng=77.5534934&lat=28.34910515&maxDistance=10000&${query}`);
  return { status: response.status, body: await response.json() };
};
const run = async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongod.getUri('fixnear_nearby_services_test');
  const { server, startServer } = require('../server');
  appServer = server;
  await startServer();
  await Promise.all([User.init(), Service.init()]);

  const carpenter = await makeProvider({ name: 'Aadarsh Test Carpenter', registrationCategory: 'carpenter', coordinates: [77.56, 28.35] });
  await addService(carpenter, { name: 'Plumbing Repair', category: 'plumber', serviceArea: 'Greater Noida' });

  const lowerPriceProvider = await makeProvider({ name: 'Lower Price Plumber', coordinates: [77.56, 28.35] });
  await addService(lowerPriceProvider, { name: 'Tap Repair', startingPrice: 600 });

  const withoutPlumbing = await makeProvider({ name: 'Active Carpenter Without Plumbing', registrationCategory: 'carpenter' });
  await addService(withoutPlumbing, { name: 'Cabinet Repair', category: 'carpenter' });

  const inactiveProvider = await makeProvider({ name: 'Unavailable Plumber', isAvailable: false });
  await addService(inactiveProvider);

  const distantProvider = await makeProvider({ name: 'Distant Plumber', coordinates: [77.75, 28.349] });
  await addService(distantProvider);

  const noCoordinates = await makeProvider({ name: 'Plumber Without Coordinates', coordinates: null });
  await addService(noCoordinates);

  const unverifiedProvider = await makeProvider({ name: 'Unverified Plumber', emailVerified: false });
  await addService(unverifiedProvider);

  const inactiveServiceProvider = await makeProvider({ name: 'Provider With Inactive Plumbing Service' });
  await addService(inactiveServiceProvider, { isActive: false });

  const result = await search();
  const ids = new Set((result.body.providers || []).map((provider) => String(provider._id)));
  const carpenterResult = result.body.providers.find((provider) => String(provider._id) === String(carpenter._id));
  check('Carpenter with an active Plumbing Repair service appears in Plumber results', result.status === 200 && ids.has(String(carpenter._id)) && carpenterResult?.category === 'plumber' && carpenterResult.serviceCategory === 'carpenter');
  check('Nearby provider response contains matching active service records and their actual prices', carpenterResult?.services?.length === 1 && carpenterResult.services[0].name === 'Plumbing Repair' && carpenterResult.services[0].startingPrice === 850);
  check('Greater Noida service area does not exclude the matching provider', ids.has(String(carpenter._id)));
  check('Provider without active plumbing service is excluded', !ids.has(String(withoutPlumbing._id)));
  check('Unavailable provider is excluded', !ids.has(String(inactiveProvider._id)));
  check('Provider beyond 10 km is excluded', !ids.has(String(distantProvider._id)));
  check('Provider without coordinates is excluded by geospatial search', !ids.has(String(noCoordinates._id)));
  check('Unverified provider is excluded', !ids.has(String(unverifiedProvider._id)));
  check('Provider with inactive plumbing service is excluded', !ids.has(String(inactiveServiceProvider._id)));
  check('Matching provider reports valid [longitude, latitude] and distance within 10 km', carpenterResult?.location?.coordinates?.[0] === 77.56 && carpenterResult?.location?.coordinates?.[1] === 28.35 && carpenterResult.distanceKm <= 10);

  const cappedPrice = await search('category=plumber&maxServicePrice=700');
  check('Service price cap filters using active service starting price', cappedPrice.body.providers.length === 1 && String(cappedPrice.body.providers[0]._id) === String(lowerPriceProvider._id));
  const sortedPrice = await search('category=plumber&sortBy=price_low');
  check('Price sorting uses category service prices rather than provider hourly rates', String(sortedPrice.body.providers[0]._id) === String(lowerPriceProvider._id));
  const includeUnavailable = await search('category=plumber&includeUnavailable=true');
  check('Unavailable providers are included only when the customer turns off available-only filtering', includeUnavailable.body.providers.some((provider) => String(provider._id) === String(inactiveProvider._id)));

  const profileResponse = await fetch(`http://127.0.0.1:${appServer.address().port}/api/providers/${carpenter._id}?lng=77.5534934&lat=28.34910515&maxDistance=10000&category=plumber`);
  const profileBody = await profileResponse.json();
  check('Provider profile returns matching services and geospatial distance within radius', profileResponse.status === 200 && profileBody.services?.some((service) => service.name === 'Plumbing Repair' && service.startingPrice === 850) && profileBody.distanceKm <= 10);
  const outsideProfile = await fetch(`http://127.0.0.1:${appServer.address().port}/api/providers/${distantProvider._id}?lng=77.5534934&lat=28.34910515&maxDistance=10000&category=plumber`);
  check('Provider profile refuses providers outside the selected radius', outsideProfile.status === 404);

  console.log(`Nearby active-service search checks: ${assertions} passed.`);
};
run().catch((error) => { console.error('Nearby provider tests failed:', error.message, error.causeCode || ''); process.exitCode = 1; }).finally(async () => {
  if (appServer?.listening) await new Promise((resolve) => appServer.close(resolve));
  await mongoose.disconnect().catch(() => {});
  if (mongod) await mongod.stop();
});
