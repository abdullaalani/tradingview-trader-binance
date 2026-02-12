
import React, { useState, useEffect, useCallback } from 'react';
import { marketService } from './services/marketData';
import { getBinanceCandles, getSymbolRules, executeMarketBuy, placeOCOOrder, closePosition, cancelAndReplaceOCO, getAccountBalance } from './services/binance';
import { hasSavedKeys } from './services/crypto';
import { Candle, Position, TradeConfig, AccountState, MarketTicker, TradeHistoryItem } from './types';
import { INITIAL_BALANCE, TRADING_FEE_RATE } from './constants';
import TVChart from './components/TVChart';
import ControlPanel from './components/ControlPanel';
import PositionCard from './components/PositionCard';
import MarketList from './components/MarketList';
import BinanceModal from './components/BinanceModal';
import HistoryModal from './components/HistoryModal';
import TradeLogger, { LogEntry } from './components/TradeLogger';

const TIME_FRAMES = ['1m', '5m', '15m', '1h', '4h', '1d', '1w'];

const getDecimals = (val: number): number => {
  const s = val.toString();
  if (s.includes('e-')) {
    return parseInt(s.split('e-')[1], 10);
  }
  return s.includes('.') ? s.split('.')[1].length : 0;
};

const formatToPrecision = (value: number, step: number): number => {
  const decimals = getDecimals(step);
  const factor = Math.pow(10, decimals);
  const truncated = Math.floor(value * factor) / factor;
  return parseFloat(truncated.toFixed(decimals));
};

