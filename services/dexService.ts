
import { TokenData } from '../types';
import { DEXSCREENER_API_URL, GECKOTERMINAL_API_URL } from '../constants';

// --- Interfaces ---

interface DexScreenerPair {
  chainId: string;
  dexId: string;
  url: string;
  pairAddress: string;
  baseToken: {
    address: string;
    name: string;
    symbol: string;
  };
  priceUsd: string;
  priceChange: {
    h1: number;
    h6: number;
    h24: number;
  };
  liquidity: {
    usd: number;
  };
  volume: {
    h24: number;
  };
  marketCap: number;
  txns?: {
    h24: {
      buys: number;
      sells: number;
    }
  };
  labels?: string[];
  info?: {
    imageUrl?: string;
  };
}

interface GeckoTerminalPool {
  id: string;
  type: string;
  attributes: {
    address: string;
    name: string;
    base_token_price_usd: string;
    quote_token_price_usd: string;
    volume_usd: {
      h24: string;
    };
    reserve_in_usd: string;
    price_change_percentage: {
      h1: string;
      h24: string;
    };
    transactions: {
      h24: {
        buys: number;
        sells: number;
      }
    }
  };
  relationships: {
    base_token: {
      data: {
        id: string; // Format: "solana_<address>"
      }
    },
    dex: {
        data: {
            id: string;
        }
    }
  };
}

interface GeckoTerminalResponse {
  data: GeckoTerminalPool[];
}

// --- Cache State ---
let tokenCache: TokenData[] = [];
let lastFetchTime = 0;
const CACHE_TTL = 30000; // 30 seconds

// --- Helpers ---

const mapDexIdToSource = (dexId: string): TokenData['source'] => {
  if (!dexId) return 'Unknown';
  const id = dexId.toLowerCase();
  if (id.includes('raydium')) return 'Raydium';
  if (id.includes('orca')) return 'Orca';
  if (id.includes('meteora')) return 'Meteora';
  return 'Unknown';
};

const formatProtocol = (dexId: string, labels?: string[]): string => {
  if (!dexId) return 'Unknown';
  const name = dexId.charAt(0).toUpperCase() + dexId.slice(1);
  if (labels && labels.length > 0) {
    return `${name} ${labels[0]}`;
  }
  return name;
};

/**
 * Utility: Fetch with Exponential Backoff
 */
async function fetchWithBackoff(url: string, retries = 3, delay = 1000, options?: RequestInit): Promise<Response> {
  try {
    const response = await fetch(url, options);
    
    // If rate limited, throw to trigger retry logic
    if (response.status === 429) {
      throw new Error('Rate limited');
    }
    
    if (!response.ok) {
       if (response.status >= 500) throw new Error(`Server error: ${response.status}`);
       // For 4xx errors (except 429), we generally don't want to retry as the request is invalid
       // But for 403/401 sometimes it's temporary blocks.
       // Returning response to let caller handle it.
       return response;
    }

    return response;
  } catch (error) {
    if (retries === 0) throw error;
    
    // console.warn(`Fetch failed for ${url.slice(0, 30)}... Retrying in ${delay}ms.`);
    await new Promise(resolve => setTimeout(resolve, delay));
    
    return fetchWithBackoff(url, retries - 1, delay * 2, options);
  }
}

// --- Source Fetchers ---

const fetchDexScreenerData = async (): Promise<TokenData[]> => {
  try {
    // DexScreener usually works without headers, but explicitly adding Accept/User-Agent helps
    const response = await fetchWithBackoff(DEXSCREENER_API_URL, 3, 1000, {
        headers: {
            'Accept': 'application/json'
        }
    });
    
    if (!response.ok) {
        console.warn(`DexScreener API returned status: ${response.status}`);
        return [];
    }

    const data = await response.json();
    
    if (!data.pairs || !Array.isArray(data.pairs)) return [];

    const processed = new Map<string, TokenData>();

    (data.pairs as DexScreenerPair[]).forEach((pair) => {
      if (pair.chainId !== 'solana') return;
      
      const mint = pair.baseToken.address;
      const existing = processed.get(mint);

      const txns = (pair.txns?.h24?.buys || 0) + (pair.txns?.h24?.sells || 0);

      const newToken: TokenData = {
          token_address: mint,
          token_name: pair.baseToken.name,
          token_ticker: pair.baseToken.symbol,
          token_image_url: pair.info?.imageUrl,
          price_usd: parseFloat(pair.priceUsd || '0'),
          market_cap_usd: pair.marketCap || 0,
          volume_24h: pair.volume?.h24 || 0,
          liquidity_usd: pair.liquidity?.usd || 0,
          price_change_1h: pair.priceChange?.h1 || 0,
          price_change_24h: pair.priceChange?.h24 || 0,
          pair_address: pair.pairAddress,
          source: mapDexIdToSource(pair.dexId),
          transaction_count: txns,
          protocol: formatProtocol(pair.dexId, pair.labels),
          last_updated: Date.now(),
      };

      if (!existing) {
        processed.set(mint, newToken);
      } else {
        // Intelligent merge for DexScreener duplicates (different pairs for same token)
        const isMoreLiquid = (pair.liquidity?.usd || 0) > existing.liquidity_usd;
        processed.set(mint, {
          ...existing,
          // Sum volumes across pairs
          volume_24h: existing.volume_24h + newToken.volume_24h,
          // Use price/liquidity/mcap from the most liquid pair
          liquidity_usd: existing.liquidity_usd + newToken.liquidity_usd, 
          price_usd: isMoreLiquid ? newToken.price_usd : existing.price_usd,
          market_cap_usd: Math.max(existing.market_cap_usd, newToken.market_cap_usd),
          price_change_24h: isMoreLiquid ? newToken.price_change_24h : existing.price_change_24h,
          source: isMoreLiquid ? newToken.source : existing.source,
          transaction_count: existing.transaction_count + newToken.transaction_count,
          protocol: isMoreLiquid ? newToken.protocol : existing.protocol,
        });
      }
    });

    return Array.from(processed.values());
  } catch (e) {
    console.error("DexScreener fetch failed", e);
    return [];
  }
};

