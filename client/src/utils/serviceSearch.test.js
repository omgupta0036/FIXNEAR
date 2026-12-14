import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getServiceSuggestions, normalizeServiceSearchText } from './serviceSearch.js';

const expected = [
  ['elec', 'electrician'], ['plumb', 'plumber'], ['ac', 'ac_repair'], ['nal', 'plumber'],
  ['bijli wala', 'electrician'], ['bijli', 'electrician'], ['electrician', 'electrician'], ['light kharab', 'electrician'],
  ['nal thik karna', 'plumber'], ['nal leak', 'plumber'], ['plumber', 'plumber'], ['pani leak', 'plumber'],
  ['AC thik karna', 'ac_repair'], ['safai karwani hai', 'cleaning'], ['badhai', 'carpenter'], ['rangai', 'painter'],
  ['cockroach', 'pest_control'], ['fridge kharab', 'appliance_repair']
];

test('English, Hindi and Hinglish search phrases resolve only to supported FixNear categories', () => {
  for (const [query, expectedCategory] of expected) {
    assert.equal(getServiceSuggestions(query)[0]?.categoryId, expectedCategory, query);
  }
  assert.equal(getServiceSuggestions('नल ठीक करना')[0]?.categoryId, 'plumber');
  assert.equal(getServiceSuggestions('बिजली वाला')[0]?.categoryId, 'electrician');
});

test('search normalizes case, whitespace, punctuation and partial words; one character stays quiet', () => {
  assert.equal(normalizeServiceSearchText('  AC   THIK-karna! '), 'ac thik karna');
  assert.deepEqual(getServiceSuggestions('e'), []);
  assert.equal(getServiceSuggestions('el')[0]?.categoryId, 'electrician');
  assert.equal(getServiceSuggestions('pla')[0]?.categoryId, 'plumber');
  assert.equal(getServiceSuggestions('saf')[0]?.categoryId, 'cleaning');
});

test('matching returns one ranked suggestion per category and a clear no-match result is possible', () => {
  const electrical = getServiceSuggestions('electrician');
  assert.equal(electrical[0].categoryId, 'electrician');
  assert.equal(new Set(electrical.map((suggestion) => suggestion.categoryId)).size, electrical.length);
  assert.deepEqual(getServiceSuggestions('zzqxyz'), []);
});

test('autocomplete supports accessible keyboard selection, outside close and responsive portal placement', () => {
  const src = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const component = readFileSync(resolve(src, 'components/ServiceSearchAutocomplete.jsx'), 'utf8');
  const css = readFileSync(resolve(src, 'index.css'), 'utf8');
  const landing = readFileSync(resolve(src, 'components/LandingShowcase.jsx'), 'utf8');
  const dashboard = readFileSync(resolve(src, 'pages/ServicesDashboard.jsx'), 'utf8');
  assert.match(component, /event\.key === 'ArrowDown'/);
  assert.match(component, /event\.key === 'ArrowUp'/);
  assert.match(component, /event\.key === 'Enter'/);
  assert.match(component, /event\.key === 'Escape'/);
  assert.match(component, /aria-autocomplete="list"/);
  assert.match(component, /aria-activedescendant/);
  assert.match(component, /createPortal/);
  assert.match(component, /closeOutside/);
  assert.match(css, /service-search-autocomplete__dropdown\s*\{[^}]*position:\s*fixed/);
  assert.match(css, /service-search-autocomplete__dropdown[^}]*max-height/);
  assert.match(landing, /onSelectSearchCategory/);
  assert.match(dashboard, /onSelect=\{chooseCategory\}/);
  assert.match(dashboard, /setSearchParams\(next/);
  assert.match(component, /const showDropdown = !disabled && open && queryReady/);
  assert.match(dashboard, /onSelect=\{chooseCategory\}/);
  assert.match(dashboard, /category: nextCategory/);
});
