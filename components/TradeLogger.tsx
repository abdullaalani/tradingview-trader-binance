import React, { useEffect, useRef } from 'react';

export interface LogEntry {
  id: string;
  message: string;
  type: 'info' | 'success' | 'error';
  timestamp: number;
}

interface TradeLoggerProps {
  logs: LogEntry[];
  isVisible: boolean;
  onClose: () => void;
}

const TradeLogger: React.FC<TradeLoggerProps> = ({ logs, isVisible, onClose }) => {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isVisible && endRef.current) {
      endRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs, isVisible]);

  if (!isVisible) return null;

  return (
    <div className="absolute bottom-4 left-1/2 transform -translate-x-1/2 w-[500px] max-h-64 bg-[#0d1117] border border-[#30363d] rounded-lg shadow-2xl z-50 flex flex-col overflow-hidden font-mono text-xs">
      <div className="bg-[#161b22] px-4 py-2 border-b border-[#30363d] flex justify-between items-center">
        <span className="font-bold text-[#8b949e]">TERMINAL EXECUTION LOG</span>
        <button onClick={onClose} className="text-[#8b949e] hover:text-white">✕</button>
      </div>
      <div className="p-4 overflow-y-auto flex-1 space-y-2">
        {logs.map((log) => (
          <div key={log.id} className="flex gap-3">
             <span className="text-[#8b949e] opacity-50">[{new Date(log.timestamp).toLocaleTimeString().split(' ')[0]}]</span>
             <span className={`${
               log.type === 'success' ? 'text-[#3fb950]' : 
               log.type === 'error' ? 'text-[#da3633]' : 'text-[#e6edf3]'
             }`}>
               {log.type === 'success' && '✓ '}
               {log.type === 'error' && '✕ '}
               {log.message}
             </span>
          </div>
        ))}
        <div ref={endRef} />
      </div>
    </div>
  );
};

export default TradeLogger;