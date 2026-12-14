import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bookmark, MapPin, Trash2 } from 'lucide-react';
import { formatINR } from '../utils/formatters';
import { useSavedProfessionals } from '../context/SavedProfessionalsContext';

export default function SavedProfessionalsPage() {
  const navigate = useNavigate();
  const { refresh, toggle } = useSavedProfessionals();
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setEntries(await refresh()); }
    catch (requestError) { setError(requestError.response?.data?.message || 'Could not load saved professionals.'); }
    finally { setLoading(false); }
  }, [refresh]);
  useEffect(() => { void load(); }, [load]);
  const remove = async (providerId) => {
    setBusyId(String(providerId)); setError('');
    try { await toggle(providerId); setEntries((current) => current.filter((entry) => String(entry.provider?._id) !== String(providerId))); }
    catch (requestError) { setError(requestError.response?.data?.message || 'Could not remove this professional.'); }
    finally { setBusyId(''); }
  };
  return <section className="mx-auto max-w-7xl" aria-labelledby="saved-professionals-title">
    <header className="mb-5"><p className="text-xs font-bold uppercase tracking-wide text-brand-blue">Your shortlist</p><h2 id="saved-professionals-title" className="mt-1 text-2xl font-bold">Saved Professionals</h2><p className="mt-1 text-sm text-slate-500">Professionals you bookmarked are saved to your FixNear account.</p></header>
    {error && <div className="mb-4 flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700" role="alert">{error}<button type="button" onClick={() => void load()} className="font-bold underline">Retry</button></div>}
    {loading ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Loading saved professionals">{[1,2,3].map((item) => <div key={item} className="h-48 animate-pulse rounded-2xl bg-white"/>)}</div> : entries.length ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{entries.map(({ provider }) => {
      const services = provider.services || [];
      const firstService = services[0];
      const photo = provider.avatar || provider.profilePhoto || provider.photoUrl;
      return <article key={provider._id} className="overflow-hidden rounded-2xl border border-[#E6E8EC] bg-white shadow-sm">
        <div className="flex items-center gap-3 p-4"><div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-brand-blue-soft">{photo ? <img src={photo} alt="" className="h-full w-full object-cover"/> : <span className="grid h-full place-items-center font-bold text-brand-blue">{provider.name?.[0]?.toUpperCase() || 'P'}</span>}</div><div className="min-w-0 flex-1"><h3 className="truncate font-bold">{provider.name}</h3><p className="truncate text-xs capitalize text-slate-500">{services.length ? [...new Set(services.map((service) => service.category.replaceAll('_', ' ')))].join(' · ') : provider.serviceCategory?.replaceAll('_', ' ')}</p></div><button type="button" disabled={busyId === String(provider._id)} onClick={() => void remove(provider._id)} aria-label={`Remove ${provider.name} from saved professionals`} className="rounded-lg p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"><Trash2 size={17}/></button></div>
        <div className="border-t border-slate-100 px-4 py-3"><div className="flex flex-wrap items-center gap-2 text-xs"><span className={`rounded-full px-2.5 py-1 font-semibold ${provider.isAvailable ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>{provider.isAvailable ? 'Available' : 'Unavailable'}</span>{provider.emailVerified === true && <span className="rounded-full bg-blue-50 px-2.5 py-1 font-semibold text-brand-blue">Email verified</span>}{provider.location?.address && <span className="inline-flex items-center gap-1 text-slate-500"><MapPin size={13}/>{provider.location.address}</span>}</div>
          {services.length ? <div className="mt-3 space-y-2">{services.slice(0, 3).map((service) => <div key={service._id} className="flex items-center justify-between gap-2 text-xs"><span className="min-w-0 truncate">{service.name}</span><b className="shrink-0">{formatINR(service.startingPrice)}</b></div>)}</div> : <p className="mt-3 text-xs text-slate-500">No active service listing is currently available.</p>}
        </div>
        <div className="flex gap-2 border-t border-slate-100 p-4"><button type="button" disabled={!firstService} onClick={() => navigate(`/customer?section=services&category=${encodeURIComponent(firstService.category)}&provider=${encodeURIComponent(provider._id)}`)} className="flex-1 rounded-xl border border-[#E6E8EC] px-3 py-2.5 text-xs font-bold text-brand-blue disabled:opacity-50">View profile</button><button type="button" disabled={!firstService || !provider.isAvailable} onClick={() => navigate(`/customer?section=services&category=${encodeURIComponent(firstService.category)}&provider=${encodeURIComponent(provider._id)}`)} className="fn-primary-button flex-1 rounded-xl px-3 py-2.5 text-xs font-bold disabled:opacity-50">{firstService && provider.isAvailable ? 'View & book' : 'Unavailable'}</button></div>
      </article>;
    })}</div> : <div className="rounded-2xl border border-dashed border-[#D6DCE2] bg-white p-10 text-center"><Bookmark size={28} className="mx-auto text-brand-blue"/><h3 className="mt-3 font-bold">No professionals saved yet</h3><p className="mt-1 text-sm text-slate-500">Use the bookmark on a provider card to keep their real service listings here.</p><button type="button" onClick={() => navigate('/customer?section=services')} className="fn-primary-button mt-4 rounded-xl px-4 py-2.5 text-sm font-bold">Explore services</button></div>}
  </section>;
}
