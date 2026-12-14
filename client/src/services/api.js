import axios from 'axios';
import { getTransientRetryDelayMs, shouldRetryTransientGet } from '../utils/transientApiRetry.js';

const configuredApiUrl = import.meta.env?.VITE_API_URL?.replace(/\/$/, '');
const apiBaseUrl = configuredApiUrl
  ? (configuredApiUrl.endsWith('/api') ? configuredApiUrl : `${configuredApiUrl}/api`)
  : '/api';

const api = axios.create({
  baseURL: apiBaseUrl,
  headers: {
    'Content-Type': 'application/json'
  }
});

// Interceptor to inject JWT from localStorage
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('fixnear_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Interceptor to handle 401 Unauthorized responses
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const config = error.config;
    const retryCount = config?._fixnearTransientRetryCount || 0;
    if (config && shouldRetryTransientGet(error, retryCount)) {
      config._fixnearTransientRetryCount = retryCount + 1;
      return new Promise((resolve) => window.setTimeout(resolve, getTransientRetryDelayMs(retryCount)))
        .then(() => api.request(config));
    }
    if (error.response && error.response.status === 401) {
      // Clear token if expired or unauthorized
      if (localStorage.getItem('fixnear_token')) {
        localStorage.removeItem('fixnear_token');
        localStorage.removeItem('fixnear_user');
      }
    }
    return Promise.reject(error);
  }
);

export default api;
