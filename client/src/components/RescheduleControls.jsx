import { useState } from 'react';
import { CalendarClock, Check, X } from 'lucide-react';
import api from '../services/api';

const TIME_SLOTS = ['09:00 AM - 11:00 AM', '11:00 AM - 01:00 PM', '02:00 PM - 04:00 PM', '04:00 PM - 06:00 PM', '06:00 PM - 08:00 PM'];
const todayInIndia = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const RescheduleControls = ({ booking, role, onChanged }) => {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState('');
  const [timeSlot, setTimeSlot] = useState(TIME_SLOTS[0]);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const requests = booking.rescheduleRequests || [];
  const pending = requests.find((request) => request.status === 'pending');

  const requestSchedule = async (event) => {
    event.preventDefault(); setBusyId('request'); setError('');
    try {
      await api.post(`/bookings/${booking._id}/reschedule`, { requestedDate: date, requestedTimeSlot: timeSlot });
      setDate(''); setOpen(false); await onChanged();
    } catch (requestError) { setError(requestError.response?.data?.message || 'Reschedule request could not be sent.'); }
    finally { setBusyId(''); }
  };

  const decide = async (request, decision) => {
    setBusyId(request.requestId); setError('');
    let reason = '';
    if (decision === 'rejected') reason = window.prompt('Optional reason for declining the requested time?')?.trim() || '';
    try {
      await api.patch(`/bookings/${booking._id}/reschedule/${request.requestId}`, { decision, ...(reason ? { reason } : {}) });
      await onChanged();
    } catch (requestError) { setError(requestError.response?.data?.message || 'Reschedule decision could not be saved.'); }
    finally { setBusyId(''); }
  };

  if (booking.status !== 'accepted') return null;
  return <div className="mt-3">
    {role === 'customer' && <>
      {pending ? <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">Your new time request is waiting for the provider. The current appointment remains unchanged.</p> : <button type="button" onClick={() => setOpen((value) => !value)} className="fn-secondary-button inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold"><CalendarClock size={14}/>{open ? 'Close reschedule form' : 'Request a different time'}</button>}
      {open && !pending && <form onSubmit={requestSchedule} className="mt-2 grid gap-2 rounded-xl border border-[#E6E8EC] bg-green-50/50 p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <label className="text-xs font-semibold text-slate-700">New date<input required type="date" min={todayInIndia()} value={date} onChange={(event) => setDate(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm"/></label>
        <label className="text-xs font-semibold text-slate-700">Time window<select value={timeSlot} onChange={(event) => setTimeSlot(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm">{TIME_SLOTS.map((slot) => <option key={slot}>{slot}</option>)}</select></label>
        <button type="submit" disabled={busyId === 'request' || !date} className="rounded-lg bg-brand-green-dark px-3 py-2.5 text-xs font-bold text-white disabled:opacity-50">{busyId === 'request' ? 'Sending…' : 'Send request'}</button>
      </form>}
    </>}
    {role === 'provider' && pending && <div className="rounded-xl border border-[#E6E8EC] bg-green-50/50 p-3">
      <p className="text-xs font-bold text-slate-800">Customer requested {new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(pending.requestedDate))} · {pending.requestedTimeSlot}</p>
      <p className="mt-1 text-xs text-slate-600">The current booking time remains active until you accept.</p>
      <div className="mt-2 flex flex-wrap gap-2"><button type="button" disabled={Boolean(busyId)} onClick={() => void decide(pending, 'accepted')} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"><Check size={14}/>{busyId === pending.requestId ? 'Saving…' : 'Accept new time'}</button><button type="button" disabled={Boolean(busyId)} onClick={() => void decide(pending, 'rejected')} className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-bold text-rose-700 disabled:opacity-50"><X size={14}/>Decline request</button></div>
    </div>}
    {error && <p role="alert" className="mt-2 text-xs text-rose-700">{error}</p>}
  </div>;
};

export default RescheduleControls;
