import { useState } from 'react';
import { Ban } from 'lucide-react';

const BookingCancelControl = ({ onCancel, disabled = false }) => {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    if (reason.trim().length < 3) { setError('Please give a reason of at least 3 characters.'); return; }
    setBusy(true); setError('');
    try { await onCancel(reason.trim()); setOpen(false); setReason(''); }
    catch (requestError) { setError(requestError.response?.data?.message || 'Cancellation could not be completed.'); }
    finally { setBusy(false); }
  };

  return <div className="mt-3">
    {!open ? <button type="button" disabled={disabled} onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50"><Ban size={14}/>Cancel booking</button> : <form onSubmit={submit} className="space-y-2 rounded-xl border border-rose-100 bg-rose-50/60 p-3">
      <label className="block text-xs font-semibold text-rose-900">Reason for cancellation<textarea autoFocus required minLength={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} className="mt-1 min-h-20 w-full rounded-lg border border-rose-200 bg-white p-2 text-sm text-slate-800 outline-none focus:border-rose-400" placeholder="Tell the other participant why you are cancelling"/></label>
      {error && <p role="alert" className="text-xs text-rose-700">{error}</p>}
      <div className="flex gap-2"><button type="submit" disabled={busy || reason.trim().length < 3} className="rounded-lg bg-rose-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{busy ? 'Cancelling…' : 'Confirm cancellation'}</button><button type="button" onClick={() => { setOpen(false); setError(''); }} className="rounded-lg border bg-white px-3 py-2 text-xs font-semibold">Keep booking</button></div>
    </form>}
  </div>;
};

export default BookingCancelControl;
