import { useEffect, useState } from 'react';
import { CalendarDays, CircleDollarSign, FileText, RefreshCw } from 'lucide-react';
import api from '../services/api';
import { formatINR, formatIndianDate } from '../utils/formatters';

const money = (paise) => formatINR((Number(paise) || 0) / 100);

const ProviderEarnings = () => {
  const [range, setRange] = useState({ from: '', to: '' });
  const [appliedRange, setAppliedRange] = useState({ from: '', to: '' });
  const [summary, setSummary] = useState(null);
  const [earnings, setEarnings] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const params = { page: pagination.page, limit: 20, ...(appliedRange.from ? { from: appliedRange.from } : {}), ...(appliedRange.to ? { to: appliedRange.to } : {}) };
    Promise.all([
      api.get('/earnings/summary', { params }),
      api.get('/earnings', { params })
    ]).then(([summaryResult, historyResult]) => {
      if (!active) return;
      setSummary(summaryResult.data?.data?.summary || null);
      setEarnings(Array.isArray(historyResult.data?.data?.earnings) ? historyResult.data.data.earnings : []);
      setPagination(historyResult.data?.data?.pagination || { page: 1, pages: 1, total: 0 });
      setError('');
    }).catch((requestError) => {
      if (active) setError(requestError.response?.data?.message || 'Earnings could not be loaded.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [appliedRange, pagination.page]);

  const applyFilters = (event) => {
    event.preventDefault();
    setLoading(true);
    setPagination((current) => ({ ...current, page: 1 }));
    setAppliedRange({ ...range });
  };
  const goToPage = (page) => { setLoading(true); setPagination((current) => ({ ...current, page })); };

  const metrics = summary ? [
    ['Total gross revenue', summary.grossRevenuePaise],
    ['FixNear commission', summary.commissionTotalPaise],
    ['Net provider earnings', summary.netEarningsPaise],
    ['Pending settlement', summary.pendingSettlementPaise],
    ['Settled earnings', summary.settledEarningsPaise],
    ['Reversed gross amount', summary.reversedGrossPaise]
  ] : [];

  return <section aria-label="Provider earnings">
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wide text-brand-green-dark">Provider account</p><h2 className="mt-1 text-2xl font-bold">Earnings</h2><p className="mt-1 text-sm text-slate-500">Calculated from accepted final prices and confirmed payments. No bank transfer is initiated here.</p></div><span className="inline-flex items-center gap-2 rounded-full bg-orange-50 px-3 py-1.5 text-xs font-bold text-orange-800"><CircleDollarSign size={15}/> {summary?.completedPaidJobsCount || 0} paid completed jobs</span></div>
    {error && <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
    <form onSubmit={applyFilters} className="mb-5 flex flex-wrap items-end gap-3 rounded-2xl border border-[#E6E8EC] bg-white p-4">
      <label className="text-xs font-semibold text-slate-600">From<input type="date" value={range.from} onChange={(event) => setRange((current) => ({ ...current, from: event.target.value }))} className="field mt-1 min-w-40"/></label>
      <label className="text-xs font-semibold text-slate-600">To<input type="date" value={range.to} onChange={(event) => setRange((current) => ({ ...current, to: event.target.value }))} className="field mt-1 min-w-40"/></label>
      <button type="submit" disabled={loading} className="inline-flex items-center gap-2 rounded-xl bg-brand-green-dark px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60"><CalendarDays size={15}/>Apply dates</button>
      <button type="button" disabled={loading} onClick={() => { setRange({ from: '', to: '' }); setLoading(true); setPagination((current) => ({ ...current, page: 1 })); setAppliedRange({ from: '', to: '' }); }} className="inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold text-slate-700 disabled:opacity-60"><RefreshCw size={14}/>Clear</button>
      <p className="basis-full text-xs text-slate-500">Dates are interpreted in Asia/Kolkata.</p>
    </form>

    {loading && !summary ? <div className="rounded-2xl border bg-white p-8 text-center text-sm text-slate-500">Loading earnings…</div> : <>
      <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{metrics.map(([label, amount]) => <article key={label} className="rounded-2xl border border-[#E6E8EC] bg-white p-4 sm:p-5"><p className="text-sm text-slate-500">{label}</p><p className="mt-2 text-xl font-bold text-slate-900">{money(amount)}</p></article>)}</div>
      <div className="mb-3 flex items-end justify-between gap-3"><div><h3 className="text-lg font-bold">Earnings history</h3><p className="mt-1 text-xs text-slate-500">{pagination.total || 0} ledger entries · sorted newest first</p></div></div>
      {earnings.length ? <div className="space-y-3">{earnings.map((earning) => <article key={earning._id} className="rounded-2xl border border-[#E6E8EC] bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex flex-wrap items-center gap-2"><h4 className="font-bold">Booking {earning.bookingId}</h4><span className={`rounded-full px-2.5 py-1 text-[11px] font-bold capitalize ${earning.status === 'reversed' ? 'bg-rose-50 text-rose-700' : earning.status === 'settled' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>{earning.status.replaceAll('_', ' ')}</span></div><p className="mt-1 text-xs text-slate-500">{formatIndianDate(earning.createdAt)} · {earning.paymentMethod.toUpperCase()} · {earning.commissionRateBps / 100}% commission</p></div><strong className="text-lg">{money(earning.netProviderAmountPaise)}</strong></div>
        <div className="mt-4 grid gap-3 text-sm sm:grid-cols-3"><div><p className="text-xs text-slate-500">Gross job amount</p><b>{money(earning.grossAmountPaise)}</b></div><div><p className="text-xs text-slate-500">FixNear commission</p><b>{money(earning.commissionAmountPaise)}</b></div><div><p className="text-xs text-slate-500">Provider net</p><b>{money(earning.netProviderAmountPaise)}</b></div></div>
        {earning.invoiceId && <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-slate-500"><FileText size={13}/>Invoice {earning.invoiceId}</p>}
        {earning.settlement?.recordedAt && <div className="mt-3 rounded-lg bg-emerald-50 p-3 text-xs text-emerald-900"><b>Settlement recorded</b> · {formatIndianDate(earning.settlement.recordedAt)} · Ref: {earning.settlement.reference}<p className="mt-1">This record does not confirm that a bank transfer was initiated.</p></div>}
        {earning.reversal?.reversedAt && <p className="mt-3 rounded-lg bg-rose-50 p-3 text-xs text-rose-800">Reversed {formatIndianDate(earning.reversal.reversedAt)} · {earning.reversal.reason}</p>}
      </article>)}</div> : !loading && <div className="rounded-2xl border border-dashed border-orange-200 bg-white p-9 text-center"><CircleDollarSign className="mx-auto text-orange-500" size={25}/><h3 className="mt-3 font-bold">No eligible paid jobs in this date range</h3><p className="mt-1 text-sm text-slate-500">Pending, unverified, refunded, and historical hourly-rate payments are excluded.</p></div>}
      <div className="mt-4 flex items-center justify-between"><button type="button" disabled={loading || pagination.page <= 1} onClick={() => goToPage(pagination.page - 1)} className="rounded-lg border bg-white px-4 py-2 text-sm font-semibold disabled:opacity-50">Previous</button><span className="text-xs text-slate-500">Page {pagination.page || 1} of {pagination.pages || 1}</span><button type="button" disabled={loading || pagination.page >= pagination.pages} onClick={() => goToPage(pagination.page + 1)} className="rounded-lg border bg-white px-4 py-2 text-sm font-semibold disabled:opacity-50">Next</button></div>
    </>}
  </section>;
};

export default ProviderEarnings;
