import React, { useEffect, useState } from 'react';
import { X, TrendingUp, ShieldCheck, BarChart3, ExternalLink, ShoppingCart } from 'lucide-react';
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { PoEItem, ItemHistoryResponse, GameVersion } from '../types';
import { translations } from '../i18n';
import { getPoedbIconUrl } from '../utils/icon';
import { buildPoENinjaTradeUrl } from '../utils/trade';
import { getNinjaExternalUrl } from '../utils/ninja';

interface PriceChartModalProps {
  item: PoEItem | null;
  game: GameVersion;
  selectedLeague: string;
  onClose: () => void;
  lang: 'en' | 'zh';
}

export const PriceChartModal: React.FC<PriceChartModalProps> = ({
  item,
  game,
  selectedLeague,
  onClose,
  lang,
}) => {
  const t = translations[lang];
  const [historyData, setHistoryData] = useState<ItemHistoryResponse | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const activeGame = item?.game || game;

  useEffect(() => {
    if (!item) return;
    setLoadingHistory(true);
    setHistoryData(null);

    fetch(
      `/api/items/${encodeURIComponent(item.id)}/history?game=${activeGame}&league=${encodeURIComponent(selectedLeague)}`
    )
      .then((res) => res.json())
      .then((data) => {
        setHistoryData(data);
        setLoadingHistory(false);
      })
      .catch((err) => {
        console.error('Failed to fetch poe.ninja item history:', err);
        setLoadingHistory(false);
      });
  }, [item, activeGame, selectedLeague]);

  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item, onClose]);

  if (!item) return null;

  const displayName = lang === 'zh' ? item.nameZh : item.nameEn;
  const chartPoints = historyData?.points || [];
  const unitLabel =
    historyData?.unit === 'divine'
      ? lang === 'zh'
        ? '神圣石 (div)'
        : 'Divine Orbs'
      : historyData?.unit === 'exalted'
      ? lang === 'zh'
        ? '崇高石 (ex)'
        : 'Exalted Orbs'
      : lang === 'zh'
      ? '混沌石 (c)'
      : 'Chaos Orbs';

  const ninjaLink = getNinjaExternalUrl(item, selectedLeague, activeGame);
  const tradeUrl = buildPoENinjaTradeUrl(item, selectedLeague);
  const isExaltedVol = item.volumeUnit === 'exalted';
  const unitPriceForVol = isExaltedVol ? item.details?.exaltedPrice || 0 : item.chaosPrice;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-fadeIn"
    >
      <div className="bg-slate-900 border border-amber-500/40 rounded-2xl w-full max-w-4xl overflow-hidden shadow-2xl shadow-amber-500/10">
        {/* Modal Header */}
        <div className="flex items-center justify-between p-4 sm:p-6 border-b border-slate-800 bg-slate-950/60">
          <div className="flex items-center space-x-3">
            <div className="w-12 h-12 rounded-lg bg-slate-950 border border-amber-500/40 p-1 flex items-center justify-center shadow-lg shadow-amber-500/10">
              {item.icon && (
                <img
                  src={getPoedbIconUrl(item.icon)}
                  alt={displayName}
                  className="max-h-full max-w-full object-contain"
                />
              )}
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h2 className="text-xl font-bold text-amber-300">{displayName}</h2>
                <a
                  href={ninjaLink}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-slate-400 hover:text-amber-300 inline-flex items-center border border-slate-700 rounded px-1.5 py-0.5"
                >
                  {lang === 'zh' ? '数据源' : 'Source'} <ExternalLink className="w-3 h-3 ml-1" />
                </a>
              </div>
              <p className="text-xs text-slate-400 flex items-center mt-0.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 mr-1" />
                {item.nameEn} • {lang === 'zh' ? item.categoryZh : item.categoryEn} • {selectedLeague}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-6 space-y-5">
          {/* Quick Metrics Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800">
              <span className="text-xs text-slate-400">
                {activeGame === 'poe2' ? t.exaltedPrice : t.chaosPrice}
              </span>
              <div className="text-lg font-bold font-mono text-amber-400 mt-1">
                {activeGame === 'poe2'
                  ? `${(item.details?.exaltedPrice ?? item.displayValue).toLocaleString(undefined, {
                      maximumFractionDigits:
                        (item.details?.exaltedPrice ?? item.displayValue) < 0.1 ? 4 : 2,
                    })} ex`
                  : `${item.chaosPrice.toLocaleString()} c`}
              </div>
            </div>
            <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800">
              <span className="text-xs text-slate-400">{t.divineEq}</span>
              <div className="text-lg font-bold font-mono text-white mt-1">
                {item.divinePrice.toLocaleString(undefined, {
                  maximumFractionDigits: item.divinePrice < 0.01 ? 6 : 4,
                })}{' '}
                div
              </div>
            </div>
            <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800">
              <span className="text-xs text-slate-400">{t.trend7d}</span>
              <div
                className={`text-lg font-bold font-mono mt-1 ${
                  item.changePercent >= 0 ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                {item.changePercent >= 0 ? '+' : ''}
                {item.changePercent}%
              </div>
            </div>
            <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800">
              <span className="text-xs text-slate-400">
                {item.ninjaSource === 'exchange'
                  ? lang === 'zh'
                    ? '24h 交易量'
                    : '24h Volume'
                  : lang === 'zh'
                  ? '市集挂单数'
                  : 'Active Listings'}
              </span>
              <div className="text-lg font-bold font-mono text-blue-400 mt-1">
                {item.ninjaSource === 'exchange'
                  ? `${item.volume.toLocaleString()} ${isExaltedVol ? 'ex' : 'c'}`
                  : `${item.volume.toLocaleString()} ${lang === 'zh' ? '件' : 'listed'}`}
              </div>
              {item.ninjaSource === 'exchange' && unitPriceForVol > 0 && item.volume > 0 && (
                <div className="text-[11px] text-slate-500 font-mono">
                  ≈ {Math.max(1, Math.round(item.volume / unitPriceForVol)).toLocaleString()}{' '}
                  {lang === 'zh' ? '个' : 'units'}
                </div>
              )}
            </div>
          </div>

          {/* Chart Section */}
          <div className="bg-slate-950/80 p-4 rounded-xl border border-slate-800">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <span className="text-sm font-semibold text-slate-300 flex items-center">
                <BarChart3 className="w-4 h-4 text-amber-400 mr-2" />
                {historyData?.title || displayName} —{' '}
                {lang === 'zh' ? '历史价格走势' : 'Historical Price'}
              </span>
              <span className="text-xs font-mono text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded px-2.5 py-1">
                {lang === 'zh' ? `计价单位: ${unitLabel}` : `Unit: ${unitLabel}`}
              </span>
            </div>

            <div className="h-72 w-full">
              {loadingHistory ? (
                <div className="h-full flex items-center justify-center text-slate-400 text-sm space-x-2">
                  <div className="w-5 h-5 rounded-full border-2 border-amber-500 border-t-transparent animate-spin" />
                  <span>{t.loadingHistory}</span>
                </div>
              ) : chartPoints.length === 0 ? (
                <div className="h-full flex items-center justify-center text-slate-500 text-sm">
                  {lang === 'zh'
                    ? '暂未收录该道具的详细历史曲线。'
                    : 'No detailed historical series found for this item.'}
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartPoints}>
                    <defs>
                      <linearGradient id="ninjaPriceGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.4} />
                    <XAxis
                      dataKey="date"
                      stroke="#94a3b8"
                      tick={{ fontSize: 11 }}
                      minTickGap={24}
                    />
                    <YAxis
                      yAxisId="price"
                      stroke="#f59e0b"
                      tick={{ fontSize: 11 }}
                      domain={['auto', 'auto']}
                    />
                    <YAxis
                      yAxisId="volume"
                      orientation="right"
                      stroke="#38bdf8"
                      tick={{ fontSize: 10 }}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0f172a',
                        borderColor: '#f59e0b',
                        borderRadius: '0.5rem',
                        color: '#fff',
                        fontSize: '12px',
                      }}
                    />
                    <Bar
                      yAxisId="volume"
                      dataKey="volume"
                      name={
                        item.ninjaSource === 'exchange'
                          ? isExaltedVol
                            ? lang === 'zh'
                              ? '24h 交易量 (崇高石)'
                              : 'Volume (Exalted)'
                            : lang === 'zh'
                            ? '24h 交易量 (混沌石)'
                            : 'Volume (Chaos)'
                          : lang === 'zh'
                          ? '挂单样本数'
                          : 'Listing Count'
                      }
                      fill="#38bdf8"
                      opacity={0.25}
                    />
                    <Area
                      yAxisId="price"
                      type="monotone"
                      dataKey="price"
                      name={unitLabel}
                      stroke="#f59e0b"
                      strokeWidth={2.5}
                      fill="url(#ninjaPriceGrad)"
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-end px-6 py-4 bg-slate-950/60 border-t border-slate-800 space-x-3">
          {tradeUrl && (
            <a
              href={tradeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2 bg-emerald-500/20 hover:bg-emerald-500 text-emerald-300 hover:text-slate-950 font-semibold rounded-lg text-sm transition-colors border border-emerald-500/40 flex items-center space-x-2 cursor-pointer"
            >
              <ShoppingCart className="w-4 h-4" />
              <span>{lang === 'zh' ? '前往市集购买' : 'Buy on Trade'}</span>
            </a>
          )}
          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-sm transition-colors cursor-pointer"
          >
            {t.close}
          </button>
        </div>
      </div>
    </div>
  );
};

