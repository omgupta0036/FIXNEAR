import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import api from '../services/api';
import { useAuth } from './AuthContext';

const SavedProfessionalsContext = createContext(null);

export function SavedProfessionalsProvider({ children }) {
  const { user, token } = useAuth();
  const [savedIds, setSavedIds] = useState(() => new Set());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    if (!token || user?.role !== 'customer') { setSavedIds(new Set()); setLoading(false); return []; }
    setLoading(true);
    try {
      const { data } = await api.get('/saved-professionals');
      const entries = data?.data?.professionals || [];
      const ids = new Set(entries.map((entry) => String(entry.provider?._id)).filter(Boolean));
      setSavedIds(ids); setError(''); return entries;
    } catch (requestError) { setError(requestError.response?.data?.message || 'Could not load saved professionals.'); throw requestError; }
    finally { setLoading(false); }
  }, [token, user?.role]);

  useEffect(() => { void refresh().catch(() => {}); }, [refresh]);

  const toggle = useCallback(async (providerId) => {
    const id = String(providerId);
    const currentlySaved = savedIds.has(id);
    if (currentlySaved) await api.delete(`/saved-professionals/${encodeURIComponent(id)}`);
    else await api.post(`/saved-professionals/${encodeURIComponent(id)}`);
    setSavedIds((current) => { const next = new Set(current); if (currentlySaved) next.delete(id); else next.add(id); return next; });
    return !currentlySaved;
  }, [savedIds]);

  const value = useMemo(() => ({ savedIds, loading, error, refresh, toggle }), [savedIds, loading, error, refresh, toggle]);
  return <SavedProfessionalsContext.Provider value={value}>{children}</SavedProfessionalsContext.Provider>;
}

export function useSavedProfessionals() {
  const context = useContext(SavedProfessionalsContext);
  if (!context) throw new Error('useSavedProfessionals must be used within SavedProfessionalsProvider.');
  return context;
}
