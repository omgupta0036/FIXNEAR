import { useState } from 'react';
import { Bookmark } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSavedProfessionals } from '../context/SavedProfessionalsContext';

export default function SaveProfessionalButton({ providerId, className = '' }) {
  const { user } = useAuth();
  const { savedIds, toggle } = useSavedProfessionals();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (user?.role !== 'customer' || !providerId) return null;
  const saved = savedIds.has(String(providerId));
  const onClick = async () => {
    setBusy(true); setError('');
    try { await toggle(providerId); }
    catch (requestError) { setError(requestError.response?.data?.message || 'Could not update saved professionals.'); }
    finally { setBusy(false); }
  };
  return <span className="inline-flex flex-col items-end"><button type="button" aria-label={saved ? 'Remove from saved professionals' : 'Save professional'} aria-pressed={saved} disabled={busy} onClick={onClick} className={`inline-flex items-center justify-center rounded-xl border border-[#E6E8EC] bg-white p-2 text-brand-blue hover:bg-brand-blue-soft disabled:opacity-50 ${className}`}><Bookmark size={17} fill={saved ? 'currentColor' : 'none'}/></button>{error && <small role="alert" className="max-w-40 text-right text-[10px] text-rose-700">{error}</small>}</span>;
}
