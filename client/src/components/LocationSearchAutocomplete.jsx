import { useState } from 'react';
import { MapPin, Search } from 'lucide-react';
import { searchLocationPlaces } from '../utils/currentLocation';

export default function LocationSearchAutocomplete({ onSelect }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const search = async (event) => {
    event.preventDefault();
    const value = query.trim();
    if (value.length < 3) { setError('Enter at least 3 characters to search.'); return; }
    setLoading(true);
    setError('');
    const found = await searchLocationPlaces(value);
    if (found === null) {
      setResults([]);
      setError('Place search is temporarily unavailable. Try again shortly.');
    } else {
      setResults(found);
      if (!found.length) setError('No matching places found. Try a nearby town or district.');
    }
    setLoading(false);
  };

  const choose = (place) => {
    onSelect(place);
    setQuery(place.label);
    setResults([]);
    setError('');
  };

  return <div className="relative mt-3">
    <form onSubmit={search} className="flex gap-2">
      <label className="relative min-w-0 flex-1"><Search aria-hidden="true" size={16} className="pointer-events-none absolute left-3 top-3.5 text-slate-400"/><input value={query} onChange={(event) => { setQuery(event.target.value); setResults([]); setError(''); }} placeholder="Search a city, town or address" aria-label="Search a service location" autoComplete="street-address" className="h-11 w-full rounded-xl border border-[#E6E8EC] bg-white pl-10 pr-3 text-sm outline-none focus:border-brand-green"/></label>
      <button type="submit" disabled={loading || query.trim().length < 3} className="fn-secondary-button inline-flex shrink-0 items-center justify-center rounded-xl px-4 text-sm font-semibold disabled:opacity-50">{loading ? 'Searching…' : 'Search'}</button>
    </form>
    {error && <p role="status" className="mt-1 text-xs text-amber-700">{error}</p>}
    {results.length > 0 && <ul className="absolute z-30 mt-1 max-h-64 w-full overflow-auto rounded-xl border border-[#E6E8EC] bg-white p-1 shadow-lg" aria-label="Place search results">
      {results.map((place, index) => <li key={`${place.coordinates.join(',')}-${index}`}><button type="button" onClick={() => choose(place)} className="flex w-full items-start gap-2 rounded-lg px-3 py-2.5 text-left text-sm hover:bg-[#F5F7F5]"><MapPin size={16} className="mt-0.5 shrink-0 text-brand-blue"/><span>{place.label}</span></button></li>)}
    </ul>}
    <p className="mt-1 text-[11px] text-slate-500">Search for a place, then choose a result to use its map coordinates. Map data © <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>.</p>
  </div>;
}
