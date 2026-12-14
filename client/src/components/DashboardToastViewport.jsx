import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Banknote, Bell, CalendarDays, FileText, MessageCircle, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';
import { getNotificationDestination } from '../utils/notificationNavigation';
import { formatIndianDate } from '../utils/formatters';

const iconFor = (toast) => {
  if (toast.kind === 'message') return MessageCircle;
  if (toast.type === 'message_received') return MessageCircle;
  if (toast.type?.startsWith('payment_')) return Banknote;
  if (toast.type?.startsWith('invoice_')) return FileText;
  if (toast.type?.includes('booking') || toast.bookingId) return CalendarDays;
  return Bell;
};

export default function DashboardToastViewport() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { toasts, dismissToast, markNotificationRead } = useNotifications();
  const visible = toasts.slice(0, 3);
  const visibleToastIds = visible.map((toast) => toast.id).join('|');

  useEffect(() => {
    const timers = visible.map((toast) => window.setTimeout(() => dismissToast(toast.id), 5000));
    return () => timers.forEach(window.clearTimeout);
  // Avoid restarting the five-second lifetime on unrelated provider renders.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleToastIds, dismissToast]);

  const openToast = async (toast) => {
    dismissToast(toast.id);
    if (toast.notificationId) {
      try { await markNotificationRead(toast.notificationId); } catch { /* The notification remains available in the notification center. */ }
    }
    navigate(getNotificationDestination({ role: user?.role, ...toast }));
  };

  return <div aria-live="polite" aria-label="Recent updates" className="pointer-events-none fixed right-3 top-3 z-[100] flex w-[min(24rem,calc(100vw-1.5rem))] flex-col gap-2 sm:right-5 sm:top-5">
    {visible.map((toast) => {
      const Icon = iconFor(toast);
      return <article key={toast.id} className="pointer-events-auto flex items-start gap-3 rounded-2xl border border-[#E6E8EC] bg-white p-4 shadow-xl">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-green-soft text-brand-green-dark"><Icon size={18}/></span>
        <button type="button" onClick={() => void openToast(toast)} className="min-w-0 flex-1 text-left">
          <span className="block truncate text-sm font-bold text-[#252B33]">{toast.title}</span>
          <span className="mt-0.5 line-clamp-2 block text-xs leading-relaxed text-slate-600">{toast.message}</span>
          <time className="mt-1 block text-[10px] text-slate-400" dateTime={toast.createdAt}>{formatIndianDate(toast.createdAt)}</time>
        </button>
        <button type="button" aria-label="Dismiss notification" onClick={() => dismissToast(toast.id)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X size={16}/></button>
      </article>;
    })}
  </div>;
}
