import { useEffect, useMemo, useRef, useState } from 'react';
import { Bot, CheckCircle2, CircleHelp, LoaderCircle, MessageCircle, RefreshCw, Send, Ticket, Trash2 } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { formatIndianDate } from '../utils/formatters';

const TICKET_CATEGORIES = [
  ['booking', 'Booking or cancellation'], ['provider', 'Provider or service'], ['tracking', 'Live tracking or arrival'],
  ['pricing', 'Pricing'], ['payment', 'Payment or invoice'], ['refund', 'Refund'], ['account', 'Account or profile'], ['technical', 'Technical issue'], ['general', 'Other']
];

const SupportCenter = ({ role }) => {
  const { user } = useAuth();
  const storageKey = `fixnear_support_chat_${role}_${user?._id || user?.id || 'account'}`;
  const greeting = role === 'provider'
    ? 'Hi! I can help with booking requests, job status, GPS and arrival confirmation, pricing, earnings, commission, settlements, profile, and availability.'
    : 'Hi! I can help with bookings, cancellations, provider tracking, pricing, payments, invoices, refunds, service discovery, and your account.';
  const [messages, setMessages] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
      return Array.isArray(saved) && saved.length ? saved : [{ role: 'assistant', content: greeting, id: 'greeting' }];
    } catch { return [{ role: 'assistant', content: greeting, id: 'greeting' }]; }
  });
  const [draft, setDraft] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState('');
  const [tickets, setTickets] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [ticketCategory, setTicketCategory] = useState('general');
  const [ticketDescription, setTicketDescription] = useState('');
  const [ticketBookingId, setTicketBookingId] = useState('');
  const [ticketBusy, setTicketBusy] = useState(false);
  const [ticketError, setTicketError] = useState('');
  const [ticketNotice, setTicketNotice] = useState('');
  const [ticketsLoading, setTicketsLoading] = useState(true);
  const bottomRef = useRef(null);
  const suggestions = role === 'provider'
    ? ['How do I accept a booking request?', 'Why is GPS sharing unavailable?', 'How is provider commission calculated?', 'Where can I check my earnings?']
    : ['How do I cancel a booking?', 'Why can’t I see my provider’s location?', 'How do I check a payment or invoice?', 'How can I request a refund?'];

  const loadTickets = async () => {
    setTicketsLoading(true);
    try {
      const [{ data: ticketData }, { data: bookingData }] = await Promise.all([
        api.get('/support/tickets?limit=30'), api.get('/bookings/my-bookings?limit=100')
      ]);
      setTickets(ticketData?.data?.tickets || []);
      setBookings(bookingData?.bookings || []);
    } catch (error) {
      setTicketError(error.response?.data?.message || 'Support requests could not be loaded.');
    } finally { setTicketsLoading(false); }
  };

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
      setMessages(Array.isArray(saved) && saved.length ? saved : [{ role: 'assistant', content: greeting, id: 'greeting' }]);
    } catch { setMessages([{ role: 'assistant', content: greeting, id: 'greeting' }]); }
    void loadTickets();
  // This effect intentionally scopes chat history to the authenticated role/account.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  useEffect(() => {
    const persistable = messages.filter((message) => message.id !== 'greeting');
    try { localStorage.setItem(storageKey, JSON.stringify(persistable.slice(-40))); } catch { /* Private browsing may disable local storage. */ }
    bottomRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [messages, storageKey]);

  const sendMessage = async (content = draft, retryMessageId = null) => {
    const message = String(content || '').trim();
    if (!message || chatBusy) return;
    const conversation = messages.filter((item) => item.id !== 'greeting' && item.id !== retryMessageId);
    const previous = conversation.slice(-18).map(({ role: messageRole, content: text }) => ({ role: messageRole, content: text }));
    if (!retryMessageId) setMessages((current) => [...current, { role: 'user', content: message, id: `${Date.now()}-user` }]);
    setDraft(''); setChatError(''); setChatBusy(true);
    try {
      const { data } = await api.post('/support/chat', { message, history: previous });
      const reply = data?.data?.reply;
      if (typeof reply !== 'string' || !reply.trim()) throw new Error('The AI assistant returned an empty reply.');
      setMessages((current) => [...current, { role: 'assistant', content: reply.trim(), id: `${Date.now()}-assistant` }]);
    } catch (error) {
      setChatError(error.response?.data?.message || error.message || 'AI support is temporarily unavailable. Try again, or submit a support request.');
    } finally { setChatBusy(false); }
  };

  const clearConversation = () => {
    const reset = [{ role: 'assistant', content: greeting, id: 'greeting' }];
    setMessages(reset); setChatError('');
    try { localStorage.removeItem(storageKey); } catch { /* Conversation is also cleared from component state. */ }
  };

  const submitTicket = async (event) => {
    event.preventDefault();
    if (ticketBusy) return;
    setTicketBusy(true); setTicketError(''); setTicketNotice('');
    try {
      const { data } = await api.post('/support/tickets', {
        category: ticketCategory, description: ticketDescription.trim(), ...(ticketBookingId ? { bookingId: ticketBookingId } : {})
      });
      const ticket = data?.data?.ticket;
      if (!ticket?._id) throw new Error('The server did not confirm the support request.');
      setTickets((current) => [ticket, ...current]); setTicketDescription(''); setTicketBookingId('');
      setTicketNotice(`Support request ${ticket.ticketNumber || ticket._id.slice(-8)} was submitted.`);
    } catch (error) {
      setTicketError(error.response?.data?.message || error.message || 'Support request was not submitted. Please retry.');
    } finally { setTicketBusy(false); }
  };

  const bookingLabel = useMemo(() => new Map(bookings.map((booking) => [String(booking._id), `${booking.serviceName || booking.serviceCategory?.replaceAll('_', ' ')} · ${String(booking._id).slice(-8)} · ${booking.status?.replaceAll('_', ' ')}`])), [bookings]);

  return <section className="space-y-5" aria-label={`${role} help and AI support`}>
    <header><p className="text-xs font-bold uppercase tracking-wide text-brand-blue">FIXNEAR CARE</p><h2 className="mt-1 text-2xl font-bold">Help & AI Support</h2><p className="mt-1 text-sm text-slate-500">Ask about your FixNear account or send a support request to the team.</p></header>
    <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(320px,.75fr)]">
      <section className="flex min-h-[610px] min-w-0 flex-col overflow-hidden rounded-2xl border border-[#E6E8EC] bg-white shadow-sm" aria-label="AI support chat">
        <div className="flex items-center justify-between gap-3 border-b border-[#E6E8EC] px-4 py-4 sm:px-5"><div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-green-soft text-brand-green-dark"><Bot size={21}/></span><div><h3 className="font-bold">FixNear AI Assistant</h3><p className="text-xs text-slate-500">{role === 'provider' ? 'Provider support' : 'Customer support'}</p></div></div><button type="button" onClick={clearConversation} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold text-slate-500 hover:bg-slate-50" title="Clear conversation"><Trash2 size={14}/> <span className="hidden sm:inline">Clear chat</span></button></div>
        <div className="flex-1 space-y-4 overflow-y-auto bg-[#FBFCFB] p-4 sm:p-5" aria-live="polite">
          {messages.map((message) => <div key={message.id} className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}><div className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm leading-relaxed ${message.role === 'user' ? 'rounded-br-md bg-brand-green-dark text-white' : 'rounded-bl-md border border-[#E6E8EC] bg-white text-[#252B33] shadow-sm'}`}>{message.content}</div></div>)}
          {chatBusy && <div className="flex justify-start"><div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-md border border-[#E6E8EC] bg-white px-4 py-3 text-sm text-slate-500"><LoaderCircle size={16} className="animate-spin"/>Assistant is checking…</div></div>}
          {chatError && <div role="alert" className="ml-auto max-w-[90%] rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><p>{chatError}</p><button type="button" disabled={chatBusy} onClick={() => { const last = [...messages].reverse().find((item) => item.role === 'user'); if (last) void sendMessage(last.content, last.id); }} className="mt-2 inline-flex items-center gap-1 font-bold text-brand-blue"><RefreshCw size={13}/>Retry</button></div>}
          <div ref={bottomRef}/>
        </div>
        {messages.length <= 1 && <div className="border-t border-[#E6E8EC] px-4 py-3"><p className="mb-2 text-xs font-semibold text-slate-500">Suggested questions</p><div className="flex flex-wrap gap-2">{suggestions.map((suggestion) => <button key={suggestion} type="button" onClick={() => void sendMessage(suggestion)} disabled={chatBusy} className="rounded-full border border-[#E6E8EC] bg-white px-3 py-2 text-left text-xs text-slate-600 hover:border-brand-green hover:text-brand-green-dark disabled:opacity-50">{suggestion}</button>)}</div></div>}
        <form onSubmit={(event) => { event.preventDefault(); void sendMessage(); }} className="flex items-end gap-2 border-t border-[#E6E8EC] bg-white p-3 sm:p-4"><label className="sr-only" htmlFor={`support-chat-${role}`}>Type your question</label><textarea id={`support-chat-${role}`} value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void sendMessage(); } }} maxLength={2000} rows={1} placeholder="Ask a FixNear question…" className="max-h-32 min-h-11 flex-1 resize-y rounded-xl border border-[#E6E8EC] bg-[#F5F7F5] px-3 py-3 text-sm outline-none focus:border-brand-green"/><button type="submit" disabled={chatBusy || !draft.trim()} aria-label="Send message" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-green-dark text-white hover:bg-brand-green-strong disabled:cursor-not-allowed disabled:opacity-50">{chatBusy ? <LoaderCircle size={18} className="animate-spin"/> : <Send size={17}/>}</button></form>
        <p className="border-t border-slate-100 px-4 py-2 text-[10px] text-slate-400">AI responses can be incomplete. Verify booking or payment status in your dashboard.</p>
      </section>

      <div className="space-y-5">
        <section className="rounded-2xl border border-[#E6E8EC] bg-white p-4 shadow-sm sm:p-5"><div className="mb-4 flex items-center gap-2"><Ticket size={18} className="text-brand-blue"/><div><h3 className="font-bold">Contact human support</h3><p className="text-xs text-slate-500">Create a request and track its status.</p></div></div>
          {ticketError && <p role="alert" className="mb-3 rounded-lg bg-rose-50 p-2.5 text-xs text-rose-700">{ticketError}</p>}{ticketNotice && <p role="status" className="mb-3 flex items-center gap-2 rounded-lg bg-emerald-50 p-2.5 text-xs font-semibold text-emerald-800"><CheckCircle2 size={15}/>{ticketNotice}</p>}
          <form onSubmit={submitTicket} className="space-y-3"><label className="block text-xs font-semibold text-slate-600">Issue category<select value={ticketCategory} onChange={(event) => setTicketCategory(event.target.value)} className="field mt-1 w-full">{TICKET_CATEGORIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
            <label className="block text-xs font-semibold text-slate-600">Related booking (optional)<select value={ticketBookingId} onChange={(event) => setTicketBookingId(event.target.value)} className="field mt-1 w-full"><option value="">No booking selected</option>{bookings.map((booking) => <option key={booking._id} value={booking._id}>{bookingLabel.get(String(booking._id))}</option>)}</select></label>
            <label className="block text-xs font-semibold text-slate-600">Describe the issue<textarea required minLength={10} maxLength={2000} value={ticketDescription} onChange={(event) => setTicketDescription(event.target.value)} rows={4} placeholder="Tell us what happened and how we can help…" className="field mt-1 w-full resize-y"/></label>
            <button type="submit" disabled={ticketBusy || ticketDescription.trim().length < 10} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-blue px-4 py-2.5 text-sm font-bold text-white hover:opacity-90 disabled:opacity-50">{ticketBusy ? <><LoaderCircle size={16} className="animate-spin"/>Submitting…</> : <><MessageCircle size={16}/>Submit support request</>}</button>
          </form>
        </section>
        <section className="rounded-2xl border border-[#E6E8EC] bg-white p-4 shadow-sm sm:p-5"><div className="mb-3 flex items-center justify-between gap-2"><div className="flex items-center gap-2"><CircleHelp size={17} className="text-brand-green-dark"/><h3 className="font-bold">Your support requests</h3></div><button type="button" onClick={() => void loadTickets()} className="rounded-lg p-2 text-slate-500 hover:bg-slate-50" aria-label="Refresh support requests"><RefreshCw size={15}/></button></div>
          {ticketsLoading ? <p className="py-5 text-center text-sm text-slate-500">Loading requests…</p> : tickets.length ? <div className="space-y-3">{tickets.map((ticket) => <article key={ticket._id} className="rounded-xl border border-[#E6E8EC] p-3"><div className="flex items-start justify-between gap-2"><div><p className="text-xs font-bold text-brand-blue">{ticket.ticketNumber || `Request ${ticket._id.slice(-8)}`}</p><h4 className="mt-1 text-sm font-semibold capitalize">{ticket.category?.replaceAll('_', ' ')}</h4></div><span className="rounded-full bg-brand-green-soft px-2.5 py-1 text-[10px] font-bold capitalize text-brand-green-dark">{ticket.status?.replaceAll('_', ' ')}</span></div><p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-slate-600">{ticket.description}</p>{ticket.createdAt && <p className="mt-2 text-[10px] text-slate-400">Submitted {formatIndianDate(ticket.createdAt)}</p>}{ticket.replies?.length > 0 && <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">{ticket.replies.map((reply, index) => <p key={reply._id || index} className="rounded-lg bg-[#F5F7F5] p-2 text-xs text-slate-600"><b className="capitalize">{reply.authorRole || 'Support'}:</b> {reply.message}</p>)}</div>}</article>)}</div> : <p className="rounded-xl bg-[#F5F7F5] p-4 text-center text-sm text-slate-500">No support requests yet. Submit one above if you need a person to follow up.</p>}
        </section>
      </div>
    </div>
  </section>;
};

export default SupportCenter;
