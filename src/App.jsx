import { useState, useEffect, useRef, useCallback } from 'react'
import initWasm, { WasmOrderbook } from '../wasm/kraken_wasm.js'

const SYMBOLS = ['BTC/USD', 'ETH/USD', 'SOL/USD', 'XRP/USD', 'ADA/USD']
const WS_URL = 'wss://ws.kraken.com/v2'

// Precision settings for checksum calculation
const SYMBOL_PRECISION = {
  'BTC/USD': [1, 8],
  'ETH/USD': [2, 8],
  'SOL/USD': [2, 8],
  'XRP/USD': [5, 8],
  'ADA/USD': [6, 8],
}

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
  const [sdkReady, setSdkReady] = useState(false)
  const [prices, setPrices] = useState({})
  const [spreads, setSpreads] = useState({})
  const [priceHistory, setPriceHistory] = useState({})
  const [updateCounts, setUpdateCounts] = useState({})

  const wsRef = useRef(null)
  const booksRef = useRef({})
  const messageQueueRef = useRef([])
  const processingRef = useRef(false)

  // Process messages sequentially to avoid WASM borrow conflicts
  const processNextMessage = useCallback(() => {
    if (processingRef.current) return
    if (messageQueueRef.current.length === 0) return

    processingRef.current = true
    const { symbol, data } = messageQueueRef.current.shift()

    try {
      const book = booksRef.current[symbol]
      if (!book) {
        processingRef.current = false
        if (messageQueueRef.current.length > 0) setTimeout(processNextMessage, 0)
        return
      }

      const result = book.apply_and_get(data, 10)

      if (result && (result.msg_type === 'update' || result.msg_type === 'snapshot')) {
        const mid = result.mid_price
        const spread = result.spread

        if (mid > 0) {
          setPrices(prev => ({ ...prev, [symbol]: mid }))
          setSpreads(prev => ({ ...prev, [symbol]: spread }))
          setUpdateCounts(prev => ({ ...prev, [symbol]: (prev[symbol] || 0) + 1 }))

          // Track price history for sparklines
          setPriceHistory(prev => {
            const history = prev[symbol] || []
            const newHistory = [...history.slice(-29), mid]
            return { ...prev, [symbol]: newHistory }
          })
        }
      }
    } catch (e) {
      // Ignore errors silently for multi-symbol dashboard
    } finally {
      processingRef.current = false
      if (messageQueueRef.current.length > 0) {
        setTimeout(processNextMessage, 0)
      }
    }
  }, [])

  const queueMessage = useCallback((symbol, data) => {
    messageQueueRef.current.push({ symbol, data })
    // Limit queue per symbol
    if (messageQueueRef.current.length > 200) {
      messageQueueRef.current = messageQueueRef.current.slice(-100)
    }
    processNextMessage()
  }, [processNextMessage])

  useEffect(() => {
    let mounted = true

    async function connect() {
      // Initialize WASM
      console.log('[HAVNET] Initializing Havklo SDK...')
      await initWasm()
      console.log('[HAVNET] SDK ready')

      if (!mounted) return
      setSdkReady(true)

      // Create orderbooks for each symbol with correct precision
      SYMBOLS.forEach(symbol => {
        const book = WasmOrderbook.with_depth(symbol, 10)
        const [pricePrecision, qtyPrecision] = SYMBOL_PRECISION[symbol] || [2, 8]
        book.set_precision(pricePrecision, qtyPrecision)
        booksRef.current[symbol] = book
        console.log('[HAVNET] Created orderbook for', symbol, 'precision:', pricePrecision)
      })

      // Connect to Kraken WebSocket
      console.log('[HAVNET] Connecting to', WS_URL)
      const ws = new WebSocket(WS_URL)
      wsRef.current = ws

      ws.onopen = () => {
        if (!mounted) return
        console.log('[HAVNET] WebSocket connected')
        setConnected(true)
        // Subscribe to all symbols at once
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
          const msg = JSON.parse(event.data)

          // Get symbol from the message
          if (msg.channel === 'book' && msg.data?.[0]?.symbol) {
            const symbol = msg.data[0].symbol
            queueMessage(symbol, event.data)
          }
        } catch (e) {
          // Ignore parse errors
        }
      }

      ws.onerror = (error) => {
        console.error('[HAVNET] WebSocket error:', error)
      }

      ws.onclose = () => {
        console.log('[HAVNET] WebSocket closed')
        if (!mounted) return
        setConnected(false)
      }
    }

    connect()

    return () => {
      mounted = false
      if (wsRef.current) wsRef.current.close()
      // Clean up orderbooks
      Object.values(booksRef.current).forEach(book => {
        try { book.free() } catch (e) {}
      })
      booksRef.current = {}
    }
  }, [queueMessage])

  const totalUpdates = Object.values(updateCounts).reduce((a, b) => a + b, 0)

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
          <span style={{
            fontSize: '10px',
            padding: '2px 6px',
            background: sdkReady ? colors.accent : colors.muted,
            color: colors.bg,
            borderRadius: '4px',
            fontWeight: 'bold'
          }}>
            SDK
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <span style={{ color: colors.muted, fontSize: '12px' }}>
            {totalUpdates} updates
          </span>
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
            updates={updateCounts[symbol] || 0}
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

function PriceCard({ symbol, price, spread, history, updates }) {
  const [prevPrice, setPrevPrice] = useState(null)
  const [flash, setFlash] = useState(null)

  useEffect(() => {
    if (prevPrice !== null && price !== prevPrice) {
      setFlash(price > prevPrice ? 'up' : 'down')
      const timer = setTimeout(() => setFlash(null), 300)
      return () => clearTimeout(timer)
    }
    setPrevPrice(price)
  }, [price, prevPrice])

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
          {price ? `● ${updates} updates` : '○ WAITING'}
        </span>
      </div>

      {/* Price */}
      <div style={{
        fontSize: '28px',
        fontWeight: 'bold',
        color: flash === 'up' ? colors.bid : flash === 'down' ? colors.ask : colors.text
      }}>
        {price ? `$${formatPrice(price)}` : '-'}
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
          ${spread ? formatSpread(spread) : '-'}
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

function formatPrice(price) {
  if (price >= 1000) return price.toFixed(2)
  if (price >= 1) return price.toFixed(4)
  return price.toFixed(6)
}

function formatSpread(spread) {
  if (spread >= 1) return spread.toFixed(2)
  if (spread >= 0.01) return spread.toFixed(4)
  return spread.toFixed(6)
}
