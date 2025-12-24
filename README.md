# Havnet - Multi-Symbol Price Dashboard

**Live Demo:** https://havnet.vercel.app

A real-time cryptocurrency price dashboard tracking multiple trading pairs simultaneously, powered by the [Havklo SDK](https://github.com/hitakshiA/Havklo_sdk).

## What This Demonstrates

I built Havnet to showcase the **Havklo SDK's** ability to manage multiple orderbooks concurrently. Each symbol card maintains its own orderbook instance, with all updates processed through a single WebSocket connection.

**Key SDK features demonstrated:**
- **Multiple orderbook instances** - One `WasmOrderbook` per symbol, each with correct precision settings
- **Concurrent data streams** - Single WebSocket subscription for all symbols, SDK routes messages correctly
- **Checksum validation** - Each orderbook validates its own data integrity independently
- **Clean API** - `apply_and_get()` returns mid-price, spread, and book state in one call

## Features

- Live price tracking for 5 trading pairs (BTC, ETH, SOL, XRP, ADA)
- Sparkline charts showing 30-tick price history
- Price change indicators with flash effects
- Per-symbol spread display
- Update counters showing SDK throughput
- Dark theme optimized for monitoring

## Quick Start

```bash
# Clone the repository
git clone https://github.com/hitakshiA/havnet.git
cd havnet

# Install dependencies
npm install

# Start development server
npm run dev
```

Open http://localhost:5173 in your browser.

## How It Works

The app creates separate orderbook instances for each symbol:

```javascript
import initWasm, { WasmOrderbook } from './wasm/kraken_wasm.js'

await initWasm()

// Create orderbooks for each symbol with correct precision
const books = {}
symbols.forEach(symbol => {
  books[symbol] = WasmOrderbook.with_depth(symbol, 10)
  books[symbol].set_precision(pricePrecision, qtyPrecision)
})

// Single WebSocket subscription for all symbols
ws.send(JSON.stringify({
  method: 'subscribe',
  params: { channel: 'book', symbol: symbols, depth: 10 }
}))

// Route messages to correct orderbook
ws.onmessage = (event) => {
  const symbol = parseSymbol(event.data)
  const result = books[symbol].apply_and_get(event.data, 10)
  // result contains: mid_price, spread, bids, asks
}
```

## Tech Stack

- **React** - UI framework
- **Vite** - Build tool with WASM support
- **Havklo SDK (WASM)** - Kraken orderbook engine
- **Kraken WebSocket v2** - Real-time market data

## Project Structure

```
havnet/
├── src/
│   ├── App.jsx      # Dashboard with price cards
│   └── main.jsx     # React entry point
├── wasm/            # Havklo SDK WASM bindings
├── index.html
├── package.json
└── vite.config.js
```

## About

Built by **Hitakshi Arora** for the Kraken Forge Hackathon.

Part of the Havklo SDK example applications demonstrating real-time Kraken market data integration.

## License

MIT
