process.env.NODE_ENV = 'development';
process.env.PLATFORM_COMMISSION_RATE_BPS = '1000';
process.env.SMS_PROVIDER = 'mock';
process.env.PHONE_VERIFICATION_MODE = 'email_only';
process.env.DEV_OTP_ACCESS_KEY = 'auth-test-only-access-key-at-least-32-chars';
process.env.PORT = '0';
process.env.MONGO_SERVER_SELECTION_TIMEOUT_MS = '5000';

const http = require('http');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

let mongod;
let testServer;

// Helper to make JSON HTTP requests
const request = (options, postData = null) => {
  return new Promise((resolve, reject) => {
    const req = http.request({ ...options, port: testServer?.address()?.port ?? options.port }, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          resolve({ status: res.statusCode, headers: res.headers, body: parsed });
        } catch (e) {
          resolve({ status: res.statusCode, headers: res.headers, raw: data });
        }
      });
    });

    req.on('error', (err) => reject(err));

    if (postData) {
      req.write(JSON.stringify(postData));
    }
    req.end();
  });
};

const runTests = async () => {
  console.log('--- Starting FixNear Phase 1 API Verification Tests ---');

  mongod = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongod.getUri('fixnear_auth_test');
  const { server, startServer } = require('../server');
  testServer = server;
  await startServer();

  let customerToken = '';
  let providerToken = '';
  let passed = 0;
  let total = 0;

  const assert = (desc, condition) => {
    total++;
    if (condition) {
      console.log(`[PASS] ${desc}`);
      passed++;
    } else {
      console.error(`[FAIL] ${desc}`);
    }
  };

  try {
    // 1. Health Check
    const health = await request({
      hostname: 'localhost',
      port: 5000,
      path: '/api/health',
      method: 'GET'
    });
    assert('Health check returns 200', health.status === 200 && health.body.status === 'healthy');

    // 2. Registration now starts verification instead of returning a token.
    const invalidReg = await request(
      {
        hostname: 'localhost',
        port: 5000,
        path: '/api/auth/register',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      },
      {
        name: 'Jane Customer',
        email: `customer_${Date.now()}@example.com`,
        password: 'password123',
        role: 'customer'
      }
    );
    assert('Incomplete registration returns 400', invalidReg.status === 400 && invalidReg.body.success === false);

    // 3. Phone login is rejected
    const phoneLogin = await request(
      {
        hostname: 'localhost',
        port: 5000,
        path: '/api/auth/login',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      },
      { phone: '9876543210', password: 'password123' }
    );
    assert('Phone-number login is rejected', phoneLogin.status === 400 && phoneLogin.body.success === false);

    // 4. Duplicate Registration of the seeded customer
    const dupReg = await request(
      {
        hostname: 'localhost',
        port: 5000,
        path: '/api/auth/register',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      },
      {
        name: 'Duplicate',
        email: 'customer@fixnear.com',
        phone: '9876543210',
        password: 'Password1!',
        confirmPassword: 'Password1!',
        role: 'customer',
        address: 'Connaught Place, New Delhi'
      }
    );
    assert('Duplicate email registration returns 409', dupReg.status === 409);

    // 5. Valid Login of the seeded customer
    const validLogin = await request(
      {
        hostname: 'localhost',
        port: 5000,
        path: '/api/auth/login',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      },
      {
        email: 'customer@fixnear.com',
        password: 'password123'
      }
    );
    customerToken = validLogin.body.token || validLogin.body.data?.token;
    assert('Login with correct credentials returns 200', validLogin.status === 200 && Boolean(customerToken));
    assert('Customer role is "customer"', (validLogin.body.user || validLogin.body.data?.user)?.role === 'customer');

    const providerLogin = await request(
      {
        hostname: 'localhost',
        port: 5000,
        path: '/api/auth/login',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      },
      {
        email: 'provider@fixnear.com',
        password: 'password123'
      }
    );
    providerToken = providerLogin.body.token || providerLogin.body.data?.token;
    const providerUser = providerLogin.body.user || providerLogin.body.data?.user;
    assert('Provider login returns the electrician profile',
      providerLogin.status === 200 &&
      providerUser?.role === 'provider' &&
      providerUser?.serviceCategory === 'electrician'
    );

    // 6. Invalid Login
    const invalidLogin = await request(
      {
        hostname: 'localhost',
        port: 5000,
        path: '/api/auth/login',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      },
      {
        email: 'customer@fixnear.com',
        password: 'wrongpassword'
      }
    );
    assert('Login with wrong password returns 401', invalidLogin.status === 401);

    // 7. Protected route /api/auth/me with Customer token
    const meCustomer = await request({
      hostname: 'localhost',
      port: 5000,
      path: '/api/auth/me',
      method: 'GET',
      headers: { Authorization: `Bearer ${customerToken}` }
    });
    const meUser = meCustomer.body.user || meCustomer.body.data?.user;
    assert('Protected /api/auth/me with valid token returns 200', meCustomer.status === 200 && meUser?.email === 'customer@fixnear.com');

    // 8. Protected route /api/auth/me without token
    const meNoToken = await request({
      hostname: 'localhost',
      port: 5000,
      path: '/api/auth/me',
      method: 'GET'
    });
    assert('Protected /api/auth/me without token returns 401', meNoToken.status === 401);

    // 9. Role-based Route: Customer attempting provider-only availability update
    const custToggle = await request(
      {
        hostname: 'localhost',
        port: 5000,
        path: '/api/auth/availability',
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerToken}`
        }
      },
      { isAvailable: false }
    );
    assert('Customer blocked from Provider-only route (returns 403)', custToggle.status === 403);

    // 10. Role-based Route: Provider toggling availability
    const provToggle = await request(
      {
        hostname: 'localhost',
        port: 5000,
        path: '/api/auth/availability',
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${providerToken}`
        }
      },
      { isAvailable: false }
    );
    assert('Provider successfully updates availability (returns 200)', provToggle.status === 200 && provToggle.body.isAvailable === false);

  } catch (err) {
    console.error('Test execution error:', err);
  }

  console.log(`\n--- Test Summary: ${passed}/${total} assertions passed ---`);
  if (testServer?.listening) await new Promise((resolve) => testServer.close(resolve));
  await mongoose.disconnect().catch(() => {});
  if (mongod) await mongod.stop().catch(() => {});
  process.exit(passed === total ? 0 : 1);
};

runTests();
