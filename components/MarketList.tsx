import React, { useEffect, useState, useMemo, useRef } from 'react';
import { MarketTicker } from '../types';
import { getBinanceMarkets } from '../services/binance';

interface MarketListProps {
  onSelect: (ticker: MarketTicker) => void;
  activeSymbol: string;
}

const MarketList: React.FC<MarketListProps> = ({ onSelect, activeSymbol }) => {
  const [markets, setMarkets] = useState<MarketTicker[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  
  // Use a ref to store the latest market data map for efficient updates
  const marketMapRef = useRef<Map<string, MarketTicker>>(new Map());

  useEffect(() => {
    let ws: WebSocket | null = null;

    const init = async () => {
      // 1. Initial REST Fetch
      const initialData = await getBinanceMarkets();
      initialData.forEach(m => marketMapRef.current.set(m.symbol, m));
      setMarkets(Array.from(marketMapRef.current.values()));
      setLoading(false);

      // 2. WebSocket Subscription for !miniTicker@arr
      ws = new WebSocket('wss://stream.binance.com:9443/ws/!miniTicker@arr');

      ws.onmessage = (event) => {
        try {
          const tickers = JSON.parse(event.data);
          // Only update if we have the market in our list (USDT pairs from initial fetch)
          let hasUpdates = false;

          tickers.forEach((t: any) => {
            const symbol = t.s;
            if (marketMapRef.current.has(symbol)) {
              const current = marketMapRef.current.get(symbol)!;
              marketMapRef.current.set(symbol, {
                ...current,
                price: parseFloat(t.c),
                changePercent: ((parseFloat(t.c) - parseFloat(t.o)) / parseFloat(t.o)) * 100,
                // volume: parseFloat(t.q) // Quote volume
              });
              hasUpdates = true;
            }
          });

          if (hasUpdates) {
             // Throttled update or just set state (React batches state updates usually, but 1000 tickers is heavy)
             // For S-Tier performance, we might want to throttle this, but for < 100 visible items it's okay.
             // We only update the state array.
             setMarkets(Array.from(marketMapRef.current.values()));
          }
        } catch (e) {
          console.error(e);
        }
      };
    };

    init();

    return () => {
      if (ws) ws.close();
    };
  }, []);

  const filteredMarkets = useMemo(() => {
    // Sort by 24h change desc, then filter
    // To avoid jittery sorting, maybe only sort on search or initial load?
    // User expects live ranking usually.
    const list = markets.filter(m => m.symbol.toLowerCase().includes(search.toLowerCase()));
    return list.sort((a, b) => b.changePercent - a.changePercent);
  }, [markets, search]);

  return (
    <div className="w-72 h-full border-r border-[#30363d] bg-[#0d1117] flex flex-col z-10">
      <div className="p-4 border-b border-[#30363d] bg-[#161b22]">
        <h2 className="text-sm font-bold tracking-wider text-[#8b949e] mb-3">MARKETS</h2>
        <input 
          type="text"
          placeholder="Search Coin..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full bg-[#0d1117] border border-[#30363d] rounded p-2 text-white text-xs font-mono focus:border-[#58a6ff] focus:outline-none"
        />
      </div>

      <div className="flex-1 overflow-y-auto custom-scrollbar">
        {loading ? (
          <div className="p-4 text-center text-[#8b949e] text-xs">Loading Markets...</div>
        ) : (
          <div className="divide-y divide-[#21262d]">
            {filteredMarkets.map(ticker => {
              const isPositive = ticker.changePercent >= 0;
              const isActive = ticker.symbol === activeSymbol;
              
              // Dynamic precision for list
              const priceDisplay = ticker.price < 1 ? ticker.price.toFixed(6) : ticker.price.toFixed(2);

              return (
                <div 
                  key={ticker.symbol}
                  onClick={() => onSelect(ticker)}
                  className={`px-4 py-3 cursor-pointer hover:bg-[#161b22] transition-colors flex justify-between items-center ${isActive ? 'bg-[#1f242c] border-l-2 border-[#58a6ff]' : 'border-l-2 border-transparent'}`}
                >
                  <div>
                    <div className={`font-bold text-xs ${isActive ? 'text-white' : 'text-[#c9d1d9]'}`}>
                      {ticker.symbol.replace('USDT', '')}
                      <span className="text-[#8b949e] font-normal text-[10px] ml-1">/USDT</span>
                    </div>
                    <div className="text-[10px] text-[#8b949e] font-mono mt-0.5">
                      Vol {(ticker.volume / 1000000).toFixed(1)}M
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-white font-mono text-xs">
                      {priceDisplay}
                    </div>
                    <div className={`text-[10px] font-mono mt-0.5 ${isPositive ? 'text-[#3fb950]' : 'text-[#f85149]'}`}>
                      {isPositive ? '+' : ''}{ticker.changePercent.toFixed(2)}%
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default MarketList;