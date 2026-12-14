const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const User = require('../src/models/User');
const { seedDemoUsers } = require('../src/utils/seedData');

let mongod;
const run = async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await User.createIndexes();
  await User.collection.createIndex({ location: '2dsphere' }, { name: 'location_2dsphere' });
  const legacyProviders = Array.from({ length: 5 }, (_, index) => ({
    name: `Legacy Provider ${index}`,
    email: `legacy-${index}@test.fixnear`,
    password: 'legacy-hash',
    role: 'provider',
    phone: `98765011${String(index).padStart(2, '0')}`,
    emailVerified: true,
    phoneVerified: true,
    isActive: true,
    isAvailable: true,
    location: { type: 'Point', coordinates: [77.2090, 28.6139], address: 'Legacy default location' },
    serviceCategory: 'plumber',
    hourlyRate: 500,
    rating: 4.8,
    ratingCount: 5
  }));
  await User.collection.insertMany(legacyProviders);

  await seedDemoUsers();
  const indexes = await User.collection.indexes();
  assert.equal(indexes.some(index => index.name === 'location_2dsphere'), false);
  assert.equal(indexes.some(index => index.key['location.coordinates'] === '2dsphere'), true);
  const migrated = await User.collection.findOne({ email: 'legacy-0@test.fixnear' });
  assert.equal(migrated['location'].coordinates, undefined);
  assert.equal(migrated.rating, undefined);
  assert.equal(migrated.ratingCount, undefined);
  assert.equal(migrated.isAvailable, false);
  assert.equal(migrated.dashboardDataVersion, 1);

  await User.collection.updateOne({ _id: migrated._id }, { $set: { isAvailable: true, 'location.type': 'Point', 'location.coordinates': [77.22, 28.62] } });
  await seedDemoUsers();
  const afterRestartMigration = await User.collection.findOne({ _id: migrated._id });
  assert.equal(afterRestartMigration.isAvailable, true);
  assert.deepEqual(afterRestartMigration.location.coordinates, [77.22, 28.62]);
  console.log('Location/index migration summary: 9/9 checks passed.');
};

run().catch(error => { console.error('[FAIL]', error.stack || error.message); process.exitCode = 1; }).finally(async () => {
  await mongoose.disconnect().catch(() => {});
  if (mongod) await mongod.stop().catch(() => {});
});