const App: React.FC = () => {
  const [activeSymbol, setActiveSymbol] = useState<string>('BTCUSDT');
  const [interval, setInterval] = useState<string>('15m');
  const [candles, setCandles] = useState<Candle[]>([]);
  const [currentCandle, setCurrentCandle] = useState<Candle | null>(null);
  const [currentPrice, setCurrentPrice] = useState<number>(0);

  const [account, setAccount] = useState<AccountState>({
    balance: INITIAL_BALANCE,
    equity: INITIAL_BALANCE,
    positions: [],
    history: []
  });

  const [tradeConfig, setTradeConfig] = useState<TradeConfig>({
    riskPercentage: 1.0,
    riskRewardRatio: 2.0,
  });

  const [isBinanceModalOpen, setIsBinanceModalOpen] = useState(false);
  const [hasBinanceKeys, setHasBinanceKeys] = useState(false);
  const [apiKeys, setApiKeys] = useState<{apiKey: string, apiSecret: string} | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);

  const [slPrice, setSlPrice] = useState<number | null>(null);
  const [tpPrice, setTpPrice] = useState<number | null>(null);
  const [calculatedSize, setCalculatedSize] = useState<number | null>(null);
  const [potentialLabels, setPotentialLabels] = useState<{loss: string, profit: string}>({ loss: '', profit: '' });

  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [showLogs, setShowLogs] = useState(false);

  useEffect(() => {
    setHasBinanceKeys(hasSavedKeys());
  }, []);

  const refreshBalance = useCallback(async (showIndicator: boolean = false) => {
    if (!apiKeys) return;
    if (showIndicator) setIsSyncing(true);
    try {
      const realBalance = await getAccountBalance(apiKeys.apiKey, apiKeys.apiSecret);
      setAccount(prev => {
        let unrealizedPnl = 0;
        if (prev.positions.length > 0) {
          const pos = prev.positions[0];
          const price = currentPrice || pos.entryPrice;
          unrealizedPnl = (price - pos.entryPrice) * pos.size;
        }
        return {
          ...prev,
          balance: realBalance,
          equity: realBalance + unrealizedPnl
        };
      });
    } catch (err) {
      console.error("Failed to sync balance", err);
    } finally {
      if (showIndicator) {
        window.setTimeout(() => setIsSyncing(false), 300);
      }
    }
  }, [apiKeys, currentPrice]);

  useEffect(() => {
    if (!apiKeys) return;
    refreshBalance(true);
    const timer = window.setInterval(() => refreshBalance(), 2000);
    return () => window.clearInterval(timer);
  }, [apiKeys, refreshBalance]);

  useEffect(() => {
    let ignore = false;
    const loadMarket = async () => {
      try {
        const history = await getBinanceCandles(activeSymbol, interval);
        if (ignore) return;
        setCandles(history);
        if (history.length > 0) {
          const last = history[history.length - 1];
          setCurrentPrice(last.close);
          setCurrentCandle(last);
        }
        marketService.connect(activeSymbol, interval);
      } catch (err) {
        console.error("Failed to load market data", err);
      }
    };
    loadMarket();
    const unsubscribe = marketService.subscribe((candle) => {
      setCurrentCandle(candle);
      setCurrentPrice(candle.close);
    });
    return () => {
      ignore = true;
      unsubscribe();
      marketService.disconnect();
    };
  }, [activeSymbol, interval]);

  const handleSymbolChange = (ticker: MarketTicker) => {
    if (ticker.symbol === activeSymbol) return;
    setActiveSymbol(ticker.symbol);
    setCandles([]);
    setSlPrice(null);
    setTpPrice(null);
  };

  const handleIntervalChange = (newInterval: string) => {
    if (newInterval === interval) return;
    setInterval(newInterval);
    setCandles([]);
  };

  const addLog = (message: string, type: 'info' | 'success' | 'error' = 'info') => {
    setLogs(prev => [...prev, { id: Math.random().toString(), timestamp: Date.now(), message, type }]);
    setShowLogs(true);
  };

  useEffect(() => {
    const activePos = account.positions.find(p => p.symbol === activeSymbol);
    if (!activePos && slPrice && currentPrice > slPrice) {
      const riskAmount = account.equity * (tradeConfig.riskPercentage / 100);
      const priceDist = currentPrice - slPrice;
      if (priceDist <= 0) return;
      let size = riskAmount / priceDist;
      const maxPossibleSize = account.balance / currentPrice;
      if (size > maxPossibleSize) size = maxPossibleSize;
      const target = currentPrice + (priceDist * tradeConfig.riskRewardRatio);
      setCalculatedSize(size);
      setTpPrice(target);
      setPotentialLabels({
        loss: `-$${(size * priceDist).toFixed(2)}`,
        profit: `+$${(size * (target - currentPrice)).toFixed(2)}`
      });
    } else {
      if (!slPrice) {
         setCalculatedSize(null);
         setTpPrice(null);
      }
    }
  }, [slPrice, currentPrice, tradeConfig, account.equity, account.balance, activeSymbol, account.positions]);

  const handleSlSelect = (price: number) => {
    if (account.positions.length > 0) return;
    if (price >= currentPrice) return;
    setSlPrice(price);
  };

  const executeTrade = async () => {
    if (!calculatedSize || !slPrice || !tpPrice) return;
    if (hasBinanceKeys && !apiKeys) {
      setIsBinanceModalOpen(true);
      return;
    }
    if (hasBinanceKeys && apiKeys) {
      setLogs([]); 
      setShowLogs(true);
      try {
        const rules = await getSymbolRules(activeSymbol);
        const finalQty = formatToPrecision(calculatedSize, rules.stepSize);
        const finalTp = formatToPrecision(tpPrice, rules.tickSize);
        const finalSl = formatToPrecision(slPrice, rules.tickSize);
        let finalSlLimit = formatToPrecision(finalSl * 0.99, rules.tickSize);
        if (finalSlLimit >= finalSl) finalSlLimit = formatToPrecision(finalSl - rules.tickSize, rules.tickSize);

        addLog(`Executing BUY ${activeSymbol}...`);
        const buyRes = await executeMarketBuy(activeSymbol, finalQty, apiKeys.apiKey, apiKeys.apiSecret);
        const filledQty = parseFloat(buyRes.executedQty);
        const fillPrice = parseFloat(buyRes.cummulativeQuoteQty) / filledQty || currentPrice;
        
        addLog("Placing Protection OCO...");
        await placeOCOOrder(activeSymbol, filledQty, finalTp, finalSl, finalSlLimit, apiKeys.apiKey, apiKeys.apiSecret);
        addLog("Position Secured", 'success');

        const newPos: Position = {
          id: Date.now().toString(), symbol: activeSymbol, entryPrice: fillPrice, size: filledQty,
          stopLoss: finalSl, takeProfit: finalTp, direction: 'LONG', timestamp: Date.now(),
          entryFee: (filledQty * fillPrice) * TRADING_FEE_RATE
        };
        setAccount(prev => ({ ...prev, positions: [newPos] }));
        setSlPrice(null);
        refreshBalance(true);
      } catch (e: any) { addLog(e.message, 'error'); }
    } else {
      // Paper Trading logic...
      const newPos: Position = {
        id: Date.now().toString(), symbol: activeSymbol, entryPrice: currentPrice, size: calculatedSize,
        stopLoss: slPrice, takeProfit: tpPrice, direction: 'LONG', timestamp: Date.now(),
        entryFee: (calculatedSize * currentPrice) * TRADING_FEE_RATE
      };
      setAccount(prev => ({ ...prev, positions: [newPos] }));
      setSlPrice(null);
    }
  };

  const handleClosePosition = async (pos: Position, price: number) => {
    if (hasBinanceKeys && apiKeys) {
      setLogs([]); setShowLogs(true);
      try {
        addLog("Closing Position...");
        await closePosition(pos.symbol, pos.size, apiKeys.apiKey, apiKeys.apiSecret);
        addLog("Position Closed", 'success');
        setAccount(prev => ({ ...prev, positions: [] }));
        refreshBalance(true);
      } catch (e: any) { addLog(e.message, 'error'); }
    } else {
      setAccount(prev => ({ ...prev, positions: [] }));
    }
  };

  const activePosition = account.positions.find(p => p.symbol === activeSymbol);

  return (
    <div className="flex flex-col h-screen w-screen bg-[#0d1117] text-[#e6edf3] font-sans">
      <header className="h-12 border-b border-[#30363d] flex items-center justify-between px-4 bg-[#161b22] z-20">
        <div className="flex items-center gap-3">
          <div className="w-3 h-3 bg-[#238636] rounded-full animate-pulse"></div>
          <span className="font-bold tracking-wide text-sm font-mono text-white">SNIPER<span className="text-[#58a6ff]">.TERM</span></span>
        </div>
        <div className="flex gap-2">
            <button onClick={() => setIsHistoryOpen(true)} className="px-3 py-1.5 rounded border border-[#30363d] bg-[#21262d] text-[#8b949e] text-xs font-bold hover:text-white transition-all flex items-center gap-2">HISTORY</button>
            <button onClick={() => setIsBinanceModalOpen(true)} className={`px-3 py-1.5 rounded border transition-all text-xs font-bold ${hasBinanceKeys ? 'bg-[#FCD535]/20 border-[#FCD535] text-[#FCD535]' : 'bg-[#21262d] border-[#30363d] text-[#8b949e] hover:text-white'}`}>
                {apiKeys ? 'TRADING ACTIVE' : 'CONNECT BINANCE'}
            </button>
        </div>
        <div className="flex items-center gap-6 font-mono text-xs">
          <div className="flex flex-col items-end">
            <span className="text-[#8b949e] text-[9px] uppercase">WALLET (USDT)</span>
            <span className="font-bold text-lg text-white">${account.equity.toFixed(2)}</span>
          </div>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden relative">
        <MarketList onSelect={handleSymbolChange} activeSymbol={activeSymbol} />
        <main className="flex-1 relative flex flex-col">
          <div className="absolute top-3 right-4 z-20 flex bg-[#161b22] border border-[#30363d] rounded p-0.5">
            {TIME_FRAMES.map((tf) => (
              <button key={tf} onClick={() => handleIntervalChange(tf)} className={`px-3 py-1 text-[11px] font-bold rounded ${interval === tf ? 'bg-[#238636] text-white' : 'text-[#8b949e] hover:bg-[#30363d]'}`}>{tf.toUpperCase()}</button>
            ))}
          </div>
          {candles.length > 0 ? (
            <TVChart 
              key={`${activeSymbol}-${interval}`} data={candles} lastCandle={currentCandle} currentPrice={currentPrice} entryPrice={currentPrice}
              onPriceSelect={handleSlSelect} slPreviewPrice={slPrice} tpPreviewPrice={tpPrice}
              activePosition={activePosition ? { entry: activePosition.entryPrice, sl: activePosition.stopLoss, tp: activePosition.takeProfit } : null}
              potentialLossLabel={slPrice ? potentialLabels.loss : null} potentialProfitLabel={tpPrice ? potentialLabels.profit : null}
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-[#8b949e] text-xs">Loading {activeSymbol}...</div>
          )}
          {activePosition && <PositionCard position={activePosition} currentPrice={currentPrice} onClose={() => handleClosePosition(activePosition, currentPrice)} />}
          <TradeLogger logs={logs} isVisible={showLogs} onClose={() => setShowLogs(false)} />
        </main>
        <ControlPanel 
          config={tradeConfig} onConfigChange={(k, v) => setTradeConfig(p => ({ ...p, [k]: v }))}
          onConfirmTrade={executeTrade} onCancel={() => setSlPrice(null)} calculatedSize={calculatedSize}
          currentPrice={currentPrice} slDistance={slPrice ? currentPrice - slPrice : null}
          canExecute={!!calculatedSize} equity={account.equity} symbol={activeSymbol} isDrafting={!!slPrice}
        />
      </div>

      <BinanceModal 
        isOpen={isBinanceModalOpen} onClose={() => setIsBinanceModalOpen(false)} isConnected={hasBinanceKeys}
        onConnectionChanged={setHasBinanceKeys} onKeysDecrypted={(keys) => setApiKeys(keys)}
      />
      <HistoryModal isOpen={isHistoryOpen} onClose={() => setIsHistoryOpen(false)} history={account.history} onClear={() => setAccount(p => ({ ...p, history: [] }))} />
    </div>
  );
};

export default App;
