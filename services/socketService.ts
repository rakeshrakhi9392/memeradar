import { TokenData, WebSocketMessage } from '../types';

type Subscriber = (message: WebSocketMessage) => void;

// Use a robust public stream. Binance is good, but if blocked, we fallback.
const BINANCE_WS_URL = 'wss://stream.binance.com:9443/ws/solusdt@trade';

class RealSocketService {
  private subscribers: Subscriber[] = [];
  private ws: WebSocket | null = null;
  private tokens: TokenData[] = [];
  private isConnected: boolean = false;
  private reconnectTimeout: number | null = null;
  
  // State to track SOL price movement to correlate meme coins
  private lastSolPrice: number = 0;
  
  // Fallback simulation state
  private simulationInterval: number | null = null;

  // Load initial tokens to simulate updates on
  setTokens(tokens: TokenData[]) {
    this.tokens = tokens;
  }

  subscribe(callback: Subscriber) {
    this.subscribers.push(callback);
    
    // Initialize connection if first subscriber and not connected
    if (this.subscribers.length === 1 && !this.isConnected) {
      this.connect();
    }

    return () => {
      this.subscribers = this.subscribers.filter(sub => sub !== callback);
      if (this.subscribers.length === 0) {
        this.disconnect();
      }
    };
  }

  private connect() {
    if (this.ws) return;

    console.log('Connecting to Real-time WebSocket (SOL Stream)...');
    
    try {
      this.ws = new WebSocket(BINANCE_WS_URL);

      this.ws.onopen = () => {
        console.log('WebSocket Connected');
        this.isConnected = true;
        this.stopFallbackSimulation(); // Stop simulation if real connection succeeds
        if (this.reconnectTimeout) {
          window.clearTimeout(this.reconnectTimeout);
          this.reconnectTimeout = null;
        }
      };

      this.ws.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data);
          // Binance Trade Stream Data: { p: "price", q: "quantity", ... }
          if (message.e === 'trade') {
            this.handleRealtimeTick(parseFloat(message.p));
          }
        } catch (err) {
          // Silent catch for parse errors
        }
      };

      this.ws.onerror = () => {
        // Prevent [object Object] logging by avoiding the event object in console.warn
        console.warn('WebSocket encountered an error (likely blocked). Switching to fallback simulation.');
      };

      this.ws.onclose = () => {
        console.log('WebSocket Disconnected. Starting fallback simulation...');
        this.isConnected = false;
        this.ws = null;
        
        this.startFallbackSimulation();
        
        // Retry connection every 5s
        if (!this.reconnectTimeout) {
           this.reconnectTimeout = window.setTimeout(() => {
             this.reconnectTimeout = null; // Reset handle
             this.connect();
           }, 5000);
        }
      };
    } catch (e) {
      // Use string interpolation or safe stringify to avoid [object Object]
      const errorMsg = e instanceof Error ? e.message : 'Unknown error';
      console.error(`Immediate WebSocket construction error: ${errorMsg}`);
      this.startFallbackSimulation();
    }
  }

  private disconnect() {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.stopFallbackSimulation();
    if (this.reconnectTimeout) {
        window.clearTimeout(this.reconnectTimeout);
        this.reconnectTimeout = null;
    }
  }

  private startFallbackSimulation() {
    if (this.simulationInterval) return;
    
    console.log('Simulation Mode Active');
    
    // Use a default price if we haven't received one yet
    if (this.lastSolPrice === 0) this.lastSolPrice = 150;

    this.simulationInterval = window.setInterval(() => {
        // Simulate a random walk for SOL price
        const volatility = (Math.random() - 0.5) * 0.5; // +/- 0.25
        const simulatedPrice = this.lastSolPrice + volatility;
        this.handleRealtimeTick(simulatedPrice);
    }, 1500);
  }

  private stopFallbackSimulation() {
    if (this.simulationInterval) {
      window.clearInterval(this.simulationInterval);
      this.simulationInterval = null;
      console.log('Simulation Mode Stopped (Real-time feed active)');
    }
  }

  /**
   * Handles a real-time price tick from the SOL/USDT stream.
   * Since meme coins are paired with SOL, when SOL moves, we update a subset of tokens
   * to simulate market correlation.
   */
  private handleRealtimeTick(currentSolPrice: number) {
    if (this.tokens.length === 0) return;
    
    // If this is the first tick, just store it
    if (this.lastSolPrice === 0) {
      this.lastSolPrice = currentSolPrice;
      return;
    }

    // Calculate % change of SOL
    const priceChangeRatio = currentSolPrice / this.lastSolPrice;
    this.lastSolPrice = currentSolPrice;

    // 1. MARKET MOVEMENT: Update a random subset of tokens based on SOL movement
    // We don't update ALL tokens every tick to avoid React rendering bottlenecks
    const subsetSize = Math.max(1, Math.floor(this.tokens.length * 0.1)); // Update 10% of tokens per tick
    
    for (let i = 0; i < subsetSize; i++) {
      const randomIdx = Math.floor(Math.random() * this.tokens.length);
      const token = this.tokens[randomIdx];
      
      // Apply SOL trend + small random noise (volatility)
      const volatility = (Math.random() * 0.002) - 0.001; // +/- 0.1% noise
      const newPrice = token.price_usd * priceChangeRatio * (1 + volatility);

      this.broadcast({
        type: 'PRICE_UPDATE',
        data: {
          token_address: token.token_address,
          price_usd: newPrice
        }
      });
    }

    // 2. RANDOM SPIKES: Occasionally trigger a volume/price spike 
    // independent of SOL to simulate "meme" behavior (5% chance per tick)
    if (Math.random() > 0.95) {
       this.simulateMemeSpike();
    }
  }

  private simulateMemeSpike() {
    if (this.tokens.length === 0) return;
    
    const randomTokenIndex = Math.floor(Math.random() * this.tokens.length);
    const token = this.tokens[randomTokenIndex];
    const isPump = Math.random() > 0.5;

    if (Math.random() > 0.5) {
      // Price Spike (Pump or Dump)
      const magnitude = (Math.random() * 0.05) + 0.01; // 1% to 6% move
      const direction = isPump ? 1 : -1;
      const newPrice = token.price_usd * (1 + (magnitude * direction));

      this.broadcast({
        type: 'PRICE_UPDATE',
        data: {
          token_address: token.token_address,
          price_usd: newPrice
        }
      });
    } else {
      // Volume Spike
      const volumeAdd = Math.random() * 15000;
      this.broadcast({
        type: 'VOLUME_SPIKE',
        data: {
          token_address: token.token_address,
          volume_delta: volumeAdd
        }
      });
    }
  }

  private broadcast(message: WebSocketMessage) {
    this.subscribers.forEach(sub => sub(message));
  }
}

export const socketService = new RealSocketService();