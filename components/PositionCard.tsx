
import React from 'react';
import { Position } from '../types';

interface PositionCardProps {
  position: Position;
  currentPrice: number;
  onClose: () => void;
}

const PositionCard: React.FC<PositionCardProps> = ({ position, currentPrice, onClose }) => {
  const pnlValue = (currentPrice - position.entryPrice) * position.size;
  const pnlPercent = ((currentPrice - position.entryPrice) / position.entryPrice) * 100;
  const isProfit = pnlValue >= 0;

  return (
    <div className="absolute top-14 left-4 w-52 bg-[#161b22]/95 border border-[#30363d] rounded shadow-2xl overflow-hidden z-20 backdrop-blur-md">
      
      {/* Mini Header */}
      <div className="px-2 py-1 border-b border-[#30363d] flex justify-between items-center bg-[#0d1117]/50">
        <span className="font-bold text-white text-[10px] uppercase tracking-wider">{position.symbol}</span>
        <span className={`text-[10px] font-mono font-bold ${isProfit ? 'text-[#3fb950]' : 'text-[#f85149]'}`}>
          {isProfit ? '+' : ''}{pnlPercent.toFixed(2)}%
        </span>
      </div>

      {/* PnL Main Display */}
      <div className="px-2 py-3 flex flex-col items-center justify-center">
        <div className={`text-lg font-mono font-bold leading-none ${isProfit ? 'text-[#3fb950]' : 'text-[#f85149]'}`}>
          ${pnlValue.toFixed(2)}
        </div>
      </div>

      {/* Stats - Ultra Compact */}
      <div className="grid grid-cols-2 border-t border-[#30363d] text-[9px]">
        <div className="px-2 py-1 border-r border-[#30363d]">
          <span className="text-[#8b949e]">ENTRY:</span>
          <div className="text-white font-mono">{position.entryPrice.toFixed(2)}</div>
        </div>
        <div className="px-2 py-1">
          <span className="text-[#8b949e]">SIZE:</span>
          <div className="text-white font-mono">{position.size.toFixed(4)}</div>
        </div>
      </div>

      {/* Massive Exit Button */}
      <div className="p-1 bg-[#0d1117]/40">
        <button 
          onClick={onClose}
          className="w-full py-3 bg-[#f85149] hover:bg-[#da3633] text-white rounded text-[11px] font-black uppercase tracking-widest transition-all shadow-lg active:scale-95"
        >
          MARKET SELL (EXIT)
        </button>
      </div>
    </div>
  );
};

export default PositionCard;
