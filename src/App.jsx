import { useState, useEffect, useRef } from 'react'
import initWasm, { WasmOrderbook } from 'kraken-wasm'

const SYMBOLS = ['BTC/USD', 'ETH/USD', 'SOL/USD', 'XRP/USD', 'DOT/USD', 'LINK/USD']
const WS_URL = 'wss://ws.kraken.com/v2'

// Color theme
const colors = {
  bg: '#0a0e14',
  card: '#0d1117',
  border: '#21262d',
  accent: '#00d9ff',
  bid: '#00ff88',
  ask: '#ff4444',
  text: '#b3b1ad',
  muted: '#484f58',
}

export default function App() {
  const [connected, setConnected] = useState(false)
  const [prices, setPrices] = useState({})
  const [spreads, setSpreads] = useState({})
  const [priceHistory, setPriceHistory] = useState({})
  const wsRef = useRef(null)
  const booksRef = useRef({})

  useEffect(() => {
    let mounted = true

    async function connect() {
      // Initialize WASM
      await initWasm()

      // Create orderbooks for each symbol
      SYMBOLS.forEach(symbol => {
        booksRef.current[symbol] = new WasmOrderbook(symbol)
      })

      // Connect to Kraken WebSocket
      const ws = new WebSocket(WS_URL)
      wsRef.current = ws

      ws.onopen = () => {
        if (!mounted) return
        setConnected(true)
        // Subscribe to all symbols
        ws.send(JSON.stringify({
          method: 'subscribe',
          params: {
            channel: 'book',
            symbol: SYMBOLS,
            depth: 10
          }
        }))
      }

      ws.onmessage = (event) => {
        if (!mounted) return

        try {
          const data = JSON.parse(event.data)

          // Get symbol from the message
          if (data.channel === 'book' && data.data?.[0]?.symbol) {
            const symbol = data.data[0].symbol
            const book = booksRef.current[symbol]

            if (book) {
              book.apply_message(event.data)

              const mid = book.get_mid_price()
              const spread = book.get_spread()

              if (mid > 0) {
                setPrices(prev => ({ ...prev, [symbol]: mid }))
                setSpreads(prev => ({ ...prev, [symbol]: spread }))

                // Track price history for sparklines
                setPriceHistory(prev => {
                  const history = prev[symbol] || []
                  const newHistory = [...history.slice(-29), mid]
                  return { ...prev, [symbol]: newHistory }
                })
              }
            }
          }
        } catch (e) {
          // Ignore parse errors
        }
      }

      ws.onclose = () => {
        if (!mounted) return
        setConnected(false)
      }
    }

    connect()

    return () => {
      mounted = false
      if (wsRef.current) wsRef.current.close()
    }
  }, [])

  return (
    <div style={{
      minHeight: '100vh',
      background: colors.bg,
      padding: '24px',
      display: 'flex',
      flexDirection: 'column',
      gap: '24px'
    }}>
      {/* Header */}
      <header style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: '16px 24px',
        background: colors.card,
        borderRadius: '12px',
        border: `1px solid ${colors.border}`
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span style={{
            fontSize: '24px',
            fontWeight: 'bold',
            color: colors.accent
          }}>
            HAVNET
          </span>
          <span style={{ color: colors.muted }}>|</span>
          <span style={{ color: colors.text }}>Multi-Symbol Dashboard</span>
        </div>
        <div style={{
          color: connected ? colors.bid : colors.ask,
          display: 'flex',
          alignItems: 'center',
          gap: '6px'
        }}>
          <span style={{
            width: '8px',
            height: '8px',
            borderRadius: '50%',
            background: connected ? colors.bid : colors.ask,
            animation: connected ? 'pulse 2s infinite' : 'none'
          }} />
          {connected ? 'LIVE' : 'OFFLINE'}
        </div>
      </header>

      {/* Price Grid */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
        gap: '16px',
        flex: 1
      }}>
        {SYMBOLS.map(symbol => (
          <PriceCard
            key={symbol}
            symbol={symbol}
            price={prices[symbol]}
            spread={spreads[symbol]}
            history={priceHistory[symbol] || []}
          />
        ))}
      </div>

      {/* Footer */}
      <footer style={{
        textAlign: 'center',
        color: colors.muted,
        fontSize: '12px'
      }}>
        Powered by <span style={{ color: colors.accent }}>Havklo SDK</span> |
        Real-time data from Kraken WebSocket v2
      </footer>

      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.5; }
        }
      `}</style>
    </div>
  )
}

function PriceCard({ symbol, price, spread, history }) {
  const [prevPrice, setPrevPrice] = useState(null)
  const [flash, setFlash] = useState(null)

  useEffect(() => {
    if (prevPrice !== null && price !== prevPrice) {
      setFlash(price > prevPrice ? 'up' : 'down')
      const timer = setTimeout(() => setFlash(null), 300)
      return () => clearTimeout(timer)
    }
    setPrevPrice(price)
  }, [price])

  // Calculate change from first price in history
  const change = history.length > 1
    ? ((price - history[0]) / history[0]) * 100
    : 0

  return (
    <div style={{
      background: colors.card,
      borderRadius: '12px',
      border: `1px solid ${flash === 'up' ? colors.bid : flash === 'down' ? colors.ask : colors.border}`,
      padding: '20px',
      display: 'flex',
      flexDirection: 'column',
      gap: '12px',
      transition: 'border-color 0.3s'
    }}>
      {/* Symbol */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center'
      }}>
        <span style={{ color: colors.accent, fontWeight: 'bold', fontSize: '16px' }}>
          {symbol}
        </span>
        <span style={{
          color: price ? colors.bid : colors.muted,
          fontSize: '11px'
        }}>
          {price ? '● SYNCED' : '○ WAITING'}
        </span>
      </div>

      {/* Price */}
      <div style={{
        fontSize: '28px',
        fontWeight: 'bold',
        color: flash === 'up' ? colors.bid : flash === 'down' ? colors.ask : colors.text
      }}>
        {price ? `$${formatPrice(price, symbol)}` : '-'}
      </div>

      {/* Change */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: '8px'
      }}>
        <span style={{
          color: change >= 0 ? colors.bid : colors.ask,
          fontSize: '14px'
        }}>
          {change >= 0 ? '▲' : '▼'} {Math.abs(change).toFixed(3)}%
        </span>
        <span style={{ color: colors.muted, fontSize: '12px' }}>
          (30 ticks)
        </span>
      </div>

      {/* Sparkline */}
      <div style={{
        height: '32px',
        display: 'flex',
        alignItems: 'flex-end',
        gap: '2px'
      }}>
        <Sparkline data={history} />
      </div>

      {/* Spread */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        borderTop: `1px solid ${colors.border}`,
        paddingTop: '12px',
        marginTop: '4px'
      }}>
        <span style={{ color: colors.muted, fontSize: '12px' }}>Spread</span>
        <span style={{ color: colors.text, fontSize: '12px' }}>
          ${spread ? spread.toFixed(4) : '-'}
        </span>
      </div>
    </div>
  )
}

function Sparkline({ data }) {
  if (data.length < 2) return null

  const min = Math.min(...data)
  const max = Math.max(...data)
  const range = max - min || 1

  const isUp = data[data.length - 1] >= data[0]
  const color = isUp ? colors.bid : colors.ask

  return (
    <>
      {data.map((value, i) => {
        const height = ((value - min) / range) * 28 + 4
        return (
          <div
            key={i}
            style={{
              width: '4px',
              height: `${height}px`,
              background: color,
              opacity: 0.3 + (i / data.length) * 0.7,
              borderRadius: '2px'
            }}
          />
        )
      })}
    </>
  )
}

function formatPrice(price, symbol) {
  // Format based on price magnitude
  if (price >= 1000) {
    return price.toFixed(2)
  } else if (price >= 1) {
    return price.toFixed(4)
  } else {
    return price.toFixed(6)
  }
}
