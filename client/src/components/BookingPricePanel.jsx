import { useState } from 'react';
import { BadgeCheck, CircleDollarSign, LoaderCircle, PencilLine } from 'lucide-react';
import api from '../services/api';
import { formatINR, formatIndianDate } from '../utils/formatters';

const initialDraft = { labor: '', material: '', additional: '0', discount: '0', additionalDescription: '' };
const draftFromProposal = (proposal) => proposal ? ({
  labor: (proposal.laborPaise / 100).toFixed(2),
  material: (proposal.materialPaise / 100).toFixed(2),
  additional: (proposal.additionalPaise / 100).toFixed(2),
  discount: (proposal.discountPaise / 100).toFixed(2),
  additionalDescription: proposal.additionalDescription || ''
}) : initialDraft;
const rupeesToPaise = (value) => {
  const text = String(value).trim();
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(text)) return null;
  const amount = Number(text);
  return Number.isSafeInteger(Math.round(amount * 100)) ? Math.round(amount * 100) : null;
};
const money = (paise) => formatINR(Number(paise) / 100);

const BookingPricePanel = ({ booking, role, onChanged }) => {
  const [record, setRecord] = useState(booking);
  const [draft, setDraft] = useState(() => draftFromProposal(booking.priceProposals?.at(-1)));
  const [revisionReason, setRevisionReason] = useState('');
  const [revisionOpen, setRevisionOpen] = useState(false);
  const [acceptConfirmed, setAcceptConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const isCustomer = role === 'customer';
  const proposals = record.priceProposals || [];
  const current = proposals.at(-1);
  const accepted = record.acceptedPrice;

  if (booking.status !== 'completed') return null;

  const refresh = async () => {
    setLoading(true);
    try {
      const { data } = await api.get(`/bookings/${booking._id}`);
      setRecord(data?.booking || booking);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not refresh the price proposal.');
    } finally { setLoading(false); }
  };

  const perform = async (action) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
      await refresh();
      await onChanged?.();
      setAcceptConfirmed(false);
      setRevisionOpen(false);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Price update failed. Refresh and try again.');
    } finally { setBusy(false); }
  };

  const submitProposal = (event) => {
    event.preventDefault();
    const laborPaise = rupeesToPaise(draft.labor);
    const materialPaise = rupeesToPaise(draft.material || '0');
    const additionalPaise = rupeesToPaise(draft.additional || '0');
    const discountPaise = rupeesToPaise(draft.discount || '0');
    if ([laborPaise, materialPaise, additionalPaise, discountPaise].some((amount) => amount === null)) {
      setError('Enter valid rupee amounts with up to two decimal places.');
      return;
    }
    void perform(() => api.post(`/bookings/${booking._id}/price-proposals`, {
      laborPaise, materialPaise, additionalPaise, discountPaise,
      additionalDescription: draft.additionalDescription.trim()
      // The backend calculates totalPaise; no total is submitted here.
    }));
  };

  const acceptPrice = (event) => {
    event.preventDefault();
    if (!current || !acceptConfirmed) return;
    void perform(() => api.patch(`/bookings/${booking._id}/price-proposals/${current.version}/accept`));
  };

  const requestRevision = (event) => {
    event.preventDefault();
    if (!current) return;
    void perform(() => api.patch(`/bookings/${booking._id}/price-proposals/${current.version}/revision`, { reason: revisionReason.trim() }));
  };

  return <section className="mt-4 rounded-2xl border border-[#E6E8EC] bg-white p-4 sm:p-5" aria-label="Final job price">
    <header className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="flex items-center gap-2 text-sm font-bold text-slate-900"><CircleDollarSign size={17} className="text-brand-green-dark"/>Final job price</h3><p className="mt-1 text-xs text-slate-500">Provider proposals are calculated in paise and require the customer’s explicit approval.</p></div>{accepted && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700"><BadgeCheck size={14}/>Price accepted</span>}</header>
    {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
    {accepted && <div className="mt-4 rounded-xl border border-emerald-100 bg-emerald-50/60 p-3"><p className="text-xs font-semibold text-emerald-800">Locked final job amount</p><p className="mt-1 text-xl font-bold text-slate-900">{money(accepted.amountPaise)}</p><p className="mt-1 text-xs text-slate-600">Accepted {formatIndianDate(accepted.acceptedAt)} · Proposal {accepted.proposalVersion}</p></div>}

    {proposals.length > 0 && <div className="mt-4 space-y-3"><h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">Proposal history</h4>{proposals.map((proposal) => <article key={proposal.version} className="rounded-xl border border-slate-200 p-3"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-sm font-bold text-slate-800">Proposal {proposal.version}</p><p className="text-xs text-slate-500">Submitted {formatIndianDate(proposal.submittedAt)}</p></div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold capitalize text-slate-600">{proposal.customerResponse?.replaceAll('_', ' ')}</span></div><dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs sm:grid-cols-4"><div><dt className="text-slate-500">Labor</dt><dd className="font-semibold">{money(proposal.laborPaise)}</dd></div><div><dt className="text-slate-500">Materials</dt><dd className="font-semibold">{money(proposal.materialPaise)}</dd></div><div><dt className="text-slate-500">Additional</dt><dd className="font-semibold">{money(proposal.additionalPaise)}</dd></div><div><dt className="text-slate-500">Discount</dt><dd className="font-semibold">−{money(proposal.discountPaise)}</dd></div></dl>{proposal.additionalDescription && <p className="mt-2 text-xs text-slate-600">Additional charges: {proposal.additionalDescription}</p>}<p className="mt-3 border-t pt-2 text-sm font-bold text-slate-900">Proposal total · {money(proposal.totalPaise)}</p>{proposal.revisionReason && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">Customer revision request: {proposal.revisionReason}</p>}{proposal.respondedAt && <p className="mt-1 text-[11px] text-slate-500">Response {formatIndianDate(proposal.respondedAt)}</p>}</article>)}</div>}

    {isCustomer && !accepted && current?.customerResponse === 'pending' && <div className="mt-4 space-y-3 rounded-xl bg-green-50/60 p-3"><label className="flex items-start gap-2 text-sm text-slate-700"><input type="checkbox" checked={acceptConfirmed} onChange={(event) => setAcceptConfirmed(event.target.checked)} className="mt-0.5 accent-brand-green-dark"/>I reviewed the breakdown and approve this final job amount.</label><div className="flex flex-wrap gap-2"><button type="button" disabled={busy || !acceptConfirmed} onClick={acceptPrice} className="rounded-lg bg-brand-green-dark px-4 py-2 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50">{busy ? 'Saving…' : 'Accept final price'}</button><button type="button" disabled={busy} onClick={() => setRevisionOpen((open) => !open)} className="rounded-lg border border-orange-200 px-4 py-2 text-xs font-bold text-orange-800 disabled:opacity-50">Request revision</button></div>{revisionOpen && <form onSubmit={requestRevision} className="space-y-2"><label className="block text-xs font-semibold text-slate-600">Reason for revision<textarea required minLength={3} maxLength={500} value={revisionReason} onChange={(event) => setRevisionReason(event.target.value)} className="field mt-1 min-h-20"/></label><button type="submit" disabled={busy} className="rounded-lg border border-orange-300 bg-white px-4 py-2 text-xs font-bold text-orange-800 disabled:opacity-50">{busy ? 'Sending…' : 'Send revision request'}</button></form>}</div>}
    {isCustomer && !accepted && (!current || current.customerResponse !== 'pending') && <p className="mt-3 text-sm text-slate-600">{current?.customerResponse === 'revision_requested' ? 'Your revision request is with the provider.' : current?.customerResponse === 'superseded' ? 'The provider is preparing an updated proposal.' : 'Waiting for the provider to submit a final price proposal.'}</p>}

    {!isCustomer && accepted && <p className="mt-3 text-sm text-slate-600">The customer accepted proposal {accepted.proposalVersion}. This amount cannot be edited through ordinary proposal updates.</p>}
    {!isCustomer && !accepted && <form onSubmit={submitProposal} className="mt-4 space-y-3 rounded-xl border border-slate-200 p-3"><div className="flex items-center gap-2"><PencilLine size={15} className="text-brand-green-dark"/><h4 className="text-sm font-bold">{current ? 'Edit or revise proposal' : 'Submit final price'}</h4></div><div className="grid gap-3 sm:grid-cols-2"><AmountField label="Labor charges (₹)" value={draft.labor} onChange={(labor) => setDraft((state) => ({ ...state, labor }))} required/><AmountField label="Material charges (₹)" value={draft.material} onChange={(material) => setDraft((state) => ({ ...state, material }))}/><AmountField label="Additional charges (₹)" value={draft.additional} onChange={(additional) => setDraft((state) => ({ ...state, additional }))}/><AmountField label="Discount (₹)" value={draft.discount} onChange={(discount) => setDraft((state) => ({ ...state, discount }))}/></div><label className="block text-xs font-semibold text-slate-600">Description of additional charges<textarea maxLength={500} value={draft.additionalDescription} onChange={(event) => setDraft((state) => ({ ...state, additionalDescription: event.target.value }))} className="field mt-1 min-h-16" placeholder="Required when additional charges are above ₹0"/></label><button type="submit" disabled={busy || Boolean(accepted)} className="rounded-lg bg-brand-green-dark px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50">{busy ? 'Submitting…' : current ? 'Submit revised proposal' : 'Submit price proposal'}</button>{current?.customerResponse === 'revision_requested' && <p className="text-xs text-amber-800">Customer requested a revision. Their reason is shown in the proposal history above.</p>}</form>}
    {loading && <p className="mt-3 flex items-center gap-2 text-xs text-slate-500"><LoaderCircle size={14} className="animate-spin"/>Refreshing proposal…</p>}
  </section>;
};

function AmountField({ label, value, onChange, required = false }) {
  return <label className="block text-xs font-semibold text-slate-600">{label}<input type="number" min="0" max="1000000" step="0.01" required={required} value={value} onChange={(event) => onChange(event.target.value)} className="field mt-1"/></label>;
}

export default BookingPricePanel;
