
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { dashboardPathAfterLogin } from '../utils/authRouting';
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  ShieldCheck,
  AlertCircle
} from 'lucide-react';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const value = email.trim();

    if (!value || !password) {
      setError('Please enter your email and password.');
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setError('Enter a valid email address.');
      return;
    }

    try {
      setSubmitting(true);

      const user = await login(value, password);

      navigate(dashboardPathAfterLogin(user.role, location.state?.from), { replace: true });
    } catch (err) {
      setError(
        err.response?.data?.message ||
        err.message ||
        'Unable to login.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[85vh] flex items-center justify-center bg-[#F5F7F5] px-4 py-10">

      <div className="w-full max-w-5xl border border-[#E6E8EC] bg-white rounded-3xl shadow-xl overflow-hidden grid md:grid-cols-2">

        <div className="hidden md:flex flex-col justify-between border-r border-[#E6E8EC] bg-[#F5F7F5] text-[#252B33] p-12">

          <div>
            <div className="flex items-center gap-3 mb-12">
              <img src="/fixnear-logo-horizontal.svg" alt="FixNEAR — The Right Help. Right Nearby. Right Now." className="h-10 w-auto max-w-[300px]" />
            </div>

            <h1 className="text-4xl font-bold leading-tight">
              Your home deserves the best care.
            </h1>

            <p className="mt-5 text-[#667085] leading-7">
              Find trusted local professionals for repairs,
              maintenance and everyday home services.
            </p>

            <div className="mt-10 space-y-5">
              <div className="flex items-center gap-3">
                <ShieldCheck className="text-brand-green-dark" />
                Verified service professionals
              </div>

              <div className="flex items-center gap-3">
                <ShieldCheck className="text-brand-blue" />
                Simple and secure booking
              </div>

              <div className="flex items-center gap-3">
                <ShieldCheck className="text-brand-amber" />
                Booking status updates in your dashboard
              </div>
            </div>
          </div>

          <p className="text-sm text-[#667085]">
            © {new Date().getFullYear()} FixNear. All rights reserved.
          </p>
        </div>

        <div className="p-8 sm:p-12 flex flex-col justify-center">

          <div className="mb-7 md:hidden">
            <img src="/fixnear-logo-horizontal.svg" alt="FixNEAR" className="h-9 w-auto max-w-[220px]" />
          </div>

          <div className="mb-8">
            <h2 className="text-3xl font-bold text-[#252B33]">
              Welcome back
            </h2>

            <p className="text-gray-500 mt-2">
              Customers and providers use the same sign-in form.
            </p>
          </div>

          {error && (
            <div className="mb-5 flex gap-2 bg-red-50 text-red-700 p-3 rounded-xl text-sm">
              <AlertCircle size={18} />
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">

            <div>
              <label className="block text-sm font-semibold mb-2 text-gray-700">
                Email
              </label>

              <div className="relative">
                <Mail className="absolute left-4 top-3.5 text-gray-400" size={19} />

                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter your email"
                  className="w-full border border-gray-200 rounded-xl pl-12 pr-4 py-3 outline-none focus:border-brand-green focus:ring-2 focus:ring-brand-green/10"
                  autoComplete="email"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold mb-2 text-gray-700">
                Password
              </label>

              <div className="relative">
                <Lock className="absolute left-4 top-3.5 text-gray-400" size={19} />

                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full border border-gray-200 rounded-xl pl-12 pr-12 py-3 outline-none focus:border-brand-green focus:ring-2 focus:ring-brand-green/10"
                  autoComplete="current-password"
                  required
                />

                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-4 top-3.5 text-gray-400"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={19} /> : <Eye size={19} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="fn-primary-button w-full py-3.5 rounded-xl font-semibold flex justify-center items-center gap-2 disabled:opacity-60"
            >
              {submitting ? 'Signing in...' : 'Login'}
              {!submitting && <ArrowRight size={18} />}
            </button>

          </form>

          <p className="text-center text-sm text-gray-500 mt-8">
            Don't have an account?{' '}
            <Link
              to="/register"
              className="font-bold text-brand-blue hover:underline"
            >
              Sign Up
            </Link>
          </p>

          <Link
            to="/"
            className="text-center text-sm text-gray-400 mt-5 hover:text-brand-blue"
          >
            Back to Homepage
          </Link>

        </div>
      </div>
    </div>
  );
}
