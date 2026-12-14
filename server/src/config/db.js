const mongoose = require('mongoose');

const getSafeMongoFailureCode = (error) => {
  const serverErrors = Array.from(error?.reason?.servers?.values?.() || []);
  const networkError = serverErrors.find((server) => server.error)?.error;
  const code = networkError?.cause?.code || networkError?.code || error?.cause?.code || error?.code;
  return typeof code === 'string' && /^[A-Z0-9_]+$/.test(code) ? code : undefined;
};

const connectDB = async () => {
  const uri = process.env.MONGO_URI;
  if (!uri) throw new Error('MONGO_URI is required to connect to persistent MongoDB.');

  try {
    console.log('[DB] Connecting to configured persistent MongoDB.');
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: Number(process.env.MONGO_SERVER_SELECTION_TIMEOUT_MS) || 5000,
    });
    console.log('[DB] Connected to configured persistent MongoDB.');
  } catch (err) {
    await mongoose.disconnect().catch(() => {});
    const failure = new Error(`Persistent MongoDB connection failed (${err.name || 'connection error'}).`);
    failure.code = 'MONGODB_CONNECTION_FAILED';
    failure.causeCode = getSafeMongoFailureCode(err);
    throw failure;
  }
};

const disconnectDB = async () => {
  try {
    await mongoose.disconnect();
  } catch (error) {
    console.error('[DB] MongoDB disconnect failed.');
  }
};

module.exports = { connectDB, disconnectDB, getSafeMongoFailureCode };
