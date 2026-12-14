import { ArrowRight, BadgeCheck, CalendarCheck, MapPin, ShieldCheck, Sparkles, WalletCards } from 'lucide-react';
import { formatINR } from '../utils/formatters';
import ServiceSearchAutocomplete from './ServiceSearchAutocomplete';

const trustItems = [
  { icon: BadgeCheck, label: 'Verified provider profiles' },
  { icon: CalendarCheck, label: 'Quick booking requests' },
  { icon: WalletCards, label: 'Clear pricing before approval' },
  { icon: ShieldCheck, label: 'Booking status updates' }
];

export default function LandingShowcase({
  categories,
  searchQuery,
  onSearchChange,
  locationLabel,
  onDetectLocation,
  onSearch,
  onSelectCategory,
  onSelectSearchCategory,
  services,
  servicesLoading,
  servicesError,
  onRetryServices,
  onBookService
}) {
  const serviceAreas = [...new Set(services.map((service) => service.serviceArea?.trim()).filter(Boolean))].slice(0, 8);

  return <>
    <section className="landing-hero relative isolate mx-auto mt-4 w-[min(1440px,calc(100%-2rem))] overflow-hidden rounded-[2rem] bg-slate-900 sm:mt-6 sm:w-[min(1440px,calc(100%-3rem))]">
      <img src={categories.find((category) => category.id === 'electrician')?.image} alt="Home-service professional carrying out an indoor repair" className="absolute inset-0 -z-20 h-full w-full object-cover object-center" fetchPriority="high" />
      <div className="absolute inset-0 -z-10 bg-gradient-to-r from-slate-950/85 via-slate-950/65 to-slate-950/20" />
      <div className="mx-auto flex min-h-[540px] max-w-7xl items-center px-5 py-14 sm:min-h-[590px] sm:px-10 lg:px-14">
        <div className="max-w-3xl text-white">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-white/90 backdrop-blur-sm"><Sparkles size={14} className="text-brand-amber"/> Home services, made easier</span>
          <h1 className="mt-5 max-w-2xl text-4xl font-bold leading-[1.08] tracking-tight sm:text-5xl lg:text-6xl">Find Home Service Experts Near You</h1>
          <p className="mt-5 max-w-xl text-base leading-7 text-white/85 sm:text-lg">Find local professionals for home repairs and maintenance. Compare their services, send a booking request, and follow updates in FixNear.</p>

          <form onSubmit={onSearch} className="mt-8 grid gap-2 rounded-2xl bg-white p-2 shadow-xl sm:grid-cols-[minmax(180px,.75fr)_minmax(220px,1fr)_auto] sm:items-center">
            <button type="button" onClick={onDetectLocation} className="flex min-w-0 items-center gap-2.5 rounded-xl bg-[#F5F7F5] px-3.5 py-3 text-left hover:bg-brand-blue-soft">
              <MapPin size={18} className="shrink-0 text-brand-blue"/><span className="min-w-0"><span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Service location</span><span className="block truncate text-sm font-semibold text-[#252B33]">{locationLabel}</span></span>
            </button>
            <ServiceSearchAutocomplete ariaLabel="Search home services" value={searchQuery} onChange={onSearchChange} onSelect={onSelectSearchCategory} placeholder="What service do you need?" containerClassName="min-w-0 border-t border-[#E6E8EC] px-2 sm:border-l sm:border-t-0 sm:pl-4" inputClassName="h-12 min-w-0 flex-1 bg-transparent text-sm text-[#252B33] outline-none placeholder:text-slate-400"/>
            <button type="submit" className="fn-primary-button inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-bold">Find Services <ArrowRight size={17}/></button>
          </form>
          <p className="mt-3 text-xs text-white/75">Choose a location to see nearby professionals and current service listings. Place data © <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>.</p>
        </div>
      </div>
    </section>

    <section aria-label="FixNear service benefits" className="mx-auto grid max-w-7xl grid-cols-2 gap-3 px-4 py-7 sm:grid-cols-4 sm:px-6 lg:px-8">
      {trustItems.map(({ icon: Icon, label }) => <div key={label} className="flex items-center gap-2.5 rounded-xl border border-[#E6E8EC] bg-white px-3 py-3 text-xs font-semibold text-[#252B33] sm:px-4 sm:text-sm"><Icon size={18} className="shrink-0 text-brand-green-dark"/>{label}</div>)}
    </section>

    <section id="services" className="scroll-mt-24 mx-auto max-w-7xl px-4 py-9 sm:px-6 lg:px-8">
      <div className="mb-5 flex items-end justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[.16em] text-brand-blue">Browse by category</p><h2 className="mt-1 text-2xl font-bold tracking-tight text-[#252B33] sm:text-3xl">What can we help with?</h2></div><span className="hidden text-sm text-[#667085] sm:block">Choose a service to see nearby professionals</span></div>
      <div className="landing-category-rail grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
        {categories.map(({ id, label, image, subtitle }) => <button key={id} type="button" onClick={() => onSelectCategory(id)} className="group min-w-0 overflow-hidden rounded-2xl border border-[#E6E8EC] bg-white text-left transition hover:-translate-y-0.5 hover:border-brand-green hover:shadow-md">
          <span className="relative block aspect-[1.15] overflow-hidden bg-[#F5F7F5]"><img src={image} alt={`${label} home service`} loading="lazy" className="h-full w-full object-cover transition duration-300 group-hover:scale-105"/><span className="absolute inset-0 bg-gradient-to-t from-slate-950/45 to-transparent"/></span>
          <span className="block p-3"><span className="block truncate text-sm font-bold text-[#252B33]">{label}</span><span className="mt-0.5 block truncate text-[11px] text-[#667085]">{subtitle}</span></span>
        </button>)}
      </div>
    </section>

    <section id="popular-services" className="scroll-mt-24 bg-white py-12 sm:py-14">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.16em] text-brand-amber">Services from active listings</p><h2 className="mt-1 text-2xl font-bold tracking-tight text-[#252B33] sm:text-3xl">Popular Services</h2><p className="mt-1 text-sm text-[#667085]">Prices and service areas come from providers’ current FixNear listings.</p></div><a href="#directory" className="text-sm font-semibold text-brand-blue hover:underline">Explore nearby providers</a></div>
        {servicesLoading ? <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">{[1,2,3,4].map((item) => <div key={item} className="h-64 animate-pulse rounded-2xl bg-[#F5F7F5]"/>)}</div> : servicesError ? <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">{servicesError} <button type="button" onClick={onRetryServices} className="ml-2 font-bold underline">Try again</button></div> : services.length ? <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {services.slice(0, 8).map((service) => {
            const category = categories.find((item) => item.id === service.category);
            const provider = service.provider;
            const unavailable = provider?.isAvailable === false;
            return <article key={service._id} className="overflow-hidden rounded-2xl border border-[#E6E8EC] bg-white transition hover:-translate-y-0.5 hover:shadow-md">
              <div className="relative aspect-[1.7] bg-[#F5F7F5]"><img src={category?.image || categories[0]?.image} alt={`${service.name} service`} loading="lazy" className="h-full w-full object-cover"/><span className="absolute left-3 top-3 rounded-full bg-white/95 px-2.5 py-1 text-[10px] font-bold capitalize text-brand-blue">{service.category?.replaceAll('_',' ')}</span></div>
              <div className="p-4"><h3 className="line-clamp-2 min-h-11 text-base font-bold text-[#252B33]">{service.name}</h3><p className="mt-1 line-clamp-2 min-h-9 text-xs leading-relaxed text-[#667085]">{service.description}</p><p className="mt-2 flex items-center gap-1 text-xs text-[#667085]"><MapPin size={13} className="text-brand-blue"/>{service.serviceArea}</p>
                <div className="mt-4 flex items-end justify-between gap-3 border-t border-[#E6E8EC] pt-3"><div><span className="block text-[10px] font-semibold uppercase tracking-wide text-[#667085]">Starting at</span><strong className="text-base text-[#252B33]">{formatINR(service.startingPrice)}</strong></div><button type="button" disabled={!provider || unavailable} onClick={() => onBookService(provider)} className="fn-primary-button rounded-xl px-3.5 py-2 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-50">{unavailable ? 'Unavailable' : provider ? 'Book service' : 'Provider unavailable'}</button></div>
              </div>
            </article>;
          })}
        </div> : <div className="rounded-2xl border border-dashed border-[#E6E8EC] bg-[#F5F7F5] p-8 text-center"><p className="font-semibold text-[#252B33]">No active service listings yet</p><p className="mt-1 text-sm text-[#667085]">Browse categories or search for nearby providers.</p></div>}
      </div>
    </section>

    {serviceAreas.length > 0 && <section className="mx-auto max-w-7xl px-4 py-9 sm:px-6 lg:px-8"><div className="mb-3 flex items-center gap-2"><MapPin size={17} className="text-brand-blue"/><h2 className="text-lg font-bold text-[#252B33]">Popular service areas</h2></div><div className="flex flex-wrap gap-2">{serviceAreas.map((area) => <span key={area} className="rounded-full border border-[#E6E8EC] bg-white px-3.5 py-2 text-xs font-medium text-[#667085]">{area}</span>)}</div></section>}
  </>;
}
