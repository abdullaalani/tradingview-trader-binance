import React, { useEffect, useRef } from 'react';
import { createChart, ColorType, CrosshairMode, IChartApi, ISeriesApi, LineStyle } from 'lightweight-charts';
import { Candle } from '../types';
import { THEME } from '../constants';

interface TVChartProps {
  data: Candle[];
  lastCandle: Candle | null;
  currentPrice: number;
  entryPrice: number | null; 
  onPriceSelect: (price: number) => void;
  // Callback when user drags a line to a new position
  onUpdateOrder?: (type: 'SL' | 'TP', newPrice: number) => void;
  slPreviewPrice: number | null;
  tpPreviewPrice: number | null;
  activePosition: { entry: number; sl: number; tp: number } | null;
  potentialLossLabel?: string | null;
  potentialProfitLabel?: string | null;
}

const TVChart: React.FC<TVChartProps> = ({ 
  data, 
  lastCandle, 
  onPriceSelect,
  onUpdateOrder,
  slPreviewPrice,
  tpPreviewPrice,
  activePosition,
  currentPrice,
  potentialLossLabel,
  potentialProfitLabel
}) => {
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  
  // References for Price Lines
  const slLineRef = useRef<any>(null);
  const tpLineRef = useRef<any>(null);
  const pendingEntryLineRef = useRef<any>(null);

  const activeSlRef = useRef<any>(null);
  const activeTpRef = useRef<any>(null);
  const activeEntryRef = useRef<any>(null);

  // Dragging State
  const draggingRef = useRef<'SL' | 'TP' | null>(null);

  // Initialize Chart
  useEffect(() => {
    if (!chartContainerRef.current) return;

    if (chartRef.current) {
      chartRef.current.remove();
      chartRef.current = null;
    }

    const chart = createChart(chartContainerRef.current, {
      layout: {
        background: { type: ColorType.Solid, color: THEME.bg },
        textColor: THEME.textMuted,
      },
      grid: {
        vertLines: { color: '#1e252e' },
        horzLines: { color: '#1e252e' },
      },
      width: chartContainerRef.current.clientWidth,
      height: chartContainerRef.current.clientHeight,
      crosshair: {
        mode: CrosshairMode.Normal,
      },
      timeScale: {
        borderColor: THEME.border,
        timeVisible: true,
      },
      rightPriceScale: {
        borderColor: THEME.border,
      }
    });

    const price = data.length > 0 ? data[data.length - 1].close : currentPrice;
    let precision = 2;
    let minMove = 0.01;
    if (price < 1) { precision = 6; minMove = 0.000001; }
    else if (price < 10) { precision = 4; minMove = 0.0001; }

    const candleSeries = chart.addCandlestickSeries({
      upColor: THEME.chartUp,
      downColor: THEME.chartDown,
      borderVisible: false,
      wickUpColor: THEME.chartUp,
      wickDownColor: THEME.chartDown,
      priceFormat: {
        type: 'price',
        precision: precision,
        minMove: minMove,
      },
    });

    candleSeries.setData(data);

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;

    const handleResize = () => {
      if (chartContainerRef.current && chartRef.current) {
        chartRef.current.applyOptions({ 
          width: chartContainerRef.current.clientWidth, 
          height: chartContainerRef.current.clientHeight 
        });
      }
    };

    window.addEventListener('resize', handleResize);

    // --- MOUSE INTERACTIONS FOR DRAGGING ---
    const container = chartContainerRef.current;

    const onMouseDown = (e: MouseEvent) => {
      // Check if we are in an active position
      if (!activePosition || !candleSeriesRef.current || !chartRef.current) {
        // Normal click behavior for setting initial SL
        if (!activePosition) {
           const y = e.clientY - container.getBoundingClientRect().top;
           const price = candleSeriesRef.current.coordinateToPrice(y);
           if (price) onPriceSelect(price);
        }
        return;
      }

      // We are active, check if clicking near SL or TP
      const y = e.clientY - container.getBoundingClientRect().top;
      const clickPrice = candleSeriesRef.current.coordinateToPrice(y);
      if (!clickPrice) return;

      const priceRange = clickPrice * 0.01; // 1% tolerance for clicking line
      
      // Check SL
      if (Math.abs(clickPrice - activePosition.sl) < priceRange) {
        draggingRef.current = 'SL';
        document.body.style.cursor = 'ns-resize';
        return;
      }
      // Check TP
      if (Math.abs(clickPrice - activePosition.tp) < priceRange) {
        draggingRef.current = 'TP';
        document.body.style.cursor = 'ns-resize';
        return;
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!draggingRef.current || !candleSeriesRef.current) return;
      
      const y = e.clientY - container.getBoundingClientRect().top;
      const newPrice = candleSeriesRef.current.coordinateToPrice(y);
      
      if (newPrice) {
        // Visual Update Only (don't commit to binance yet)
        if (draggingRef.current === 'SL') {
          if (activeSlRef.current) {
             activeSlRef.current.applyOptions({ price: newPrice, title: `SL (Dragging)` });
          }
        } else {
          if (activeTpRef.current) {
             activeTpRef.current.applyOptions({ price: newPrice, title: `TP (Dragging)` });
          }
        }
      }
    };

    const onMouseUp = (e: MouseEvent) => {
       if (draggingRef.current && candleSeriesRef.current && onUpdateOrder) {
          const y = e.clientY - container.getBoundingClientRect().top;
          const finalPrice = candleSeriesRef.current.coordinateToPrice(y);
          
          if (finalPrice) {
             onUpdateOrder(draggingRef.current, finalPrice);
          }

          draggingRef.current = null;
          document.body.style.cursor = 'default';
       }
    };

    container.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);

    return () => {
      window.removeEventListener('resize', handleResize);
      container.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      if (chartRef.current) {
        chartRef.current.remove();
        chartRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePosition]); // Re-bind listeners if activePosition state 'existence' changes, but mostly we rely on refs

  // Update Data
  useEffect(() => {
    if (candleSeriesRef.current && lastCandle) {
      candleSeriesRef.current.update(lastCandle);
    }
  }, [lastCandle]);

  // Handle Preview Lines (Before Execution)
  useEffect(() => {
    if (!candleSeriesRef.current) return;

    if (slLineRef.current) { candleSeriesRef.current.removePriceLine(slLineRef.current); slLineRef.current = null; }
    if (tpLineRef.current) { candleSeriesRef.current.removePriceLine(tpLineRef.current); tpLineRef.current = null; }
    if (pendingEntryLineRef.current) { candleSeriesRef.current.removePriceLine(pendingEntryLineRef.current); pendingEntryLineRef.current = null; }

    if (!activePosition && slPreviewPrice) {
        pendingEntryLineRef.current = candleSeriesRef.current.createPriceLine({
            price: currentPrice,
            color: THEME.textMuted,
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: false,
            title: 'ENTRY',
        });

        slLineRef.current = candleSeriesRef.current.createPriceLine({
            price: slPreviewPrice,
            color: THEME.danger,
            lineWidth: 2,
            lineStyle: LineStyle.Solid,
            axisLabelVisible: true,
            title: `SL ${potentialLossLabel ? `(${potentialLossLabel})` : ''}`,
        });

        if (tpPreviewPrice) {
            tpLineRef.current = candleSeriesRef.current.createPriceLine({
                price: tpPreviewPrice,
                color: THEME.success,
                lineWidth: 2,
                lineStyle: LineStyle.Solid,
                axisLabelVisible: true,
                title: `TP ${potentialProfitLabel ? `(${potentialProfitLabel})` : ''}`,
            });
        }
    }
  }, [slPreviewPrice, tpPreviewPrice, currentPrice, activePosition, potentialLossLabel, potentialProfitLabel]);

  // Handle Active Position Lines (After Execution)
  useEffect(() => {
    if (!candleSeriesRef.current) return;

    if (activeSlRef.current) { candleSeriesRef.current.removePriceLine(activeSlRef.current); activeSlRef.current = null; }
    if (activeTpRef.current) { candleSeriesRef.current.removePriceLine(activeTpRef.current); activeTpRef.current = null; }
    if (activeEntryRef.current) { candleSeriesRef.current.removePriceLine(activeEntryRef.current); activeEntryRef.current = null; }

    if (activePosition) {
      activeEntryRef.current = candleSeriesRef.current.createPriceLine({
        price: activePosition.entry,
        color: THEME.warning,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: 'ENTRY',
      });

      activeSlRef.current = candleSeriesRef.current.createPriceLine({
        price: activePosition.sl,
        color: THEME.danger,
        lineWidth: 2,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        title: 'SL',
      });

      activeTpRef.current = candleSeriesRef.current.createPriceLine({
        price: activePosition.tp,
        color: THEME.success,
        lineWidth: 2,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        title: 'TP',
      });
    }
  }, [activePosition]);

  return (
    <div 
      ref={chartContainerRef} 
      className={`w-full h-full relative ${!activePosition ? 'cursor-crosshair' : 'cursor-default'}`} 
    />
  );
};

export default TVChart;