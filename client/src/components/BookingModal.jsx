import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Calendar,
  Clock,
  MapPin,
  Star,
  CheckCircle2,
  AlertCircle,
  Navigation,
  FileText,
  ArrowRight,
  Loader2
} from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { formatINR } from '../utils/formatters';
import { CURRENT_LOCATION_ADDRESS_FALLBACK, requestDeviceCoordinates, reverseGeocodeCoordinates } from '../utils/currentLocation';

const TIME_SLOTS = [
  '09:00 AM - 11:00 AM',
  '11:00 AM - 01:00 PM',
  '02:00 PM - 04:00 PM',
  '04:00 PM - 06:00 PM',
  '06:00 PM - 08:00 PM'
];

const BookingModal = ({ isOpen, provider, initialServiceId, onClose, onBookingSuccess }) => {
  const { user } = useAuth();

  // Compute today's YYYY-MM-DD in local time for min date validation
  const todayStr = useMemo(() => {
    const now = new Date();
    const offset = now.getTimezoneOffset();
    const local = new Date(now.getTime() - offset * 60000);
    return local.toISOString().split('T')[0];
  }, []);

  // Generate next 4 quick-pick dates
  const quickDates = useMemo(() => {
    const days = [];
    for (let i = 0; i < 4; i++) {
      const d = new Date();
      d.setDate(d.getDate() + i);
      const offset = d.getTimezoneOffset();
      const local = new Date(d.getTime() - offset * 60000);
      const value = local.toISOString().split('T')[0];
      const label =
        i === 0
          ? 'Today'
          : i === 1
          ? 'Tomorrow'
          : d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
      days.push({ value, label });
    }
    return days;
  }, []);

  // Form State
  const [scheduledDate, setScheduledDate] = useState(todayStr);
  const [timeSlot, setTimeSlot] = useState(TIME_SLOTS[0]);
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [coords, setCoords] = useState(null);
  const [locating, setLocating] = useState(false);
  const [locationLabel, setLocationLabel] = useState('');
  const [services, setServices] = useState([]);
  const [serviceId, setServiceId] = useState('');
  const [emergency, setEmergency] = useState(false);

  // Submission State
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [bookingConfirmed, setBookingConfirmed] = useState(null);

  // Reset state whenever modal opens for a provider
  useEffect(() => {
    if (isOpen) {
      setScheduledDate(todayStr);
      setTimeSlot(TIME_SLOTS[0]);
      setAddress(user?.location?.address || '');
      setNotes('');
      setCoords(null);
      setLocationLabel('');
      setEmergency(false);
      setServiceId('');
      setServices([]);
      setError('');
      setBookingConfirmed(null);
      api.get('/services', { params: { providerId: provider?._id, ...(provider?.category ? { category: provider.category } : {}) } })
        .then(({ data }) => {
          const activeServices = data?.data?.services || [];
          setServices(activeServices);
          setServiceId(activeServices.find((service) => service._id === initialServiceId)?._id || activeServices[0]?._id || '');
        })
        .catch(() => { setServices([]); setServiceId(''); });
    }
  }, [isOpen, provider?._id, provider?.category, initialServiceId, todayStr, user?.location?.address]);

  // Escape key handler
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !provider) return null;

  const displayName =
    provider.name || provider.user?.name || 'Service Specialist';
  const displayCategory =
    provider.category || provider.serviceCategory || 'Home Service';
  const displayPrice = services.find((service) => service._id === serviceId)?.startingPrice ?? provider.hourlyRate ?? provider.basePrice;
  const rating =
    typeof provider.rating === 'number' && provider.rating > 0
      ? provider.rating
      : null;

  const handleUseCurrentLocation = async () => {
    setLocating(true);
    setError('');
    setLocationLabel('Detecting current location…');
    try {
      const coordinates = await requestDeviceCoordinates();
      setCoords({ lat: coordinates[1], lng: coordinates[0] });
      setLocationLabel('Resolving address…');
      const readableAddress = await reverseGeocodeCoordinates(coordinates);
      const nextLabel = readableAddress || CURRENT_LOCATION_ADDRESS_FALLBACK;
      setLocationLabel(nextLabel);
      if (!address.trim() && readableAddress) setAddress(readableAddress);
      if (!address.trim() && !readableAddress) setError('Current location was detected, but its address could not be resolved. Enter your full service address to continue.');
    } catch (locationError) {
      setLocationLabel('');
      setError(locationError.message || 'Unable to detect GPS coordinates. Please enter your address manually.');
    } finally { setLocating(false); }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!scheduledDate) {
      setError('Please select a preferred service date.');
      return;
    }
    if (!address.trim()) {
      setError('Please enter your doorstep address.');
      return;
    }
    if (notes.trim().length < 10) { setError('Please describe the issue in at least 10 characters.'); return; }

    setSubmitting(true);
    try {
      const savedProfileCoordinates = address.trim() === user?.location?.address?.trim() && user?.location?.coordinates?.length === 2
        ? { lat: user.location.coordinates[1], lng: user.location.coordinates[0] }
        : null;
      const bookingCoordinates = coords || savedProfileCoordinates;
      const payload = {
        providerId: provider._id,
        serviceCategory: String(provider.category || provider.serviceCategory || displayCategory).toLowerCase(),
        scheduledDate,
        timeSlot,
        address: address.trim(),
        problemDescription: notes.trim(),
        emergency,
        ...(serviceId ? { serviceId } : {}),
        ...(bookingCoordinates ? { latitude: bookingCoordinates.lat, longitude: bookingCoordinates.lng } : {})
      };

      const response = await api.post('/bookings', payload);
      const created = response.data?.booking || response.data?.data || response.data;
      setBookingConfirmed(created);

      if (onBookingSuccess) {
        onBookingSuccess(created);
      }
    } catch (err) {
      setError(
        err?.response?.data?.message ||
          'Failed to create booking. Please check your details and try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4 animate-fadeIn"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-modal-title"
    >
      <div
        className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl text-slate-900 dark:text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="sticky top-0 z-10 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-6 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-green-600 dark:text-green-400">
              {bookingConfirmed ? 'Booking Confirmed' : 'Schedule Service'}
            </span>
            <h2
              id="booking-modal-title"
              className="text-lg font-bold tracking-tight text-slate-900 dark:text-white"
            >
              {bookingConfirmed ? 'Your request has been sent' : displayCategory}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-8 h-8 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Success Confirmation View */}
        {bookingConfirmed ? (
          <div className="p-6 sm:p-7 space-y-6">
            <div className="rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 p-5 flex items-start gap-3.5">
              <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                  Booking Request Sent Successfully
                </h3>
                <p className="text-xs text-emerald-800/80 dark:text-emerald-300/80 mt-1 leading-relaxed">
                  {displayName} has been notified. View booking status updates
                  from your dashboard.
                </p>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 p-4 space-y-3 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Professional</span>
                <span className="font-semibold text-slate-900 dark:text-white">
                  {displayName}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Date & Slot</span>
                <span className="font-semibold text-slate-900 dark:text-white">
                  {scheduledDate} • {timeSlot}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-500 shrink-0">Address</span>
                <span className="font-medium text-slate-800 dark:text-slate-200 text-right">
                  {address}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="w-full py-3 rounded-xl fn-primary-button text-white text-sm font-semibold transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          /* Booking Form */
          <form onSubmit={handleSubmit} className="p-6 space-y-5">
            {/* Selected Provider Summary Strip */}
            <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-slate-900 dark:bg-brand-green-dark text-white flex items-center justify-center font-bold text-sm shrink-0">
                  {displayName.charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {displayName}
                    </p>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {displayCategory}
                  </p>
                </div>
              </div>

              <div className="text-right shrink-0">
                {rating !== null && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 text-xs font-bold">
                    <Star className="w-3 h-3 fill-current" />
                    {rating.toFixed(1)}
                  </span>
                )}
                {typeof displayPrice === 'number' && (
                  <p className="text-xs font-bold text-slate-900 dark:text-white mt-1">
                    {formatINR(displayPrice)}
                    <span className="font-normal text-slate-400">
                      {provider.hourlyRate ? '/hr' : ''}
                    </span>
                  </p>
                )}
              </div>
            </div>

            {/* Error Alert */}
            {error && (
              <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/70 flex items-start gap-2.5 text-xs text-red-700 dark:text-red-300">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {/* Step 1: Date Selection */}
            {services.length > 0 && (
              <label className="block space-y-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                Choose provider service
                <select value={serviceId} onChange={(e) => setServiceId(e.target.value)} className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white dark:bg-slate-950">
                  {(!provider.category || provider.category === provider.serviceCategory) && <option value="">{displayCategory} — {formatINR(displayPrice)}</option>}
                  {services.map((service) => <option key={service._id} value={service._id}>{service.name} — {formatINR(service.startingPrice)}</option>)}
                </select>
              </label>
            )}
            <div className="space-y-2.5">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                <Calendar className="w-3.5 h-3.5 text-green-600 dark:text-green-400" />
                <span>Select Service Date</span>
              </label>

              <div className="grid grid-cols-4 gap-2">
                {quickDates.map((d) => {
                  const active = scheduledDate === d.value;
                  return (
                    <button
                      key={d.value}
                      type="button"
                      onClick={() => setScheduledDate(d.value)}
                      className={`py-2 px-2 rounded-xl text-xs font-semibold border transition-colors text-center ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900 dark:bg-brand-green-dark dark:border-brand-green-dark'
                          : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-300'
                      }`}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>

              <input
                type="date"
                min={todayStr}
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-green-500"
              />
            </div>

            {/* Step 2: Time Slot Selection */}
            <div className="space-y-2.5">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                <Clock className="w-3.5 h-3.5 text-green-600 dark:text-green-400" />
                <span>Preferred Time Window</span>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {TIME_SLOTS.map((slot) => {
                  const active = timeSlot === slot;
                  return (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => setTimeSlot(slot)}
                      className={`px-3 py-2.5 rounded-xl text-xs font-medium border text-left transition-colors ${
                        active
                          ? 'border-brand-green-dark bg-brand-green-soft dark:bg-green-950/50 dark:border-green-500 text-green-900 dark:text-green-200 font-semibold'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                      }`}
                    >
                      {slot}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Step 3: Doorstep Address + GPS Pin */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="booking-address"
                  className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  <MapPin className="w-3.5 h-3.5 text-green-600 dark:text-green-400" />
                  <span>Doorstep Service Address</span>
                </label>

                <button
                  type="button"
                  onClick={handleUseCurrentLocation}
                  disabled={locating}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-green-600 dark:text-green-400 hover:underline disabled:opacity-50"
                >
                  <Navigation className="w-3 h-3" />
                  <span>{locating ? 'Resolving location…' : 'Use current location'}</span>
                </button>
              </div>
              {locationLabel && <p role="status" className="text-[11px] text-slate-500">{locationLabel}{location && <> · Place data © <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a></>}</p>}

              <textarea
                id="booking-address"
                rows={2}
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="House/Flat No., Building, Street, Landmark..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-green-500 resize-none"
              />
            </div>

            {/* Step 4: Issue Description / Notes */}
            <div className="space-y-2">
              <label
                htmlFor="booking-notes"
                className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                <FileText className="w-3.5 h-3.5 text-slate-400" />
                <span>Describe the issue</span>
              </label>

              <input
                id="booking-notes"
                type="text"
                required
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                minLength={10}
                maxLength={1000}
                placeholder="e.g., AC is running but not cooling the bedroom..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-green-500"
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300"><input type="checkbox" checked={emergency} onChange={(e) => setEmergency(e.target.checked)} />Emergency service request</label>

            {/* Submit Bar */}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
              <div>
                <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-400 block">
                  Estimated Base
                </span>
                <span className="text-base font-bold text-slate-900 dark:text-white">
                  {typeof displayPrice === 'number'
                    ? formatINR(displayPrice)
                    : 'On Inspection'}
                </span>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="px-6 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-brand-green-dark dark:hover:bg-green-500 disabled:opacity-60 text-white text-sm font-semibold transition-colors flex items-center gap-2 shadow-sm"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Confirming...</span>
                  </>
                ) : (
                  <>
                    <span>Confirm Booking</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

export default BookingModal;
