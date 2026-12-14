import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import { ArrowLeft, LocateFixed, MapPin, SlidersHorizontal, Star } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { SERVICE_CATEGORIES } from '../components/CategoryGrid';
import BookingModal from '../components/BookingModal';
import NearbyProviderCard from '../components/NearbyProviderCard';
import ServiceSearchAutocomplete from '../components/ServiceSearchAutocomplete';
import { formatINR } from '../utils/formatters';
import SaveProfessionalButton from '../components/SaveProfessionalButton';
import { buildNearbyProviderParams, formatProviderDistance, isValidGeoJsonCoordinates, SERVICE_DISCOVERY_RADII_KM } from '../utils/serviceDiscovery';
import { CURRENT_LOCATION_ADDRESS_FALLBACK, requestDeviceCoordinates, reverseGeocodeCoordinates } from '../utils/currentLocation';
import LocationSearchAutocomplete from '../components/LocationSearchAutocomplete';

const categoryLabels = {
  electrician: 'Electrician', plumber: 'Plumbing', ac_repair: 'AC Repair', cleaning: 'Cleaning & Maid',
  carpenter: 'Carpentry', painter: 'Painting', pest_control: 'Pest Control', appliance_repair: 'Appliance Repair'
};

const categoryDescriptions = {
  electrician: 'Find nearby professionals for wiring, switches, lighting and electrical repairs.',
  plumber: 'Browse local help for leaks, fittings, water lines and plumbing repairs.',
  ac_repair: 'Explore current listings for air conditioning service and repairs.',
  cleaning: 'Find local home cleaning and housekeeping service listings.',
  carpenter: 'Browse nearby furniture, door, cabinet and carpentry services.',
  painter: 'Find painting professionals offering services in your area.',
  pest_control: 'Explore active pest prevention and treatment service listings.',
  appliance_repair: 'Browse local appliance repair listings from available providers.'
};

const formatCategory = (category) => categoryLabels[category] || category?.replaceAll('_', ' ') || 'Home service';

