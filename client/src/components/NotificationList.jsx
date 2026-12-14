import { Banknote, Bell, CheckCheck, CheckCircle2, Clock3, MapPin, MessageCircle, Play, Sparkles, XCircle } from 'lucide-react';
import { useNotifications } from '../context/NotificationContext';
import { formatIndianDate } from '../utils/formatters';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getNotificationDestination } from '../utils/notificationNavigation';

const iconFor = (type) => {
  if (type === 'booking_accepted') return <CheckCircle2 className="h-4 w-4 text-emerald-600" />;
  if (type === 'work_started') return <Play className="h-4 w-4 text-blue-600" />;
  if (type === 'work_completed') return <Sparkles className="h-4 w-4 text-brand-green-dark" />;
  if (type === 'booking_rejected' || type === 'booking_cancelled') return <XCircle className="h-4 w-4 text-rose-600" />;
  if (type === 'provider_on_the_way') return <Clock3 className="h-4 w-4 text-brand-green-dark" />;
  if (type === 'provider_arrived') return <MapPin className="h-4 w-4 text-emerald-600" />;
  if (type === 'message_received') return <MessageCircle className="h-4 w-4 text-brand-blue" />;
  if (type.startsWith('payment_')) return <Banknote className="h-4 w-4 text-brand-green-dark" />;
  if (type.startsWith('price_')) return <Banknote className="h-4 w-4 text-brand-green-dark" />;
  return <Bell className="h-4 w-4 text-brand-green-dark" />;
};

const NotificationList = ({ compact = false, onNavigate }) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const {
    notifications,
    unreadCount,
    loading,
    error,
    markNotificationRead,
    markAllNotificationsRead
  } = useNotifications();

  const handleRead = async (notification) => {
    if (!notification.isRead) {
      try { await markNotificationRead(notification._id); } catch { /* Context displays the error. */ }
    }
    onNavigate?.();
    navigate(getNotificationDestination({ role: user?.role, bookingId: notification.bookingId, type: notification.type }));
  };

  const handleReadAll = async () => {
    try { await markAllNotificationsRead(); } catch { /* Context displays the error. */ }
  };

  return (
    <section className={`overflow-hidden rounded-2xl border border-[#E6E8EC] bg-white ${compact ? '' : 'shadow-sm'}`}>
      <header className="flex items-center justify-between gap-3 border-b border-slate-100 bg-green-50/50 px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-slate-900">Notifications</h2>
          <p className="text-xs text-slate-500">{unreadCount ? `${unreadCount} unread` : 'You are all caught up'}</p>
        </div>
        {unreadCount > 0 && (
          <button type="button" onClick={handleReadAll} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-brand-blue hover:bg-brand-blue-soft">
            <CheckCheck size={15} /> Mark all read
          </button>
        )}
      </header>

      {error && <p role="alert" className="border-b border-red-100 bg-red-50 px-4 py-2 text-xs text-red-700">{error}</p>}
      <div className={compact ? 'max-h-[min(24rem,65vh)] overflow-y-auto divide-y divide-slate-100' : 'divide-y divide-slate-100'}>
        {loading && notifications.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">Loading notifications…</p>
        ) : notifications.length === 0 ? (
          <div className="p-8 text-center">
            <Bell className="mx-auto h-8 w-8 text-orange-400" />
            <p className="mt-2 text-sm font-semibold text-slate-800">No notifications yet</p>
            <p className="mt-1 text-xs text-slate-500">Booking updates will appear here.</p>
          </div>
        ) : notifications.map((item) => (
          <button
            key={item._id}
            type="button"
            onClick={() => void handleRead(item)}
            className={`flex w-full items-start gap-3 px-4 py-3.5 text-left transition hover:bg-green-50/60 ${item.isRead ? 'bg-white' : 'bg-[#F5F7F5]'}`}
          >
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-100 bg-white">
              {iconFor(item.type)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <span className="truncate text-sm font-semibold text-slate-900">{item.title}</span>
                {!item.isRead && <span className="h-2 w-2 shrink-0 rounded-full bg-brand-amber" aria-label="Unread" />}
              </span>
              <span className="mt-0.5 block text-xs leading-relaxed text-slate-600">{item.message}</span>
              <time className="mt-1 block text-[11px] text-slate-400" dateTime={item.createdAt}>{formatIndianDate(item.createdAt)}</time>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
};

export default NotificationList;
