process.env.NODE_ENV = 'development';
process.env.PLATFORM_COMMISSION_RATE_BPS = '1000';
process.env.SMS_PROVIDER = 'mock';
process.env.PHONE_VERIFICATION_MODE = 'email_only';
process.env.DEV_OTP_ACCESS_KEY = 'invoice-test-access-key-value-32chars';
process.env.JWT_SECRET = 'invoice-test-jwt-secret-value-at-least-32-chars';
process.env.MONGO_SERVER_SELECTION_TIMEOUT_MS = '5000';
process.env.PORT = '0';
process.env.UPI_MERCHANT_VPA = 'fixnear.test@upi';
process.env.UPI_MERCHANT_NAME = 'FixNear Test Merchant';

const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const User = require('../src/models/User');
const Booking = require('../src/models/Booking');
const Payment = require('../src/models/Payment');
const Invoice = require('../src/models/Invoice');
const InvoiceCounter = require('../src/models/InvoiceCounter');

let mongod;
let appServer;
let passed = 0;
const check = (label, condition) => { assert.ok(condition, label); passed += 1; console.log(`[PASS] ${label}`); };

const run = async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongod.getUri('fixnear_invoice_test');
  const { server, startServer } = require('../server');
  appServer = server;
  await startServer();
  await Promise.all([Invoice.init(), InvoiceCounter.init(), Payment.init()]);
  // Repeated startup/index initialization must be idempotent and preserve the
  // unique booking constraint already present in persistent deployments.
  await Payment.init();
  const paymentIndexes = await Payment.collection.indexes();
  const uniqueBookingIndex = paymentIndexes.find(index => index.key?.bookingId === 1);
  check('Repeated payment index initialization preserves the unique booking index',
    uniqueBookingIndex?.name === 'bookingId_1' && uniqueBookingIndex.unique === true);

  const customer = await User.create({ name: 'Invoice Customer', email: 'invoice-customer@test.example', password: 'TestPass123!', phone: '9876509201', phoneVerified: true, role: 'customer', emailVerified: true, isActive: true });
  const provider = await User.create({ name: 'Invoice Provider', email: 'invoice-provider@test.example', password: 'TestPass123!', phone: '9876509202', phoneVerified: true, role: 'provider', serviceCategory: 'plumber', emailVerified: true, isActive: true });
  const outsider = await User.create({ name: 'Invoice Outsider', email: 'invoice-outsider@test.example', password: 'TestPass123!', role: 'customer', emailVerified: true, isActive: true });
  const verifier = await User.create({ name: 'Invoice Verifier', email: 'invoice-verifier@test.example', password: 'TestPass123!', role: 'customer', emailVerified: true, isActive: true });
  process.env.PAYMENT_VERIFIER_USER_IDS = String(verifier._id);
  const token = (user) => jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const tokens = { customer: token(customer), provider: token(provider), outsider: token(outsider), verifier: token(verifier) };
  const request = async (path, { method = 'GET', as = 'customer', body } = {}) => {
    const response = await fetch(`http://127.0.0.1:${appServer.address().port}${path}`, {
      method,
      headers: { Authorization: `Bearer ${tokens[as]}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    const contentType = response.headers.get('content-type') || '';
    return { status: response.status, contentType, headers: response.headers, body: contentType.includes('application/json') ? await response.json() : Buffer.from(await response.arrayBuffer()) };
  };
  const makeBooking = async () => {
    const now = new Date();
    return Booking.create({
      customer: customer._id, provider: provider._id, serviceCategory: 'plumber',
      problemDescription: 'Repair the leaking kitchen sink connection.', status: 'completed',
      hourlyRate: 999, serviceName: 'Kitchen sink repair', serviceDescription: 'Replace and test the leaking connector.',
      serviceArea: 'Greater Noida', customerLocation: { type: 'Point', coordinates: [77.5, 28.4], address: '12 Test Road, Greater Noida' }, completedAt: now,
      acceptedPrice: { amountPaise: 12500, customerId: customer._id, acceptedAt: now, proposalVersion: 1 },
      priceProposals: [{ version: 1, laborPaise: 8000, materialPaise: 5000, additionalPaise: 1000, discountPaise: 1500, totalPaise: 12500, additionalDescription: 'Sealant and connector fitting', submittedBy: provider._id, submittedAt: now, customerResponse: 'accepted', respondedAt: now }]
    });
  };
  const createCashPaid = async (booking) => {
    const selected = await request(`/api/payments/bookings/${booking._id}/select`, { method: 'POST', body: { paymentMethod: 'cash' } });
    assert.equal(selected.status, 200);
    const confirmed = await request(`/api/payments/${selected.body.data.payment._id}/cash/confirm`, { method: 'PATCH', as: 'provider', body: { confirmReceived: true } });
    assert.equal(confirmed.status, 200);
    return selected.body.data.payment._id;
  };

  const cashBooking = await makeBooking();
  const cashPaymentId = await createCashPaid(cashBooking);
  const issued = await request(`/api/invoices/payments/${cashPaymentId}/generate`, { method: 'POST' });
  check('Provider-confirmed cash payment issues invoice from accepted proposal snapshot', issued.status === 201 && issued.body.data.invoice.totalAmountPaise === 12500 && issued.body.data.invoice.paymentStatusAtIssuance === 'paid' && issued.body.data.invoice.snapshot.priceBreakdown.laborPaise === 8000);
  const invoiceId = issued.body.data.invoice._id;
  const duplicate = await request(`/api/invoices/payments/${cashPaymentId}/generate`, { method: 'POST', as: 'provider' });
  check('Repeated issuance returns the existing invoice without duplication', duplicate.status === 200 && duplicate.body.data.invoice._id === invoiceId && await Invoice.countDocuments({ paymentId: cashPaymentId }) === 1);

  const pdf = await request(`/api/invoices/${invoiceId}/pdf`);
  const pdfText = pdf.body.toString('latin1');
  check('Authorized PDF is valid and includes embedded Unicode font mapping for ₹', pdf.status === 200 && pdf.contentType.includes('application/pdf') && pdfText.startsWith('%PDF-') && pdfText.includes(issued.body.data.invoice.invoiceNumber) && /\/ToUnicode\s+\d+\s+0\s+R/.test(pdfText) && /20b9/i.test(pdfText));

  const originalName = issued.body.data.invoice.snapshot.customer.name;
  await User.updateOne({ _id: customer._id }, { $set: { name: 'Renamed Customer', email: 'renamed@test.example', phone: '9876509299' } });
  const persisted = await Invoice.findById(invoiceId).lean();
  check('Issued invoice snapshot remains unchanged after participant profile edits', persisted.snapshot.customer.name === originalName && persisted.snapshot.customer.email === 'invoice-customer@test.example');
  check('Unrelated user cannot read or download invoice', (await request(`/api/invoices/${invoiceId}`, { as: 'outsider' })).status === 403 && (await request(`/api/invoices/${invoiceId}/pdf`, { as: 'outsider' })).status === 403);
  check('Customer and provider lists contain only their own participant invoices', (await request('/api/invoices')).body.data.invoices.length === 1 && (await request('/api/invoices', { as: 'provider' })).body.data.invoices.length === 1);

  const upiBooking = await makeBooking();
  const upi = await request(`/api/payments/bookings/${upiBooking._id}/select`, { method: 'POST', body: { paymentMethod: 'upi' } });
  const upiId = upi.body.data.payment._id;
  await request(`/api/payments/${upiId}/upi/reference`, { method: 'POST', body: { transactionReferenceId: 'INVOICEUPI12345' } });
  check('UPI reference alone cannot issue an invoice while payment awaits verification', (await request(`/api/invoices/payments/${upiId}/generate`, { method: 'POST' })).status === 409);
  await request(`/api/payments/${upiId}/verify`, { method: 'PATCH', as: 'verifier', body: { status: 'paid', note: 'Confirmed against trusted merchant statement.' } });
  const upiInvoice = await request(`/api/invoices/payments/${upiId}/generate`, { method: 'POST', as: 'provider' });
  check('Trusted UPI verification permits invoice issuance', upiInvoice.status === 201 && upiInvoice.body.data.invoice.paymentMethod === 'upi');

  const unpaidBooking = await makeBooking();
  const unpaid = await request(`/api/payments/bookings/${unpaidBooking._id}/select`, { method: 'POST', body: { paymentMethod: 'cash' } });
  check('Unpaid cash cannot issue an invoice', (await request(`/api/invoices/payments/${unpaid.body.data.payment._id}/generate`, { method: 'POST' })).status === 409);

  const noPriceBooking = await Booking.create({ customer: customer._id, provider: provider._id, serviceCategory: 'plumber', problemDescription: 'Inspect the leaking bathroom tap.', status: 'completed', hourlyRate: 500 });
  const noPricePayment = await Payment.create({ bookingId: noPriceBooking._id, customerId: customer._id, providerId: provider._id, amount: 50000, amountBasis: 'accepted_final_price', currency: 'INR', paymentMethod: 'cash', paymentStatus: 'paid', verification: { confirmedBy: provider._id, confirmedAt: new Date() } });
  check('Payment without an accepted final price cannot issue an invoice', (await request(`/api/invoices/payments/${noPricePayment._id}/generate`, { method: 'POST' })).status === 409);

  const failedBooking = await makeBooking();
  const failed = await Payment.create({ bookingId: failedBooking._id, customerId: customer._id, providerId: provider._id, amount: 12500, amountBasis: 'accepted_final_price', currency: 'INR', paymentMethod: 'upi', paymentStatus: 'failed' });
  check('Failed UPI payment cannot issue an invoice', (await request(`/api/invoices/payments/${failed._id}/generate`, { method: 'POST' })).status === 409);

  const raceBooking = await makeBooking();
  const racePaymentId = await createCashPaid(raceBooking);
  const race = await Promise.all([
    request(`/api/invoices/payments/${racePaymentId}/generate`, { method: 'POST' }),
    request(`/api/invoices/payments/${racePaymentId}/generate`, { method: 'POST', as: 'provider' })
  ]);
  const raceInvoices = await Invoice.find({ paymentId: racePaymentId }).lean();
  check('Concurrent generation creates exactly one invoice and both requests resolve successfully', raceInvoices.length === 1 && race.every((result) => [200, 201].includes(result.status)) && race[0].body.data.invoice._id === race[1].body.data.invoice._id);
  check('Atomic invoice counter allocates distinct collision-safe numbers', new Set((await Invoice.find().distinct('invoiceNumber')).map(String)).size === await Invoice.countDocuments() && await InvoiceCounter.countDocuments() === 1);

  console.log(`Invoice integration checks: ${passed} passed.`);
};

run().catch((error) => { console.error('Invoice tests failed:', error.stack || error.message); process.exitCode = 1; }).finally(async () => {
  if (appServer?.listening) await new Promise((resolve) => appServer.close(resolve));
  await mongoose.disconnect().catch(() => {});
  if (mongod) await mongod.stop();
});
