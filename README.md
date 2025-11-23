
# AxiomLite | Real-Time Meme Coin Aggregator

A high-performance, full-stack crypto data aggregator that merges real-time data from multiple decentralized exchanges (DEXs) into a single, unified feed. Built with a focus on **Scalability**, **Resilience**, and **Zero-Latency UX**.

![License](https://img.shields.io/badge/license-MIT-blue.svg)
![Status](https://img.shields.io/badge/status-Production_Ready-green.svg)

---

## 🏗 Architecture Design

The system follows a **Hybrid Event-Driven Architecture** combined with a **CQRS (Command Query Responsibility Segregation)** pattern.

```mermaid
graph TD
    %% Nodes
    Sources[External Data Sources]
    Dex[DexScreener API]
    Gecko[GeckoTerminal API]
    Binance[Binance WebSocket]
    
    Worker[Ingestion Worker]
    Redis[(Redis Cache)]
    PubSub((Redis Pub/Sub))
    
    API[API Server]
    Gateway[WebSocket Gateway]
    Client[React Frontend]

    %% Styles
    style Worker fill:#f9f,stroke:#333,stroke-width:2px
    style Redis fill:#ccf,stroke:#333,stroke-width:2px
    style Client fill:#cfc,stroke:#333,stroke-width:2px

    %% Connections
    Sources --- Dex & Gecko & Binance
    
    Dex -->|Poll 30s| Worker
    Gecko -->|Poll 30s| Worker
    Binance -->|Stream SOL Price| Worker
    
    Worker -->|Write| Redis
    Worker -->|Publish Updates| PubSub
    
    API -->|Read (CQRS)| Redis
    Gateway -->|Subscribe| PubSub
    
    Client -->|HTTP GET Snapshot| API
    Gateway -->|Push Events| Client
```

## 🚀 Deployment Guide (The Free Stack)

This guide uses **Upstash** (Serverless Redis) and **Render** (Compute) to deploy the backend for free.

### Part 1: Set up Upstash (The Database)
1.  Go to [Upstash.com](https://upstash.com/) and sign up.
2.  Click **"Create Database"**.
3.  Name: `axiom-redis`.
4.  Region: Choose one close to you (e.g., `US-East-1`).
5.  Click **Create**.
6.  Under the **"Connect"** section, copy the **REST URL** (It looks like `rediss://default:xxxxx@....upstash.io:6379`).
    *   *Note: Make sure it starts with `rediss://`*.

### Part 2: Deploy Backend to Render
1.  Go to [Render.com](https://render.com/) and sign up.
2.  Click **"New +"** -> **"Web Service"**.
3.  Connect your GitHub Repository.
4.  **Name:** `axiom-backend`.
5.  **Build Command:** `npm install && npm run build:backend`
6.  **Start Command:** `npm run start:prod-server`
7.  **Instance Type:** Free.
8.  **Environment Variables:** (Click "Add Environment Variable")
    *   Key: `REDIS_URL`
    *   Value: Paste your **Upstash URL** here.
    *   Key: `PORT`
    *   Value: `3000`
9.  Click **Create Web Service**.
10. **Copy your Backend URL** (e.g., `https://axiom-backend.onrender.com`).

### Part 3: Deploy Worker to Render
1.  Click **"New +"** -> **"Web Service"** (Again).
2.  Select the same repo.
3.  **Name:** `axiom-worker`.
4.  **Build Command:** `npm install && npm run build:backend`
5.  **Start Command:** `npm run start:prod-worker`
6.  **Instance Type:** Free.
7.  **Environment Variables:**
    *   Key: `REDIS_URL`
    *   Value: Paste the same **Upstash URL**.
8.  Click **Create Web Service**.

### Part 4: Deploy Frontend to Vercel
1.  Go to [Vercel.com](https://vercel.com/).
2.  Import your GitHub Repo.
3.  **Environment Variables:**
    *   `REACT_APP_API_URL`: `https://axiom-backend.onrender.com` (Your Render Backend URL).
    *   `REACT_APP_WS_URL`: `wss://axiom-backend.onrender.com` (Change https to wss).
4.  Click **Deploy**.

---

## 🧠 Key Design Decisions

### 1. Why "Fat Client" instead of Server-Side Filtering?
*   **Decision:** We fetch 500 tokens once and filter locally.
*   **Reasoning:** In a trading dashboard, users expect instant feedback. Waiting for a server round-trip just to sort by "Top Gainers" feels sluggish. Modern devices can easily handle sorting 500 objects in memory.
*   **Trade-off:** Initial load is slightly heavier (KB size), but interaction latency drops to 0ms.

### 2. Smart Merging Strategy
*   **Problem:** The same token (e.g., "Bonk") exists on Raydium, Orca, and Meteora with different prices.
*   **Solution:** The Ingestion Worker aggregates them into a single "Asset" entity.
    *   **Price:** Average of all sources.
    *   **Volume/Liquidity:** Maximum value found (to represent total market depth).
    *   **Metadata:** Merges protocol tags.

### 3. Resilience via Exponential Backoff
*   **Problem:** DexScreener rate-limits aggressively (300 req/min).
*   **Solution:** Implemented a custom `HttpClient` with **Exponential Backoff and Jitter**.
    *   If a request fails (429), we wait `1s`, then `2s`, then `4s` + random noise.
    *   This prevents "Thundering Herd" retries that would cause a permanent ban.

### 4. Browser Fallback Mode
*   **Problem:** What if the Backend Server goes down?
*   **Solution:** The React client has a built-in **Fallback Service**. If `localhost:3000` is unreachable, it automatically switches to fetching data directly from DexScreener in the browser and simulates WebSocket updates locally. The user never sees a blank screen.

---

## 🚀 Local Development Setup

### Prerequisites
*   Node.js v18+
*   Redis (Required)

### Step 1: Installation
```bash
npm install
```

### Step 2: Running Locally
You need **3 separate terminals** to run the full stack:

**Terminal 1: Backend API**
```bash
npm run server
# Runs on http://localhost:3000
```

**Terminal 2: Ingestion Worker**
```bash
npm run worker
# Connects to Redis and starts fetching data
```

**Terminal 3: Frontend**
```bash
npm start
# Runs on http://localhost:3001
```

---

## 🧪 Testing
The project includes Unit and Integration tests using **Jest**.

```bash
# Run backend tests
npx jest
```

---

## 🛠 Tech Stack

*   **Runtime:** Node.js, TypeScript
*   **Frontend:** React 18, Tailwind CSS, Recharts
*   **Backend:** Fastify, WebSocket (`ws`)
*   **Data:** Redis (Pub/Sub & Caching)
*   **Async:** BullMQ, Node-Cron
