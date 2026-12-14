const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const mongoose = require('mongoose');
const path = require('path');
const cors = require('cors');
const dotenv = require('dotenv');
const { connectDB } = require('./src/config/db');
const { seedDemoUsers } = require('./src/utils/seedData');
const { setupSocket } = require('./src/sockets/socketHandler');
const { migrateNotificationIndexes } = require('./src/utils/notificationIndexMigration');

const authRoutes = require('./src/routes/authRoutes');
const providerRoutes = require('./src/routes/providerRoutes');
const bookingRoutes = require('./src/routes/bookingRoutes');
const serviceRoutes = require('./src/routes/serviceRoutes');
const notificationRoutes = require('./src/routes/notificationRoutes');
const paymentRoutes = require('./src/routes/paymentRoutes');
const invoiceRoutes = require('./src/routes/invoiceRoutes');
const earningRoutes = require('./src/routes/earningRoutes');
const supportRoutes = require('./src/routes/supportRoutes');
const errorHandler = require('./src/middlewares/errorHandler');
const { validateOtpProviderConfig } = require('./src/config/otpProviders');
const { validatePaymentConfig } = require('./src/config/paymentConfig');
const { validateEarningsConfig } = require('./src/config/earningsConfig');
const { validateRazorpayConfig } = require('./src/config/razorpayConfig');
const { getArrivalRadiusMeters } = require('./src/services/arrivalService');
const Invoice = require('./src/models/Invoice');
const InvoiceCounter = require('./src/models/InvoiceCounter');
const ProviderEarning = require('./src/models/ProviderEarning');
const Payment = require('./src/models/Payment');
const RazorpayWebhookEvent = require('./src/models/RazorpayWebhookEvent');
const SupportTicket = require('./src/models/SupportTicket');

// Load environment variables
dotenv.config({ path: path.join(__dirname, '.env') });

const otpProviderConfig = validateOtpProviderConfig();
validatePaymentConfig();
const razorpayConfig = validateRazorpayConfig();
getArrivalRadiusMeters();

const app = express();
const PORT = process.env.PORT || 5000;

// Middlewares
app.use(cors({
  origin: process.env.CLIENT_URL || 'http://localhost:5173',
  credentials: true
}));
app.use(express.json({ verify: (req, res, buffer) => {
  if (req.originalUrl === '/api/payments/razorpay/webhook') req.rawBody = Buffer.from(buffer);
} }));
app.use(express.urlencoded({ extended: true }));

// Create HTTP Server & initialize Socket.IO
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: process.env.CLIENT_URL || 'http://localhost:5173',
    methods: ['GET', 'POST', 'PATCH'],
    credentials: true
  }
});

// Store io instance for controller access
app.set('io', io);

// Setup Socket.IO Event Handlers
setupSocket(io);

// Health Check Route
app.get('/api/health', (req, res) => {
  const databaseReady = mongoose.connection.readyState === 1;
  res.status(databaseReady ? 200 : 503).json({
    success: databaseReady,
    status: databaseReady ? 'healthy' : 'unhealthy',
    service: 'FixNear API',
    database: databaseReady ? 'connected' : 'disconnected',
    timestamp: new Date().toISOString()
  });
});

// Reverse geocoding is a user-requested public location picker action and does
// not need MongoDB. The route applies its own request limits before proxying to Nominatim.
app.use('/api/location', require('./src/routes/locationRoutes'));

app.use('/api', (req, res, next) => {
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({ success: false, message: 'Database is not ready.' });
  }
  next();
});

// API Routes
app.use('/api/auth', authRoutes);
if (process.env.NODE_ENV === 'development' && (otpProviderConfig.smsProvider === 'mock' || otpProviderConfig.emailProvider === 'mock')) {
  app.use('/api/dev/otp', require('./src/routes/devOtpRoutes'));
}
app.use('/api/providers', providerRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/services', serviceRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/invoices', invoiceRoutes);
app.use('/api/earnings', earningRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/saved-professionals', require('./src/routes/savedProfessionalRoutes'));
app.use('/api/conversations', require('./src/routes/conversationRoutes'));

// Catch-all 404 handler
app.use((req, res, next) => {
  res.status(404).json({
    success: false,
    message: `Resource not found at ${req.originalUrl}`
  });
});

// Centralized Error Handling Middleware
app.use(errorHandler);

let startupStage = 'startup configuration validation';
const startServer = async () => {
  validateEarningsConfig();
  startupStage = 'persistent database connection';
  await connectDB();
  console.log(`[Email] Provider selected: ${otpProviderConfig.emailProvider}.`);
  console.log(`[Razorpay] ${razorpayConfig.configured ? 'Test mode enabled' : 'Not configured; Cash and manual UPI remain available'}.`);
  startupStage = 'notification index initialization';
  await migrateNotificationIndexes();
  const SavedProfessional = require('./src/models/SavedProfessional');
  const Conversation = require('./src/models/Conversation');
  const Message = require('./src/models/Message');
  for (const Model of [Invoice, InvoiceCounter, ProviderEarning, Payment, RazorpayWebhookEvent, SupportTicket, SavedProfessional, Conversation, Message]) {
    startupStage = `${Model.modelName} index initialization`;
    await Model.init();
  }
  console.log('[Invoice] Invoice and provider earning indexes ready.');
  const connectedHost = String(mongoose.connection.host || '').toLowerCase();
  const isLocalDatabase = ['127.0.0.1', 'localhost', '::1'].includes(connectedHost);
  if (process.env.NODE_ENV !== 'production' && isLocalDatabase) await seedDemoUsers();
  startupStage = 'HTTP server listen';
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(PORT, () => {
      server.off('error', reject);
      resolve();
    });
  });
  {
    console.log(`[Server] FixNear backend listening on http://localhost:${PORT}`);
    console.log(`[Socket] Socket.IO server initialized on port ${PORT}`);
  }
};

if (require.main === module) {
  startServer().catch(async (error) => {
    const safeCode = typeof error.code === 'string' ? error.code : typeof error.codeName === 'string' ? error.codeName : error.name;
    const safeDetail = startupStage === 'startup configuration validation' ? error.message : safeCode || 'unknown error';
    const causeDetail = typeof error.causeCode === 'string' ? `; cause ${error.causeCode}` : '';
    console.error(`[Server] Startup failed during ${startupStage} (${safeDetail}${causeDetail}).`);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
  });
}

module.exports = { app, server, io, startServer };
