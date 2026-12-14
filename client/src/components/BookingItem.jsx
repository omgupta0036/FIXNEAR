import { useRef, useState } from 'react';
import {
  Clock,
  CheckCircle2,
  XCircle,
  Play,
  Check,
  Ban,
  MapPin,
  Phone,
  Wrench,
  Calendar,
  AlertCircle,
} from 'lucide-react';
import { formatINR, formatIndianDate, formatIndianPhone } from '../utils/formatters';
import { canProviderTransition } from '../utils/bookingActions';

const STATUS_CONFIG = {
  pending: {
    label: 'Pending Response',
    badge: 'bg-amber-50 text-amber-700 border-amber-200',
    icon: Clock,
    step: 1
  },
  accepted: {
    label: 'Booking Accepted',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    icon: CheckCircle2,
    step: 2
  },
  provider_on_the_way: {
    label: 'Provider on the way',
    badge: 'bg-orange-50 text-orange-700 border-orange-200',
    icon: MapPin,
    step: 3
  },
  in_progress: {
    label: 'Job In Progress',
    badge: 'bg-blue-50 text-blue-700 border-blue-200 animate-pulse',
    icon: Play,
    step: 4
  },
  completed: {
    label: 'Completed',
    badge: 'bg-purple-50 text-purple-700 border-purple-200',
    icon: Check,
    step: 5
  },
  rejected: {
    label: 'Declined by Provider',
    badge: 'bg-rose-50 text-rose-700 border-rose-200',
    icon: XCircle,
    step: 0
  },
  cancelled: {
    label: 'Cancelled',
    badge: 'bg-slate-100 text-slate-500 border-slate-200',
    icon: Ban,
    step: 0
  }
};

