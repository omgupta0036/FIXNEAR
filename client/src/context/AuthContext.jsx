
import {
  createContext,
  useContext,
  useEffect,
  useState
} from 'react';

import api from '../services/api';

const AuthContext = createContext(null);

const TOKEN_KEY = 'fixnear_token';
const USER_KEY = 'fixnear_user';

export const AuthProvider = ({ children }) => {

  // Restore saved user
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(USER_KEY));
    } catch {
      return null;
    }
  });

  // Restore saved token
  const [token, setToken] = useState(
    () => localStorage.getItem(TOKEN_KEY)
  );

  const [authLoading, setAuthLoading] = useState(false);
  const [loading, setLoading] = useState(() => Boolean(localStorage.getItem(TOKEN_KEY)));

  // SAVE LOGIN SESSION
  const saveSession = (data) => {

    const accessToken =
      data?.token ||
      data?.accessToken ||
      data?.data?.token ||
      data?.data?.accessToken;

    const loggedInUser =
      data?.user ||
      data?.data?.user ||
      data?.data;

    if (!accessToken || !loggedInUser) {
      throw new Error(
        'Server did not return a valid login session.'
      );
    }

    localStorage.setItem(TOKEN_KEY, accessToken);

    localStorage.setItem(
      USER_KEY,
      JSON.stringify(loggedInUser)
    );

    setToken(accessToken);
    setUser(loggedInUser);

    return loggedInUser;
  };

  // RESTORE AUTHORIZATION HEADER
  useEffect(() => {

    if (token) {
      api.defaults.headers.common.Authorization =
        `Bearer ${token}`;
    } else {
      delete api.defaults.headers.common.Authorization;
    }

  }, [token]);

  // Confirm the saved token still matches an active account.
  useEffect(() => {
    if (!token) {
      return undefined;
    }

    let cancelled = false;

    api.get('/auth/me')
      .then((response) => {
        const loggedInUser = response.data?.data?.user || response.data?.user;
        if (!loggedInUser || cancelled) return;
        localStorage.setItem(USER_KEY, JSON.stringify(loggedInUser));
        setUser(loggedInUser);
      })
      .catch(() => {
        if (cancelled) return;
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USER_KEY);
        setToken(null);
        setUser(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  // REGISTER USER
  const register = async (userData) => {
    const response = await api.post('/auth/register', userData);
    const body = response.data;

    if (!body?.success || !body?.data?.pendingId) {
      throw new Error(
        body?.message ||
        'pendingId was not returned by the server. Check the registration API response.'
      );
    }

    return body.data;
  };

  // VERIFY EMAIL OTP
  const verifyEmail = async (pendingId, otp) => {

    const response = await api.post(
      '/auth/verify/email',
      {
        pendingId,
        otp
      }
    );

    return response.data;
  };

  // VERIFY PHONE OTP
  const verifyPhone = async (pendingId, otp) => {

    const response = await api.post(
      '/auth/verify/phone',
      {
        pendingId,
        otp
      }
    );

    return response.data;
  };

  // RESEND OTP
  const resendOtp = async (pendingId, channel) => {

    if (!['email', 'phone'].includes(channel)) {
      throw new Error('Invalid OTP channel.');
    }

    const response = await api.post(
      `/auth/resend/${channel}`,
      {
        pendingId
      }
    );

    return response.data;
  };

  // COMPLETE REGISTRATION
  const completeRegistration = async (pendingId) => {

    const response = await api.post(
      '/auth/complete-registration',
      {
        pendingId
      }
    );

    const body = response.data;
    if (!body?.success || !body?.data?.token || !body?.data?.user) {
      throw new Error(body?.message || 'Server did not return a valid login session.');
    }

    return saveSession(body.data);
  };

  // LOGIN WITH EMAIL AND PASSWORD ONLY
  const login = async (email, password) => {

    setAuthLoading(true);

    try {

      const response = await api.post(
        '/auth/login',
        {
          email: email.trim().toLowerCase(),
          password
        }
      );

      // Keep accepting the response shapes supported by the existing app while
      // the API standardizes on { success, data: { token, user } }.
      const data = response.data?.data || response.data;
      return saveSession(data);

    } finally {

      setAuthLoading(false);

    }
  };

  // LOGOUT
  const logout = () => {

    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);

    setToken(null);
    setUser(null);

    delete api.defaults.headers.common.Authorization;
  };

  // UPDATE USER
  const updateUser = (updatedUser) => {

    setUser(updatedUser);

    localStorage.setItem(
      USER_KEY,
      JSON.stringify(updatedUser)
    );
  };

  // CONTEXT VALUES
  const value = {

    user,
    token,

    authLoading,
    loading,

    isAuthenticated: Boolean(token && user),

    register,
    verifyEmail,
    verifyPhone,
    resendOtp,
    completeRegistration,

    login,
    logout,
    updateUser

  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};

// CUSTOM AUTH HOOK
export const useAuth = () => {

  const context = useContext(AuthContext);

  if (!context) {
    throw new Error(
      'useAuth must be used inside AuthProvider.'
    );
  }

  return context;
};
