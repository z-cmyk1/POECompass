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
import { historyDetailCache, shouldRevalidateDetail } from '../utils/detailCache';

interface PriceChartModalProps {
  item: PoEItem | null;
  game: GameVersion;
  selectedLeague: string;
  onClose: () => void;
  lang: 'en' | 'zh';
  marketUpdatedAt?: string;
}

function simplifyItemName(name: string): string {
  if (!name) return '';
  return name.replace(/\s*[\(（][A-Za-z0-9\s·_'/+&-]+[\)）]/g, '').trim() || name;
}

export const PriceChartModal: React.FC<PriceChartModalProps> = ({
  item,
  game,
  selectedLeague,
  onClose,
  lang,
  marketUpdatedAt,
}) => {
  const t = translations[lang];
  const [historyData, setHistoryData] = useState<ItemHistoryResponse | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [isMobileOrLandscape, setIsMobileOrLandscape] = useState(false);

  useEffect(() => {
    const update = () => {
      const isMobile = window.innerWidth < 768;
      const isLandscape = window.innerHeight < 550 && window.innerWidth < 1024;
      setIsMobileOrLandscape(isMobile || isLandscape);
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  const activeGame = item?.game || game;

  useEffect(() => {
    if (!item) return;

    const cacheKey = `${activeGame}::${selectedLeague}::${item.id}`;
    const checkIntervalMs = activeGame === 'poe2' ? 5 * 60 * 1000 : 10 * 60 * 1000;
    const cached = historyDetailCache.get(cacheKey);

    if (cached) {
      setHistoryData(cached.data);
      setLoadingHistory(false);
      if (!shouldRevalidateDetail(cached, marketUpdatedAt, checkIntervalMs)) {
        return;
      }
    } else {
      setLoadingHistory(true);
      setHistoryData(null);
    }

    const controller = new AbortController();
    let cancelled = false;
    const headers: Record<string, string> = {};
    if (cached?.etag) {
      headers['If-None-Match'] = cached.etag;
    }

    fetch(
      `/api/items/${encodeURIComponent(item.id)}/history?game=${activeGame}&league=${encodeURIComponent(selectedLeague)}`,
      { headers, signal: controller.signal }
    )
      .then(async (res) => {
        if (res.status === 304) {
          if (!cancelled) {
            historyDetailCache.touch(cacheKey, marketUpdatedAt);
          }
          return;
        }
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const etag = res.headers.get('etag') || undefined;
        const data: ItemHistoryResponse = await res.json();
        if (cancelled) return;
        historyDetailCache.set(cacheKey, {
          data,
          etag,
          marketUpdatedAt,
          checkedAt: Date.now(),
        });
        setHistoryData(data);
        setLoadingHistory(false);
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        console.error('Failed to fetch poe.ninja item history:', err);
        if (!cancelled) setLoadingHistory(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [item, activeGame, selectedLeague, marketUpdatedAt]);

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
  const cleanDisplayName = isMobileOrLandscape && lang === 'zh' ? simplifyItemName(displayName) : displayName;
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
      className="fixed inset-0 z-50 flex items-center justify-center p-1 sm:p-4 bg-slate-950/85 backdrop-blur-sm animate-fadeIn overflow-y-auto"
    >
      <div className="bg-slate-900 border border-amber-500/30 sm:border-amber-500/40 rounded-xl sm:rounded-2xl w-full max-w-sm sm:max-w-2xl lg:max-w-4xl max-h-[96vh] sm:max-h-[90vh] flex flex-col shadow-2xl shadow-amber-500/10 my-auto">
        {/* Modal Header */}
        <div className="flex items-center justify-between p-2 sm:p-5 border-b border-slate-800 bg-slate-950/70 shrink-0">
          <div className="flex items-center space-x-2 sm:space-x-3 min-w-0">
            <div className="w-8 h-8 sm:w-12 sm:h-12 rounded-lg bg-slate-950 border border-amber-500/40 p-0.5 sm:p-1 flex items-center justify-center shadow-lg shadow-amber-500/10 shrink-0">
              {item.icon && (
                <img
                  src={getPoedbIconUrl(item.icon)}
                  alt={cleanDisplayName}
                  className="max-h-full max-w-full object-contain"
                />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center space-x-1.5 sm:space-x-2">
                <h2 className="text-xs sm:text-xl font-bold text-amber-300 truncate" title={displayName}>
                  {cleanDisplayName}
                </h2>
                <a
                  href={ninjaLink}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[10px] sm:text-xs text-slate-400 hover:text-amber-300 inline-flex items-center border border-slate-700 rounded px-1.5 py-0.5 shrink-0"
                >
                  {lang === 'zh' ? '源' : 'Src'} <ExternalLink className="w-2.5 h-2.5 sm:w-3 sm:h-3 ml-0.5 sm:ml-1" />
                </a>
              </div>
              <p className="text-[10px] sm:text-xs text-slate-400 flex items-center mt-0.5 truncate">
                <ShieldCheck className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-emerald-400 mr-1 shrink-0" />
                <span className="truncate">{item.nameEn} • {lang === 'zh' ? item.categoryZh : item.categoryEn} • {selectedLeague}</span>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 sm:p-2 text-slate-400 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors cursor-pointer shrink-0 ml-1.5 sm:ml-2"
          >
            <X className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-2.5 sm:p-6 space-y-2.5 sm:space-y-5 flex-1 overflow-y-auto min-h-0">
          {/* Quick Metrics Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 sm:gap-4">
            <div className="bg-slate-950/60 p-2 sm:p-3 rounded-lg sm:rounded-xl border border-slate-800">
              <span className="text-[10px] sm:text-xs text-slate-400">
                {activeGame === 'poe2' ? t.exaltedPrice : t.chaosPrice}
              </span>
              <div className="text-sm sm:text-lg font-bold font-mono text-amber-400 mt-0.5 sm:mt-1">
                {activeGame === 'poe2'
                  ? `${(item.details?.exaltedPrice ?? item.displayValue).toLocaleString(undefined, {
                      maximumFractionDigits:
                        (item.details?.exaltedPrice ?? item.displayValue) < 0.1 ? 4 : 2,
                    })} ex`
                  : `${item.chaosPrice.toLocaleString()} c`}
              </div>
            </div>
            <div className="bg-slate-950/60 p-2 sm:p-3 rounded-lg sm:rounded-xl border border-slate-800">
              <span className="text-[10px] sm:text-xs text-slate-400">{t.divineEq}</span>
              <div className="text-sm sm:text-lg font-bold font-mono text-white mt-0.5 sm:mt-1">
                {item.divinePrice.toLocaleString(undefined, {
                  maximumFractionDigits: item.divinePrice < 0.01 ? 6 : 4,
                })}{' '}
                div
              </div>
            </div>
            <div className="bg-slate-950/60 p-2 sm:p-3 rounded-lg sm:rounded-xl border border-slate-800">
              <span className="text-[10px] sm:text-xs text-slate-400">{t.trend7d}</span>
              <div
                className={`text-sm sm:text-lg font-bold font-mono mt-0.5 sm:mt-1 ${
                  item.changePercent >= 0 ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                {item.changePercent >= 0 ? '+' : ''}
                {item.changePercent}%
              </div>
            </div>
            <div className="bg-slate-950/60 p-2 sm:p-3 rounded-lg sm:rounded-xl border border-slate-800">
              <span className="text-[10px] sm:text-xs text-slate-400">
                {item.ninjaSource === 'exchange'
                  ? lang === 'zh'
                    ? '24h 交易量'
                    : '24h Volume'
                  : lang === 'zh'
                  ? '市集挂单数'
                  : 'Active Listings'}
              </span>
              <div className="text-sm sm:text-lg font-bold font-mono text-blue-400 mt-0.5 sm:mt-1">
                {item.ninjaSource === 'exchange'
                  ? `${item.volume.toLocaleString()} ${isExaltedVol ? 'ex' : 'c'}`
                  : `${item.volume.toLocaleString()} ${lang === 'zh' ? '件' : 'listed'}`}
              </div>
              {item.ninjaSource === 'exchange' && unitPriceForVol > 0 && item.volume > 0 && (
                <div className="text-[10px] text-slate-500 font-mono">
                  ≈ {Math.max(1, Math.round(item.volume / unitPriceForVol)).toLocaleString()}{' '}
                  {lang === 'zh' ? '个' : 'units'}
                </div>
              )}
            </div>
          </div>

          {/* Chart Section */}
          <div className="bg-slate-950/80 p-2.5 sm:p-4 rounded-lg sm:rounded-xl border border-slate-800">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-3 mb-2 sm:mb-4">
              <span className="text-xs sm:text-sm font-semibold text-slate-300 flex items-center truncate">
                <BarChart3 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-400 mr-1.5 sm:mr-2 shrink-0" />
                <span className="truncate">{historyData?.title || displayName} — {lang === 'zh' ? '历史价格走势' : 'Historical Price'}</span>
              </span>
              <span className="text-[10px] sm:text-xs font-mono text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded px-2 py-0.5 sm:px-2.5 sm:py-1 self-start sm:self-auto shrink-0">
                {lang === 'zh' ? `计价单位: ${unitLabel}` : `Unit: ${unitLabel}`}
              </span>
            </div>

            <div className="h-40 sm:h-64 lg:h-72 w-full">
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
        <div className="flex items-center justify-end px-3 sm:px-6 py-2 sm:py-3.5 bg-slate-950/70 border-t border-slate-800 space-x-2 sm:space-x-3 shrink-0">
          {tradeUrl && (
            <a
              href={tradeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden lg:flex px-3 sm:px-4 py-1.5 sm:py-2 bg-emerald-500/20 hover:bg-emerald-500 text-emerald-300 hover:text-slate-950 font-semibold rounded-lg text-xs sm:text-sm transition-colors border border-emerald-500/40 items-center space-x-1.5 sm:space-x-2 cursor-pointer"
            >
              <ShoppingCart className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span>{lang === 'zh' ? '前往市集购买' : 'Buy on Trade'}</span>
            </a>
          )}
          <button
            onClick={onClose}
            className="px-3 sm:px-4 py-1.5 sm:py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs sm:text-sm transition-colors cursor-pointer"
          >
            {t.close}
          </button>
        </div>
      </div>
    </div>
  );
};

