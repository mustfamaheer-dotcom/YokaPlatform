import axios from 'axios';

const BASE_URL = import.meta.env.VITE_API_URL !== undefined
  ? import.meta.env.VITE_API_URL
  : (typeof window !== 'undefined' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1' ? '' : 'http://localhost:3001');

// Cache guest cart token in memory to avoid synchronous localStorage hits on every request
let cachedGuestToken = null;
const getGuestCartToken = () => {
  if (typeof window === 'undefined') return '';
  if (cachedGuestToken) return cachedGuestToken;
  let token = localStorage.getItem('yoka_guest_cart_token');
  if (!token) {
    token = 'guest_' + Math.random().toString(36).substring(2, 15) + '_' + Date.now();
    localStorage.setItem('yoka_guest_cart_token', token);
  }
  cachedGuestToken = token;
  return token;
};

const api = axios.create({
  baseURL: BASE_URL,
  headers: {
    'Content-Type': 'application/json'
  }
});

// Interceptor to always attach guest cart token
api.interceptors.request.use((config) => {
  const guestToken = getGuestCartToken();
  if (guestToken) {
    config.headers['x-guest-cart-token'] = guestToken;
  }
  const customerToken = localStorage.getItem('yoka_customer_token');
  if (customerToken) {
    config.headers.Authorization = `Bearer ${customerToken}`;
  }
  return config;
});

// Bounded short-TTL GET memory cache + in-flight GET request deduplication
const MAX_CACHE_ENTRIES = 120;
const LONG_TTL_MS = 120 * 1000; // 2 min for settings, categories, branches, shipping, payment methods
const SHORT_TTL_MS = 30 * 1000; // 30s for catalog listings & product details

const getCache = new Map(); // key -> { res, expiresAt }
const inflightGets = new Map(); // key -> Promise

const getCacheTTL = (url) => {
  if (!url || typeof url !== 'string') return 0;
  // Never cache dynamic user/transactional endpoints
  if (
    url.startsWith('/api/ecp/cart') ||
    url.startsWith('/api/ecp/checkout/order') ||
    url.startsWith('/api/ecp/checkout/reserve') ||
    url.startsWith('/api/ecp/track')
  ) {
    return 0;
  }
  if (
    url.startsWith('/api/ecp/catalog/store-settings') ||
    url.startsWith('/api/ecp/catalog/categories') ||
    url.startsWith('/api/ecp/catalog/branches') ||
    url.startsWith('/api/ecp/checkout/shipping-rates') ||
    url.startsWith('/api/ecp/checkout/payment-methods')
  ) {
    return LONG_TTL_MS;
  }
  if (url.startsWith('/api/ecp/catalog')) {
    return SHORT_TTL_MS;
  }
  return 0;
};

const stableSerializeParams = (params) => {
  if (!params || typeof params !== 'object') return '';
  const keys = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== '')
    .sort();
  if (keys.length === 0) return '';
  const sorted = {};
  for (const k of keys) sorted[k] = params[k];
  return JSON.stringify(sorted);
};

const buildCacheKey = (url, config) => {
  const paramStr = stableSerializeParams(config?.params);
  return paramStr ? `${url}?${paramStr}` : url;
};

const setCacheEntry = (key, res, ttl) => {
  if (getCache.size >= MAX_CACHE_ENTRIES) {
    // Evict oldest entry (Map preserves insertion order)
    const oldestKey = getCache.keys().next().value;
    if (oldestKey !== undefined) getCache.delete(oldestKey);
  }
  getCache.set(key, {
    res: { data: res.data, status: res.status, statusText: res.statusText, headers: res.headers },
    expiresAt: Date.now() + ttl
  });
};

export const invalidateApiCache = (prefix = '') => {
  if (!prefix) {
    getCache.clear();
    return;
  }
  for (const key of getCache.keys()) {
    if (key.startsWith(prefix)) {
      getCache.delete(key);
    }
  }
};

const rawGet = api.get.bind(api);
api.get = (url, config) => {
  const ttl = config?.skipCache ? 0 : getCacheTTL(url);
  if (ttl <= 0) {
    return rawGet(url, config);
  }

  const key = buildCacheKey(url, config);
  const now = Date.now();
  const cached = getCache.get(key);
  if (cached && cached.expiresAt > now) {
    // Refresh insertion order for LRU behavior
    getCache.delete(key);
    getCache.set(key, cached);
    return Promise.resolve({ ...cached.res });
  }
  if (cached) {
    getCache.delete(key);
  }

  const inflight = inflightGets.get(key);
  if (inflight) {
    return inflight.then((res) => ({ ...res }));
  }

  const requestPromise = rawGet(url, config)
    .then((res) => {
      if (res?.status >= 200 && res?.status < 300 && res?.data?.success !== false) {
        setCacheEntry(key, res, ttl);
      }
      return res;
    })
    .finally(() => {
      inflightGets.delete(key);
    });

  inflightGets.set(key, requestPromise);
  return requestPromise;
};

// Automatically invalidate relevant GET cache on mutations
api.interceptors.response.use((response) => {
  const method = (response?.config?.method || '').toLowerCase();
  if (method === 'post' || method === 'put' || method === 'patch' || method === 'delete') {
    const url = response?.config?.url || '';
    if (url.startsWith('/api/ecp/checkout/order') || url.startsWith('/api/ecp/checkout/reserve')) {
      // Stock levels changed after reservation or order placement
      invalidateApiCache('/api/ecp/catalog');
    } else if (!url.startsWith('/api/ecp/cart') && !url.startsWith('/api/ecp/track')) {
      invalidateApiCache();
    }
  }
  return response;
});

export default api;
