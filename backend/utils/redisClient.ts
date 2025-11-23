
import Redis from 'ioredis';

console.log(`[System] Redis Client Initializing...`);

// Helper to create client with specific config
const createClient = (overrideConfig: any = {}) => {
  // Priority 1: Use REDIS_URL (Required for Upstash/Railway/Render)
  if (process.env.REDIS_URL) {
    return new Redis(process.env.REDIS_URL, {
      family: 0, // Auto-detect IPv4/IPv6
      tls: process.env.REDIS_URL.startsWith('rediss://') ? {} : undefined, // Enable TLS for Upstash
      maxRetriesPerRequest: null,
      ...overrideConfig
    });
  }

  // Priority 2: Localhost Fallback
  return new Redis({
    host: process.env.REDIS_HOST || '127.0.0.1',
    port: parseInt(process.env.REDIS_PORT || '6379'),
    maxRetriesPerRequest: null,
    ...overrideConfig
  });
};

// 1. Primary Client (Used by BullMQ)
export const redis = createClient();

// 2. Cache Client (Fail-fast for API)
export const cacheRedis = createClient({
    enableOfflineQueue: false,
    commandTimeout: 1000,
});

// 3. Pub/Sub Clients (Dedicated connections required)
export const subRedis = createClient();
export const pubRedis = createClient();

redis.on('connect', () => console.log('[Redis] Primary Connection Established'));
redis.on('error', (err) => console.error('[Redis] Connection Error:', err.message));
