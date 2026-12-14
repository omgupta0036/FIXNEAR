process.env.NODE_ENV = 'development';
process.env.PLATFORM_COMMISSION_RATE_BPS = '1000';
process.env.SMS_PROVIDER = 'mock';
process.env.PHONE_VERIFICATION_MODE = 'email_only';
process.env.DEV_OTP_ACCESS_KEY = 'pricing-test-access-key-value-32chars';
process.env.JWT_SECRET = 'pricing-test-jwt-secret-value-at-least-32chars';
process.env.MONGO_SERVER_SELECTION_TIMEOUT_MS = '5000';
process.env.PORT = '0';
process.env.UPI_MERCHANT_VPA = '';
process.env.UPI_MERCHANT_NAME = '';
process.env.PAYMENT_VERIFIER_USER_IDS = '';

const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const User = require('../src/models/User');
const Booking = require('../src/models/Booking');
const Payment = require('../src/models/Payment');
const Notification = require('../src/models/Notification');

let mongod;
let appServer;
let passed = 0;
const check = (label, value) => { assert.ok(value, label); passed += 1; console.log(`[PASS] ${label}`); };

const run = async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongod.getUri('fixnear_pricing_test');
  const { server, startServer } = require('../server');
  appServer = server;
  await startServer();
  await Payment.init();

  const customer = await User.create({ name: 'Pricing Customer', email: 'pricing-customer@test.example', password: 'TestPass123!', phone: '9876509211', role: 'customer', emailVerified: true, isActive: true });
  const customerOther = await User.create({ name: 'Other Customer', email: 'pricing-other-customer@test.example', password: 'TestPass123!', phone: '9876509212', role: 'customer', emailVerified: true, isActive: true });
  const provider = await User.create({ name: 'Pricing Provider', email: 'pricing-provider@test.example', password: 'TestPass123!', phone: '9876509213', role: 'provider', hourlyRate: 700, emailVerified: true, isActive: true });
  const providerOther = await User.create({ name: 'Other Provider', email: 'pricing-other-provider@test.example', password: 'TestPass123!', phone: '9876509214', role: 'provider', hourlyRate: 650, emailVerified: true, isActive: true });
  const token = (user) => jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const tokens = { customer: token(customer), customerOther: token(customerOther), provider: token(provider), providerOther: token(providerOther) };
  const request = async (path, { method = 'GET', token: authToken, body } = {}) => {
    const response = await fetch(`http://127.0.0.1:${appServer.address().port}${path}`, {
      method,
      headers: { ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    return { status: response.status, body: await response.json() };
  };
  const createCompleted = (bookingCustomer = customer, bookingProvider = provider) => Booking.create({
    customer: bookingCustomer._id,
    provider: bookingProvider._id,
    serviceCategory: 'plumber',
    problemDescription: 'Repair the leaking bathroom water pipe.',
    status: 'completed',
    hourlyRate: 700,
    serviceName: 'Bathroom pipe repair',
    completedAt: new Date()
  });
  const validProposal = { laborPaise: 5000, materialPaise: 1000, additionalPaise: 500, discountPaise: 250, additionalDescription: 'Pipe fittings and travel', totalPaise: 1 };

  const booking = await createCompleted();
  const noDescription = await request(`/api/bookings/${booking._id}/price-proposals`, { method: 'POST', token: tokens.provider, body: { ...validProposal, additionalDescription: '' } });
  check('Additional charges require a description', noDescription.status === 400);
  const negativeAmount = await request(`/api/bookings/${booking._id}/price-proposals`, { method: 'POST', token: tokens.provider, body: { ...validProposal, laborPaise: -1 } });
  check('Negative component amounts are rejected', negativeAmount.status === 400);
  const excessive = await request(`/api/bookings/${booking._id}/price-proposals`, { method: 'POST', token: tokens.provider, body: { ...validProposal, laborPaise: 100000001 } });
  check('Excessive charges are rejected', excessive.status === 400);
  const wrongProvider = await request(`/api/bookings/${booking._id}/price-proposals`, { method: 'POST', token: tokens.providerOther, body: validProposal });
  check('Unassigned provider cannot submit a price', wrongProvider.status === 403);
  const wrongCustomer = await request(`/api/bookings/${booking._id}/price-proposals/1/accept`, { method: 'PATCH', token: tokens.customerOther });
  check('Unrelated customer cannot accept a proposal', wrongCustomer.status === 403);

  const proposalResponse = await request(`/api/bookings/${booking._id}/price-proposals`, { method: 'POST', token: tokens.provider, body: validProposal });
  const savedProposal = await Booking.findById(booking._id).lean();
  check('Provider proposal is stored with backend-calculated integer-paise total', proposalResponse.status === 200 && proposalResponse.body.data.proposal.totalPaise === 6250 && savedProposal.priceProposals[0].totalPaise === 6250);
  check('Client-submitted total is ignored and cannot tamper with calculated total', savedProposal.priceProposals[0].totalPaise !== validProposal.totalPaise);
  check('Price proposal notification is persisted for customer', Boolean(await Notification.findOne({ bookingId: booking._id, recipientId: customer._id, type: 'price_proposed' })));

  const acceptPath = `/api/bookings/${booking._id}/price-proposals/1/accept`;
  const concurrentAccepts = await Promise.all([
    request(acceptPath, { method: 'PATCH', token: tokens.customer }),
    request(acceptPath, { method: 'PATCH', token: tokens.customer })
  ]);
  check('Concurrent duplicate acceptance has exactly one winner', concurrentAccepts.filter((item) => item.status === 200).length === 1 && concurrentAccepts.filter((item) => item.status === 409).length === 1);
  const acceptedBooking = await Booking.findById(booking._id).lean();
  check('Accepted amount, customer ID, timestamp and proposal version are locked', acceptedBooking.acceptedPrice.amountPaise === 6250 && acceptedBooking.acceptedPrice.customerId.equals(customer._id) && acceptedBooking.acceptedPrice.acceptedAt && acceptedBooking.acceptedPrice.proposalVersion === 1 && acceptedBooking.priceProposals[0].customerResponse === 'accepted');
  const duplicateAccept = await request(acceptPath, { method: 'PATCH', token: tokens.customer });
  check('Already accepted proposal cannot be accepted or changed again', duplicateAccept.status === 409);
  const editAfterAccept = await request(`/api/bookings/${booking._id}/price-proposals`, { method: 'POST', token: tokens.provider, body: validProposal });
  check('Provider cannot edit a customer-approved amount', editAfterAccept.status === 409);
  const createdPayment = await request(`/api/payments/bookings/${booking._id}/select`, { method: 'POST', token: tokens.customer, body: { paymentMethod: 'cash', amount: 1 } });
  check('Payment amount comes from the accepted final price, never hourly rate or client amount', createdPayment.status === 200 && createdPayment.body.data.payment.amount === 6250 && createdPayment.body.data.payment.amountBasis === 'accepted_final_price');
  const acceptedNotifications = await Notification.find({ bookingId: booking._id, type: 'price_final_accepted' }).lean();
  check('Final acceptance notification is persisted once for both participants', acceptedNotifications.length === 2 && acceptedNotifications.some((item) => item.recipientId.equals(customer._id)) && acceptedNotifications.some((item) => item.recipientId.equals(provider._id)));

  const revisionBooking = await createCompleted();
  const initial = await request(`/api/bookings/${revisionBooking._id}/price-proposals`, { method: 'POST', token: tokens.provider, body: { laborPaise: 8000, materialPaise: 0, additionalPaise: 0, discountPaise: 0 } });
  const revision = await request(`/api/bookings/${revisionBooking._id}/price-proposals/1/revision`, { method: 'PATCH', token: tokens.customer, body: { reason: 'Please explain the labor estimate.' } });
  check('Customer can request a revision with a recorded reason and notify provider', initial.status === 200 && revision.status === 200 && revision.body.data.proposal.revisionReason === 'Please explain the labor estimate.' && Boolean(await Notification.findOne({ bookingId: revisionBooking._id, recipientId: provider._id, type: 'price_revision_requested' })));
  const revised = await request(`/api/bookings/${revisionBooking._id}/price-proposals`, { method: 'POST', token: tokens.provider, body: { laborPaise: 6500, materialPaise: 1200, additionalPaise: 0, discountPaise: 200 } });
  const revisionHistory = await Booking.findById(revisionBooking._id).lean();
  check('Revised proposal appends a version and preserves the previous proposal and reason', revised.status === 200 && revisionHistory.priceProposals.length === 2 && revisionHistory.priceProposals[0].customerResponse === 'superseded' && revisionHistory.priceProposals[0].revisionReason === 'Please explain the labor estimate.' && revisionHistory.priceProposals[1].version === 2 && revisionHistory.priceProposals[1].totalPaise === 7500);
  const revisionAccepted = await request(`/api/bookings/${revisionBooking._id}/price-proposals/2/accept`, { method: 'PATCH', token: tokens.customer });
  check('Customer can accept revised proposal version and lock revised total', revisionAccepted.status === 200 && revisionAccepted.body.data.acceptedPrice.amountPaise === 7500 && revisionAccepted.body.data.acceptedPrice.proposalVersion === 2);

  const concurrentBooking = await createCompleted();
  const parallelProposals = await Promise.all([
    request(`/api/bookings/${concurrentBooking._id}/price-proposals`, { method: 'POST', token: tokens.provider, body: { laborPaise: 4000, materialPaise: 0, additionalPaise: 0, discountPaise: 0 } }),
    request(`/api/bookings/${concurrentBooking._id}/price-proposals`, { method: 'POST', token: tokens.provider, body: { laborPaise: 4500, materialPaise: 0, additionalPaise: 0, discountPaise: 0 } })
  ]);
  const concurrentDoc = await Booking.findById(concurrentBooking._id).lean();
  check('Atomic version guard prevents concurrent proposal overwrites', parallelProposals.filter((item) => item.status === 200).length === 1 && parallelProposals.filter((item) => item.status === 409).length === 1 && concurrentDoc.priceProposals.length === 1);

  const raceBooking = await createCompleted();
  await request(`/api/bookings/${raceBooking._id}/price-proposals`, { method: 'POST', token: tokens.provider, body: { laborPaise: 5000, materialPaise: 0, additionalPaise: 0, discountPaise: 0 } });
  const [racingEdit, racingAccept] = await Promise.all([
    request(`/api/bookings/${raceBooking._id}/price-proposals`, { method: 'POST', token: tokens.provider, body: { laborPaise: 6000, materialPaise: 0, additionalPaise: 0, discountPaise: 0 } }),
    request(`/api/bookings/${raceBooking._id}/price-proposals/1/accept`, { method: 'PATCH', token: tokens.customer })
  ]);
  const raceResult = await Booking.findById(raceBooking._id).lean();
  check('Concurrent provider revision and customer acceptance cannot overwrite or double-lock pricing', (racingEdit.status === 200 && racingAccept.status === 409 && raceResult.priceProposals.length === 2 && !raceResult.acceptedPrice) || (racingEdit.status === 409 && racingAccept.status === 200 && raceResult.priceProposals.length === 1 && raceResult.acceptedPrice.amountPaise === 5000));

  const noProposalPayment = await createCompleted();
  const paymentBeforeApproval = await request(`/api/payments/bookings/${noProposalPayment._id}/select`, { method: 'POST', token: tokens.customer, body: { paymentMethod: 'cash' } });
  check('Payment cannot be created before customer approval', paymentBeforeApproval.status === 409 && !(await Payment.exists({ bookingId: noProposalPayment._id })));
  const proposalHistoryDto = await request(`/api/bookings/${booking._id}`, { token: tokens.customer });
  check('Authorized booking response exposes proposal history and accepted amount', proposalHistoryDto.status === 200 && proposalHistoryDto.body.booking.priceProposals[0].totalPaise === 6250 && proposalHistoryDto.body.booking.acceptedPrice.amountPaise === 6250);
  const unrelatedRead = await request(`/api/bookings/${booking._id}`, { token: tokens.customerOther });
  check('Unrelated user cannot read price proposal history', unrelatedRead.status === 403);

  console.log(`Pricing integration checks: ${passed} passed.`);
};

run().catch((error) => { console.error('Pricing tests failed:', error.message); process.exitCode = 1; }).finally(async () => {
  if (appServer?.listening) await new Promise((resolve) => appServer.close(resolve));
  await mongoose.disconnect().catch(() => {});
  if (mongod) await mongod.stop();
});
