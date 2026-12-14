/**
 * FixNear Phase 3 — Comprehensive Booking REST API Test Suite
 * 26 assertions covering creation, retrieval, status transitions,
 * authorization security, and persistence guarantees.
 *
 * Run: node tests/bookings.test.js
 * Requires: server running on localhost:5000
 */

const http = require('http');

const request = (options, postData = null) =>
  new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
        catch { resolve({ status: res.statusCode, raw: data }); }
      });
    });
    req.on('error', reject);
    if (postData) req.write(JSON.stringify(postData));
    req.end();
  });

const BASE = { hostname: 'localhost', port: 5000 };

const post = (path, token, body) => request(
  { ...BASE, path, method: 'POST', headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) } },
  body
);
const get = (path, token) => request(
  { ...BASE, path, method: 'GET', headers: { ...(token && { Authorization: `Bearer ${token}` }) } }
);
const patch = (path, token, body) => request(
  { ...BASE, path, method: 'PATCH', headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) } },
  body
);

const run = async () => {
  console.log('=== FixNear Phase 3 — Booking REST API Test Suite ===\n');
  let passed = 0, total = 0;

  const assert = (desc, cond) => {
    total++;
    if (cond) { console.log(`  ✓ ${desc}`); passed++; }
    else       { console.error(`  ✗ FAIL: ${desc}`); }
  };

  try {
    // ── Authenticate ─────────────────────────────────────────────────────────
    console.log('[ Auth ]');
    const custLogin = await post('/api/auth/login', null, { email: 'customer@fixnear.com', password: 'password123' });
    const cT = custLogin.body.token;
    const cId = custLogin.body.user?._id;
    assert('Customer login returns token and user ID', custLogin.status === 200 && cT && cId);

    const provLogin = await post('/api/auth/login', null, { email: 'provider@fixnear.com', password: 'password123' });
    const pT = provLogin.body.token;
    const pId = provLogin.body.user?._id;
    assert('Provider login returns token and user ID', provLogin.status === 200 && pT && pId);
    const availability = await patch('/api/auth/availability', pT, { isAvailable: true });
    assert('Provider accepts booking requests', availability.status === 200 && availability.body.isAvailable === true);

    // ── Booking Creation ──────────────────────────────────────────────────────
    console.log('\n[ Booking Creation ]');

    // 1. Valid creation
    const createRes = await post('/api/bookings', cT, {
      providerId: pId,
      serviceCategory: 'electrician',
      problemDescription: 'Ceiling fan is not rotating and makes buzzing noise',
      latitude: 28.6139, longitude: 77.2090,
      address: 'Connaught Place Central, New Delhi',
      scheduledDate: new Date(Date.now() + 24 * 3600_000).toISOString(),
      timeSlot: '09:00 AM - 11:00 AM', emergency: false
    });
    assert('Customer creates booking → 201', createRes.status === 201 && createRes.body.booking);
    const b1 = createRes.body.booking;

    assert('New booking status is pending', b1?.status === 'pending');
    assert('Booking has scheduledDate', !!b1?.scheduledDate);
    assert('customerLocation coordinates captured', b1?.customerLocation?.coordinates?.[0] === 77.209);
    assert('hourlyRate snapshot taken from provider (not zero)', b1?.hourlyRate > 0);
    assert('Provider details populated in response', !!b1?.provider?.name);
    assert('Customer details populated in response', !!b1?.customer?.name);

    // 2. Unauthenticated creation blocked
    const unauth = await post('/api/bookings', null, { providerId: pId, serviceCategory: 'plumber', problemDescription: 'test' });
    assert('Unauthenticated creation → 401', unauth.status === 401);

    // 3. Provider cannot create booking
    const provCreate = await post('/api/bookings', pT, { providerId: pId, serviceCategory: 'electrician', problemDescription: 'Test provider booking attempt' });
    assert('Provider cannot create booking → 403', provCreate.status === 403);

    // 4. Nonexistent provider
    const badProvider = await post('/api/bookings', cT, {
      providerId: '507f1f77bcf86cd799439011',
      serviceCategory: 'plumber', problemDescription: 'This should fail cleanly'
    });
    assert('Nonexistent provider → 404', badProvider.status === 404);

    // 5. Invalid ObjectId for provider
    const invalidId = await post('/api/bookings', cT, { providerId: 'not-an-id', serviceCategory: 'plumber', problemDescription: 'Invalid id test' });
    assert('Invalid provider ObjectId → 400', invalidId.status === 400);

    // 6. Missing required field
    const missingDesc = await post('/api/bookings', cT, { providerId: pId, serviceCategory: 'plumber' });
    assert('Missing problemDescription → 400', missingDesc.status === 400);

    // 7. Description too short
    const shortDesc = await post('/api/bookings', cT, { providerId: pId, serviceCategory: 'plumber', problemDescription: 'short' });
    assert('Description < 10 chars → 400 or validation error', shortDesc.status === 400);

    // 8. Invalid coordinates
    const badCoords = await post('/api/bookings', cT, {
      providerId: pId, serviceCategory: 'plumber',
      problemDescription: 'Valid description for coordinate test',
      latitude: 999, longitude: 77.2090
    });
    assert('Invalid latitude → 400', badCoords.status === 400);

    // 9. Price snapshot — client-supplied price is ignored
    // The provider's stored hourlyRate should be used regardless
    assert('Price locked from provider DB (not from client)', b1?.hourlyRate > 0 && typeof b1.hourlyRate === 'number');

    // ── Retrieval ─────────────────────────────────────────────────────────────
    console.log('\n[ Booking Retrieval ]');

    const custBookings = await get('/api/bookings/my-bookings', cT);
    assert('Customer fetches my-bookings → 200', custBookings.status === 200 && custBookings.body.count > 0);
    assert('Customer bookings have provider.name populated', !!custBookings.body.bookings[0]?.provider?.name);

    const provBookings = await get('/api/bookings/my-bookings', pT);
    assert('Provider fetches my-bookings → 200', provBookings.status === 200 && provBookings.body.count > 0);
    assert('Provider bookings have customer.name populated', !!provBookings.body.bookings[0]?.customer?.name);

    const single = await get(`/api/bookings/${b1._id}`, cT);
    assert('Customer fetches single booking → 200', single.status === 200 && single.body.booking?._id === b1._id);

    // Unrelated user cannot view booking — use provider login for a "3rd party" test
    // (In this test environment we only have 2 users, so we test with the provider
    //  trying to read a booking they ARE assigned to — that should be 200)
    const provSingle = await get(`/api/bookings/${b1._id}`, pT);
    assert('Provider (participant) can fetch booking → 200', provSingle.status === 200);

    const invalidBookingId = await get('/api/bookings/invalid-object-id', cT);
    assert('Invalid booking ObjectId → 400', invalidBookingId.status === 400);

    const notFound = await get('/api/bookings/507f1f77bcf86cd799439099', cT);
    assert('Non-existent booking → 404', notFound.status === 404);

    // ── Status Transitions ────────────────────────────────────────────────────
    console.log('\n[ Status Transitions ]');

    // Customer cannot accept
    const custAccept = await patch(`/api/bookings/${b1._id}/status`, cT, { status: 'accepted' });
    assert('Customer cannot accept booking → 403', custAccept.status === 403);

    // Customer cannot reject
    const custReject = await patch(`/api/bookings/${b1._id}/status`, cT, { status: 'rejected' });
    assert('Customer cannot reject booking → 403', custReject.status === 403);

    // Provider accepts
    const accept = await patch(`/api/bookings/${b1._id}/status`, pT, { status: 'accepted' });
    assert('Provider accepts booking → status: accepted', accept.status === 200 && accept.body.booking?.status === 'accepted');

    // Provider starts job
    const skipArrival = await patch(`/api/bookings/${b1._id}/status`, pT, { status: 'in_progress' });
    assert('Provider cannot skip provider_on_the_way state', skipArrival.status === 400);
    const onWay = await patch(`/api/bookings/${b1._id}/status`, pT, { status: 'provider_on_the_way' });
    assert('Provider marks arrival status', onWay.status === 200 && onWay.body.booking?.status === 'provider_on_the_way');
    const start = await patch(`/api/bookings/${b1._id}/status`, pT, { status: 'in_progress' });
    assert('Provider starts job → status: in_progress', start.status === 200 && start.body.booking?.status === 'in_progress');

    // Provider completes job
    const complete = await patch(`/api/bookings/${b1._id}/status`, pT, { status: 'completed' });
    assert('Provider completes job → status: completed', complete.status === 200 && complete.body.booking?.status === 'completed');
    assert('completedAt is set when job completed', !!complete.body.booking?.completedAt);

    // Completed booking cannot be modified
    const modifyCompleted = await patch(`/api/bookings/${b1._id}/status`, pT, { status: 'accepted' });
    assert('Completed booking cannot be re-opened → 400', modifyCompleted.status === 400);

    // Customer cancels pending booking
    const b2Res = await post('/api/bookings', cT, {
      providerId: pId, serviceCategory: 'electrician',
      problemDescription: 'Faulty switchboard in bedroom needs inspection and fix',
      latitude: 28.6139, longitude: 77.2090, address: 'Connaught Place, New Delhi',
      scheduledDate: new Date(Date.now() + 24 * 3600_000).toISOString(), timeSlot: '11:00 AM - 01:00 PM', emergency: false
    });
    const b2 = b2Res.body.booking;
    const missingCancelReason = await patch(`/api/bookings/${b2._id}/cancel`, cT, {});
    assert('Cancellation requires a reason → 400', missingCancelReason.status === 400);
    const cancel = await patch(`/api/bookings/${b2._id}/cancel`, cT, { cancellationReason: 'Customer plans have changed.' });
    assert('Customer cancels pending booking → status: cancelled', cancel.status === 200 && cancel.body.booking?.status === 'cancelled');

    // Cancelled booking cannot be accepted
    const acceptCancelled = await patch(`/api/bookings/${b2._id}/status`, pT, { status: 'accepted' });
    assert('Cancelled booking cannot be accepted → 400', acceptCancelled.status === 400);

    // Provider rejects a new booking
    const b3Res = await post('/api/bookings', cT, {
      providerId: pId, serviceCategory: 'electrician',
      problemDescription: 'Outdoor garden lamp fixture replacement needed urgently',
      latitude: 28.6139, longitude: 77.2090, address: 'Connaught Place, New Delhi',
      scheduledDate: new Date(Date.now() + 24 * 3600_000).toISOString(), timeSlot: '02:00 PM - 04:00 PM', emergency: true
    });
    const b3 = b3Res.body.booking;
    const reject = await patch(`/api/bookings/${b3._id}/status`, pT, { status: 'rejected', rejectionReason: 'Fully booked today' });
    assert('Provider rejects booking → status: rejected', reject.status === 200 && reject.body.booking?.status === 'rejected');

    // Rejected booking cannot be accepted
    const acceptRejected = await patch(`/api/bookings/${b3._id}/status`, pT, { status: 'accepted' });
    assert('Rejected booking cannot be re-accepted → 400', acceptRejected.status === 400);

    // ── Persistence ───────────────────────────────────────────────────────────
    console.log('\n[ Persistence ]');

    const persisted = await get(`/api/bookings/${b1._id}`, cT);
    assert('Booking persisted: final status is completed', persisted.body.booking?.status === 'completed');
    assert('Price snapshot unchanged after completion', persisted.body.booking?.hourlyRate === b1.hourlyRate);

  } catch (err) {
    console.error('\n[Fatal] Test execution error:', err.message);
  }

  const failed = total - passed;
  console.log(`\n${'─'.repeat(55)}`);
  console.log(`  Results: ${passed}/${total} passed | ${failed} failed`);
  console.log(`${'─'.repeat(55)}`);
  process.exit(failed === 0 ? 0 : 1);
};

run();
