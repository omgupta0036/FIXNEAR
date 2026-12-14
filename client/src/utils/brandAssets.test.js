import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (path) => {
  const clientPath = resolve(root, path);
  return readFileSync(existsSync(clientPath) ? clientPath : resolve(root, 'src', path), 'utf8');
};

test('FixNear wordmarks preserve the requested name, tagline, and brand colors', () => {
  const complete = read('public/fixnear-logo.svg');
  const horizontal = read('public/fixnear-logo-horizontal.svg');
  const white = read('public/fixnear-logo-white.svg');
  for (const svg of [complete, horizontal, white]) {
    assert.match(svg, /fill="#269B16"/);
    assert.match(svg, /fill="#0754A5"/);
    assert.match(svg, />NEAR<\/text>/);
  }
  assert.match(complete, /The Right Help\. Right Nearby\. Right Now\./);
  assert.match(white, /<rect[^>]+fill="#fff"/);
  assert.doesNotMatch(complete, /<rect[^>]+fill="#fff"/);
});

test('custom F icon and simplified favicon are provided as SVG vectors', () => {
  assert.match(read('public/fixnear-icon.svg'), /<path[^>]+fill="#269B16"/);
  assert.match(read('public/favicon.svg'), /<rect[^>]+fill="#269B16"/);
  assert.match(read('public/favicon.svg'), /<path[^>]+fill="#fff"/);
});

test('browser metadata uses the FixNear title, favicon, and green theme color', () => {
  const html = read('index.html');
  assert.match(html, /<title>FixNear \| The Right Help\. Right Nearby\. Right Now\.<\/title>/);
  assert.match(html, /href="\/favicon\.svg"/);
  assert.match(html, /name="theme-color" content="#269B16"/);
  assert.doesNotMatch(html, /vite\.svg|<title>client<\/title>/i);
});

test('header shows the tagged wordmark on desktop, compact F on mobile, and homepage navigation', () => {
  const navbar = read('components/Navbar.jsx');
  assert.match(navbar, /fixnear-logo\.svg[^\n]*hidden[^\n]*sm:block/);
  assert.match(navbar, /fixnear-icon\.svg[^\n]*sm:hidden/);
  for (const item of ['Home', 'Services', 'Projects', 'Become a Partner', 'More']) assert.ok(navbar.includes(item));
});

test('login, registration, and landing footer use the new identity', () => {
  assert.match(read('pages/Login.jsx'), /fixnear-logo-horizontal\.svg/);
  assert.match(read('pages/Login.jsx'), /bg-\[#F5F7F5\]/);
  assert.match(read('pages/Login.jsx'), /fixnear-logo-horizontal\.svg/);
  assert.match(read('pages/Register.jsx'), /fixnear-logo-horizontal\.svg/);
  assert.match(read('pages/Register.jsx'), /bg-\[#F5F7F5\]/);
  assert.match(read('pages/Register.jsx'), /fixnear-logo-horizontal\.svg/);
  assert.match(read('pages/LandingPage.jsx'), /fixnear-logo\.svg/);
  assert.match(read('pages/LandingPage.jsx'), /The Right Help\. Right Nearby\. Right Now\./);
});

test('shared theme defines the FixNear marketplace palette and reusable controls', () => {
  const css = read('index.css');
  for (const color of ['#269b16', '#0754a5', '#f4a340', '#f5f7f5', '#ffffff', '#252b33', '#667085', '#e6e8ec']) {
    assert.ok(css.toLowerCase().includes(color), `missing palette token ${color}`);
  }
  assert.match(css, /\.fn-primary-button/);
  assert.match(css, /\.fn-secondary-button/);
  assert.doesNotMatch(css, /linear-gradient\(135deg,\s*#1f7c12\s+0%,\s*#0754a5/);
});

test('landing showcase uses active service listings and has no fabricated testimonials', () => {
  const landing = read('pages/LandingPage.jsx');
  const showcase = read('components/LandingShowcase.jsx');
  assert.match(landing, /api\.get\('\/services', \{ params: \{ page: 1, limit: 12 \} \}\)/);
  assert.match(landing, /<LandingShowcase/);
  assert.match(showcase, /service\.startingPrice/);
  assert.match(showcase, /onBookService\(provider\)/);
  assert.match(showcase, /serviceAreas/);
  assert.doesNotMatch(showcase, /testimonial|ratingCount|rating\?/i);
});

test('unused starter stylesheet is removed', () => {
  assert.equal(existsSync(resolve(root, 'src/App.css')), false);
});