const BookingItem = ({ booking, isProviderView = false, onUpdateStatus }) => {
  const [loadingAction, setLoadingAction] = useState(null);
  const [localError, setLocalError] = useState('');
  const [isRejectOpen, setIsRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [isCancelOpen, setIsCancelOpen] = useState(false);
  const actionInFlight = useRef(false);

  const cfg = STATUS_CONFIG[booking.status] || STATUS_CONFIG.pending;
  const StatusIcon = cfg.icon;
  const otherUser = isProviderView ? booking.customer : booking.provider;

  const handleAction = async (newStatus, reason = '') => {
    if (actionInFlight.current) return;
    if (isProviderView && !canProviderTransition(booking, newStatus)) {
      setLocalError('This action is no longer valid for the booking status. Refresh and try again.');
      return;
    }
    actionInFlight.current = true;
    setLocalError('');
    setLoadingAction(newStatus);
    try {
      await onUpdateStatus(booking._id, newStatus, reason);
      setIsRejectOpen(false);
      setIsCancelOpen(false);
    } catch (err) {
      setLocalError(
        err?.response?.data?.message || err?.message || 'Action failed. Please try again.'
      );
    } finally {
      actionInFlight.current = false;
      setLoadingAction(null);
    }
  };

  // Booking lifecycle timeline (for non-cancelled/rejected)
  const isTerminalFailed = booking.status === 'rejected' || booking.status === 'cancelled';
  const currentStep = cfg.step;

  return (
    <div className="bg-white rounded-2xl border border-[#E7EAF2] p-5 shadow-xs transition hover:shadow-card-hover space-y-4">
      {/* Header Row: Category, Date, & Status Badge */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-brand-green-soft text-brand-green-dark flex items-center justify-center font-bold text-sm shrink-0">
            <Wrench className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider text-[#172033] capitalize">
                {booking.serviceCategory?.replace('_', ' ')}
              </span>
              <span className="text-[11px] text-slate-400">
                • {formatIndianDate(booking.createdAt)}
              </span>
            </div>
            <span className="text-xs text-[#64748B]">
              {isProviderView ? 'Customer: ' : 'Provider: '}
              <strong className="text-[#172033] font-semibold">
                {otherUser?.name || 'Registered User'}
              </strong>
            </span>
          </div>
        </div>

        {/* Status Badge */}
        <span
          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${cfg.badge}`}
        >
          <StatusIcon className="w-3.5 h-3.5 shrink-0" />
          <span>{cfg.label}</span>
        </span>
      </div>

      {/* Visual Status Progress Tracker (Uber/Ola Style) */}
      {!isTerminalFailed && (
        <div className="py-2 px-1">
          <div className="flex items-center justify-between relative">
            <div className="absolute left-0 top-1/2 -translate-y-1/2 h-1 bg-slate-100 w-full z-0"></div>
            <div
              className="absolute left-0 top-1/2 -translate-y-1/2 h-1 bg-brand-green-dark transition-all duration-300 z-0"
              style={{
                width: `${((currentStep - 1) / 3) * 100}%`
              }}
            ></div>

            {['Requested', 'Accepted', 'On the way', 'In progress', 'Completed'].map((stage, idx) => {
              const stepNum = idx + 1;
              const isPast = currentStep > stepNum;
              const isCurrent = currentStep === stepNum;
              return (
                <div key={stage} className="relative z-10 flex flex-col items-center">
                  <div
                    className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-extrabold transition ${
                      isPast
                        ? 'bg-brand-green-dark text-white'
                        : isCurrent
                        ? 'bg-brand-green-dark text-white ring-4 ring-[#EAF6E8]'
                        : 'bg-white border-2 border-slate-200 text-slate-400'
                    }`}
                  >
                    {isPast ? '✓' : stepNum}
                  </div>
                  <span
                    className={`text-[10px] mt-1 font-bold whitespace-nowrap ${
                      isCurrent ? 'text-brand-green-dark' : isPast ? 'text-[#172033]' : 'text-slate-400'
                    }`}
                  >
                    {stage}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Problem Description */}
      <div className="p-3.5 bg-slate-50/80 rounded-xl text-xs text-[#172033] leading-relaxed border border-[#E7EAF2]">
        <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
          Problem Description:
        </span>
        <p className="whitespace-pre-line font-medium">{booking.problemDescription}</p>
        {booking.rejectionReason && (
          <p className="mt-2 text-rose-600 font-semibold text-[11px] border-t border-rose-100 pt-1.5">
            Decline reason: {booking.rejectionReason}
          </p>
        )}
      </div>

      {/* Metadata Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-slate-50/50 p-3 rounded-xl border border-[#E7EAF2]">
        <div className="flex items-center gap-2">
          <Calendar className="w-4 h-4 text-brand-green-dark shrink-0" />
          <div>
            <span className="text-[10px] uppercase font-bold text-slate-400 block">
              Scheduled For
            </span>
            <span className="font-semibold text-[#172033]">
              {formatIndianDate(booking.scheduledDate)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="w-4 h-4 text-emerald-600 font-extrabold text-sm flex items-center justify-center shrink-0">
            ₹
          </span>
          <div>
            <span className="text-[10px] uppercase font-bold text-slate-400 block">
              Agreed Rate Snapshot
            </span>
            <span className="font-extrabold text-[#172033]">
              {formatINR(booking.hourlyRate)}/hr
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <MapPin className="w-4 h-4 text-[#0754A5] shrink-0" />
          <div className="truncate">
            <span className="text-[10px] uppercase font-bold text-slate-400 block">
              Service Address
            </span>
            <span className="font-semibold text-[#172033] truncate block">
              {booking.customerLocation?.address || 'Service Location'}
            </span>
          </div>
        </div>
      </div>

      {/* Contact Details (revealed after acceptance) */}
      {(booking.status === 'accepted' ||
        booking.status === 'provider_on_the_way' ||
        booking.status === 'in_progress' ||
        booking.status === 'completed') &&
        otherUser?.phone && (
          <div className="flex items-center justify-between p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs">
            <div className="flex items-center gap-2 text-emerald-800 font-semibold">
              <Phone className="w-4 h-4 text-emerald-600" />
              <span>
                {isProviderView ? 'Customer' : 'Provider'} Phone:{' '}
                <strong>{formatIndianPhone(otherUser.phone)}</strong>
              </span>
            </div>
            <a
              href={`tel:+91${String(otherUser.phone).replace(/\D/g, '').slice(-10)}`}
              className="text-xs font-bold bg-white text-emerald-700 px-3 py-1 rounded-lg border border-emerald-300 hover:bg-emerald-50 shadow-xs transition"
            >
              Call Directly
            </a>
          </div>
        )}

      {/* Local Error feedback */}
      {localError && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{localError}</span>
        </div>
      )}

      {/* Action Controls */}
      <div className="pt-2 border-t border-[#E7EAF2] flex flex-wrap items-center justify-between gap-3">
        <span className="text-[11px] text-slate-400">
          Booking ID: <code className="text-slate-600 font-mono text-[10px]">{booking._id}</code>
        </span>

        {/* Customer Actions */}
        {!isProviderView && booking.status === 'pending' && (
          <div>
            {!isCancelOpen ? (
              <button
                type="button"
                onClick={() => setIsCancelOpen(true)}
                disabled={loadingAction === 'cancelled'}
                className="px-3.5 py-1.5 text-xs font-bold text-rose-600 hover:bg-rose-50 rounded-xl border border-rose-200 transition"
              >
                Cancel Request
              </button>
            ) : (
              <div className="flex items-center gap-2 animate-in fade-in">
                <span className="text-xs text-rose-700 font-semibold">Confirm cancel?</span>
                <button
                  type="button"
                  onClick={() => handleAction('cancelled')}
                  disabled={loadingAction === 'cancelled'}
                  className="px-3 py-1 text-xs font-bold bg-rose-600 text-white rounded-lg hover:bg-rose-700 transition"
                >
                  Yes, Cancel
                </button>
                <button
                  type="button"
                  onClick={() => setIsCancelOpen(false)}
                  className="px-2 py-1 text-xs text-slate-500 hover:text-slate-700"
                >
                  No
                </button>
              </div>
            )}
          </div>
        )}

        {/* Provider Actions */}
        {isProviderView && (
          <div className="flex items-center gap-2">
            {booking.status === 'pending' && (
              <>
                {!isRejectOpen ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setIsRejectOpen(true)}
                      disabled={Boolean(loadingAction)}
                      className="px-3.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl border border-[#E7EAF2] transition"
                    >
                      Decline
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAction('accepted')}
                      disabled={Boolean(loadingAction)}
                      className="px-4 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-xs transition flex items-center gap-1.5"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Accept Booking
                    </button>
                  </>
                ) : (
                  <div className="flex items-center gap-2 animate-in fade-in">
                    <input
                      type="text"
                      placeholder="Reason for declining"
                      minLength={3}
                      maxLength={500}
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      className="text-xs px-2.5 py-1 border border-slate-300 rounded-lg w-44"
                    />
                    <button
                      type="button"
                      onClick={() => handleAction('rejected', rejectReason)}
                      disabled={loadingAction === 'rejected' || rejectReason.trim().length < 3}
                      className="px-3 py-1 text-xs font-bold bg-rose-600 text-white rounded-lg hover:bg-rose-700 transition"
                    >
                      Confirm Decline
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsRejectOpen(false)}
                      className="px-2 py-1 text-xs text-slate-500"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </>
            )}

            {booking.status === 'accepted' && (
              <button
                type="button"
                onClick={() => handleAction('provider_on_the_way')}
                disabled={loadingAction === 'provider_on_the_way'}
                className="px-4 py-1.5 text-xs font-bold text-white bg-brand-gradient hover:opacity-95 rounded-xl shadow-brand transition flex items-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5" />
                Mark On the Way
              </button>
            )}

            {booking.status === 'provider_on_the_way' && (
              <button type="button" onClick={() => handleAction('in_progress')} disabled={loadingAction === 'in_progress'} className="px-4 py-1.5 text-xs font-bold text-white bg-brand-gradient hover:opacity-95 rounded-xl shadow-brand transition flex items-center gap-1.5">
                <Play className="w-3.5 h-3.5" />Start Work
              </button>
            )}

            {booking.status === 'in_progress' && (
              <button
                type="button"
                onClick={() => handleAction('completed')}
                disabled={loadingAction === 'completed'}
                className="px-4 py-1.5 text-xs font-bold text-white bg-purple-600 hover:bg-purple-700 rounded-xl shadow-xs transition flex items-center gap-1.5"
              >
                <Check className="w-3.5 h-3.5" />
                Mark Completed
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default BookingItem;
