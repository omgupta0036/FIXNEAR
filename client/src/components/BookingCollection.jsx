import { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';

const BookingCollection = ({ bookings, statusOptions, children, emptyTitle = 'No bookings found', emptyMessage = 'Bookings matching this view will appear here.', focusBookingId = '' }) => {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [sort, setSort] = useState('newest');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 6;

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return bookings.filter((booking) => {
      if (status !== 'all' && booking.status !== status) return false;
      const scheduledDate = booking.scheduledDate ? new Date(booking.scheduledDate) : null;
      const date = scheduledDate && Number.isFinite(scheduledDate.getTime()) ? scheduledDate.toISOString().slice(0, 10) : '';
      if (dateFrom && (!date || date < dateFrom)) return false;
      if (dateTo && (!date || date > dateTo)) return false;
      if (!needle) return true;
      return [booking._id, booking.serviceName, booking.serviceCategory, booking.status,
        booking.problemDescription, booking.customer?.name, booking.provider?.name,
        booking.provider?.serviceCategory, booking.customerLocation?.address]
        .some((value) => String(value || '').toLowerCase().includes(needle));
    }).sort((a, b) => {
      const difference = new Date(b.createdAt || b.scheduledDate || 0) - new Date(a.createdAt || a.scheduledDate || 0);
      return sort === 'oldest' ? -difference : difference;
    });
  }, [bookings, query, status, sort, dateFrom, dateTo]);

  const clearFilters = () => { setQuery(''); setStatus('all'); setSort('newest'); setDateFrom(''); setDateTo(''); setPage(1); };

  const focusIndex = focusBookingId ? filtered.findIndex((booking) => String(booking._id) === String(focusBookingId)) : -1;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = focusIndex >= 0 ? Math.floor(focusIndex / pageSize) + 1 : Math.min(page, pageCount);
  const visible = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <div>
      <div className="mb-4 grid gap-2 rounded-2xl border border-[#E6E8EC] bg-white p-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_10rem_10rem_10rem_10rem_auto] lg:items-center">
        <label className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-slate-400"/><input aria-label="Search bookings" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="Search service, provider or booking ID" className="w-full rounded-xl border border-slate-200 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-orange-400"/></label>
        <select aria-label="Filter bookings by status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-700">
          <option value="all">All statuses</option>
          {statusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
        <select aria-label="Sort bookings" value={sort} onChange={(event) => { setSort(event.target.value); setPage(1); }} className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-700"><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select>
        <label className="flex items-center gap-2 text-xs text-slate-500">From<input aria-label="Filter bookings from date" type="date" value={dateFrom} onChange={(event) => { setDateFrom(event.target.value); setPage(1); }} className="min-w-0 flex-1 rounded-xl border border-slate-200 px-2 py-2 text-xs"/></label>
        <label className="flex items-center gap-2 text-xs text-slate-500">To<input aria-label="Filter bookings to date" type="date" value={dateTo} onChange={(event) => { setDateTo(event.target.value); setPage(1); }} className="min-w-0 flex-1 rounded-xl border border-slate-200 px-2 py-2 text-xs"/></label>
        <button type="button" onClick={clearFilters} className="inline-flex items-center justify-center gap-1 rounded-xl px-2 py-2 text-xs font-semibold text-slate-500 hover:bg-slate-50"><X size={14}/>Clear</button>
      </div>
      <p className="mb-3 px-1 text-xs text-slate-500">{filtered.length} booking{filtered.length === 1 ? '' : 's'}</p>

      {visible.length ? children(visible) : (
        <div className="rounded-2xl border border-[#E6E8EC] bg-white p-9 text-center">
          <p className="font-semibold text-slate-800">{emptyTitle}</p><p className="mt-1 text-sm text-slate-500">{emptyMessage}</p>
        </div>
      )}

      {filtered.length > pageSize && <div className="mt-4 flex items-center justify-between rounded-xl border border-[#E6E8EC] bg-white px-4 py-3 text-sm"><span className="text-slate-500">Page {safePage} of {pageCount}</span><div className="flex gap-2"><button type="button" disabled={safePage <= 1} onClick={() => setPage((value) => value - 1)} className="rounded-lg border px-3 py-1.5 font-semibold disabled:opacity-40">Previous</button><button type="button" disabled={safePage >= pageCount} onClick={() => setPage((value) => value + 1)} className="rounded-lg border px-3 py-1.5 font-semibold disabled:opacity-40">Next</button></div></div>}
    </div>
  );
};

export default BookingCollection;
