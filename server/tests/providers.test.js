/**
 * Provider API contract checks. Run with the backend available at localhost:5000.
 */
const http = require('node:http');
const request = (path) => new Promise((resolve, reject) => {
  http.get(`http://localhost:5000${path}`, (res) => {
    let data = '';
    res.on('data', chunk => { data += chunk; });
    res.on('end', () => { try { resolve({ status: res.statusCode, body: JSON.parse(data) }); } catch { resolve({ status: res.statusCode, body: null }); } });
  }).on('error', reject);
});

const run = async () => {
  const results = [];
  const check = (name, condition) => { results.push(Boolean(condition)); console.log(`${condition ? '[PASS]' : '[FAIL]'} ${name}`); };
  const missing = await request('/api/providers/nearby');
  check('Search requires latitude and longitude', missing.status === 400);
  const invalid = await request('/api/providers/nearby?lng=181&lat=28');
  check('Search validates coordinate ranges', invalid.status === 400);
  const search = await request('/api/providers/nearby?lng=77.209&lat=28.614&page=1&limit=5');
  check('Nearby search returns a paginated API response', search.status === 200 && search.body.success && search.body.pagination?.page === 1 && search.body.pagination?.limit === 5);
  check('Search results do not expose contact details or unrecorded ratings', search.status === 200 && search.body.providers.every(provider => !provider.password && !provider.email && !provider.phone && provider.rating === undefined && provider.ratingCount === undefined));
  const category = await request('/api/providers/nearby?lng=77.209&lat=28.614&category=pest_control');
  check('Category search matches and labels the active service category', category.status === 200 && category.body.providers.every(provider => provider.category === 'pest_control'));
  const available = await request('/api/providers/nearby?lng=77.209&lat=28.614&isAvailable=true');
  check('Availability filter returns only providers accepting requests', available.status === 200 && available.body.providers.every(provider => provider.isAvailable === true));
  const rating = await request('/api/providers/nearby?lng=77.209&lat=28.614&minRating=4.5');
  check('Rating filter is rejected until reviews are recorded', rating.status === 400);
  console.log(`Provider API summary: ${results.filter(Boolean).length}/${results.length} passed.`);
  process.exit(results.every(Boolean) ? 0 : 1);
};
run().catch(error => { console.error('[FAIL]', error.message); process.exit(1); });
