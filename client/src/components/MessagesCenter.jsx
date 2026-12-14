import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MessageCircle, Search, Send, Wifi, WifiOff } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { formatIndianDate } from '../utils/formatters';

const timeLabel = (date) => date ? `${formatIndianDate(date)} · ${new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(date))}` : '';
const getClientMessageId = () => globalThis.crypto?.randomUUID?.() || `msg-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;

export default function MessagesCenter({ role }) {
  const { user } = useAuth();
  const { socket, connected } = useSocket();
  const [searchParams, setSearchParams] = useSearchParams();
  const [conversations, setConversations] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [messages, setMessages] = useState([]);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef(null);
  const selectedId = searchParams.get('conversation') || '';
  const active = conversations.find((conversation) => conversation._id === selectedId);

  const loadConversations = useCallback(async () => {
    try {
      const { data } = await api.get('/conversations');
      setConversations(data?.data?.conversations || []);
      setError('');
    } catch (requestError) { setError(requestError.response?.data?.message || 'Could not load conversations.'); }
    finally { setLoading(false); }
  }, []);
  const loadBookings = useCallback(async () => {
    try { const { data } = await api.get('/bookings/my-bookings?limit=100'); setBookings(data?.bookings || []); }
    catch (requestError) { setError(requestError.response?.data?.message || 'Could not load booking contacts.'); }
  }, []);
  const loadMessages = useCallback(async (conversationId) => {
    if (!conversationId) { setMessages([]); return; }
    setMessagesLoading(true);
    try {
      const { data } = await api.get(`/conversations/${encodeURIComponent(conversationId)}/messages`);
      setMessages(data?.data?.messages || []);
      setConversations((current) => current.map((item) => item._id === conversationId ? { ...item, unreadCount: 0 } : item));
      setError('');
    } catch (requestError) { setError(requestError.response?.data?.message || 'Could not load this conversation.'); }
    finally { setMessagesLoading(false); }
  }, []);

  useEffect(() => { void loadConversations(); void loadBookings(); }, [loadConversations, loadBookings]);
  useEffect(() => { if (connected) void loadConversations(); if (selectedId) void loadMessages(selectedId); }, [connected, loadConversations, loadMessages, selectedId]);
  useEffect(() => {
    if (!socket) return undefined;
    const onSummary = (summary) => setConversations((current) => {
      const existing = current.some((item) => item._id === summary?._id);
      if (!existing) { void loadConversations(); return current; }
      return current.map((item) => item._id === summary._id ? { ...item, ...summary } : item);
    });
    const onRead = ({ conversationId }) => setConversations((current) => current.map((item) => item._id === conversationId ? { ...item, unreadCount: 0 } : item));
    socket.on('messages:conversation', onSummary);
    socket.on('messages:read', onRead);
    return () => { socket.off('messages:conversation', onSummary); socket.off('messages:read', onRead); };
  }, [socket, loadConversations]);
  useEffect(() => {
    if (!socket || !selectedId) return undefined;
    const onNewMessage = (payload) => {
      if (payload?.conversationId !== selectedId || !payload.message) return;
      setMessages((current) => current.some((message) => message._id === payload.message._id || message.clientMessageId === payload.message.clientMessageId) ? current : [...current, payload.message]);
      if (String(payload.message.receiverId) === String(user?._id)) void loadMessages(selectedId);
    };
    socket.on('messages:new', onNewMessage);
    socket.emit('messages:join', { conversationId: selectedId });
    return () => {
      socket.emit('messages:leave', { conversationId: selectedId });
      socket.off('messages:new', onNewMessage);
    };
  }, [socket, selectedId, user?._id, loadMessages]);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages]);

  const filteredConversations = useMemo(() => conversations.filter((item) => `${item.participant?.name || ''} ${item.booking?.serviceName || ''} ${item.bookingId || ''}`.toLowerCase().includes(search.toLowerCase())), [conversations, search]);
  const selectConversation = (id) => setSearchParams({ ...(role === 'customer' ? { section: 'messages' } : { tab: 'messages' }), conversation: id });
  const startConversation = async (bookingId) => {
    setError('');
    try {
      const { data } = await api.post('/conversations', { bookingId });
      const conversation = data?.data?.conversation;
      if (!conversation?._id) throw new Error('The server did not return a conversation.');
      setConversations((current) => [conversation, ...current.filter((item) => item._id !== conversation._id)]);
      selectConversation(conversation._id);
    } catch (requestError) { setError(requestError.response?.data?.message || requestError.message || 'Could not open this booking conversation.'); }
  };

  const transmit = (payload) => new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('Message delivery timed out. Retry safely.')), 8000);
    socket.emit('messages:send', payload, (result) => {
      window.clearTimeout(timer);
      if (result?.success) resolve(result.data?.message);
      else reject(new Error(result?.message || 'Message could not be sent.'));
    });
  });
  const send = async (event) => {
    event.preventDefault();
    if (!active || !draft.trim() || sending) return;
    const text = draft.trim();
    const payload = { conversationId: active._id, text, clientMessageId: getClientMessageId() };
    setSending(true); setError('');
    try {
      let message;
      if (connected && socket) {
        try { message = await transmit(payload); }
        catch (socketError) {
          if (!/timed out/.test(socketError.message)) throw socketError;
          const { data } = await api.post(`/conversations/${encodeURIComponent(active._id)}/messages`, payload);
          message = data?.data?.message;
        }
      } else {
        const { data } = await api.post(`/conversations/${encodeURIComponent(active._id)}/messages`, payload);
        message = data?.data?.message;
      }
      setMessages((current) => current.some((item) => item._id === message?._id) ? current : [...current, message]);
      setDraft(''); void loadConversations();
    } catch (requestError) { setError(requestError.response?.data?.message || requestError.message || 'Message could not be sent.'); }
    finally { setSending(false); }
  };

  const eligibleBookings = bookings.filter((booking) => role === 'customer' ? booking.provider : booking.customer);
  return <section className="mx-auto max-w-7xl" aria-label="Messages">
    <header className="mb-5"><p className="text-xs font-bold uppercase tracking-wide text-brand-blue">Private booking conversations</p><h2 className="mt-1 text-2xl font-bold">Messages</h2><p className="mt-1 text-sm text-slate-500">Message only the customer or professional assigned to one of your bookings.</p></header>
    {error && <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
    <div className="grid min-h-[560px] overflow-hidden rounded-2xl border border-[#E6E8EC] bg-white shadow-sm lg:grid-cols-[320px_minmax(0,1fr)]">
      <aside className={`border-b border-[#E6E8EC] lg:border-b-0 lg:border-r ${selectedId ? 'hidden lg:block' : ''}`}>
        <div className="border-b border-slate-100 p-4"><label className="relative block"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search conversations" aria-label="Search conversations" className="w-full rounded-xl border border-[#E6E8EC] py-2.5 pl-9 pr-3 text-sm outline-none focus:border-brand-green"/></label></div>
        {loading ? <p className="p-5 text-sm text-slate-500">Loading conversations…</p> : filteredConversations.length ? <div className="max-h-[470px] overflow-y-auto">{filteredConversations.map((conversation) => <button type="button" key={conversation._id} onClick={() => selectConversation(conversation._id)} className={`flex w-full items-center gap-3 border-b border-slate-100 p-4 text-left hover:bg-slate-50 ${selectedId === conversation._id ? 'bg-brand-green-soft/50' : ''}`}><div className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full bg-brand-blue-soft font-bold text-brand-blue">{conversation.participant?.avatar || conversation.participant?.profilePhoto ? <img src={conversation.participant.avatar || conversation.participant.profilePhoto} alt="" className="h-full w-full object-cover"/> : conversation.participant?.name?.[0]?.toUpperCase() || 'F'}</div><span className="min-w-0 flex-1"><span className="flex items-center justify-between gap-2"><b className="truncate text-sm">{conversation.participant?.name || 'FixNear participant'}</b>{conversation.unreadCount > 0 && <i className="min-w-5 rounded-full bg-brand-green-dark px-1.5 py-0.5 text-center text-[10px] font-bold not-italic text-white">{conversation.unreadCount}</i>}</span><small className="block truncate text-xs text-slate-500">{conversation.lastMessage || conversation.booking?.serviceName || 'Conversation started'}</small><small className="block truncate text-[10px] text-slate-400">{conversation.booking?.serviceName || 'Booking'} · {timeLabel(conversation.lastMessageAt)}</small></span></button>)}</div> : <div className="p-5 text-center"><MessageCircle size={23} className="mx-auto text-brand-blue"/><p className="mt-2 text-sm font-semibold">No conversations yet</p><p className="mt-1 text-xs text-slate-500">Open a conversation from one of your bookings.</p></div>}
        {eligibleBookings.length > 0 && <div className="border-t border-slate-100 p-4"><p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Your bookings</p><div className="max-h-44 space-y-2 overflow-y-auto">{eligibleBookings.map((booking) => <button type="button" key={booking._id} onClick={() => void startConversation(booking._id)} className="flex w-full items-center justify-between gap-2 rounded-lg bg-[#F5F7F5] px-3 py-2 text-left text-xs hover:bg-brand-green-soft"><span className="min-w-0 truncate">{booking.serviceName || booking.serviceCategory} · {booking.status?.replaceAll('_', ' ')}</span><MessageCircle size={14} className="shrink-0 text-brand-blue"/></button>)}</div></div>}
      </aside>
      <div className={`${selectedId ? '' : 'hidden lg:grid'} min-w-0 grid-rows-[auto_minmax(0,1fr)_auto]`}>
        {active ? <>
          <header className="flex items-center justify-between gap-3 border-b border-slate-100 p-4"><div className="min-w-0"><h3 className="truncate font-bold">{active.participant?.name || 'FixNear participant'}</h3><p className="truncate text-xs text-slate-500">{active.booking?.serviceName || active.booking?.serviceCategory || 'Booking conversation'} · Booking {active.booking?.status?.replaceAll('_', ' ') || 'status unavailable'} · Conversation {active.status}</p></div><span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold ${connected ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>{connected ? <Wifi size={12}/> : <WifiOff size={12}/>} {connected ? 'Live' : 'REST fallback'}</span></header>
          <div className="max-h-[390px] min-h-72 space-y-3 overflow-y-auto bg-[#F8FAF8] p-4" aria-live="polite">{messagesLoading ? <p className="text-center text-sm text-slate-500">Loading messages…</p> : messages.length ? messages.map((message) => { const own = String(message.senderId) === String(user?._id); return <div key={message._id || message.clientMessageId} className={`flex ${own ? 'justify-end' : 'justify-start'}`}><article className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 shadow-sm sm:max-w-[70%] ${own ? 'rounded-br-md bg-brand-green-dark text-white' : 'rounded-bl-md border border-[#E6E8EC] bg-white text-[#252B33]'}`}><p className="whitespace-pre-wrap break-words text-sm">{message.text}</p><time className={`mt-1 block text-right text-[10px] ${own ? 'text-white/75' : 'text-slate-400'}`}>{timeLabel(message.createdAt)}</time></article></div>; }) : <div className="grid h-full place-items-center text-center text-sm text-slate-500">No messages yet. Send a message to start this booking conversation.</div>}<div ref={bottomRef}/></div>
          <form onSubmit={send} className="flex items-end gap-2 border-t border-slate-100 p-3 sm:p-4"><textarea value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={4000} rows={1} aria-label="Write a message" placeholder="Write a message…" className="max-h-28 min-h-11 flex-1 resize-y rounded-xl border border-[#E6E8EC] px-3 py-2.5 text-sm outline-none focus:border-brand-green"/><button type="submit" disabled={sending || !draft.trim() || active.status !== 'open'} className="fn-primary-button inline-flex h-11 items-center gap-2 rounded-xl px-4 text-sm font-bold disabled:opacity-50"><Send size={15}/><span className="hidden sm:inline">{sending ? 'Sending…' : 'Send'}</span></button></form>
        </> : <div className="hidden place-items-center p-8 text-center lg:grid"><div><MessageCircle size={30} className="mx-auto text-brand-blue"/><p className="mt-3 font-semibold">Select a booking conversation</p><p className="mt-1 text-sm text-slate-500">Conversation access is limited to the booking participants.</p></div></div>}
      </div>
    </div>
  </section>;
}
