import { useCallback, useEffect, useState } from 'react';
import { Banknote, CheckCircle2, CircleDollarSign, LoaderCircle } from 'lucide-react';
import api from '../services/api';
import { formatINR, formatIndianDate } from '../utils/formatters';
import { IssueInvoiceButton } from './InvoiceSection';

const STATUS_COPY = {
  pending: 'Payment is pending.',
  verification_pending: 'UPI reference submitted. Payment is pending trusted verification; submitting a reference does not confirm payment.',
  paid: 'Payment confirmed.',
  failed: 'The payment attempt failed. You can securely start a new Razorpay attempt below.',
  refunded: 'Payment is marked refunded.'
};

const loadRazorpayCheckout = () => new Promise((resolve, reject) => {
  if (window.Razorpay) return resolve(window.Razorpay);
  const existing = document.querySelector('script[data-fixnear-razorpay]');
  if (existing) {
    existing.addEventListener('load', () => resolve(window.Razorpay), { once: true });
    existing.addEventListener('error', () => reject(new Error('Razorpay Checkout could not be loaded.')), { once: true });
    return;
  }
  const script = document.createElement('script');
  script.src = 'https://checkout.razorpay.com/v1/checkout.js';
  script.async = true;
  script.dataset.fixnearRazorpay = 'true';
  script.onload = () => window.Razorpay ? resolve(window.Razorpay) : reject(new Error('Razorpay Checkout is unavailable.'));
  script.onerror = () => reject(new Error('Razorpay Checkout could not be loaded.'));
  document.body.appendChild(script);
});

