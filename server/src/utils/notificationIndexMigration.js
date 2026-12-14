const Notification = require('../models/Notification');

const migrateNotificationIndexes = async () => {
  let indexes = [];
  try {
    indexes = await Notification.collection.indexes();
  } catch (error) {
    if (error.code !== 26 && error.codeName !== 'NamespaceNotFound') throw error;
  }

  for (const index of indexes) {
    if (index.unique && index.key?.bookingId === 1 && index.key?.type === 1) {
      await Notification.collection.dropIndex(index.name);
    }
  }

  await Notification.collection.createIndex(
    { dedupeKey: 1 },
    { unique: true, sparse: true, name: 'notification_dedupe_unique' }
  );
};

module.exports = { migrateNotificationIndexes };
