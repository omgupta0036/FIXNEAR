import { useEffect, useState } from 'react';
import { MapPin, Pencil, ShieldCheck, X } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { formatIndianPhone } from '../utils/formatters';
import { CURRENT_LOCATION_ADDRESS_FALLBACK, requestDeviceCoordinates, reverseGeocodeCoordinates } from '../utils/currentLocation';

const profileDraftFrom = (user) => ({ name: user?.name || '', address: user?.location?.address || '' });

const CustomerProfile = () => {
  const { user, updateUser } = useAuth();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => profileDraftFrom(user));
  const [location, setLocation] = useState(null);
  const [locationLabel, setLocationLabel] = useState('');
  const [locationLoading, setLocationLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [phoneDraft, setPhoneDraft] = useState('');
  const [phoneOtp, setPhoneOtp] = useState('');
  const [phoneOtpSent, setPhoneOtpSent] = useState(false);
  const [resendAvailableAt, setResendAvailableAt] = useState(0);
  const [resendCountdown, setResendCountdown] = useState(0);
  const [phoneBusy, setPhoneBusy] = useState(false);
  const [passwordDraft, setPasswordDraft] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [passwordBusy, setPasswordBusy] = useState(false);

  useEffect(() => {
    if (!resendAvailableAt) return undefined;
    const tick = () => setResendCountdown(Math.max(0, Math.ceil((resendAvailableAt - Date.now()) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [resendAvailableAt]);

  const beginEdit = () => { setDraft(profileDraftFrom(user)); setLocation(null); setLocationLabel(''); setError(''); setEditing(true); };
  const cancelEdit = () => { setDraft(profileDraftFrom(user)); setLocation(null); setLocationLabel(''); setError(''); setEditing(false); };
  const saveProfile = async (event) => {
    event.preventDefault(); setSaving(true); setError(''); setNotice('');
    try {
      const payload = { ...draft, ...(location ? { longitude: location[0], latitude: location[1] } : {}) };
      const { data } = await api.patch('/auth/profile', payload);
      const updated = data?.data?.user || data?.user;
      if (updated) updateUser(updated);
      setEditing(false); setNotice('Profile saved.');
    } catch (requestError) { setError(requestError.response?.data?.message || 'Could not save profile.'); }
    finally { setSaving(false); }
  };
  const getLocation = async () => {
    setLocationLoading(true);
    setLocationLabel('Detecting current location…');
    setError('');
    try {
      const coordinates = await requestDeviceCoordinates();
      setLocation(coordinates);
      setLocationLabel('Resolving address…');
      const address = await reverseGeocodeCoordinates(coordinates);
      setLocationLabel(address || CURRENT_LOCATION_ADDRESS_FALLBACK);
      if (address) setDraft((current) => ({ ...current, address: current.address.trim() ? current.address : address }));
    } catch (locationError) {
      setLocationLabel('');
      setError(locationError.message || 'Could not detect your current location.');
    } finally { setLocationLoading(false); }
  };
  const requestPhoneOtp = async (event) => {
    event.preventDefault(); setPhoneBusy(true); setError(''); setNotice('');
    try {
      const { data } = await api.post('/auth/profile/phone/request', { phone: phoneDraft });
      setPhoneOtpSent(true); setResendAvailableAt(Date.now() + Number(data?.data?.resendAfterSeconds || 60) * 1000); setNotice('Verification code sent. Enter the six-digit code to confirm this number.');
    } catch (requestError) { setError(requestError.response?.data?.message || 'Could not send a code to this number.'); }
    finally { setPhoneBusy(false); }
  };
  const verifyPhoneOtp = async (event) => {
    event.preventDefault(); setPhoneBusy(true); setError(''); setNotice('');
    try {
      const { data } = await api.post('/auth/profile/phone/verify', { otp: phoneOtp });
      const updated = data?.data?.user || data?.user;
      if (updated) updateUser(updated);
      setPhoneDraft(''); setPhoneOtp(''); setPhoneOtpSent(false); setNotice('Mobile number updated and verified.');
    } catch (requestError) { setError(requestError.response?.data?.message || 'Could not verify this mobile number.'); }
    finally { setPhoneBusy(false); }
  };
  const cancelPhoneChange = async () => {
    setPhoneBusy(true); setError('');
    try {
      await api.delete('/auth/profile/phone');
      setPhoneDraft(''); setPhoneOtp(''); setPhoneOtpSent(false); setResendAvailableAt(0); setNotice('Pending mobile number change cancelled.');
    } catch (requestError) { setError(requestError.response?.data?.message || 'Could not cancel the pending mobile number change.'); }
    finally { setPhoneBusy(false); }
  };
  const changePassword = async (event) => {
    event.preventDefault(); setError(''); setNotice('');
    if (passwordDraft.newPassword !== passwordDraft.confirmPassword) { setError('New password and confirmation do not match.'); return; }
    setPasswordBusy(true);
    try {
      const { data } = await api.patch('/auth/password', { currentPassword: passwordDraft.currentPassword, newPassword: passwordDraft.newPassword });
      setPasswordDraft({ currentPassword: '', newPassword: '', confirmPassword: '' }); setNotice(data?.message || 'Password updated.');
    } catch (requestError) { setError(requestError.response?.data?.message || 'Could not change password.'); }
    finally { setPasswordBusy(false); }
  };

  return <section className="space-y-5" aria-labelledby="profile-heading">
    <header className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-[#E6E8EC] bg-white p-5 shadow-sm sm:p-7">
      <div><p className="text-xs font-bold uppercase tracking-[.16em] text-brand-green-dark">Account settings</p><h2 id="profile-heading" className="mt-1 text-2xl font-bold">My Profile</h2><p className="mt-1 text-sm text-slate-500">Manage your contact details and saved service location.</p></div>
      {!editing && <button type="button" onClick={beginEdit} className="inline-flex items-center gap-2 rounded-xl bg-brand-green-dark px-4 py-2.5 text-sm font-bold text-white hover:bg-brand-green-strong"><Pencil size={15}/>Edit profile</button>}
    </header>
    {(error || notice) && <p role={error ? 'alert' : 'status'} className={`rounded-xl border p-3 text-sm ${error ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>{error || notice}</p>}

    <form onSubmit={saveProfile} className="rounded-2xl border border-[#E6E8EC] bg-white p-5 sm:p-6">
      <div className="mb-4 flex items-center justify-between"><h3 className="font-bold">Personal information</h3>{editing && <button type="button" onClick={cancelEdit} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800"><X size={14}/>Cancel editing</button>}</div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-xs font-semibold text-slate-600">Full name<input required minLength={2} maxLength={50} disabled={!editing} value={editing ? draft.name : user?.name || ''} onChange={(event) => setDraft({ ...draft, name: event.target.value })} className="field mt-1 disabled:bg-slate-50 disabled:text-slate-700"/></label>
        <div className="text-xs font-semibold text-slate-600">Email address<div className="mt-1 flex min-h-11 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-normal text-slate-700"><span className="break-all">{user?.email || '—'}</span><span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-bold ${user?.emailVerified ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>{user?.emailVerified ? 'Verified' : 'Not verified'}</span></div></div>
        <div className="text-xs font-semibold text-slate-600">Mobile number<div className="mt-1 flex min-h-11 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-normal text-slate-700"><span>{user?.phone ? formatIndianPhone(user.phone) : '—'}</span><span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-bold ${user?.phoneVerified ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>{user?.phoneVerified ? 'Verified' : 'Unverified'}</span></div></div>
        <label className="text-xs font-semibold text-slate-600 sm:col-span-2">Saved address<input required maxLength={200} disabled={!editing} value={editing ? draft.address : user?.location?.address || ''} onChange={(event) => setDraft({ ...draft, address: event.target.value })} className="field mt-1 disabled:bg-slate-50 disabled:text-slate-700"/></label>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><div><p className="flex items-start gap-2 text-xs text-slate-500"><MapPin size={14} className="mt-0.5 shrink-0 text-brand-green-dark"/>{location ? locationLoading ? locationLabel : locationLabel || CURRENT_LOCATION_ADDRESS_FALLBACK : user?.location?.address || (user?.location?.coordinates?.length === 2 ? 'Saved map location' : 'No coordinates saved')}</p>{location && <p className="ml-5 mt-1 text-[10px] text-slate-400">Place data © <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a></p>}</div>{editing && <button type="button" disabled={locationLoading} onClick={getLocation} className="text-xs font-bold text-brand-blue hover:underline disabled:opacity-50">{locationLoading ? 'Resolving…' : 'Use current location'}</button>}</div>
      {editing && <button type="submit" disabled={saving} className="mt-5 rounded-xl bg-brand-green-dark px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">{saving ? 'Saving…' : 'Save profile'}</button>}
    </form>

    <section className="rounded-2xl border border-[#E6E8EC] bg-white p-5 sm:p-6"><div className="mb-3 flex items-center gap-2"><ShieldCheck size={18} className="text-brand-green-dark"/><div><h3 className="font-bold">Update mobile number</h3><p className="text-xs text-slate-500">The new number is saved only after its SMS code is verified.</p></div></div>
      {!phoneOtpSent ? <form onSubmit={requestPhoneOtp} className="flex flex-col gap-2 sm:flex-row"><label className="flex-1 text-xs font-semibold text-slate-600">New Indian mobile number<input required inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength={10} value={phoneDraft} onChange={(event) => setPhoneDraft(event.target.value.replace(/\D/g, '').slice(0, 10))} className="field mt-1" placeholder="10-digit number"/></label><button disabled={phoneBusy || phoneDraft.length !== 10} className="self-end rounded-xl bg-brand-green-dark px-4 py-3 text-sm font-bold text-white disabled:opacity-50">{phoneBusy ? 'Sending…' : 'Send verification code'}</button></form> : <form onSubmit={verifyPhoneOtp} className="flex flex-col gap-2 sm:flex-row"><label className="flex-1 text-xs font-semibold text-slate-600">Six-digit code<input required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={phoneOtp} onChange={(event) => setPhoneOtp(event.target.value.replace(/\D/g, '').slice(0, 6))} className="field mt-1"/></label><button disabled={phoneBusy || phoneOtp.length !== 6} className="self-end rounded-xl bg-brand-green-dark px-4 py-3 text-sm font-bold text-white disabled:opacity-50">{phoneBusy ? 'Verifying…' : 'Verify and update'}</button><button type="button" disabled={phoneBusy} onClick={() => void cancelPhoneChange()} className="self-end rounded-xl border px-4 py-3 text-sm font-semibold">Cancel</button></form>}
      {phoneOtpSent && <button type="button" disabled={phoneBusy || resendCountdown > 0} onClick={requestPhoneOtp} className="mt-2 text-xs font-bold text-brand-blue disabled:text-slate-400">{resendCountdown ? `Resend code in ${resendCountdown}s` : 'Resend verification code'}</button>}
      <p className="mt-2 text-xs text-slate-500">In local development with mock SMS, retrieve the code through the protected localhost development OTP endpoint using your configured access key.</p>
    </section>

    <form onSubmit={changePassword} className="space-y-3 rounded-2xl border border-[#E6E8EC] bg-white p-5 sm:p-6"><h3 className="font-bold">Change password</h3><div className="grid gap-3 sm:grid-cols-3"><label className="text-xs font-semibold text-slate-600">Current password<input required autoComplete="current-password" type="password" value={passwordDraft.currentPassword} onChange={(event) => setPasswordDraft({ ...passwordDraft, currentPassword: event.target.value })} className="field mt-1"/></label><label className="text-xs font-semibold text-slate-600">New password<input required autoComplete="new-password" type="password" minLength={8} value={passwordDraft.newPassword} onChange={(event) => setPasswordDraft({ ...passwordDraft, newPassword: event.target.value })} className="field mt-1"/></label><label className="text-xs font-semibold text-slate-600">Confirm new password<input required autoComplete="new-password" type="password" minLength={8} value={passwordDraft.confirmPassword} onChange={(event) => setPasswordDraft({ ...passwordDraft, confirmPassword: event.target.value })} className="field mt-1"/></label></div><p className="text-xs text-slate-500">Use at least 8 characters with uppercase, lowercase, number and special character.</p><button disabled={passwordBusy} className="rounded-xl bg-brand-green-dark px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">{passwordBusy ? 'Updating…' : 'Update password'}</button></form>
  </section>;
};

export default CustomerProfile;
