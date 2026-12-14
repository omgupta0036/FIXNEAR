import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ShieldCheck,
  Clock,
  CheckCircle2,
  ArrowRight,
  SlidersHorizontal,
  Sparkles,
  Wrench,
  Zap,
  Droplets,
  Wind,
  Hammer,
  Paintbrush,
  Cpu,
  Bug,
  Navigation,
  Map as MapIcon,
  LayoutGrid,
  PhoneCall,
  Award
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { dashboardPathForRole } from '../utils/authRouting';
import api from '../services/api';
import Navbar from '../components/Navbar';
import ProviderCard from '../components/ProviderCard';
import ProviderMap from '../components/ProviderMap';
import BookingModal from '../components/BookingModal';
import { CURRENT_LOCATION_ADDRESS_FALLBACK, requestDeviceCoordinates, reverseGeocodeCoordinates } from '../utils/currentLocation';
import LandingShowcase from '../components/LandingShowcase';
import { formatINR } from '../utils/formatters';

const SERVICE_CATEGORIES = [
  {
    id: 'ac_repair',
    label: 'AC Repair',
    subtitle: 'Servicing, gas refill & install',
    icon: Wind,
    image:
      'https://images.unsplash.com/photo-1621905251189-08b45d6a269e?auto=format&fit=crop&w=600&q=80'
  },
  {
    id: 'electrician',
    label: 'Electrician',
    subtitle: 'Wiring, switches & inverters',
    icon: Zap,
    image:
      'https://images.unsplash.com/photo-1621905252507-b35492cc74b4?auto=format&fit=crop&w=600&q=80'
  },
  {
    id: 'plumber',
    label: 'Plumbing',
    subtitle: 'Leaks, fittings & water tanks',
    icon: Droplets,
    image:
      'https://images.unsplash.com/photo-1585704032915-c3400ca199e7?auto=format&fit=crop&w=600&q=80'
  },
  {
    id: 'cleaning',
    label: 'Cleaning & Maid',
    subtitle: 'Deep home, sofa & kitchen',
    icon: Sparkles,
    image:
      'https://images.unsplash.com/photo-1581578731548-c64695cc6952?auto=format&fit=crop&w=600&q=80'
  },
  {
    id: 'carpenter',
    label: 'Carpentry',
    subtitle: 'Furniture repair, locks & doors',
    icon: Hammer,
    image:
      'https://images.unsplash.com/photo-1504148455328-c376907d081c?auto=format&fit=crop&w=600&q=80'
  },
  {
    id: 'painter',
    label: 'Painting',
    subtitle: 'Interior, exterior & waterproofing',
    icon: Paintbrush,
    image:
      'https://images.unsplash.com/photo-1562259949-e8e7689d7828?auto=format&fit=crop&w=600&q=80'
  },
  {
    id: 'appliance_repair',
    label: 'Appliance Repair',
    subtitle: 'Washing machine, fridge & RO',
    icon: Cpu,
    image:
      'https://images.unsplash.com/photo-1581092921461-eab62e97a780?auto=format&fit=crop&w=600&q=80'
  },
  { id: 'pest_control', label: 'Pest Control', subtitle: 'Termite, insects & prevention', icon: Bug, image: 'https://images.unsplash.com/photo-1584820927498-cfe5211fd8bf?auto=format&fit=crop&w=600&q=80' }
];

const HOW_IT_WORKS_STEPS = [
  {
    step: '01',
    title: 'Choose Your Service',
    description:
      'Browse local providers by category, request a service, and agree on the work details.'
  },
  {
    step: '02',
    title: 'Pick a Convenient Slot',
    description:
      'Choose your preferred date, time window, and doorstep address for the request.'
  },
  {
    step: '03',
    title: 'Follow Booking Status',
    description:
      'See when your provider accepts, starts, and completes the requested service.'
  }
];

const TRUST_PILLARS = [
  {
    icon: ShieldCheck,
    title: 'Local Service Providers',
    description:
      'Compare provider profiles, service areas, and prices before sending a request.'
  },
  {
    icon: Clock,
    title: 'Booking Status Updates',
    description:
      'Follow booking status changes from your customer dashboard.'
  },
  {
    icon: Award,
    title: 'Transparent Service Scope',
    description:
      'Review the proposed work and itemized final price before approving it.'
  }
];

