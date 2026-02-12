
import { MarketTicker, Candle } from '../types';
import CryptoJS from 'crypto-js';

const API_URL = 'https://api.binance.com';

// --- Public Data ---

export const getBinanceMarkets = async (): Promise<MarketTicker[]> => {
  try {
    const [tickerRes, infoRes] = await Promise.all([
      fetch(`${API_URL}/api/v3/ticker/24hr`),
      fetch(`${API_URL}/api/v3/exchangeInfo?permissions=SPOT`)
    ]);

    if (!tickerRes.ok) throw new Error('Failed to fetch ticker data');
    if (!infoRes.ok) throw new Error('Failed to fetch exchange info');

    const tickers = await tickerRes.json();
    const info = await infoRes.json();

    const activeSymbols = new Set(
      info.symbols
        .filter((s: any) => s.status === 'TRADING' && s.quoteAsset === 'USDT')
        .map((s: any) => s.symbol)
    );

    return tickers
      .filter((t: any) => activeSymbols.has(t.symbol))
      .map((t: any) => ({
        symbol: t.symbol,
        price: parseFloat(t.lastPrice),
        changePercent: parseFloat(t.priceChangePercent),
        volume: parseFloat(t.quoteVolume)
      }))
      .sort((a: MarketTicker, b: MarketTicker) => b.changePercent - a.changePercent);
  } catch (error) {
    console.error("Binance API Error:", error);
    return [];
  }
};

export const getBinanceCandles = async (symbol: string, interval: string = '15m'): Promise<Candle[]> => {
  try {
    const res = await fetch(`${API_URL}/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=1000`);
    if (!res.ok) throw new Error('Failed to fetch candles');
    const data = await res.json();
    
    return data.map((d: any) => ({
      time: d[0] / 1000,
      open: parseFloat(d[1]),
      high: parseFloat(d[2]),
      low: parseFloat(d[3]),
      close: parseFloat(d[4]),
    }));
  } catch (error) {
    console.error("Binance Candle Error:", error);
    return [];
  }
};

// --- Authenticated Trading ---

interface SymbolRules {
  stepSize: number;
  tickSize: number;
  minQty: number;
  minNotional: number; 
}

// Helper to sign query string
const sign = (queryString: string, apiSecret: string) => {
  return CryptoJS.HmacSHA256(queryString, apiSecret).toString();
};

// Helper for authenticated fetch
const binanceRequest = async (endpoint: string, method: string, params: Record<string, any>, apiKey: string, apiSecret: string) => {
  const timestamp = Date.now();
  const queryParams = new URLSearchParams({ ...params, timestamp: timestamp.toString() });
  const signature = sign(queryParams.toString(), apiSecret);
  queryParams.append('signature', signature);

  const response = await fetch(`${API_URL}${endpoint}?${queryParams.toString()}`, {
    method,
    headers: {
      'X-MBX-APIKEY': apiKey,
    }
  });

  const data = await response.json();
  if (!response.ok) {
    const code = data.code;
    let msg = data.msg || 'Binance API Request Failed';
    
    if (code === -2010) msg = "Insufficient Balance or Verification Failed";
    if (code === -1013 && msg.includes("MIN_NOTIONAL")) msg = "Order value too low (Min ~$5.00)";
    if (code === -1013 && msg.includes("LOT_SIZE")) msg = "Quantity invalid (Check step size)";

    throw new Error(`[${code}] ${msg}`);
  }
  return data;
};

// 1. Get Precision Rules
export const getSymbolRules = async (symbol: string): Promise<SymbolRules> => {
  const res = await fetch(`${API_URL}/api/v3/exchangeInfo?symbol=${symbol}`);
  
  if (!res.ok) throw new Error('Failed to fetch symbol rules');

  const data = await res.json();
  if (!data.symbols || data.symbols.length === 0) {
      throw new Error(`Symbol ${symbol} not found.`);
  }
  const s = data.symbols[0];
  
  const lotSize = s.filters.find((f: any) => f.filterType === 'LOT_SIZE');
  const priceFilter = s.filters.find((f: any) => f.filterType === 'PRICE_FILTER');
  const notional = s.filters.find((f: any) => f.filterType === 'NOTIONAL' || f.filterType === 'MIN_NOTIONAL');

  if (!lotSize || !priceFilter) {
      throw new Error(`Filters missing for ${symbol}`);
  }

  return {
    stepSize: parseFloat(lotSize.stepSize),
    minQty: parseFloat(lotSize.minQty),
    tickSize: parseFloat(priceFilter.tickSize),
    minNotional: notional ? parseFloat(notional.minNotional || notional.minQty) : 5.0,
  };
};

// 2. Market Buy
export const executeMarketBuy = async (symbol: string, quantity: number, apiKey: string, apiSecret: string) => {
  return await binanceRequest('/api/v3/order', 'POST', {
    symbol,
    side: 'BUY',
    type: 'MARKET',
    quantity: quantity
  }, apiKey, apiSecret);
};

// 3. Place OCO (SL & TP)
export const placeOCOOrder = async (
  symbol: string, 
  quantity: number, 
  tpPrice: number, 
  slPrice: number,
  slLimitPrice: number, // Explicitly passed and formatted
  apiKey: string, 
  apiSecret: string
) => {
  return await binanceRequest('/api/v3/order/oco', 'POST', {
    symbol,
    side: 'SELL',
    quantity,
    price: tpPrice,        
    stopPrice: slPrice,    
    stopLimitPrice: slLimitPrice, 
    stopLimitTimeInForce: 'GTC'
  }, apiKey, apiSecret);
};

// 4. Cancel & Replace OCO (For Editing SL/TP)
export const cancelAndReplaceOCO = async (
  symbol: string,
  quantity: number,
  newTpPrice: number,
  newSlPrice: number,
  newSlLimitPrice: number, // Explicitly passed and formatted
  apiKey: string,
  apiSecret: string
) => {
  try {
    await binanceRequest('/api/v3/openOrders', 'DELETE', { symbol }, apiKey, apiSecret);
  } catch (e) {
    console.warn("No open orders to cancel before replacement");
  }
  return await placeOCOOrder(symbol, quantity, newTpPrice, newSlPrice, newSlLimitPrice, apiKey, apiSecret);
};

// 5. Market Sell (Exit)
export const closePosition = async (symbol: string, quantity: number, apiKey: string, apiSecret: string) => {
  try {
     await binanceRequest('/api/v3/openOrders', 'DELETE', { symbol }, apiKey, apiSecret);
  } catch (e) {
    console.warn("No open orders to cancel or failed", e);
  }

  return await binanceRequest('/api/v3/order', 'POST', {
    symbol,
    side: 'SELL',
    type: 'MARKET',
    quantity
  }, apiKey, apiSecret);
};

// 6. Get Account Balance
export const getAccountBalance = async (apiKey: string, apiSecret: string): Promise<number> => {
  const res = await binanceRequest('/api/v3/account', 'GET', {}, apiKey, apiSecret);
  const usdtAsset = res.balances.find((b: any) => b.asset === 'USDT');
  return usdtAsset ? parseFloat(usdtAsset.free) : 0;
};
