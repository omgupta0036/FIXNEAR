
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { dashboardPathForRole } from '../utils/authRouting';
import {
  User, Mail, Lock, Phone, MapPin, Briefcase,
  AlertCircle, CheckCircle, Navigation,
  Eye, EyeOff, ArrowRight, ShieldCheck,
  Smartphone, RefreshCw
} from 'lucide-react';

const SERVICE_CATEGORIES = [
  { value: 'plumber', label: 'Plumbing & Drainage' },
  { value: 'electrician', label: 'Electrical & Power' },
  { value: 'carpenter', label: 'Carpentry & Woodwork' },
  { value: 'ac_repair', label: 'AC & HVAC Repair' },
  { value: 'painter', label: 'Painting & Finishing' },
  { value: 'cleaning', label: 'Deep Cleaning' },
  { value: 'appliance_repair', label: 'Appliance Diagnostics' },
  { value: 'other', label: 'General Maintenance' }
];

const initialForm = {
  name: '',
  email: '',
  phone: '',
  password: '',
  address: '',
  latitude: '',
  longitude: '',
  serviceCategory: 'plumber',
  hourlyRate: 500,
  experienceYears: 1,
  bio: ''
};

const validatePassword = (password) =>
  password.length >= 8 &&
  /[A-Z]/.test(password) &&
  /[a-z]/.test(password) &&
  /\d/.test(password) &&
  /[^A-Za-z0-9]/.test(password);

