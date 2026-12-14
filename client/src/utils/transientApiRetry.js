const RETRYABLE_GATEWAY_STATUSES = new Set([500, 502, 503, 504]);
export const MAX_TRANSIENT_GET_RETRIES = 5;

export const shouldRetryTransientGet = (error, retryCount) => {
  if (retryCount >= MAX_TRANSIENT_GET_RETRIES || error?.config?.signal?.aborted) return false;
  if (String(error?.config?.method || 'get').toLowerCase() !== 'get') return false;
  if (error?.code === 'ERR_CANCELED' || error?.name === 'CanceledError') return false;
  return !error?.response || RETRYABLE_GATEWAY_STATUSES.has(error.response.status);
};

export const getTransientRetryDelayMs = (retryCount) => Math.min(400 * (2 ** retryCount), 2000);
