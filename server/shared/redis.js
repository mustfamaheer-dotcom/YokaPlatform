require('dotenv').config();
const Redis = require('ioredis');

const host = process.env.REDIS_HOST || '127.0.0.1';
const port = parseInt(process.env.REDIS_PORT || '6379', 10);
const password = process.env.REDIS_PASSWORD || undefined;

// In-memory fallback map for development/testing when local Redis server is not running
const memoryStore = new Map();
const MAX_MEMORY_ENTRIES = 2000;
const inFlightLoads = new Map();

function setMemoryEntry(key, value, ttlSeconds) {
  if (memoryStore.size >= MAX_MEMORY_ENTRIES && !memoryStore.has(key)) {
    const now = Date.now();
    for (const [k, item] of memoryStore.entries()) {
      if (item.expiresAt && now > item.expiresAt) {
        memoryStore.delete(k);
      }
    }
    if (memoryStore.size >= MAX_MEMORY_ENTRIES) {
      const oldestKey = memoryStore.keys().next().value;
      if (oldestKey !== undefined) memoryStore.delete(oldestKey);
    }
  }
  memoryStore.set(key, {
    value: String(value),
    expiresAt: Date.now() + ttlSeconds * 1000
  });
}

let redisClient;
let isConnected = false;

const isRedisExplicitlyEnabled = process.env.ENABLE_REDIS === 'true' || process.env.REDIS_ENABLED === 'true';

if (isRedisExplicitlyEnabled) {
  try {
    redisClient = new Redis({
      host,
      port,
      password: password || undefined,
      retryStrategy: (times) => {
        if (times > 2) {
          return null; // Stop retrying and fallback to in-memory store
        }
        return 1000;
      },
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 1000,
      lazyConnect: true
    });

    redisClient.connect().then(() => {
      isConnected = true;
      console.log('✅ [Redis] Connected successfully to ' + host + ':' + port);
    }).catch((err) => {
      isConnected = false;
      console.warn('⚠️ [Redis] Could not connect to Redis (' + err.message + '). Operating with in-memory token store fallback.');
    });

    redisClient.on('connect', () => {
      isConnected = true;
      console.log('✅ [Redis] Connection established');
    });

    redisClient.on('error', () => {
      isConnected = false;
    });

    redisClient.on('reconnecting', () => {
      console.log('🔄 [Redis] Attempting reconnection...');
    });
  } catch (e) {
    isConnected = false;
    console.warn('⚠️ [Redis] Initialization failed, using in-memory store.');
  }
} else {
  // Direct fast in-memory store mode for development and local testing
  // Eliminates TCP reconnect overhead and connection timeouts
}

// Unified redis proxy with in-memory fallback
const redisProxy = {
  async get(key) {
    if (isConnected && redisClient) {
      try {
        return await redisClient.get(key);
      } catch (e) {
        // Fall back to memoryStore
      }
    }
    const item = memoryStore.get(key);
    if (!item) return null;
    if (item.expiresAt && Date.now() > item.expiresAt) {
      memoryStore.delete(key);
      return null;
    }
    return item.value;
  },

  async setex(key, seconds, value) {
    if (isConnected && redisClient) {
      try {
        return await redisClient.setex(key, seconds, value);
      } catch (e) {
        // Fall back to memoryStore
      }
    }
    setMemoryEntry(key, value, seconds);
    return 'OK';
  },

  /**
   * Stampede-protected read-through cache helper.
   * Coalesces concurrent misses for the same key into a single loader call.
   */
  async getOrSet(key, ttlSeconds, loader) {
    const cached = await this.get(key);
    if (cached !== null && cached !== undefined) {
      try {
        return JSON.parse(cached);
      } catch (e) {
        // Corrupted cache entry — reload
      }
    }

    if (inFlightLoads.has(key)) {
      return inFlightLoads.get(key);
    }

    const promise = (async () => {
      try {
        const value = await loader();
        if (value !== undefined && value !== null) {
          await this.setex(key, ttlSeconds, JSON.stringify(value));
        }
        return value;
      } finally {
        inFlightLoads.delete(key);
      }
    })();

    inFlightLoads.set(key, promise);
    return promise;
  },

  async del(...keys) {
    const flatKeys = keys.flat().filter(Boolean);
    if (flatKeys.length === 0) return 0;
    if (isConnected && redisClient) {
      try {
        return await redisClient.del(...flatKeys);
      } catch (e) {
        // Fall back
      }
    }
    let deleted = 0;
    for (const k of flatKeys) {
      if (memoryStore.delete(k)) deleted++;
    }
    return deleted;
  },

  async keys(pattern = '*') {
    if (isConnected && redisClient) {
      try {
        const matched = [];
        let cursor = '0';
        do {
          const [nextCursor, batch] = await redisClient.scan(cursor, 'MATCH', pattern, 'COUNT', 200);
          cursor = nextCursor;
          if (batch && batch.length > 0) matched.push(...batch);
        } while (cursor !== '0');
        return matched;
      } catch (e) {
        // Fall back
      }
    }
    const now = Date.now();
    const regex = new RegExp('^' + pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$');
    const matched = [];
    for (const [k, item] of memoryStore.entries()) {
      if (item.expiresAt && now > item.expiresAt) {
        memoryStore.delete(k);
        continue;
      }
      if (regex.test(k)) matched.push(k);
    }
    return matched;
  },

  async delByPrefix(prefix) {
    if (!prefix) return 0;
    if (isConnected && redisClient) {
      try {
        let deleted = 0;
        let cursor = '0';
        do {
          const [nextCursor, batch] = await redisClient.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 200);
          cursor = nextCursor;
          if (batch && batch.length > 0) {
            deleted += await redisClient.del(...batch);
          }
        } while (cursor !== '0');
        return deleted;
      } catch (e) {
        // Fall back
      }
    }
    let deleted = 0;
    for (const k of memoryStore.keys()) {
      if (k.startsWith(prefix)) {
        memoryStore.delete(k);
        deleted++;
      }
    }
    return deleted;
  },

  async mget(keys) {
    const list = Array.isArray(keys) ? keys : [];
    if (list.length === 0) return [];
    if (isConnected && redisClient) {
      try {
        return await redisClient.mget(...list);
      } catch (e) {
        // Fall back
      }
    }
    return Promise.all(list.map((k) => this.get(k)));
  },

  raw: redisClient
};

module.exports = redisProxy;