export default function ServicesDashboard() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { searchQuery, setSearchQuery } = useOutletContext();
  const [searchParams, setSearchParams] = useSearchParams();
  const category = SERVICE_CATEGORIES.some((item) => item.id === searchParams.get('category')) ? searchParams.get('category') : '';
  const providerId = searchParams.get('provider') || '';
  const radiusValue = Number(searchParams.get('radius'));
  const radiusKm = SERVICE_DISCOVERY_RADII_KM.includes(radiusValue) ? radiusValue : 10;
  const sortBy = ['price_low', 'price_high'].includes(searchParams.get('sort')) ? searchParams.get('sort') : 'distance';
  const maxPrice = searchParams.get('maxPrice') || '';
  const availableOnly = searchParams.get('availability') !== 'all';
  const searchText = searchParams.get('q') ?? searchQuery;
  const [coordinates, setCoordinates] = useState(() => isValidGeoJsonCoordinates(user?.location?.coordinates) ? [...user.location.coordinates] : null);
  const [locationMode, setLocationMode] = useState(() => isValidGeoJsonCoordinates(user?.location?.coordinates) ? 'saved' : 'unset');
  const [locationError, setLocationError] = useState('');
  const [currentLocationLabel, setCurrentLocationLabel] = useState('');
  const [manualLocationLabel, setManualLocationLabel] = useState('');
  const [locationLoading, setLocationLoading] = useState(false);
  const [providers, setProviders] = useState([]);
  const [providersLoading, setProvidersLoading] = useState(false);
  const [providersError, setProvidersError] = useState('');
  const [profile, setProfile] = useState(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [profileReloadKey, setProfileReloadKey] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const [bookingTarget, setBookingTarget] = useState(null);

  const savedCoordinates = user?.location?.coordinates;
  const savedLocationValid = isValidGeoJsonCoordinates(savedCoordinates);
  const locationLabel = locationMode === 'saved' && user?.location?.address
    ? user.location.address
    : locationMode === 'manual' ? manualLocationLabel
    : locationMode === 'current' ? (locationLoading ? 'Resolving current location…' : currentLocationLabel || CURRENT_LOCATION_ADDRESS_FALLBACK) : 'Service location not selected';

  const updateParams = (changes, { replace = false, remove = [] } = {}) => {
    const next = new URLSearchParams(searchParams);
    next.set('section', 'services');
    remove.forEach((key) => next.delete(key));
    Object.entries(changes).forEach(([key, value]) => {
      if (value === undefined || value === null || value === '') next.delete(key);
      else next.set(key, String(value));
    });
    setSearchParams(next, { replace });
  };

  useEffect(() => {
    const query = searchParams.get('q') || '';
    if (query !== searchQuery) setSearchQuery(query);
  }, [searchParams, searchQuery, setSearchQuery]);

  useEffect(() => {
    if (!category || providerId) {
      if (!providerId) {
        setProviders([]);
        setProvidersLoading(false);
      }
      return undefined;
    }
    if (!isValidGeoJsonCoordinates(coordinates)) {
      setProviders([]);
      setProvidersLoading(false);
      setProvidersError('Choose a valid service location to search nearby professionals.');
      return undefined;
    }

    const params = buildNearbyProviderParams({
      coordinates,
      category,
      radiusKm,
      sortBy,
      maxServicePrice: maxPrice,
      availableOnly
    });
    let active = true;
    setProvidersLoading(true);
    setProvidersError('');
    api.get('/providers/nearby', { params })
      .then(({ data }) => { if (active) setProviders(Array.isArray(data?.providers) ? data.providers : []); })
      .catch((requestError) => { if (active) setProvidersError(requestError.response?.data?.message || 'Could not load nearby professionals.'); })
      .finally(() => { if (active) setProvidersLoading(false); });
    return () => { active = false; };
  }, [category, providerId, coordinates, radiusKm, sortBy, maxPrice, availableOnly, reloadKey]);

  useEffect(() => {
    if (!providerId) {
      setProfile(null);
      setProfileError('');
      setProfileLoading(false);
      return undefined;
    }
    if (!category || !isValidGeoJsonCoordinates(coordinates)) {
      setProfileError('Return to nearby results and choose a valid service location to view this profile.');
      return undefined;
    }
    let active = true;
    const params = {
      lng: coordinates[0],
      lat: coordinates[1],
      category,
      maxDistance: radiusKm * 1000,
      ...(maxPrice !== '' ? { maxServicePrice: maxPrice } : {})
    };
    setProfileLoading(true);
    setProfileError('');
    api.get(`/providers/${encodeURIComponent(providerId)}`, { params })
      .then(({ data }) => { if (active) setProfile({ provider: data?.provider, services: data?.services || [], distanceKm: data?.distanceKm }); })
      .catch((requestError) => { if (active) setProfileError(requestError.response?.data?.message || 'Could not load this provider profile.'); })
      .finally(() => { if (active) setProfileLoading(false); });
    return () => { active = false; };
  }, [providerId, category, coordinates, radiusKm, maxPrice, profileReloadKey]);

  const visibleProviders = useMemo(() => {
    const query = searchText.trim().toLowerCase();
    if (!query) return providers;
    return providers.filter((provider) => [
      provider.name, provider.serviceCategory, provider.bio,
      ...(provider.services || []).flatMap((service) => [service.name, service.description, service.serviceArea])
    ].some((value) => String(value || '').toLowerCase().includes(query)));
  }, [providers, searchText]);

  const chooseCategory = (nextCategory) => {
    setSearchQuery('');
    updateParams({ category: nextCategory, provider: null, q: null }, { remove: ['provider'] });
  };
  const openProviderProfile = (provider) => updateParams({ provider: provider._id });
  const backToResults = () => updateParams({ provider: null }, { remove: ['provider'] });
  const backToCategories = () => updateParams({}, { remove: ['category', 'provider'] });
  const changeSearch = (value) => {
    setSearchQuery(value);
    updateParams({ q: value }, { replace: true });
  };
  const updateRadius = (value) => updateParams({ radius: value });
  const setCurrentLocation = async () => {
    setLocationError('');
    setLocationLoading(true);
    setCurrentLocationLabel('');
    try {
      const current = await requestDeviceCoordinates();
      setCoordinates(current);
      setLocationMode('current');
      setManualLocationLabel('');
      const address = await reverseGeocodeCoordinates(current);
      setCurrentLocationLabel(address || CURRENT_LOCATION_ADDRESS_FALLBACK);
    } catch (error) {
      setLocationError(error.message || 'Could not detect your current location.');
    } finally { setLocationLoading(false); }
  };
  const useSavedLocation = () => {
    if (!savedLocationValid) return;
    setCoordinates([...savedCoordinates]);
    setLocationMode('saved');
    setLocationError('');
  };
  const bookProviderService = (provider, service) => {
    if (provider?.isAvailable && service) setBookingTarget({ provider, service });
  };
  const bookingSucceeded = () => {
    setBookingTarget(null);
    navigate('/customer?section=bookings');
  };
  const retryNearby = () => {
    setProvidersError('');
    setReloadKey((key) => key + 1);
  };
  const retryProfile = () => {
    setProfileError('');
    setProfileReloadKey((key) => key + 1);
  };
  const increaseRadius = () => {
    const index = SERVICE_DISCOVERY_RADII_KM.indexOf(radiusKm);
    const nextRadius = SERVICE_DISCOVERY_RADII_KM[Math.min(index + 1, SERVICE_DISCOVERY_RADII_KM.length - 1)];
    if (nextRadius > radiusKm) updateRadius(nextRadius);
  };

  const profileProvider = profile?.provider;
  const profileServices = Array.isArray(profile?.services) ? profile.services : [];

  return <div className="mx-auto max-w-[1480px]">
    <header className="mb-6 overflow-hidden rounded-[26px] border border-[#E6E8EC] bg-white shadow-sm">
      <div className="grid gap-6 p-5 sm:p-7 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-center lg:p-9">
        <div><p className="text-xs font-bold uppercase tracking-[.16em] text-brand-blue">FixNear service directory</p><h2 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">Explore Home Services</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600 sm:text-base">Find active service professionals near your selected location.</p>
          <div className="mt-5 flex flex-wrap items-center gap-2 rounded-xl bg-[#F5F7F5] p-3"><MapPin size={18} className="shrink-0 text-brand-blue"/><div className="min-w-0 flex-1"><p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Selected service location</p><p className="truncate text-sm font-semibold text-[#252B33]">{locationLabel}</p></div>{savedLocationValid && locationMode !== 'saved' && <button type="button" onClick={useSavedLocation} className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-semibold text-slate-700">Use saved</button>}<button type="button" disabled={locationLoading} onClick={setCurrentLocation} className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-brand-blue disabled:opacity-60"><LocateFixed size={14}/>{locationLoading ? 'Resolving…' : 'Use current location'}</button></div>
          <LocationSearchAutocomplete onSelect={(place) => { setCoordinates([...place.coordinates]); setLocationMode('manual'); setManualLocationLabel(place.label); setCurrentLocationLabel(''); setLocationError(''); }}/>
          {locationError && <p role="alert" className="mt-2 text-xs text-rose-700">{locationError}</p>}
          <div className="mt-4 max-w-2xl"><ServiceSearchAutocomplete ariaLabel="Search services or professionals" value={searchText} onChange={changeSearch} onSelect={chooseCategory} placeholder="Search service, professional or area" inputClassName="h-12 w-full rounded-xl border border-[#E6E8EC] bg-white pl-11 pr-4 text-sm outline-none transition focus:border-brand-green"/></div>
        </div>
        <div className="hidden overflow-hidden rounded-2xl bg-[#F5F7F5] lg:block"><img src={SERVICE_CATEGORIES.find((item) => item.id === (category || 'electrician'))?.image || SERVICE_CATEGORIES[0].image} alt={`${formatCategory(category || 'electrician')} category example`} className="h-40 w-full object-cover" loading="lazy"/><p className="px-4 py-3 text-xs font-medium text-slate-600">Browse services listed by FixNear professionals</p></div>
      </div>
    </header>

    {providerId && <section aria-label="Provider profile" className="mb-6">
      <button type="button" onClick={backToResults} className="mb-4 inline-flex items-center gap-2 rounded-xl border border-[#E6E8EC] bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:border-brand-blue hover:text-brand-blue"><ArrowLeft size={16}/>Back to {formatCategory(category)} professionals</button>
      {profileLoading ? <div className="h-80 animate-pulse rounded-2xl bg-white" aria-label="Loading provider profile"/> : profileError ? <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">{profileError}<button type="button" onClick={retryProfile} className="ml-2 font-bold underline">Retry profile</button></div> : profileProvider && <article className="rounded-3xl border border-[#E6E8EC] bg-white p-5 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-5"><div className="flex items-center gap-4">{(profileProvider.avatar || profileProvider.profilePhoto) ? <img src={profileProvider.avatar || profileProvider.profilePhoto} alt={`${profileProvider.name} profile`} className="h-16 w-16 rounded-2xl object-cover"/> : <div aria-hidden="true" className="flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-blue-soft text-xl font-bold text-brand-blue">{profileProvider.name?.charAt(0)?.toUpperCase() || '?'}</div>}<div><p className="text-xs font-bold uppercase tracking-wide text-brand-blue">{formatCategory(category)} professional</p><h3 className="mt-1 text-2xl font-bold">{profileProvider.name}</h3><p className="mt-1 text-sm capitalize text-slate-500">Primary category: {formatCategory(profileProvider.serviceCategory)}</p></div></div><div className="flex flex-wrap items-center gap-2"><span className={`rounded-full px-3 py-1.5 text-xs font-bold ${profileProvider.isAvailable ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>{profileProvider.isAvailable ? 'Available for requests' : 'Currently unavailable'}</span>{formatProviderDistance(profile.distanceKm) && <span className="rounded-full bg-brand-blue-soft px-3 py-1.5 text-xs font-bold text-brand-blue">{formatProviderDistance(profile.distanceKm)} away</span>}<SaveProfessionalButton providerId={profileProvider._id}/></div></div>
        {profileProvider.bio && <p className="mt-5 max-w-3xl text-sm leading-6 text-slate-600">{profileProvider.bio}</p>}
        {typeof profileProvider.experienceYears === 'number' && <p className="mt-3 text-sm text-slate-600">{profileProvider.experienceYears} years of experience</p>}
        <div className="mt-6"><h4 className="text-lg font-bold">Active {formatCategory(category)} services</h4>{profileServices.length ? <div className="mt-3 grid gap-3 sm:grid-cols-2">{profileServices.map((service) => <div key={service._id} className="flex items-start justify-between gap-4 rounded-2xl border border-[#E6E8EC] p-4"><div className="min-w-0"><h5 className="font-semibold">{service.name}</h5><p className="mt-1 text-xs leading-relaxed text-slate-500">{service.description}</p><p className="mt-2 text-xs text-slate-600">{service.serviceArea}</p></div><div className="shrink-0 text-right"><p className="font-bold">{formatINR(service.startingPrice)}</p><button type="button" disabled={!profileProvider.isAvailable} onClick={() => bookProviderService(profileProvider, service)} className="fn-primary-button mt-2 rounded-lg px-3 py-2 text-xs font-bold disabled:opacity-50">{profileProvider.isAvailable ? 'Book Now' : 'Unavailable'}</button></div></div>)}</div> : <p className="mt-3 rounded-xl bg-[#F5F7F5] p-4 text-sm text-slate-500">No active services are listed for this category.</p>}</div>
        {typeof profileProvider.rating === 'number' && profileProvider.rating > 0 && Number(profileProvider.ratingCount) > 0 && <p className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-sm font-bold text-amber-800"><Star size={15} fill="currentColor"/>{profileProvider.rating.toFixed(1)} · {profileProvider.ratingCount} reviews</p>}
      </article>}
    </section>}

    {!providerId && !category && <section aria-labelledby="discovery-categories-heading"><div className="mb-5"><p className="text-xs font-bold uppercase tracking-wide text-brand-amber">Find the right professional</p><h3 id="discovery-categories-heading" className="mt-1 text-2xl font-bold">Browse by category</h3><p className="mt-1 text-sm text-slate-500">Choose a service to see matching providers near your selected location.</p></div><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{SERVICE_CATEGORIES.filter((item) => categoryLabels[item.id]).map((item) => <button key={item.id} type="button" onClick={() => chooseCategory(item.id)} className="group overflow-hidden rounded-2xl border border-[#E6E8EC] bg-white text-left transition hover:-translate-y-0.5 hover:border-brand-green hover:shadow-md"><span className="relative block aspect-[1.28] overflow-hidden bg-[#F5F7F5]"><img src={item.image} alt={`${categoryLabels[item.id]} service category`} loading="lazy" className="h-full w-full object-cover transition duration-300 group-hover:scale-105"/><span className="absolute inset-0 bg-gradient-to-t from-slate-950/40 via-transparent to-transparent"/></span><span className="block p-3 sm:p-4"><span className="block text-sm font-bold text-[#252B33]">{categoryLabels[item.id]}</span><span className="mt-1 block line-clamp-2 text-xs leading-relaxed text-slate-500">{categoryDescriptions[item.id]}</span></span></button>)}</div></section>}

    {!providerId && category && <section aria-labelledby="nearby-category-heading">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><button type="button" onClick={backToCategories} className="mb-3 inline-flex items-center gap-1.5 text-xs font-bold text-brand-blue hover:underline"><ArrowLeft size={14}/>Back to Categories</button><p className="text-xs font-bold uppercase tracking-wide text-brand-amber">Nearby professionals</p><h3 id="nearby-category-heading" className="mt-1 text-2xl font-bold">{formatCategory(category)}</h3><p className="mt-1 max-w-2xl text-sm text-slate-500">{categoryDescriptions[category]}</p></div><p className="text-xs font-medium text-slate-500">{locationLabel}</p></div>
      <div className="mb-5 rounded-2xl border border-[#E6E8EC] bg-white p-4 sm:p-5"><div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500"><SlidersHorizontal size={15}/>Refine nearby results</div><div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-xs font-medium text-slate-600">Distance<select value={radiusKm} onChange={(event) => updateRadius(event.target.value)} className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs">{SERVICE_DISCOVERY_RADII_KM.map((radius) => <option key={radius} value={radius}>{radius} km</option>)}</select></label>
        <label className="flex items-center gap-2 text-xs font-medium text-slate-600">Sort by<select value={sortBy} onChange={(event) => updateParams({ sort: event.target.value })} className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs"><option value="distance">Nearest first</option><option value="price_low">Price: low to high</option><option value="price_high">Price: high to low</option></select></label>
        <label className="flex items-center gap-2 text-xs font-medium text-slate-600"><span>Max service price</span><span className="flex items-center rounded-lg border border-[#E6E8EC] px-2 text-slate-500">₹<input type="number" min="0" value={maxPrice} onChange={(event) => updateParams({ maxPrice: event.target.value }, { replace: true })} placeholder="Any" aria-label="Maximum service price in rupees" className="w-24 bg-transparent px-1.5 py-2 text-xs text-slate-800 outline-none"/></span></label>
        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700"><input type="checkbox" checked={availableOnly} onChange={(event) => updateParams({ availability: event.target.checked ? null : 'all' })} className="h-4 w-4 accent-[#269B16]"/>Available providers only</label>
        <span className="rounded-lg bg-[#F5F7F5] px-3 py-2 text-[11px] text-slate-500">Rating filters are unavailable because verified review data is not enabled.</span>
      </div></div>

      {!isValidGeoJsonCoordinates(coordinates) ? <div className="rounded-2xl border border-dashed border-[#E6E8EC] bg-white p-8 text-center"><MapPin size={23} className="mx-auto text-brand-blue"/><h4 className="mt-3 font-bold">Choose a service location</h4><p className="mt-1 text-sm text-slate-500">Select a saved profile location or allow browser location access to search within {radiusKm} km.</p><div className="mt-4 flex justify-center gap-2">{savedLocationValid && <button type="button" onClick={useSavedLocation} className="fn-secondary-button rounded-xl px-4 py-2.5 text-sm font-bold">Use saved location</button>}<button type="button" onClick={setCurrentLocation} className="fn-primary-button rounded-xl px-4 py-2.5 text-sm font-bold">Use current location</button></div></div> : providersLoading ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{[0,1,2,3,4,5].map((item) => <div key={item} className="h-[310px] animate-pulse rounded-2xl bg-white" aria-hidden="true"/>)}</div> : providersError ? <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">{providersError}<button type="button" onClick={retryNearby} className="ml-2 font-bold underline">Try again</button></div> : visibleProviders.length === 0 ? <div className="rounded-2xl border border-dashed border-[#E6E8EC] bg-white p-9 text-center"><MapPin size={23} className="mx-auto text-slate-400"/><h4 className="mt-3 font-bold">No professionals found nearby.</h4><p className="mt-1 text-sm text-slate-500">No active {formatCategory(category).toLowerCase()} provider matched the selected location and filters within {radiusKm} km.</p><div className="mt-4 flex justify-center gap-2"><button type="button" onClick={retryNearby} className="rounded-xl border border-[#E6E8EC] px-4 py-2.5 text-sm font-semibold">Retry search</button><button type="button" disabled={radiusKm === 20} onClick={increaseRadius} className="fn-primary-button rounded-xl px-4 py-2.5 text-sm font-bold disabled:opacity-50">{radiusKm === 20 ? 'Maximum radius selected' : 'Increase search radius'}</button></div></div> : <><p className="mb-3 text-sm text-slate-500">{visibleProviders.length} nearby {visibleProviders.length === 1 ? 'professional' : 'professionals'} within {radiusKm} km</p><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{visibleProviders.map((provider) => <NearbyProviderCard key={provider._id} provider={provider} onViewProfile={openProviderProfile} onBook={bookProviderService}/>)}</div></>}
    </section>}

    <BookingModal isOpen={Boolean(bookingTarget)} provider={bookingTarget?.provider} initialServiceId={bookingTarget?.service?._id} onClose={() => setBookingTarget(null)} onBookingSuccess={bookingSucceeded}/>
  </div>;
}
