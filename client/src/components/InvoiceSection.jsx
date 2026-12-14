import { useEffect, useState } from 'react';
import { Download, FileText, LoaderCircle } from 'lucide-react';
import api from '../services/api';
import { formatINR, formatIndianDate } from '../utils/formatters';

const savePdf = (blob, invoiceNumber) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${invoiceNumber}.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const IssueInvoiceButton = ({ paymentId, invoiceNumber, onIssued }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const download = async () => {
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post(`/invoices/payments/${paymentId}/generate`);
      const invoice = data?.data?.invoice;
      if (!invoice?._id || !invoice.invoiceNumber) throw new Error('Invoice response was incomplete.');
      onIssued?.(invoice);
      const pdf = await api.get(`/invoices/${invoice._id}/pdf`, { responseType: 'blob' });
      savePdf(pdf.data, invoice.invoiceNumber);
    } catch (requestError) {
      setError(requestError.response?.data?.message || requestError.message || 'Invoice could not be downloaded.');
    } finally {
      setBusy(false);
    }
  };

  return <div className="mt-3">
    <button type="button" disabled={busy} onClick={() => void download()} className="fn-secondary-button inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold disabled:opacity-60">
      {busy ? <LoaderCircle size={14} className="animate-spin"/> : <Download size={14}/>} {busy ? 'Preparing invoice…' : invoiceNumber ? 'Download invoice PDF' : 'Generate / download invoice'}
    </button>
    {error && <p role="alert" className="mt-2 text-xs text-rose-700">{error}</p>}
  </div>;
};

const InvoiceSection = () => {
  const [invoices, setInvoices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api.get('/invoices?limit=100').then(({ data }) => {
      if (active) setInvoices(Array.isArray(data?.data?.invoices) ? data.data.invoices : []);
    }).catch((requestError) => {
      if (active) setError(requestError.response?.data?.message || 'Invoices could not be loaded.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  return <section aria-label="Invoices">
    <div className="mb-4"><p className="text-xs font-bold uppercase tracking-wide text-brand-green-dark">Your records</p><h2 className="mt-1 text-2xl font-bold">Invoices</h2><p className="mt-1 text-sm text-slate-500">Receipts are issued only after a final price is accepted and payment is confirmed.</p></div>
    {error && <p role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    {loading ? <div className="rounded-2xl border bg-white p-8 text-center text-sm text-slate-500">Loading invoices…</div> : invoices.length ? <div className="grid gap-3 md:grid-cols-2">{invoices.map((invoice) => <article key={invoice._id} className="rounded-2xl border border-[#E6E8EC] bg-white p-5"><div className="flex items-start justify-between gap-3"><div className="flex items-start gap-3"><FileText className="mt-0.5 text-brand-green-dark" size={19}/><div><h3 className="font-bold">{invoice.invoiceNumber}</h3><p className="mt-1 text-sm text-slate-600">{invoice.snapshot.service.name}</p><p className="mt-1 text-xs text-slate-500">Booking {invoice.bookingId} · {formatIndianDate(invoice.issuedAt)}</p></div></div><b className="whitespace-nowrap text-sm">{formatINR(invoice.totalAmountPaise / 100)}</b></div><IssueInvoiceButton paymentId={invoice.paymentId} invoiceNumber={invoice.invoiceNumber}/></article>)}</div> : <div className="rounded-2xl border border-dashed border-orange-200 bg-white p-9 text-center"><FileText className="mx-auto text-orange-500" size={25}/><h3 className="mt-3 font-bold">No invoices yet</h3><p className="mt-1 text-sm text-slate-500">When a completed job has an accepted final price and confirmed payment, you can issue its receipt from the booking payment panel.</p></div>}
  </section>;
};

export default InvoiceSection;
