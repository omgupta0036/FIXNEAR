import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, MapPin, Radio } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { getLocationErrorMessage } from '../utils/locationSharing';

const ack = (socket, event, payload) => new Promise((resolve) => {
  if (!socket?.connected) return resolve({ success: false, message: 'Socket is disconnected. Reconnecting…' });
  const timer = window.setTimeout(() => resolve({ success: false, message: 'Server did not confirm the tracking request. Try again.' }), 5000);
  socket.emit(event, payload, (response) => { window.clearTimeout(timer); resolve(response || { success: false, message: 'No response from tracking service.' }); });
});

const ProviderLocationSharing = ({ booking, renderControls = true, onNotice }) => {
  const { user, updateUser } = useAuth();
  const { socket, connected, joinBookingRoom, leaveBookingRoom } = useSocket();
  const [sharing, setSharing] = useState(false);
  const [locationUnavailable, setLocationUnavailable] = useState(false);
  const [manuallyStopped, setManuallyStopped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [consentPromptOpen, setConsentPromptOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [arrivalEligible, setArrivalEligible] = useState(booking.arrivalEligible === true);
  const [arrivalDistanceMeters, setArrivalDistanceMeters] = useState(booking.arrivalDistanceMeters ?? null);
  const [arrivalConfirmedAt, setArrivalConfirmedAt] = useState(booking.arrivalConfirmedAt || null);
  const [confirmingArrival, setConfirmingArrival] = useState(false);
  const watchId = useRef(null);
  const sharingRef = useRef(sharing);
  const lastSentAt = useRef(0);
  const latestCoordinates = useRef(null);
  const mounted = useRef(true);
  const canTrack = ['accepted', 'provider_on_the_way', 'in_progress'].includes(booking.status);
  const sessionActive = booking.providerConsent === true && booking.trackingStatus === 'active';
  const canConfirmArrival = booking.status === 'provider_on_the_way';

  useEffect(() => { if (notice) onNotice?.(booking._id, notice); }, [booking._id, notice, onNotice]);

  useEffect(() => {
    if (!socket) return undefined;
    const onEligibility = (event) => {
      if (String(event?.bookingId) !== String(booking._id)) return;
      setArrivalEligible(event.eligible === true);
      setArrivalDistanceMeters(Number.isFinite(event.distanceMeters) ? event.distanceMeters : null);
    };
    const onConfirmed = (event) => {
      if (String(event?.bookingId) === String(booking._id) && event.arrivalConfirmedAt) {
        setArrivalConfirmedAt(event.arrivalConfirmedAt);
        setArrivalEligible(false);
      }
    };
    socket.on('tracking:arrival:eligibility', onEligibility);
    socket.on('booking_arrival_confirmed', onConfirmed);
    return () => {
      socket.off('tracking:arrival:eligibility', onEligibility);
      socket.off('booking_arrival_confirmed', onConfirmed);
    };
  }, [socket, booking._id]);

  const confirmArrival = async () => {
    if (confirmingArrival || !arrivalEligible || !canConfirmArrival) return;
    setConfirmingArrival(true);
    setNotice('');
    try {
      const { data } = await api.patch(`/bookings/${booking._id}/confirm-arrival`);
      setArrivalConfirmedAt(data?.arrivalConfirmedAt || data?.booking?.arrivalConfirmedAt || null);
      setArrivalEligible(false);
      setNotice(data?.message || 'Arrival confirmed.');
    } catch (error) {
      setNotice(error.response?.data?.message || 'Arrival could not be confirmed. Refresh the booking and try again.');
    } finally {
      setConfirmingArrival(false);
    }
  };

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (!connected || !canTrack) return undefined;
    joinBookingRoom(booking._id);
    return () => leaveBookingRoom(booking._id);
  }, [connected, canTrack, booking._id, joinBookingRoom, leaveBookingRoom]);

  const clearWatcher = useCallback(() => {
    if (watchId.current !== null && navigator.geolocation) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null;
  }, []);

  const publish = useCallback((coordinates) => {
    if (!socket?.connected || !sharingRef.current) return;
    const now = Date.now();
    if (now - lastSentAt.current < 1000) return;
    lastSentAt.current = now;
    socket.emit('tracking:location', { bookingId: booking._id, latitude: coordinates.latitude, longitude: coordinates.longitude, accuracyMeters: coordinates.accuracyMeters }, (result) => {
      if (!mounted.current) return;
      if (result?.success) {
        setLocationUnavailable(false);
        setNotice('Your latest GPS location is being shared with this customer.');
      } else {
        setLocationUnavailable(true);
        setNotice(result?.message || 'The server did not accept this GPS update.');
      }
    });
  }, [socket, booking._id]);

  const stopSharing = useCallback(async ({ notify = true } = {}) => {
    clearWatcher();
    sharingRef.current = false;
    setSharing(false);
    setManuallyStopped(true);
    if (!notify) return;
    try {
      if (socket?.connected) {
        const result = await ack(socket, 'tracking:stop', { bookingId: booking._id });
        if (!result.success) setNotice(result.message || 'Could not confirm that sharing stopped.');
        else setNotice('Location sharing stopped. Your latest shared point was cleared.');
      } else {
        await api.patch(`/bookings/${booking._id}/tracking-consent`, { providerConsent: false });
        setNotice('Location sharing stopped. Your latest shared point was cleared.');
      }
    } catch (error) {
      setNotice(error.response?.data?.message || 'Could not confirm that sharing stopped. Reconnect and try again.');
    }
  }, [booking._id, clearWatcher, socket]);

  const handlePositionError = useCallback((error) => {
    setLocationUnavailable(true);
    setNotice(getLocationErrorMessage(error));
  }, []);

  const beginTracking = useCallback(async (position) => {
      if (!mounted.current) return;
      const coordinates = { latitude: position.coords.latitude, longitude: position.coords.longitude, accuracyMeters: position.coords.accuracy };
      latestCoordinates.current = coordinates;
      const result = await ack(socket, 'tracking:start', { bookingId: booking._id });
      if (!mounted.current) {
        if (result.success) socket.emit('tracking:stop', { bookingId: booking._id });
        return;
      }
      if (!result.success) {
        setBusy(false);
        setNotice(result.message || 'Tracking could not be started for this booking.');
        return;
      }
      sharingRef.current = true;
      setSharing(true);
      setLocationUnavailable(false);
      setBusy(false);
      lastSentAt.current = 0;
      publish(coordinates);
      watchId.current = navigator.geolocation.watchPosition((nextPosition) => {
        setLocationUnavailable(false);
        const next = { latitude: nextPosition.coords.latitude, longitude: nextPosition.coords.longitude, accuracyMeters: nextPosition.coords.accuracy };
        latestCoordinates.current = next;
        publish(next);
      }, handlePositionError, { enableHighAccuracy: true, maximumAge: 3000, timeout: 15000 });
      setNotice('Location sharing is active for this booking.');
  }, [socket, booking._id, handlePositionError, publish]);

  const requestPositionAndStart = useCallback(() => {
    if (!navigator.geolocation) { setNotice('This browser does not support location sharing.'); return; }
    setLocationUnavailable(false);
    setManuallyStopped(false);
    setBusy(true);
    navigator.geolocation.getCurrentPosition(async (position) => {
      try { await beginTracking(position); }
      finally { if (mounted.current) setBusy(false); }
    }, (error) => { if (mounted.current) { setBusy(false); handlePositionError(error); } }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  }, [beginTracking, handlePositionError]);

  const startSharing = useCallback(() => {
    setNotice('');
    if (user?.role !== 'provider') { setNotice('Only the assigned provider can share this booking location.'); return; }
    if (!socket?.connected) { setNotice('Waiting for a secure server connection. Reconnect before starting location sharing.'); return; }
    if (user.autoLocationSharingConsent !== true) { setConsentPromptOpen(true); return; }
    requestPositionAndStart();
  }, [user, socket, requestPositionAndStart]);

  const consentAndStart = useCallback(() => {
    if (user?.role !== 'provider' || busy) return;
    if (!navigator.geolocation) { setNotice('This browser does not support location sharing.'); return; }
    if (!socket?.connected) { setNotice('Waiting for a secure server connection. Reconnect before starting location sharing.'); return; }
    setNotice('');
    setBusy(true);
    navigator.geolocation.getCurrentPosition(async (position) => {
      if (!mounted.current) return;
      try {
        const { data } = await api.patch('/auth/profile', { autoLocationSharingConsent: true });
        const updated = data?.data?.user || data?.user;
        if (!data?.success || updated?.autoLocationSharingConsent !== true) throw new Error(data?.message || 'The server did not confirm your consent preference.');
        updateUser(updated);
        setConsentPromptOpen(false);
        await beginTracking(position);
      } catch (error) {
        if (mounted.current) setNotice(error.response?.data?.message || error.message || 'Consent could not be saved. Location sharing has not started.');
      } finally {
        if (mounted.current) setBusy(false);
      }
    }, (error) => { if (mounted.current) { setBusy(false); handlePositionError(error); } }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  }, [user, busy, socket, updateUser, beginTracking, handlePositionError]);

  useEffect(() => {
    if (user?.autoLocationSharingConsent === false && sharingRef.current) void stopSharing();
  }, [user?.autoLocationSharingConsent, stopSharing]);

  useEffect(() => {
    if (!socket) return undefined;
    const resumeAfterReconnect = async () => {
      if (!sharingRef.current) return;
      const result = await ack(socket, 'tracking:start', { bookingId: booking._id });
      if (result.success && latestCoordinates.current) publish(latestCoordinates.current);
      else if (!result.success) setNotice(result.message || 'Could not resume location sharing.');
    };
    socket.on('connect', resumeAfterReconnect);
    return () => socket.off('connect', resumeAfterReconnect);
  }, [socket, booking._id, publish]);

  useEffect(() => {
    if (!canTrack && sharingRef.current) void stopSharing();
  }, [canTrack, stopSharing]);

  useEffect(() => () => {
    clearWatcher();
    if (sharingRef.current) {
      sharingRef.current = false;
      if (socket?.connected) socket.emit('tracking:stop', { bookingId: booking._id });
      else void api.patch(`/bookings/${booking._id}/tracking-consent`, { providerConsent: false }).catch(() => {});
    }
  }, [booking._id, clearWatcher, socket]);

  if (!canTrack || !renderControls) return null;
  return (
    <section className="mt-4 rounded-2xl border border-[#E6E8EC] bg-green-50/60 p-4" aria-label="Provider location sharing controls">
      <div className="flex items-start gap-3">
        <span className="rounded-xl bg-white p-2 text-brand-green-dark"><MapPin size={18}/></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><h4 className="font-bold text-slate-900">Live location sharing</h4><span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${sharing && !locationUnavailable ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{sharing && !locationUnavailable ? 'Sharing Location' : locationUnavailable || (sessionActive && !manuallyStopped) ? 'Location Unavailable' : 'Not Started'}</span></div>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">Your precise location is shared only with this booking’s customer while the job is active. The latest point is cleared when sharing stops. No route history is stored.</p>
          {notice && <p role="status" className="mt-2 text-xs text-slate-600">{notice}</p>}
          {!user?.autoLocationSharingConsent && <p className="mt-2 text-xs text-amber-800">Location sharing is off until you consent and manually start it for this job.</p>}
          {!connected && <p className="mt-2 text-xs text-amber-700">Secure connection interrupted. Location updates will resume after reconnection.</p>}
          {canConfirmArrival && <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3">
            {arrivalConfirmedAt ? <p role="status" className="text-sm font-semibold text-emerald-700">Arrival confirmed for the customer.</p> : <>
              <p className="text-sm font-semibold text-slate-800">{arrivalEligible ? `Arrival detected${arrivalDistanceMeters !== null ? ` · ${arrivalDistanceMeters} m from destination` : ''}` : 'Arrival confirmation becomes available when an accurate, fresh GPS fix is within range.'}</p>
              <button type="button" onClick={() => void confirmArrival()} disabled={!arrivalEligible || confirmingArrival || !connected} className="mt-2 inline-flex items-center gap-2 rounded-xl bg-brand-green-dark px-3.5 py-2 text-xs font-bold text-white hover:bg-brand-green-strong disabled:cursor-not-allowed disabled:opacity-50">
                <Check size={14}/>{confirmingArrival ? 'Confirming…' : 'Confirm Arrival'}
              </button>
            </>}
          </div>}
          {sharing ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <p role="status" className="inline-flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800"><Radio size={14} className="animate-pulse"/>Sharing Location</p>
              <button type="button" onClick={() => void stopSharing()} disabled={busy} className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Stop Sharing Location</button>
            </div>
          ) : <button type="button" onClick={startSharing} disabled={busy || !connected} className="mt-3 inline-flex items-center gap-2 rounded-xl bg-brand-green-dark px-3.5 py-2 text-xs font-bold text-white hover:bg-brand-green-strong disabled:cursor-not-allowed disabled:opacity-50">{busy ? <Radio size={14} className="animate-pulse"/> : <Check size={14}/>} {busy ? 'Requesting GPS permission…' : 'Start Sharing Location'}</button>}
          {!sharing && consentPromptOpen && !user?.autoLocationSharingConsent && <div className="mt-3 rounded-xl border border-amber-200 bg-white p-3" role="group" aria-label="Location sharing consent">
            <p className="text-sm font-semibold text-slate-800">When you manually start tracking, your live location is shared with this booking’s customer until you stop or the job ends.</p>
            <div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={consentAndStart} disabled={busy || !connected} className="rounded-lg bg-brand-green-dark px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{busy ? 'Requesting location…' : 'Agree and start sharing'}</button><button type="button" onClick={() => setConsentPromptOpen(false)} disabled={busy} className="rounded-lg border px-3 py-2 text-xs font-semibold text-slate-700">Cancel</button></div>
          </div>}
        </div>
      </div>
    </section>
  );
};

export default ProviderLocationSharing;