const fetchGeckoTerminalData = async (): Promise<TokenData[]> => {
  try {
    // GeckoTerminal v2 requires specific Accept header usually
    const response = await fetchWithBackoff(GECKOTERMINAL_API_URL, 3, 1000, {
        headers: {
            'Accept': 'application/json;version=20230302'
        }
    });

    if (!response.ok) {
        console.warn(`GeckoTerminal API returned status: ${response.status}`);
        return [];
    }

    const data = await response.json() as GeckoTerminalResponse;

    if (!data.data || !Array.isArray(data.data)) return [];

    return data.data.map((pool): TokenData | null => {
      // Extract mint address from relationship ID (format: "solana_<address>")
      const mintIdRaw = pool.relationships?.base_token?.data?.id || '';
      const mint = mintIdRaw.replace('solana_', '');
      
      if (!mint) return null;

      const txns = pool.attributes.transactions?.h24;
      const totalTxns = (txns?.buys || 0) + (txns?.sells || 0);
      const dexId = pool.relationships?.dex?.data?.id || 'Unknown';

      return {
        token_address: mint,
        token_name: pool.attributes.name.split('/')[0].trim(), // "Bonk / SOL" -> "Bonk"
        token_ticker: pool.attributes.name.split('/')[0].trim().toUpperCase().slice(0,6), // Approx ticker
        token_image_url: undefined, // Gecko pools endpoint often lacks image, handled by UI fallback
        price_usd: parseFloat(pool.attributes.base_token_price_usd || '0'),
        market_cap_usd: 0, // Pool endpoint often lacks FDV/Mcap
        volume_24h: parseFloat(pool.attributes.volume_usd?.h24 || '0'),
        liquidity_usd: parseFloat(pool.attributes.reserve_in_usd || '0'),
        price_change_1h: parseFloat(pool.attributes.price_change_percentage?.h1 || '0'),
        price_change_24h: parseFloat(pool.attributes.price_change_percentage?.h24 || '0'),
        pair_address: pool.attributes.address,
        source: mapDexIdToSource(dexId),
        transaction_count: totalTxns,
        protocol: dexId.charAt(0).toUpperCase() + dexId.slice(1),
        last_updated: Date.now(),
      };
    }).filter((t): t is TokenData => t !== null);

  } catch (e) {
    console.error("GeckoTerminal fetch failed", e);
    return [];
  }
};

// --- Main Aggregator ---

export const fetchAggregatedTokens = async (): Promise<TokenData[]> => {
  const now = Date.now();
  
  // 1. Cache Check
  if (tokenCache.length > 0 && now - lastFetchTime < CACHE_TTL) {
    return tokenCache;
  }

  console.log('Fetching and Aggregating from [DexScreener] and [GeckoTerminal]...');

  // 2. Parallel Fetch
  const [dexTokens, geckoTokens] = await Promise.all([
    fetchDexScreenerData(),
    fetchGeckoTerminalData()
  ]);

  const tokenMap = new Map<string, TokenData>();

  // 3. Process DexScreener (Primary)
  dexTokens.forEach(t => tokenMap.set(t.token_address, t));

  // 4. Process & Merge GeckoTerminal
  geckoTokens.forEach(geckoT => {
    const existing = tokenMap.get(geckoT.token_address);

    if (!existing) {
      tokenMap.set(geckoT.token_address, geckoT);
    } else {
      // Aggregation Logic:
      // If found in both, we mark as "Aggregated" source
      // We average the price to smooth out single-dex variances
      // We take the max volume/liquidity to represent the wider market view
      const merged: TokenData = {
        ...existing,
        source: 'Aggregated',
        price_usd: (existing.price_usd + geckoT.price_usd) / 2,
        volume_24h: Math.max(existing.volume_24h, geckoT.volume_24h), // Conservative estimate or sum? Max prevents double counting same pool
        liquidity_usd: Math.max(existing.liquidity_usd, geckoT.liquidity_usd),
        price_change_24h: existing.price_change_24h, // Prefer DexScreener for change data
        transaction_count: Math.max(existing.transaction_count, geckoT.transaction_count),
        protocol: existing.protocol, // Prefer existing (DexScreener)
      };
      tokenMap.set(geckoT.token_address, merged);
    }
  });

  const aggregatedList = Array.from(tokenMap.values());
  
  // Sort by volume by default to keep the "hot" ones at top
  aggregatedList.sort((a, b) => b.volume_24h - a.volume_24h);

  // Update Cache
  if (aggregatedList.length > 0) {
    tokenCache = aggregatedList;
    lastFetchTime = now;
  }
  
  return aggregatedList;
};