const LandingPage = ({ onToggleTheme, theme }) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const discoverySectionRef = useRef(null);

  // Core Discovery & Provider State
  const [providers, setProviders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [popularServices, setPopularServices] = useState([]);
  const [popularServicesLoading, setPopularServicesLoading] = useState(true);
  const [popularServicesError, setPopularServicesError] = useState('');
  const [serviceReloadKey, setServiceReloadKey] = useState(0);

  // Search, Location & Filter State
  const [searchQuery, setSearchQuery] = useState('');
  const [locationLabel, setLocationLabel] = useState('Choose location');
  const locationRequestInFlight = useRef(false);
  const [userCoords, setUserCoords] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [sortBy, setSortBy] = useState('recommended');
  const [viewMode, setViewMode] = useState('grid'); // 'grid' | 'map'

  // Booking Modal State
  const [selectedProvider, setSelectedProvider] = useState(null);
  const [isBookingModalOpen, setIsBookingModalOpen] = useState(false);

  // Fetch providers from existing backend API
  useEffect(() => {
    let isMounted = true;

    const fetchProviders = async () => {
      setLoading(true);
      setError('');
      try {
        if (!userCoords) { setProviders([]); return; }
        const params = { lng: userCoords.lng, lat: userCoords.lat, page: 1, limit: 20 };
        if (selectedCategory !== 'All') {
          params.category = selectedCategory;
        }
        if (onlyAvailable) params.isAvailable = 'true';
        if (['price_low', 'price_high'].includes(sortBy)) params.sortBy = sortBy;

        const response = await api.get('/providers/nearby', { params });
        const data = Array.isArray(response.data)
          ? response.data
          : response.data?.providers || response.data?.data || [];

        if (isMounted) {
          setProviders(data);
        }
      } catch (err) {
        if (isMounted) {
          setError(
            err?.response?.data?.message ||
              'Unable to load nearby professionals right now.'
          );
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    fetchProviders();

    return () => {
      isMounted = false;
    };
  }, [selectedCategory, userCoords, onlyAvailable, sortBy]);

  useEffect(() => {
    let isMounted = true;
    setPopularServicesLoading(true);
    setPopularServicesError('');
    api.get('/services', { params: { page: 1, limit: 12 } })
      .then(({ data }) => {
        if (isMounted) setPopularServices(Array.isArray(data?.data?.services) ? data.data.services : []);
      })
      .catch((requestError) => {
        if (isMounted) setPopularServicesError(requestError.response?.data?.message || 'Could not load current service listings.');
      })
      .finally(() => { if (isMounted) setPopularServicesLoading(false); });
    return () => { isMounted = false; };
  }, [serviceReloadKey]);

  // Location is requested only when the user explicitly presses the location control.
  const handleDetectLocation = async () => {
    if (locationRequestInFlight.current) return;
    locationRequestInFlight.current = true;
    setLocationLabel('Detecting current location…');
    setError('');
    try {
      const coordinates = await requestDeviceCoordinates();
      const [longitude, latitude] = coordinates;
      setUserCoords({ lat: latitude, lng: longitude });
      setLocationLabel('Resolving address…');
      const address = await reverseGeocodeCoordinates(coordinates);
      setLocationLabel(address || CURRENT_LOCATION_ADDRESS_FALLBACK);
    } catch (locationError) {
      setLocationLabel('Choose location');
      setError(locationError.message || 'Could not detect the current location.');
    } finally {
      locationRequestInFlight.current = false;
    }
  };

  // Derived filtered & sorted providers
  const filteredProviders = useMemo(() => {
    return providers
      .filter((provider) => {
        if (onlyAvailable && provider.isAvailable === false) {
          return false;
        }

        if (selectedCategory !== 'All') {
          const providerCat = (
            provider.category ||
            provider.serviceCategory ||
            ''
          ).toLowerCase();
          if (!providerCat.includes(selectedCategory.toLowerCase())) {
            return false;
          }
        }

        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase().trim();
          const name = (
            provider.name ||
            provider.user?.name ||
            ''
          ).toLowerCase();
          const category = (
            provider.category ||
            provider.serviceCategory ||
            ''
          ).toLowerCase();
          const bio = (provider.bio || provider.description || '').toLowerCase();
          const city = (
            provider.city ||
            provider.location?.address ||
            ''
          ).toLowerCase();

          return (
            name.includes(q) ||
            category.includes(q) ||
            bio.includes(q) ||
            city.includes(q)
          );
        }

        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'experience') {
          return (b.experience || 0) - (a.experience || 0);
        }
        if (sortBy === 'price_low') {
          const priceA = a.hourlyRate ?? a.basePrice ?? Number.MAX_SAFE_INTEGER;
          const priceB = b.hourlyRate ?? b.basePrice ?? Number.MAX_SAFE_INTEGER;
          return priceA - priceB;
        }
        return 0;
      });
  }, [providers, onlyAvailable, selectedCategory, searchQuery, sortBy]);

  // Providers are ordered by proximity from the real search results.
  const recommendedProviders = useMemo(() => {
    return [...providers]
      .filter((p) => p.isAvailable !== false)
      .slice(0, 4);
  }, [providers]);

  const scrollToDiscovery = (category = null) => {
    if (category) {
      setSelectedCategory(category);
    }
    discoverySectionRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'start'
    });
  };

  const handleOpenBooking = (provider) => {
    if (!user) {
      navigate('/login', { state: { from: '/', providerId: provider._id } });
      return;
    }
    setSelectedProvider(provider);
    setIsBookingModalOpen(true);
  };

  const handleHeroSearchSubmit = (e) => {
    e.preventDefault();
    scrollToDiscovery();
  };

  return (
    <div className="fn-page-shell min-h-screen transition-colors duration-200">
      {/* Navigation */}
      <Navbar
        onToggleTheme={onToggleTheme}
        theme={theme}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        locationLabel={locationLabel}
        onDetectLocation={handleDetectLocation}
      />

      <LandingShowcase
        categories={SERVICE_CATEGORIES}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        locationLabel={locationLabel}
        onDetectLocation={handleDetectLocation}
        onSearch={handleHeroSearchSubmit}
        onSelectCategory={(category) => scrollToDiscovery(category)}
        onSelectSearchCategory={(category) => navigate(`/customer?section=services&category=${encodeURIComponent(category)}`)}
        services={popularServices}
        servicesLoading={popularServicesLoading}
        servicesError={popularServicesError}
        onRetryServices={() => setServiceReloadKey((key) => key + 1)}
        onBookService={handleOpenBooking}
      />

      {/* =====================================================================
          3. RECOMMENDED PROFESSIONALS (REAL API DATA — CONDITIONAL RENDER)
         ===================================================================== */}
      {!loading && recommendedProviders.length > 0 && (
        <section id="recommended-providers" className="border-y border-slate-200/80 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/30 py-12 sm:py-16">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex items-end justify-between mb-8">
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-green-600 dark:text-green-400">
                  Providers Near You
                </span>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white mt-1">
                  Recommended Professionals
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSortBy('distance');
                  scrollToDiscovery();
                }}
                className="hidden sm:inline-flex items-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
              >
                <span>See all providers</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
              {recommendedProviders.map((provider) => {
                const displayName =
                  provider.name || provider.user?.name || 'Service Specialist';
                const displayCategory =
                  provider.category ||
                  provider.serviceCategory ||
                  'Home Service';
                const displayPrice = provider.hourlyRate ?? provider.basePrice;

                return (
                  <div
                    key={provider._id}
                    className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between hover:shadow-md transition-shadow"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3 mb-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-11 h-11 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center font-semibold text-slate-800 dark:text-slate-200 shrink-0">
                            {displayName.charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <h3 className="font-semibold text-slate-900 dark:text-white truncate">
                              {displayName}
                            </h3>
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                              {displayCategory}
                            </p>
                          </div>
                        </div>

                      </div>

                      {provider.bio && (
                        <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 mb-4">
                          {provider.bio}
                        </p>
                      )}
                    </div>

                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                      <div>
                        {typeof displayPrice === 'number' ? (
                          <div>
                            <span className="text-xs text-slate-400 block">
                              Starts at
                            </span>
                            <span className="text-sm font-bold text-slate-900 dark:text-white">
                              {formatINR(displayPrice)}
                            </span>
                          </div>
                        ) : (
                          <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                            Request a quote
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleOpenBooking(provider)}
                        disabled={provider.isAvailable === false}
                        className="fn-primary-button px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {provider.isAvailable === false ? 'Unavailable' : 'Book Now'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* =====================================================================
          4. NEARBY PROFESSIONALS DIRECTORY & INTERACTIVE MAP DISCOVERY
         ===================================================================== */}
      <section
        ref={discoverySectionRef}
        id="directory"
        className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 scroll-mt-20"
      >
        {/* Directory Header & Controls */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
              {selectedCategory === 'All'
                ? 'Available Service Professionals'
                : `${selectedCategory} Specialists`}
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              {loading
                ? 'Searching providers in your area...'
                : `Showing ${filteredProviders.length} ${
                    filteredProviders.length === 1
                      ? 'professional'
                      : 'professionals'
                  }`}
            </p>
          </div>

          {/* Filter, Sort & Grid/Map Switcher */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Available Now Toggle */}
            <button
              type="button"
              onClick={() => setOnlyAvailable((prev) => !prev)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors ${
                onlyAvailable
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/60 dark:border-emerald-800 dark:text-emerald-300'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  onlyAvailable ? 'bg-emerald-500' : 'bg-slate-400'
                }`}
              />
              <span>Available Now</span>
            </button>

            {/* Sort Dropdown */}
            <div className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs">
              <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                aria-label="Sort professionals"
                className="bg-transparent font-medium text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer"
              >
                <option value="recommended">Sort: Recommended</option>
                <option value="experience">Most Experienced</option>
                <option value="price_low">Price: Low to High</option>
              </select>
            </div>

            {/* Grid / Map View Toggle */}
            <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  viewMode === 'grid'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>List</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('map')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  viewMode === 'map'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <MapIcon className="w-3.5 h-3.5" />
                <span>Map</span>
              </button>
            </div>
          </div>
        </div>

        {/* Category Filter Pills */}
        <div className="flex items-center gap-2 overflow-x-auto py-4 no-scrollbar">
          <button
            type="button"
            onClick={() => setSelectedCategory('All')}
            className={`px-4 py-2 rounded-full text-xs font-semibold whitespace-nowrap border transition-colors ${
              selectedCategory === 'All'
                ? 'bg-slate-900 text-white border-slate-900 dark:bg-brand-green-dark dark:border-brand-green-dark'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
            }`}
          >
            All Services
          </button>
          {SERVICE_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategory(cat.id)}
              className={`px-4 py-2 rounded-full text-xs font-semibold whitespace-nowrap border transition-colors ${
                selectedCategory === cat.id
                  ? 'bg-slate-900 text-white border-slate-900 dark:bg-brand-green-dark dark:border-brand-green-dark'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* Content Area: Loading / Error / Empty / Grid or Map */}
        <div className="mt-4">
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div
                  key={n}
                  className="h-56 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse"
                />
              ))}
            </div>
          ) : error ? (
            <div className="rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 p-8 text-center">
              <p className="text-sm font-medium text-red-800 dark:text-red-300">
                {error}
              </p>
              <button
                type="button"
                onClick={() => setSelectedCategory('All')}
                className="mt-4 px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-xs font-semibold"
              >
                Retry Loading
              </button>
            </div>
          ) : filteredProviders.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 p-12 text-center">
              <Wrench className="w-10 h-10 text-slate-400 mx-auto mb-3" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                No matching professionals found
              </h3>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                Providers appear here after they enable availability and save a
                valid service location. You can also clear your search or category filter.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('All');
                  setSearchQuery('');
                  setOnlyAvailable(false);
                }}
                className="fn-primary-button mt-5 px-4 py-2.5 rounded-xl text-xs font-semibold"
              >
                Reset All Filters
              </button>
            </div>
          ) : viewMode === 'map' ? (
            <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 h-[480px]">
              <ProviderMap
                providers={filteredProviders}
                customerLocation={userCoords ? { latitude: userCoords.lat, longitude: userCoords.lng } : null}
                onSelectProvider={handleOpenBooking}
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredProviders.map((provider) => (
                <ProviderCard
                  key={provider._id}
                  provider={provider}
                  onBook={() => handleOpenBooking(provider)}
                />
              ))}
            </div>
          )}
        </div>
      </section>

      {/* =====================================================================
          5. HOW FIXNEAR WORKS (3-STEP PROCESS)
         ===================================================================== */}
      <section id="how-it-works" className="scroll-mt-24 border-t border-slate-200/80 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/40 py-14 sm:py-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-10">
            <span className="text-xs font-semibold uppercase tracking-wider text-green-600 dark:text-green-400">
              Simple & Predictable
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white mt-1">
              How FixNear Works
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {HOW_IT_WORKS_STEPS.map((item) => (
              <div
                key={item.step}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6"
              >
                <span className="inline-block text-xs font-bold tracking-wider px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 mb-4">
                  STEP {item.step}
                </span>
                <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                  {item.title}
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-2 leading-relaxed">
                  {item.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* =====================================================================
          6. TRUST, SAFETY & PARTNER CTA
         ===================================================================== */}
      <section id="why-fixnear" className="scroll-mt-24 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-6">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                FixNear Safety Standard
              </span>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white mt-1">
                Built for peace of mind at your doorstep
              </h2>
            </div>

            <div className="space-y-4">
              {TRUST_PILLARS.map((pillar) => {
                const Icon = pillar.icon;
                return (
                  <div
                    key={pillar.title}
                    className="flex items-start gap-4 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900"
                  >
                    <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                      <Icon className="w-5 h-5 text-slate-800 dark:text-slate-200" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                        {pillar.title}
                      </h3>
                      <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
                        {pillar.description}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Service Partner Onboarding Card */}
          <div className="lg:col-span-5">
            <div className="rounded-3xl border border-[#d8ead4] bg-[#eaf6e8] p-7 sm:p-8">
              <span className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-brand-green-dark"><CheckCircle2 size={15}/>For service professionals</span>
              <h3 className="mt-5 text-2xl font-bold tracking-tight text-[#252B33]">Are You a Service Professional?</h3>
              <p className="mt-3 text-sm leading-relaxed text-[#667085]">Get more booking requests, grow your business and build your presence with FixNear.</p>
              <button type="button" onClick={() => navigate(user?.role === 'provider' ? dashboardPathForRole(user.role) : '/register?role=provider')} className="fn-primary-button mt-6 inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-bold">{user?.role === 'provider' ? 'Open provider dashboard' : 'Join as a Partner'}<ArrowRight size={16}/></button>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          7. STRUCTURED MARKETPLACE FOOTER
         ===================================================================== */}
      <footer id="more" className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
            <div className="space-y-3">
              <img src="/fixnear-logo.svg" alt="FixNEAR — The Right Help. Right Nearby. Right Now." className="h-auto w-full max-w-[260px]" />
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Find and book home maintenance, repair, and cleaning services from local providers.
              </p>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-white mb-3">
                Popular Categories
              </h4>
              <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-400">
                {SERVICE_CATEGORIES.slice(0, 4).map((cat) => (
                  <li key={cat.id}>
                    <button
                      type="button"
                      onClick={() => scrollToDiscovery(cat.id)}
                      className="hover:text-slate-900 dark:hover:text-white transition-colors"
                    >
                      {cat.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-white mb-3">
                Quick Links
              </h4>
              <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-400">
                <li>
                  <button
                    type="button"
                    onClick={() => scrollToDiscovery('All')}
                    className="hover:text-slate-900 dark:hover:text-white transition-colors"
                  >
                    Browse Professionals
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                      onClick={() => navigate(user ? dashboardPathForRole(user.role) : '/login')}
                    className="hover:text-slate-900 dark:hover:text-white transition-colors"
                  >
                    {user?.role === 'provider' ? 'Provider Dashboard' : user ? 'My Bookings' : 'Customer Login'}
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => navigate('/register')}
                    className="hover:text-slate-900 dark:hover:text-white transition-colors"
                  >
                    Become a Service Partner
                  </button>
                </li>
              </ul>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-white mb-3">
                Support & Safety
              </h4>
              <div className="space-y-2 text-xs text-slate-600 dark:text-slate-400">
                <p className="flex items-center gap-2">
                  <Navigation className="w-3.5 h-3.5 text-slate-400" />
                  <span>Booking status updates</span>
                </p>
                <p className="flex items-center gap-2">
                  <PhoneCall className="w-3.5 h-3.5 text-slate-400" />
                  <span>Provider service profiles</span>
                </p>
              </div>
            </div>
          </div>

          <div className="mt-10 pt-6 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
            <p>© {new Date().getFullYear()} FixNear. All rights reserved.</p>
            <p>Built for reliable doorstep home services.</p>
          </div>
        </div>
      </footer>

      {/* =====================================================================
          8. EXISTING BOOKING MODAL INTEGRATION
         ===================================================================== */}
      {isBookingModalOpen && selectedProvider && (
        <BookingModal
          isOpen={isBookingModalOpen}
          provider={selectedProvider}
          onClose={() => {
            setIsBookingModalOpen(false);
            setSelectedProvider(null);
          }}
        />
      )}
    </div>
  );
};

export default LandingPage;
