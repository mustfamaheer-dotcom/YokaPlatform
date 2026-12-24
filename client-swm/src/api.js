import axios from 'axios';

const BASE_URL = import.meta.env.VITE_API_URL !== undefined
  ? import.meta.env.VITE_API_URL
  : (typeof window !== 'undefined' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1' ? '' : 'http://localhost:3001');

const api = axios.create({
  baseURL: BASE_URL,
  timeout: 120000, // 2 minutes timeout to comfortably handle large bulk transactions
  headers: {
    'Content-Type': 'application/json'
  }
});

// =========================================================================
// IN-FLIGHT GET DEDUPLICATION + SHORT-TTL MEMORY CACHE + MUTATION INVALIDATION
// =========================================================================
const MAX_CACHE_ENTRIES = 200;
const getCache = new Map();       // key -> { data, status, statusText, headers, expiresAt, url }
const inFlightGets = new Map();   // key -> Promise<AxiosResponse>
let cacheEpoch = 0;               // Incremented on invalidations to avoid stale in-flight writes

// Endpoints that must NEVER be cached (in-flight dedup still applies)
const NO_CACHE_PATTERNS = [
  '/api/auth/',
  '/api/swm/pos/session/',
  '/api/swm/pos/search',
  '/api/swm/pos/invoices/'
];

// Tiered TTL rules (first match wins)
const TTL_RULES = [
  // Rarely-changing reference/lookup data (60s)
  { prefix: '/api/swm/branches', exactOrSlash: true, ttl: 60_000 },
  { prefix: '/api/swm/categories', ttl: 60_000 },
  { prefix: '/api/swm/attributes', ttl: 60_000 },
  { prefix: '/api/swm/store-settings', ttl: 60_000 },
  { prefix: '/api/swm/loyalty/settings', ttl: 60_000 },
  { prefix: '/api/swm/pos/settings', ttl: 60_000 },
  { prefix: '/api/swm/orders/shipping-rates', ttl: 60_000 },
  { prefix: '/api/swm/orders/shipping-carriers', ttl: 60_000 },
  { prefix: '/api/swm/orders/payment-methods', ttl: 60_000 },

  // Moderately-changing lists & counts (15s)
  { prefix: '/api/swm/users', ttl: 15_000 },
  { prefix: '/api/swm/suppliers', ttl: 15_000 },
  { prefix: '/api/swm/pos/expense-categories', ttl: 15_000 },
  { prefix: '/api/swm/wm-permissions', ttl: 15_000 },
  { prefix: '/api/swm/orders/pending-count', ttl: 15_000 },
  { prefix: '/api/swm/orders/staff-preparers', ttl: 15_000 },
  { prefix: '/api/swm/treasury/withdrawal-reasons', ttl: 15_000 },
  { prefix: '/api/swm/analytics', ttl: 15_000 },
  { prefix: '/api/swm/visitor-analytics', ttl: 15_000 },

  // Fast-changing operational reads (4s — collapses duplicate mounts & rapid clicks)
  { prefix: '/api/swm/products', ttl: 4_000 },
  { prefix: '/api/swm/transfers', ttl: 4_000 },
  { prefix: '/api/swm/purchases', ttl: 4_000 },
  { prefix: '/api/swm/orders', ttl: 4_000 },
  { prefix: '/api/swm/stock-audit', ttl: 4_000 },
  { prefix: '/api/swm/stock-adjustments', ttl: 4_000 },
  { prefix: '/api/swm/expenses', ttl: 4_000 },
  { prefix: '/api/swm/treasury', ttl: 4_000 },
  { prefix: '/api/swm/branches-daily', ttl: 4_000 },
  { prefix: '/api/swm/branch-shifts-monitor', ttl: 4_000 },
  { prefix: '/api/swm/loyalty', ttl: 4_000 },
  { prefix: '/health', ttl: 10_000 }
];

// Cross-resource invalidation map on mutations (POST/PUT/PATCH/DELETE)
const INVALIDATION_RULES = {
  '/api/swm/pos': [
    '/api/swm/pos',
    '/api/swm/products',
    '/api/swm/stock-audit',
    '/api/swm/treasury',
    '/api/swm/branches-daily',
    '/api/swm/branch-shifts-monitor',
    '/api/swm/analytics',
    '/api/swm/loyalty',
    '/api/swm/expenses',
    '/api/swm/transfers/branch-stock'
  ],
  '/api/swm/transfers': [
    '/api/swm/transfers',
    '/api/swm/products',
    '/api/swm/stock-audit',
    '/api/swm/stock-adjustments',
    '/api/swm/branches-daily'
  ],
  '/api/swm/purchases': [
    '/api/swm/purchases',
    '/api/swm/products',
    '/api/swm/stock-audit',
    '/api/swm/suppliers',
    '/api/swm/treasury',
    '/api/swm/branches-daily',
    '/api/swm/transfers/branch-stock'
  ],
  '/api/swm/products': [
    '/api/swm/products',
    '/api/swm/stock-audit',
    '/api/swm/transfers/branch-stock',
    '/api/swm/categories',
    '/api/swm/analytics'
  ],
  '/api/swm/orders': [
    '/api/swm/orders',
    '/api/swm/products',
    '/api/swm/stock-audit',
    '/api/swm/branches-daily',
    '/api/swm/treasury',
    '/api/swm/analytics'
  ],
  '/api/swm/stock-audit': [
    '/api/swm/stock-audit',
    '/api/swm/stock-adjustments',
    '/api/swm/products',
    '/api/swm/transfers/branch-stock'
  ],
  '/api/swm/stock-adjustments': [
    '/api/swm/stock-adjustments',
    '/api/swm/stock-audit',
    '/api/swm/products',
    '/api/swm/transfers/branch-stock'
  ],
  '/api/swm/expenses': [
    '/api/swm/expenses',
    '/api/swm/treasury',
    '/api/swm/branches-daily',
    '/api/swm/analytics',
    '/api/swm/admin-journals'
  ],
  '/api/swm/treasury': [
    '/api/swm/treasury',
    '/api/swm/expenses',
    '/api/swm/branches-daily',
    '/api/swm/analytics',
    '/api/swm/admin-journals',
    '/api/swm/pos/expense-categories',
    '/api/swm/pos/settings',
    '/api/swm/store-settings'
  ],
  '/api/swm/admin-journals': [
    '/api/swm/admin-journals',
    '/api/swm/expenses',
    '/api/swm/treasury',
    '/api/swm/branches-daily',
    '/api/swm/analytics'
  ],
  '/api/swm/branches': [
    '/api/swm/branches',
    '/api/swm/branches-daily',
    '/api/swm/branch-shifts-monitor'
  ],
  '/api/swm/categories': ['/api/swm/categories', '/api/swm/products'],
  '/api/swm/attributes': ['/api/swm/attributes', '/api/swm/products'],
  '/api/swm/users': ['/api/swm/users', '/api/swm/wm-permissions', '/api/swm/branch-shifts-monitor'],
  '/api/swm/wm-permissions': ['/api/swm/wm-permissions', '/api/swm/users'],
  '/api/swm/store-settings': [
    '/api/swm/store-settings',
    '/api/swm/pos/settings',
    '/api/swm/pos/expense-categories',
    '/api/swm/loyalty/settings'
  ],
  '/api/swm/loyalty': ['/api/swm/loyalty', '/api/swm/store-settings'],
  '/api/swm/suppliers': ['/api/swm/suppliers']
};

function normalizePath(url = '') {
  if (!url) return '';
  let path = String(url);
  if (BASE_URL && path.startsWith(BASE_URL)) {
    path = path.slice(BASE_URL.length);
  }
  const qIdx = path.indexOf('?');
  return qIdx >= 0 ? path.slice(0, qIdx) : path;
}

function getQueryFromUrl(url = '') {
  const qIdx = String(url).indexOf('?');
  return qIdx >= 0 ? String(url).slice(qIdx + 1) : '';
}

function stableSerializeParams(params) {
  if (!params || typeof params !== 'object') return '';
  const keys = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== '')
    .sort();
  if (keys.length === 0) return '';
  return keys
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(params[k]))}`)
    .join('&');
}

function getTokenFingerprint() {
  try {
    const token = localStorage.getItem('accessToken');
    return token ? token.slice(-12) : 'anon';
  } catch (e) {
    return 'anon';
  }
}

function buildRequestKey(url, config = {}) {
  const path = normalizePath(url);
  const urlQuery = getQueryFromUrl(url);
  const paramQuery = stableSerializeParams(config.params);
  const fullQuery = [urlQuery, paramQuery].filter(Boolean).join('&');
  return `${getTokenFingerprint()}::${path}?${fullQuery}`;
}

function getTtlForPath(path) {
  for (const pat of NO_CACHE_PATTERNS) {
    if (path.startsWith(pat)) return 0;
  }
  for (const rule of TTL_RULES) {
    if (rule.exactOrSlash) {
      if (path === rule.prefix || path.startsWith(rule.prefix + '/')) {
        return rule.ttl;
      }
    } else if (path.startsWith(rule.prefix)) {
      return rule.ttl;
    }
  }
  return 0;
}

function cloneResponseShell(entry, config) {
  return {
    data: entry.data,
    status: entry.status,
    statusText: entry.statusText,
    headers: entry.headers,
    config,
    request: {}
  };
}

function setCacheEntry(key, path, response, ttl) {
  if (ttl <= 0 || !response || response.status < 200 || response.status >= 300) return;
  if (getCache.size >= MAX_CACHE_ENTRIES) {
    const now = Date.now();
    for (const [k, v] of getCache) {
      if (v.expiresAt <= now) getCache.delete(k);
    }
    if (getCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = getCache.keys().next().value;
      if (oldestKey !== undefined) getCache.delete(oldestKey);
    }
  }
  getCache.set(key, {
    data: response.data,
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
    url: path,
    expiresAt: Date.now() + ttl
  });
}

export function clearApiCache() {
  cacheEpoch += 1;
  getCache.clear();
  inFlightGets.clear();
}

export function invalidateCacheForUrl(url) {
  const path = normalizePath(url);
  if (!path) return;
  if (path.startsWith('/api/auth/')) {
    clearApiCache();
    return;
  }

  cacheEpoch += 1;
  let prefixes = null;
  for (const [ruleKey, rulePrefixes] of Object.entries(INVALIDATION_RULES)) {
    if (path === ruleKey || path.startsWith(ruleKey + '/')) {
      prefixes = rulePrefixes;
      break;
    }
  }
  if (!prefixes) {
    const parts = path.split('/').filter(Boolean);
    prefixes = parts.length >= 3 ? [`/${parts[0]}/${parts[1]}/${parts[2]}`] : [path];
  }

  const matchesPrefix = (entryPath) =>
    prefixes.some((p) => entryPath === p || entryPath.startsWith(p + '/') || entryPath.startsWith(p + '?'));

  for (const [key, entry] of getCache) {
    if (matchesPrefix(entry.url)) {
      getCache.delete(key);
    }
  }

  for (const key of inFlightGets.keys()) {
    const sepIdx = key.indexOf('::');
    const rest = sepIdx >= 0 ? key.slice(sepIdx + 2) : key;
    const qIdx = rest.indexOf('?');
    const entryPath = qIdx >= 0 ? rest.slice(0, qIdx) : rest;
    if (matchesPrefix(entryPath)) {
      inFlightGets.delete(key);
    }
  }
}

// Wrap api.get with in-flight deduplication + short-TTL memory cache
const rawGet = api.get.bind(api);
api.get = (url, config = {}) => {
  const responseType = config?.responseType;
  const skipCache = Boolean(config?.skipCache || config?.forceRefresh);
  if (responseType === 'blob' || responseType === 'arraybuffer' || config?.signal) {
    return rawGet(url, config);
  }

  const path = normalizePath(url);
  const ttl = skipCache ? 0 : getTtlForPath(path);
  const key = buildRequestKey(url, config);

  if (ttl > 0) {
    const cached = getCache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return Promise.resolve(cloneResponseShell(cached, config));
    }
    if (cached) {
      getCache.delete(key);
    }
  }

  if (inFlightGets.has(key)) {
    return inFlightGets.get(key).then((res) => ({
      ...res,
      config
    }));
  }

  const reqEpoch = cacheEpoch;
  const promise = rawGet(url, config)
    .then((res) => {
      if (ttl > 0 && reqEpoch === cacheEpoch) {
        setCacheEntry(key, path, res, ttl);
      }
      return res;
    })
    .finally(() => {
      if (inFlightGets.get(key) === promise) {
        inFlightGets.delete(key);
      }
    });

  inFlightGets.set(key, promise);
  return promise;
};

// Request interceptor: attach bearer token
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('accessToken');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor: handle mutation cache invalidation + 401 auto-refresh token
let isRefreshing = false;
let failedQueue = [];

const processQueue = (error, token = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

api.interceptors.response.use(
  (response) => {
    const method = (response.config?.method || 'get').toLowerCase();
    if (method !== 'get' && method !== 'head' && method !== 'options') {
      invalidateCacheForUrl(response.config?.url);
    }
    return response;
  },
  async (error) => {
    const originalRequest = error.config;

    // Avoid infinite loop on auth routes
    if (
      error.response?.status === 401 &&
      !originalRequest._retry &&
      !originalRequest.url.includes('/api/auth/login') &&
      !originalRequest.url.includes('/api/auth/refresh')
    ) {
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then((token) => {
            originalRequest.headers.Authorization = `Bearer ${token}`;
            return api(originalRequest);
          })
          .catch((err) => Promise.reject(err));
      }

      originalRequest._retry = true;
      isRefreshing = true;

      const refreshToken = localStorage.getItem('refreshToken');
      if (!refreshToken) {
        clearApiCache();
        localStorage.clear();
        window.location.href = window.location.pathname.startsWith('/swm-admin') ? '/swm-admin/login' : '/login';
        return Promise.reject(error);
      }

      try {
        const { data } = await axios.post(`${BASE_URL}/api/auth/refresh`, { refreshToken });
        if (data.success && data.data?.accessToken) {
          const newAccessToken = data.data.accessToken;
          const newRefreshToken = data.data.refreshToken;
          localStorage.setItem('accessToken', newAccessToken);
          if (newRefreshToken) {
            localStorage.setItem('refreshToken', newRefreshToken);
          }

          api.defaults.headers.common.Authorization = `Bearer ${newAccessToken}`;
          processQueue(null, newAccessToken);
          originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
          return api(originalRequest);
        } else {
          throw new Error('Refresh failed');
        }
      } catch (refreshErr) {
        processQueue(refreshErr, null);
        clearApiCache();
        localStorage.clear();
        window.location.href = window.location.pathname.startsWith('/swm-admin') ? '/swm-admin/login' : '/login';
        return Promise.reject(refreshErr);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);

export default api;