const Register = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const {
    register,
    verifyEmail,
    verifyPhone,
    resendOtp,
    completeRegistration
  } = useAuth();

  const [role, setRole] = useState(() => searchParams.get('role') === 'provider' ? 'provider' : 'customer');
  const [formData, setFormData] = useState(initialForm);
  const [confirmPassword, setConfirmPassword] = useState('');

  const [showPassword, setShowPassword] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(false);

  const [step, setStep] = useState('details');
  const [pendingId, setPendingId] = useState('');
  const [phoneVerificationRequired, setPhoneVerificationRequired] = useState(true);

  const [emailOtp, setEmailOtp] = useState('');
  const [phoneOtp, setPhoneOtp] = useState('');

  const [emailVerified, setEmailVerified] = useState(false);
  const [phoneVerified, setPhoneVerified] = useState(false);

  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [loading, setLoading] = useState(false);
  const [locating, setLocating] = useState(false);

  const [emailCooldown, setEmailCooldown] = useState(0);
  const [phoneCooldown, setPhoneCooldown] = useState(0);

  const emailTimer = useRef(null);
  const phoneTimer = useRef(null);

  useEffect(() => {
    return () => {
      clearInterval(emailTimer.current);
      clearInterval(phoneTimer.current);
    };
  }, []);

  const inputClass =
    'w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm outline-none transition focus:border-brand-green focus:ring-2 focus:ring-brand-green/10';

  const labelClass =
    'mb-2 block text-sm font-semibold text-[#26332F]';

  const startCooldown = (channel) => {
    const setter =
      channel === 'email' ? setEmailCooldown : setPhoneCooldown;

    const timerRef =
      channel === 'email' ? emailTimer : phoneTimer;

    clearInterval(timerRef.current);

    setter(60);

    let remaining = 60;

    timerRef.current = setInterval(() => {
      remaining -= 1;
      setter(remaining);

      if (remaining <= 0) {
        clearInterval(timerRef.current);
      }
    }, 1000);
  };

  const handleChange = (e) => {
    const { name, value } = e.target;

    if (name === 'phone') {
      setFormData((prev) => ({
        ...prev,
        phone: value.replace(/\D/g, '').slice(0, 10)
      }));
      return;
    }

    setFormData((prev) => ({
      ...prev,
      [name]: value
    }));
  };

  const handleGetLocation = () => {
    if (!navigator.geolocation) {
      setError('Geolocation is not supported by your browser.');
      return;
    }

    setLocating(true);
    setError('');
    setSuccess('');

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setFormData((prev) => ({
          ...prev,
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          address: prev.address ||
            `GPS Location (${position.coords.latitude.toFixed(4)}, ${position.coords.longitude.toFixed(4)})`
        }));

        setLocating(false);
        setSuccess('Location detected successfully.');
      },
      () => {
        setLocating(false);
        setError('Unable to detect location. Enter your address manually.');
      },
      { timeout: 10000, enableHighAccuracy: true }
    );
  };

  const getErrorMessage = (err, fallback) =>
    err.response?.data?.message ||
    err.response?.data?.error ||
    err.message ||
    fallback;

  // STEP 1: REGISTER
  const handleRegistration = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (formData.name.trim().length < 2 || formData.name.trim().length > 50) {
      setError('Enter a full name between 2 and 50 characters.');
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim())) {
      setError('Please enter a valid email address.');
      return;
    }

    if (!/^[6-9]\d{9}$/.test(formData.phone)) {
      setError('Enter a valid 10-digit Indian mobile number.');
      return;
    }

    if (!validatePassword(formData.password)) {
      setError(
        'Password must contain at least 8 characters, uppercase, lowercase, a number and a special character.'
      );
      return;
    }

    if (formData.password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    if (!formData.address.trim()) {
      setError('Please enter your address.');
      return;
    }

    if (!agreeTerms) {
      setError('Please accept the Terms and Conditions.');
      return;
    }

    if (role === 'provider' && Number(formData.hourlyRate) <= 0) {
      setError('Enter a valid hourly rate.');
      return;
    }

    if (role === 'provider' && !Number.isInteger(Number(formData.experienceYears))) {
      setError('Enter experience in whole years.');
      return;
    }

    if (role === 'provider' && formData.bio.trim().length > 300) {
      setError('Bio cannot exceed 300 characters.');
      return;
    }

    try {
      setLoading(true);

      const payload = {
        name: formData.name.trim(),
        email: formData.email.trim().toLowerCase(),
        phone: formData.phone,
        password: formData.password,
        role,
        address: formData.address.trim(),
        confirmPassword,
        latitude: formData.latitude === ''
          ? undefined
          : Number(formData.latitude),
        longitude: formData.longitude === ''
          ? undefined
          : Number(formData.longitude)
      };

      if (role === 'provider') {
        payload.serviceCategory = formData.serviceCategory;
        payload.hourlyRate = Number(formData.hourlyRate);
        payload.experienceYears = Number(formData.experienceYears);
        payload.bio = formData.bio.trim();
      }

      const response = await register(payload);
      const id = response?.pendingId;

      if (!id) {
        throw new Error(
          'pendingId was not returned by the server. Check the registration API response.'
        );
      }

      setPendingId(id);
      setPhoneVerificationRequired(response.phoneVerificationRequired !== false);
      setStep('email');
      startCooldown('email');

      setSuccess('Registration started. Check your email for the OTP.');
    } catch (err) {
      setError(getErrorMessage(err, 'Registration failed.'));
    } finally {
      setLoading(false);
    }
  };

  // STEP 2: VERIFY EMAIL
  const handleEmailVerification = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!/^\d{6}$/.test(emailOtp)) {
      setError('Enter the complete six-digit email OTP.');
      return;
    }

    try {
      setLoading(true);

      const result = await verifyEmail(pendingId, emailOtp);
      setEmailVerified(true);

      const requirePhoneVerification = result?.data?.phoneVerificationRequired !== false;
      setPhoneVerificationRequired(requirePhoneVerification);

      if (!requirePhoneVerification) {
        setSuccess('Email verified. Activating your account...');
        const loggedInUser = await completeRegistration(pendingId);
        setSuccess('Your FixNear account is ready!');
        navigate(dashboardPathForRole(loggedInUser.role), { replace: true });
        return;
      }

      setStep('phone');
      startCooldown('phone');

      if (result?.data?.phoneOtpSent === false) {
        setError(result.message || 'Email was verified, but the SMS OTP could not be sent.');
      } else {
        setSuccess('Email verified successfully. Now verify your phone.');
      }
    } catch (err) {
      setError(getErrorMessage(err, 'Email verification failed.'));
    } finally {
      setLoading(false);
    }
  };

  // STEP 3: VERIFY PHONE AND ACTIVATE ACCOUNT
  const handlePhoneVerification = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!/^\d{6}$/.test(phoneOtp)) {
      setError('Enter the complete six-digit phone OTP.');
      return;
    }

    try {
      setLoading(true);

      await verifyPhone(pendingId, phoneOtp);
      setPhoneVerified(true);

      setSuccess('Phone verified. Activating your account...');

      const loggedInUser = await completeRegistration(pendingId);

      setSuccess('Your FixNear account is ready!');

      navigate(dashboardPathForRole(loggedInUser.role), { replace: true });
    } catch (err) {
      setError(
        getErrorMessage(
          err,
          'Phone verification or account activation failed.'
        )
      );
    } finally {
      setLoading(false);
    }
  };

  // RESEND OTP
  const handleResendOtp = async (channel) => {
    setError('');
    setSuccess('');

    if (!pendingId) {
      setError('Registration session not found. Please register again.');
      return;
    }

    try {
      setLoading(true);

      await resendOtp(pendingId, channel);

      startCooldown(channel);

      setSuccess(`A new ${channel} OTP has been sent.`);

      if (channel === 'email') {
        setEmailOtp('');
      } else {
        setPhoneOtp('');
      }
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to resend OTP.'));
    } finally {
      setLoading(false);
    }
  };

  const renderOtpInput = (value, setter) => (
    <input
      type="text"
      value={value}
      onChange={(e) =>
        setter(e.target.value.replace(/\D/g, '').slice(0, 6))
      }
      placeholder="000000"
      inputMode="numeric"
      autoComplete="one-time-code"
      maxLength={6}
      className="w-full text-center tracking-[0.7em] text-2xl font-bold py-4 rounded-xl border border-gray-200 focus:border-brand-green outline-none"
      required
    />
  );

  return (
    <div className="min-h-screen bg-[#F5F7F5] px-4 py-10 flex items-center justify-center">
      <div className="w-full max-w-5xl border border-[#E6E8EC] bg-white rounded-3xl shadow-xl overflow-hidden grid md:grid-cols-[0.85fr_1.15fr]">

        {/* BRAND PANEL */}
        <div className="hidden md:flex flex-col justify-between border-r border-[#E6E8EC] bg-[#F5F7F5] p-10 text-[#252B33]">
          <div>
            <div className="flex items-center gap-3 mb-12">
              <img src="/fixnear-logo-horizontal.svg" alt="FixNEAR — The Right Help. Right Nearby. Right Now." className="h-10 w-auto max-w-[300px]" />
            </div>

            <h1 className="text-4xl font-bold leading-tight">
              Find trusted professionals near you.
            </h1>

            <p className="mt-5 text-[#667085] leading-7">
              Book reliable home services with a simple and secure experience.
            </p>

            <div className="mt-10 space-y-5">
              <div className="flex items-center gap-3">
                <ShieldCheck className="text-brand-green-dark" />
                Verified contact details
              </div>

              <div className="flex items-center gap-3">
                <CheckCircle className="text-brand-blue" />
                Simple service booking
              </div>

              <div className="flex items-center gap-3">
                <Smartphone className="text-brand-amber" />
                Easy account access
              </div>
            </div>
          </div>

          <p className="text-sm text-[#667085]">
            © {new Date().getFullYear()} FixNear
          </p>
        </div>

        {/* FORM PANEL */}
        <div className="p-6 sm:p-10">

          <div className="flex items-center gap-3 mb-7 md:hidden">
            <img src="/fixnear-logo-horizontal.svg" alt="FixNEAR" className="h-9 w-auto max-w-[220px]" />
          </div>

          {/* PROGRESS */}
          <div className="flex items-center gap-2 mb-8">
            {(phoneVerificationRequired ? ['details', 'email', 'phone'] : ['details', 'email']).map((item, index) => {
              const active = step === item;

              const completed =
                (item === 'details' && step !== 'details') ||
                (item === 'email' && emailVerified) ||
                (item === 'phone' && phoneVerified);

              return (
                <div key={item} className="flex-1">
                  <div
                    className={`h-1.5 rounded-full ${
                      active || completed
                        ? 'bg-brand-green-dark'
                        : 'bg-gray-200'
                    }`}
                  />

                  <p
                    className={`text-xs mt-2 font-semibold ${
                      active || completed
                        ? 'text-brand-green-dark'
                        : 'text-gray-400'
                    }`}
                  >
                    {['Details', 'Email OTP', 'Phone OTP'][index]}
                  </p>
                </div>
              );
            })}
          </div>

          {/* MESSAGES */}
          {error && (
            <div className="mb-5 flex items-start gap-2 bg-red-50 border border-red-100 text-red-700 p-3 rounded-xl text-sm">
              <AlertCircle size={18} className="shrink-0 mt-0.5" />
              {error}
            </div>
          )}

          {success && (
            <div className="mb-5 flex items-start gap-2 bg-green-50 border border-[#E6E8EC] text-green-700 p-3 rounded-xl text-sm">
              <CheckCircle size={18} className="shrink-0 mt-0.5" />
              {success}
            </div>
          )}

          {/* DETAILS STEP */}
          {step === 'details' && (
            <>
              <h2 className="text-3xl font-bold text-[#252B33]">
                Create your account
              </h2>

              <p className="text-gray-500 mt-2 mb-7 text-sm">
                Join FixNear as a customer or service professional.
              </p>

              {/* ROLE SELECTOR */}
              <div className="grid grid-cols-2 gap-3 mb-6">
                <button
                  type="button"
                  onClick={() => setRole('customer')}
                  className={`rounded-xl border p-3 text-sm font-semibold transition ${
                    role === 'customer'
                      ? 'border-brand-green bg-green-50 text-brand-green-dark'
                      : 'border-gray-200 text-gray-500'
                  }`}
                >
                  <User size={20} className="mx-auto mb-2" />
                  Customer
                </button>

                <button
                  type="button"
                  onClick={() => setRole('provider')}
                  className={`rounded-xl border p-3 text-sm font-semibold transition ${
                    role === 'provider'
                      ? 'border-brand-green bg-green-50 text-brand-green-dark'
                      : 'border-gray-200 text-gray-500'
                  }`}
                >
                  <Briefcase size={20} className="mx-auto mb-2" />
                  Provider
                </button>
              </div>

              <form onSubmit={handleRegistration} className="space-y-4">

                <div>
                  <label className={labelClass}>Full Name</label>
                  <input
                    name="name"
                    value={formData.name}
                    onChange={handleChange}
                    placeholder="Enter your full name"
                    className={inputClass}
                    required
                  />
                </div>

                <div>
                  <label className={labelClass}>Email Address</label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-3.5 text-gray-400" size={18} />
                    <input
                      type="email"
                      name="email"
                      value={formData.email}
                      onChange={handleChange}
                      placeholder="you@example.com"
                      className={`${inputClass} pl-10`}
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className={labelClass}>Mobile Number</label>
                  <div className="flex">
                    <span className="border border-gray-200 bg-gray-100 rounded-l-xl px-3 py-3 text-sm text-gray-600">
                      +91
                    </span>
                    <input
                      type="tel"
                      name="phone"
                      value={formData.phone}
                      onChange={handleChange}
                      placeholder="10-digit mobile number"
                      className={`${inputClass} rounded-l-none`}
                      maxLength={10}
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className={labelClass}>Password</label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-3.5 text-gray-400" size={18} />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      name="password"
                      value={formData.password}
                      onChange={handleChange}
                      placeholder="Create a strong password"
                      className={`${inputClass} pl-10 pr-12`}
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-3.5 text-gray-400"
                    >
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                  <p className="text-xs text-gray-400 mt-2">
                    Minimum 8 characters, uppercase, lowercase, number and special character.
                  </p>
                </div>

                <div>
                  <label className={labelClass}>Confirm Password</label>
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Confirm your password"
                    className={inputClass}
                    required
                  />
                </div>

                {/* PROVIDER FIELDS */}
                {role === 'provider' && (
                  <div className="border border-gray-200 rounded-2xl p-4 space-y-4">
                    <h3 className="font-bold text-brand-green-dark flex items-center gap-2">
                      <Briefcase size={18} />
                      Professional Details
                    </h3>

                    <div>
                      <label className={labelClass}>Service Category</label>
                      <select
                        name="serviceCategory"
                        value={formData.serviceCategory}
                        onChange={handleChange}
                        className={inputClass}
                      >
                        {SERVICE_CATEGORIES.map((category) => (
                          <option key={category.value} value={category.value}>
                            {category.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className={labelClass}>Hourly Rate (₹)</label>
                      <input
                        type="number"
                        name="hourlyRate"
                        min="1"
                        value={formData.hourlyRate}
                        onChange={handleChange}
                        className={inputClass}
                        required
                      />
                    </div>

                    <div>
                      <label className={labelClass}>Experience (Years)</label>
                      <input
                        type="number"
                        name="experienceYears"
                        min="0"
                        value={formData.experienceYears}
                        onChange={handleChange}
                        className={inputClass}
                        required
                      />
                    </div>

                    <div>
                      <label className={labelClass}>Professional Bio</label>
                      <textarea
                        name="bio"
                        value={formData.bio}
                        onChange={handleChange}
                        placeholder="Describe your experience and services..."
                        className={inputClass}
                        rows={3}
                      />
                    </div>
                  </div>
                )}

                {/* ADDRESS */}
                <div>
                  <label className={labelClass}>Address</label>
                  <div className="relative">
                    <MapPin className="absolute left-3 top-3.5 text-gray-400" size={18} />
                    <input
                      name="address"
                      value={formData.address}
                      onChange={handleChange}
                      placeholder="Enter your full address"
                      className={`${inputClass} pl-10`}
                      required
                    />
                  </div>

                  <button
                    type="button"
                    onClick={handleGetLocation}
                    disabled={locating}
                    className="mt-2 text-sm font-semibold text-brand-green-dark flex items-center gap-2 disabled:opacity-50"
                  >
                    <Navigation size={16} />
                    {locating ? 'Detecting location...' : 'Use my current location'}
                  </button>

                  {formData.latitude !== '' && (
                    <p className="text-xs text-gray-400 mt-1">
                      Coordinates: {formData.latitude}, {formData.longitude}
                    </p>
                  )}
                </div>

                {/* TERMS */}
                <label className="flex gap-3 items-start text-sm text-gray-500">
                  <input
                    type="checkbox"
                    checked={agreeTerms}
                    onChange={(e) => setAgreeTerms(e.target.checked)}
                    className="mt-1 accent-brand-green-dark"
                  />
                  <span>
                    I agree to FixNear's Terms of Service and Privacy Policy.
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={loading}
                  className="fn-primary-button w-full py-3.5 rounded-xl font-bold flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  {loading ? 'Creating registration...' : 'Continue to Verification'}
                  {!loading && <ArrowRight size={18} />}
                </button>
              </form>
            </>
          )}

          {/* EMAIL OTP STEP */}
          {step === 'email' && (
            <form onSubmit={handleEmailVerification} className="space-y-6">
              <div className="text-center py-5">
                <div className="w-16 h-16 bg-[#E8F3EF] rounded-2xl flex items-center justify-center mx-auto mb-5 text-brand-green-dark">
                  <Mail size={30} />
                </div>

                <h2 className="text-2xl font-bold text-[#202B29]">
                  Verify your email
                </h2>

                <p className="text-sm text-gray-500 mt-3">
                  We sent a six-digit verification code to
                </p>

                <p className="font-bold text-brand-green-dark mt-1 break-all">
                  {formData.email}
                </p>
              </div>

              {renderOtpInput(emailOtp, setEmailOtp)}

              <button
                type="submit"
                disabled={loading || emailOtp.length !== 6}
                className="fn-primary-button w-full py-3.5 rounded-xl font-bold disabled:opacity-50"
              >
                {loading ? 'Verifying...' : 'Verify Email'}
              </button>

              <button
                type="button"
                onClick={() => handleResendOtp('email')}
                disabled={loading || emailCooldown > 0}
                className="w-full text-sm font-semibold text-brand-green-dark disabled:text-gray-400 flex justify-center items-center gap-2"
              >
                <RefreshCw size={15} />
                {emailCooldown > 0
                  ? `Resend available in ${emailCooldown}s`
                  : 'Resend Email OTP'}
              </button>
            </form>
          )}

          {/* PHONE OTP STEP */}
          {phoneVerificationRequired && step === 'phone' && (
            <form onSubmit={handlePhoneVerification} className="space-y-6">
              <div className="text-center py-5">
                <div className="w-16 h-16 bg-[#E8F3EF] rounded-2xl flex items-center justify-center mx-auto mb-5 text-brand-green-dark">
                  <Phone size={30} />
                </div>

                <h2 className="text-2xl font-bold text-[#202B29]">
                  Verify your phone
                </h2>

                <p className="text-sm text-gray-500 mt-3">
                  We sent a six-digit SMS code to
                </p>

                <p className="font-bold text-brand-green-dark mt-1">
                  +91 {formData.phone}
                </p>
              </div>

              {renderOtpInput(phoneOtp, setPhoneOtp)}

              <button
                type="submit"
                disabled={loading || phoneOtp.length !== 6}
                className="fn-primary-button w-full py-3.5 rounded-xl font-bold disabled:opacity-50"
              >
                {loading ? 'Verifying...' : 'Verify Phone & Complete Registration'}
              </button>

              <button
                type="button"
                onClick={() => handleResendOtp('phone')}
                disabled={loading || phoneCooldown > 0}
                className="w-full text-sm font-semibold text-brand-green-dark disabled:text-gray-400 flex justify-center items-center gap-2"
              >
                <RefreshCw size={15} />
                {phoneCooldown > 0
                  ? `Resend available in ${phoneCooldown}s`
                  : 'Resend SMS OTP'}
              </button>
            </form>
          )}

          {/* FOOTER */}
          <div className="border-t border-gray-100 mt-8 pt-6 text-center">
            {step === 'details' ? (
              <p className="text-sm text-gray-500">
                Already have an account?{' '}
                <Link
                  to="/login"
                  className="font-bold text-brand-green-dark"
                >
                  Login
                </Link>
              </p>
            ) : (
              <p className="text-xs text-gray-400">
                Your account will be activated after the required verification steps succeed.
              </p>
            )}

            <Link
              to="/"
              className="inline-block mt-4 text-xs text-gray-400 hover:text-brand-blue"
            >
              Back to Homepage
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Register;