const BookingPaymentPanel = ({ booking, role, onChanged }) => {
  const [details, setDetails] = useState(null);
  const [reference, setReference] = useState('');
  const [confirmedCash, setConfirmedCash] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [checkoutMessage, setCheckoutMessage] = useState('');
  const isCustomer = role === 'customer';

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get(`/payments/bookings/${booking._id}`);
      setDetails(data?.data || null);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Payment information could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [booking._id]);

  useEffect(() => { void load(); }, [load]);

  if (booking.status !== 'completed') return null;
  const payment = details?.payment;
  const latestRazorpayAttempt = payment?.razorpayAttempts?.[payment.razorpayAttempts.length - 1];
  const attemptUnresolved = ['creating', 'authorized', 'unknown'].includes(latestRazorpayAttempt?.status);
  const amountRupees = Number.isSafeInteger(details?.amount) ? details.amount / 100 : null;
  const amountLabel = details?.amountBasis === 'legacy_hourly_rate_reference'
    ? `${formatINR(amountRupees)} historical hourly-rate reference`
    : amountRupees === null ? 'Awaiting customer-approved final price' : `${formatINR(amountRupees)} accepted final price`;
  const finalPriceAccepted = details?.amountBasis === 'accepted_final_price';

  const runAction = async (action) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
      await load();
      onChanged?.();
    } catch (requestError) {
      await load();
      setError(requestError.response?.data?.message || 'Payment update failed. Please retry.');
    } finally {
      setBusy(false);
    }
  };

  const selectMethod = (paymentMethod) => runAction(async () => {
    await api.post(`/payments/bookings/${booking._id}/select`, { paymentMethod });
  });

  const submitReference = (event) => {
    event.preventDefault();
    if (!payment || busy) return;
    void runAction(() => api.post(`/payments/${payment._id}/upi/reference`, { transactionReferenceId: reference.trim() }));
  };

  const startRazorpayCheckout = () => runAction(async () => {
    setCheckoutMessage('');
    const orderResponse = await api.post(`/payments/bookings/${booking._id}/razorpay/order`);
    const order = orderResponse.data?.data;
    if (!order?.orderId || !order.keyId) throw new Error('Razorpay order response was incomplete.');
    const Razorpay = await loadRazorpayCheckout();
    await new Promise((resolve, reject) => {
      const checkout = new Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        name: 'FixNear',
        description: 'Completed service payment (test mode)',
        order_id: order.orderId,
        handler: async (response) => {
          try {
            await api.post(`/payments/${order.paymentId}/razorpay/verify`, response);
            setCheckoutMessage('Payment verified successfully.');
            resolve();
          } catch (verifyError) {
            reject(new Error(verifyError.response?.data?.message || 'Payment is not yet verified.'));
          }
        },
        modal: { ondismiss: () => { setCheckoutMessage('Checkout closed. Payment status was not changed.'); resolve(); } },
        theme: { color: '#ea580c' }
      });
      checkout.on('payment.failed', () => {
        setCheckoutMessage('Checkout reported a failed attempt. FixNear will enable a retry after the server confirms the failure.');
        resolve('failed');
      });
      checkout.open();
    });
    await load();
    onChanged?.();
  });

  return <section className="mt-4 rounded-2xl border border-[#E6E8EC] bg-white p-4 sm:p-5" aria-label="Booking payment">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h3 className="flex items-center gap-2 text-sm font-bold text-slate-900"><CircleDollarSign size={17} className="text-brand-green-dark"/>Payment</h3><p className="mt-1 text-sm font-semibold text-slate-800">{amountLabel}</p>{details?.amountBasis === 'legacy_hourly_rate_reference' ? <p className="mt-1 max-w-xl text-xs text-amber-800">This is an existing Phase 5.1 reference amount. It has been retained unchanged and is not reclassified as a customer-approved final price.</p> : !finalPriceAccepted && !payment ? <p className="mt-1 max-w-xl text-xs text-slate-500">The provider must submit a breakdown and the customer must explicitly approve it before a new payment can be selected.</p> : <p className="mt-1 max-w-xl text-xs text-slate-500">The accepted final price is locked. Payment confirmation still follows the selected cash or trusted UPI verification flow.</p>}</div>
      {payment && <span className="rounded-full bg-orange-50 px-3 py-1 text-xs font-bold capitalize text-orange-700">{payment.paymentStatus.replaceAll('_', ' ')}</span>}
    </div>

    {loading && <p className="mt-3 flex items-center gap-2 text-xs text-slate-500"><LoaderCircle size={14} className="animate-spin"/>Loading payment details…</p>}
    {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

    {!loading && details && isCustomer && !payment && finalPriceAccepted && <div className="mt-4 flex flex-wrap gap-2">
      <button type="button" disabled={busy || amountRupees === null} onClick={() => void selectMethod('cash')} className="inline-flex items-center gap-2 rounded-xl border border-orange-200 px-4 py-2.5 text-sm font-bold text-orange-800 hover:bg-orange-50 disabled:opacity-50"><Banknote size={16}/>Select Cash</button>
      <button type="button" disabled={busy || !details.upiConfigured || amountRupees === null} title={!details.upiConfigured ? 'UPI is not configured by FixNear yet.' : ''} onClick={() => void selectMethod('upi')} className="rounded-xl bg-brand-green-dark px-4 py-2.5 text-sm font-bold text-white hover:bg-brand-green-strong disabled:cursor-not-allowed disabled:opacity-50">Select UPI</button>
      {details.razorpayConfigured && <button type="button" disabled={busy || amountRupees === null} onClick={() => void startRazorpayCheckout()} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50">Pay with Razorpay (Test)</button>}
      {!details.upiConfigured && <p className="basis-full text-xs text-slate-500">UPI is unavailable until FixNear configures its merchant details.</p>}
    </div>}
    {checkoutMessage && <p role="status" className="mt-3 text-sm text-slate-600">{checkoutMessage}</p>}

    {!loading && payment && <div className="mt-3 space-y-2 text-sm">
      <p className="capitalize text-slate-700">Method: <b>{payment.paymentMethod}</b></p>
      <p role="status" className={payment.paymentStatus === 'failed' ? 'text-rose-700' : 'text-slate-700'}>{payment.paymentMethod === 'razorpay' && latestRazorpayAttempt?.status === 'unknown' ? 'The order creation result is unknown. Do not retry; contact FixNear support to reconcile it safely.' : payment.paymentMethod === 'razorpay' && attemptUnresolved ? 'This Razorpay attempt is still being reconciled. Do not start another payment until its final status is confirmed.' : payment.paymentMethod === 'razorpay' && payment.paymentStatus === 'failed' ? 'Razorpay confirmed that this attempt failed. You may retry securely.' : STATUS_COPY[payment.paymentStatus] || 'Payment status unavailable.'}</p>
      {isCustomer && payment.paymentMethod === 'razorpay' && payment.razorpayAttempts?.length > 0 && <div className="rounded-xl border border-slate-200 p-3"><p className="text-xs font-semibold text-slate-600">Payment attempts</p><ul className="mt-2 space-y-1.5">{payment.razorpayAttempts.map((attempt, index) => <li key={attempt.id} className="flex flex-wrap justify-between gap-x-3 text-xs text-slate-600"><span>Attempt {index + 1} · <span className="capitalize">{attempt.status}</span></span><span>{formatINR(attempt.amount / 100)} · {formatIndianDate(attempt.createdAt)}</span></li>)}</ul></div>}
      {payment.verification?.referenceSubmittedAt && <p className="text-xs text-slate-500">Reference submitted {formatIndianDate(payment.verification.referenceSubmittedAt)}.</p>}
      {payment.verification?.confirmedAt && <p className="text-xs text-slate-500">Receipt confirmed {formatIndianDate(payment.verification.confirmedAt)}.</p>}
      {isCustomer && payment.paymentMethod === 'upi' && details.merchant && <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs font-semibold text-slate-500">Pay to configured FixNear merchant</p><p className="mt-1 font-bold text-slate-900">{details.merchant.name}</p><code className="text-sm text-orange-800">{details.merchant.vpa}</code></div>}
      {isCustomer && payment.paymentMethod === 'upi' && payment.paymentStatus === 'pending' && <form onSubmit={submitReference} className="space-y-2 rounded-xl border border-slate-200 p-3"><label className="block text-xs font-semibold text-slate-600">UPI transaction/reference ID<input required minLength={6} maxLength={100} pattern="[A-Za-z0-9_-]{6,100}" autoComplete="off" value={reference} onChange={(event) => setReference(event.target.value)} className="field mt-1"/></label><button type="submit" disabled={busy} className="rounded-lg bg-brand-green-dark px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{busy ? 'Submitting…' : 'Submit for verification'}</button><p className="text-xs text-slate-500">A reference ID is not proof of payment. FixNear will keep this pending until a configured verifier confirms it.</p></form>}
      {!isCustomer && payment.paymentMethod === 'cash' && payment.paymentStatus === 'pending' && <div className="rounded-xl border border-slate-200 p-3"><label className="flex items-start gap-2 text-sm text-slate-700"><input type="checkbox" checked={confirmedCash} onChange={(event) => setConfirmedCash(event.target.checked)} className="mt-0.5 accent-brand-green-dark"/>I explicitly confirm that I received the agreed cash payment.</label><button type="button" disabled={busy || !confirmedCash} onClick={() => void runAction(() => api.patch(`/payments/${payment._id}/cash/confirm`, { confirmReceived: true }))} className="mt-3 rounded-lg bg-brand-green-dark px-4 py-2 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50">{busy ? 'Confirming…' : 'Confirm cash received'}</button></div>}
      {payment.paymentStatus === 'verification_pending' && payment.verification?.note && <p className="text-xs text-slate-500">{payment.verification.note}</p>}
      {isCustomer && payment.paymentMethod === 'razorpay' && ['pending', 'authorized'].includes(latestRazorpayAttempt?.status) && <button type="button" disabled={busy} onClick={() => void runAction(() => api.post(`/payments/${payment._id}/razorpay/reconcile`))} className="rounded-xl border border-brand-blue/20 px-4 py-2.5 text-sm font-semibold text-brand-blue hover:bg-brand-blue-soft disabled:opacity-50">{busy ? 'Checking gateway status…' : 'Refresh payment status'}</button>}
      {isCustomer && payment.paymentMethod === 'razorpay' && payment.paymentStatus === 'pending' && !attemptUnresolved && (!latestRazorpayAttempt || latestRazorpayAttempt.status === 'pending') && <button type="button" disabled={busy} onClick={() => void startRazorpayCheckout()} className="rounded-xl bg-brand-green-dark px-4 py-2.5 text-sm font-bold text-white hover:bg-brand-green-strong disabled:opacity-50">Continue Razorpay test checkout</button>}
      {isCustomer && payment.paymentMethod === 'razorpay' && payment.paymentStatus === 'failed' && <button type="button" disabled={busy} onClick={() => void startRazorpayCheckout()} className="rounded-xl bg-brand-green-dark px-4 py-2.5 text-sm font-bold text-white hover:bg-brand-green-strong disabled:cursor-not-allowed disabled:opacity-50">{busy ? 'Starting secure retry…' : `Retry Payment · ${formatINR(payment.amount / 100)}`}</button>}
      {payment.paymentStatus === 'paid' && payment.amountBasis === 'accepted_final_price' && <IssueInvoiceButton paymentId={payment._id} onIssued={() => onChanged?.()}/>}
    </div>}
    {!loading && !details && !error && <p className="mt-3 text-sm text-slate-500">Payment details are unavailable for this booking.</p>}
    {busy && <span className="sr-only" role="status">Saving payment update</span>}
    {payment?.paymentStatus === 'paid' && <CheckCircle2 className="sr-only" aria-label="Payment confirmed"/>}
  </section>;
};

export default BookingPaymentPanel;
