import { useState } from 'react';
import { ArrowUpRight, MapPin, Star } from 'lucide-react';
import { formatINR } from '../utils/formatters';
import { formatProviderDistance } from '../utils/serviceDiscovery';
import SaveProfessionalButton from './SaveProfessionalButton';

export default function NearbyProviderCard({ provider, onViewProfile, onBook }) {
  const services = Array.isArray(provider.services) ? provider.services : [];
  const [serviceId, setServiceId] = useState(services[0]?._id || '');
  const selectedService = services.find((service) => service._id === serviceId) || services[0];
  const displayPhoto = provider.avatar || provider.profilePhoto || provider.photoUrl;
  const hasRating = typeof provider.rating === 'number' && provider.rating > 0 && Number(provider.ratingCount) > 0;
  const distance = formatProviderDistance(provider.distanceKm);

  return <article className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-[#E6E8EC] bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
    <div className="flex items-start gap-3 p-4 sm:p-5">
      {displayPhoto ? <img src={displayPhoto} alt={`${provider.name} profile`} className="h-14 w-14 shrink-0 rounded-2xl border border-[#E6E8EC] object-cover" loading="lazy"/> : <div aria-hidden="true" className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-brand-blue-soft text-lg font-bold text-brand-blue">{provider.name?.trim()?.charAt(0)?.toUpperCase() || '?'}</div>}
      <div className="min-w-0 flex-1"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><h3 className="truncate text-base font-bold text-[#252B33]">{provider.name}</h3><p className="mt-0.5 truncate text-xs capitalize text-slate-500">{provider.serviceCategory?.replaceAll('_', ' ') || 'Home service professional'}</p></div><div className="flex shrink-0 items-center gap-1">{hasRating && <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-1 text-xs font-bold text-amber-800"><Star size={13} fill="currentColor"/>{provider.rating.toFixed(1)} <span className="font-medium">({provider.ratingCount})</span></span>}<SaveProfessionalButton providerId={provider._id}/></div></div>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">{distance && <span className="inline-flex items-center gap-1"><MapPin size={13} className="text-brand-blue"/>{distance} away</span>}<span className={`inline-flex items-center gap-1.5 font-semibold ${provider.isAvailable ? 'text-emerald-700' : 'text-amber-700'}`}><span className={`h-2 w-2 rounded-full ${provider.isAvailable ? 'bg-emerald-500' : 'bg-amber-500'}`}/>{provider.isAvailable ? 'Available' : 'Unavailable'}</span></div>
      </div>
    </div>
    <div className="flex flex-1 flex-col border-t border-slate-100 px-4 py-4 sm:px-5">
      <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Services offered nearby</p>
      {services.length > 0 ? <div className="mt-2 space-y-2">{services.slice(0, 3).map((service) => <div key={service._id} className="flex items-start justify-between gap-3 rounded-xl bg-[#F5F7F5] px-3 py-2"><div className="min-w-0"><p className="truncate text-xs font-semibold text-[#252B33]">{service.name}</p><p className="truncate text-[10px] text-slate-500">{service.serviceArea}</p></div><p className="shrink-0 text-xs font-bold">{formatINR(service.startingPrice)}</p></div>)}</div> : <p className="mt-2 text-xs text-slate-500">Service details unavailable.</p>}
      {services.length > 1 && <label className="mt-3 block text-[11px] font-semibold text-slate-600">Choose a service<select value={selectedService?._id || ''} onChange={(event) => setServiceId(event.target.value)} className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs">{services.map((service) => <option key={service._id} value={service._id}>{service.name} · {formatINR(service.startingPrice)}</option>)}</select></label>}
      {typeof provider.experienceYears === 'number' && <p className="mt-3 text-xs text-slate-500">{provider.experienceYears} years of experience</p>}
      {provider.bio && <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-slate-600">{provider.bio}</p>}
      <div className="mt-auto flex gap-2 pt-4"><button type="button" onClick={() => onViewProfile(provider)} className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#E6E8EC] px-3 py-2.5 text-xs font-bold text-slate-700 hover:border-brand-blue hover:text-brand-blue">View Profile <ArrowUpRight size={14}/></button><button type="button" disabled={!provider.isAvailable || !selectedService} onClick={() => onBook(provider, selectedService)} className="fn-primary-button flex-1 rounded-xl px-3 py-2.5 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-50">{provider.isAvailable ? 'Book Now' : 'Unavailable'}</button></div>
    </div>
  </article>;
}
