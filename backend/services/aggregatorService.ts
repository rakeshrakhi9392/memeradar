
import { TokenData, PaginationParams, PaginatedResponse } from '../types';
import { redis } from '../utils/redisClient';

const CACHE_KEY = 'aggregated_tokens';

// Fallback data for when Redis is empty (Cold Start or Redis Offline)
const MOCK_DATA: TokenData[] = [
    {
        token_address: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
        token_name: 'Bonk',
        token_ticker: 'BONK',
        token_image_url: 'https://dd.dexscreener.com/ds-data/tokens/solana/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263.png',
        price_usd: 0.000025,
        market_cap_usd: 1500000000,
        volume_24h: 50000000,
        liquidity_usd: 12000000,
        price_change_1h: 1.5,
        price_change_24h: 5.2,
        pair_address: 'mock_pair_1',
        source: 'Aggregated',
        transaction_count: 15000,
        protocol: 'Raydium',
        last_updated: Date.now()
    },
    {
        token_address: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
        token_name: 'Dogwifhat',
        token_ticker: 'WIF',
        price_usd: 2.45,
        market_cap_usd: 2400000000,
        volume_24h: 120000000,
        liquidity_usd: 45000000,
        price_change_1h: -0.5,
        price_change_24h: 12.4,
        pair_address: 'mock_pair_2',
        source: 'Aggregated',
        transaction_count: 25000,
        protocol: 'Orca',
        last_updated: Date.now()
    },
    {
        token_address: '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr',
        token_name: 'Popcat',
        token_ticker: 'POPCAT',
        price_usd: 0.45,
        market_cap_usd: 450000000,
        volume_24h: 15000000,
        liquidity_usd: 8000000,
        price_change_1h: 2.1,
        price_change_24h: -3.5,
        pair_address: 'mock_pair_3',
        source: 'Aggregated',
        transaction_count: 5000,
        protocol: 'Meteora',
        last_updated: Date.now()
    }
];

export class AggregatorService {
  
  async getAggregatedTokens(params: PaginationParams = {}): Promise<PaginatedResponse<TokenData>> {
    let tokens: TokenData[] = [];
    
    try {
        // Create a timeout promise that rejects after 1000ms
        const timeout = new Promise<null>((_, reject) => 
            setTimeout(() => reject(new Error('Redis timeout')), 1000)
        );

        // Race Redis against the timeout
        const cached = await Promise.race([
            redis.get(CACHE_KEY),
            timeout
        ]);

        if (cached) {
            tokens = JSON.parse(cached);
        }
    } catch (e) {
        // If Redis fails or times out, we silently failover to MOCK_DATA
        // console.warn('[Aggregator] Redis unavailable/timeout, checking fallback...');
    }

    // Cold Start: If Redis is empty/down, serve mock data so API is functional for testing
    if (tokens.length === 0) {
        tokens = MOCK_DATA;
    }
    
    // --- Filtering ---
    if (params.search) {
      const lower = params.search.toLowerCase();
      tokens = tokens.filter(t => 
        t.token_name.toLowerCase().includes(lower) || 
        t.token_ticker.toLowerCase().includes(lower) ||
        t.token_address.toLowerCase() === lower
      );
    }

    // --- Sorting ---
    let sortKey = 'volume_24h';
    const requestedSort = params.sortBy || 'VOLUME';
    const timeFrame = params.timeFrame || '24H';

    if (requestedSort === 'PRICE_CHANGE') {
        sortKey = timeFrame === '1H' ? 'price_change_1h' : 'price_change_24h'; 
    } else if (requestedSort === 'VOLUME') {
        sortKey = 'volume_24h';
    } else if (requestedSort === 'MARKET_CAP') {
        sortKey = 'market_cap_usd';
    } else if (requestedSort === 'LIQUIDITY') {
        sortKey = 'liquidity_usd';
    } else {
        sortKey = requestedSort;
    }

    const sortDir = params.sortDir || 'desc';

    tokens.sort((a, b) => {
      const valA = (a as any)[sortKey] ?? 0;
      const valB = (b as any)[sortKey] ?? 0;
      if (typeof valA === 'string') {
        return sortDir === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
      }
      return sortDir === 'asc' ? valA - valB : valB - valA;
    });

    // --- Pagination ---
    const limit = Math.min(params.limit || 100, 500); 
    let startIndex = 0;

    if (params.cursor) {
      try {
        startIndex = parseInt(atob(params.cursor), 10);
        if (isNaN(startIndex)) startIndex = 0;
      } catch {
        startIndex = 0;
      }
    }

    const slicedItems = tokens.slice(startIndex, startIndex + limit);
    const nextIndex = startIndex + limit;
    const nextCursor = nextIndex < tokens.length ? btoa(String(nextIndex)) : undefined;

    return {
      items: slicedItems,
      nextCursor,
      total: tokens.length
    };
  }
}

export const aggregatorService = new AggregatorService();
