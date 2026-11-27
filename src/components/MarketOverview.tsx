import React from 'react';
import { TrendingUp, TrendingDown, ShieldCheck, RefreshCw } from 'lucide-react';
import { GameVersion, MarketSummary } from '../types';
import { translations } from '../i18n';
import { getPoedbIconUrl } from '../utils/icon';

interface MarketOverviewProps {
  lang: 'en' | 'zh';
  game: GameVersion;
  selectedLeague: string;
  summary: MarketSummary | null;
  loading: boolean;
  syncing: boolean;
  syncMessage: string;
  onSync: () => void;
}

export const MarketOverview: React.FC<MarketOverviewProps> = ({
  lang,
  game,
  selectedLeague,
  summary,
  loading,
  syncing,
  syncMessage,
  onSync,
}) => {
  const t = translations[lang];
  const isPoe2 = (summary?.game || game) === 'poe2';

  if (loading && !summary) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="bg-slate-800/50 border border-slate-700/50 rounded-xl p-4 h-28 animate-pulse" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4 mb-6">
      {/* poe.ninja sync banner */}
      <div className="flex flex-col sm:flex-row items-center justify-between bg-slate-900/90 border border-amber-500/30 rounded-xl p-4 shadow-lg">
        <div className="flex items-center space-x-3 mb-2 sm:mb-0">
          <div className="w-3 h-3 rounded-full bg-emerald-500 animate-pulse" />
          <div>
            <span className="text-sm font-bold text-amber-300">
              {isPoe2 ? 'PoE 2' : 'PoE 1'}
            </span>
            <p className="text-xs text-slate-400">
              {lang === 'zh'
                ? `当前赛季: ${selectedLeague} • 已同步 ${summary?.totalTrackedItems || 0} 个实时道具`
                : `Active League: ${selectedLeague} • ${summary?.totalTrackedItems || 0} live items synced`}
            </p>
          </div>
        </div>
        <button
          onClick={onSync}
          disabled={syncing}
          className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg text-xs transition-colors shadow-md shadow-amber-500/20 flex items-center space-x-2 disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
          <span>{syncing ? t.syncing : t.syncBtn}</span>
        </button>
      </div>

      {syncMessage && (
        <div className="bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 px-4 py-2.5 rounded-xl text-xs font-semibold">
          {syncMessage}
        </div>
      )}

      {/* Summary Cards with real official icons */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Divine Orb Card */}
        <div className="bg-gradient-to-br from-slate-900 to-slate-800/90 border border-amber-500/30 rounded-xl p-4 shadow-lg shadow-amber-500/5 relative overflow-hidden group hover:border-amber-500/60 transition-all">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-amber-400/80">{t.divineOrb}</span>
            {summary?.divineIcon && (
              <div className="w-8 h-8 rounded bg-slate-950 border border-amber-500/30 p-0.5 flex items-center justify-center">
                <img src={getPoedbIconUrl(summary.divineIcon)} alt="Divine Orb" className="w-full h-full object-contain" />
              </div>
            )}
          </div>
          <div className="flex items-baseline space-x-2">
            <span className="text-2xl font-bold text-white">
              {isPoe2 ? summary?.divineExaltedPrice ?? '--' : summary?.divinePrice ?? '--'}
            </span>
            {(isPoe2 ? summary?.exaltedIcon : summary?.chaosIcon) && (
              <img
                src={getPoedbIconUrl(isPoe2 ? summary?.exaltedIcon : summary?.chaosIcon)}
                alt={isPoe2 ? 'Exalted' : 'Chaos'}
                className="w-4 h-4 inline-block self-center"
              />
            )}
            <span className="text-xs text-slate-400">
              {isPoe2
                ? lang === 'zh'
                  ? '崇高石'
                  : 'Exalted'
                : lang === 'zh'
                ? '混沌石'
                : 'Chaos'}
            </span>
            <span
              className={`flex items-center text-xs font-medium ml-auto ${
                (summary?.divineChange || 0) >= 0 ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {(summary?.divineChange || 0) >= 0 ? (
                <TrendingUp className="w-3 h-3 mr-0.5" />
              ) : (
                <TrendingDown className="w-3 h-3 mr-0.5" />
              )}
              {(summary?.divineChange || 0) >= 0 ? '+' : ''}
              {summary?.divineChange ?? 0}%
            </span>
          </div>
          <p className="text-[11px] text-slate-400 mt-2 flex items-center">
            <ShieldCheck className="w-3 h-3 text-emerald-400 mr-1" />{' '}
            {isPoe2
              ? `≈ ${summary?.divinePrice ?? '--'} ${lang === 'zh' ? '混沌石' : 'Chaos'}`
              : 'Live Rate • Divine Orb'}
          </p>
        </div>

        {/* Mirror of Kalandra Card */}
        <div className="bg-gradient-to-br from-slate-900 to-slate-800/90 border border-purple-500/30 rounded-xl p-4 shadow-lg shadow-purple-500/5 relative overflow-hidden group hover:border-purple-500/60 transition-all">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-purple-400/80">{t.mirrorOfKalandra}</span>
            {summary?.mirrorIcon && (
              <div className="w-8 h-8 rounded bg-slate-950 border border-purple-500/30 p-0.5 flex items-center justify-center">
                <img src={getPoedbIconUrl(summary.mirrorIcon)} alt="Mirror of Kalandra" className="w-full h-full object-contain" />
              </div>
            )}
          </div>
          <div className="flex items-baseline space-x-2">
            <span className="text-2xl font-bold text-white">
              {summary?.mirrorDivinePrice ? Math.round(summary.mirrorDivinePrice).toLocaleString() : '--'}
            </span>
            {summary?.divineIcon && (
              <img src={getPoedbIconUrl(summary.divineIcon)} alt="Divine" className="w-4 h-4 inline-block self-center" />
            )}
            <span className="text-xs text-slate-400">{lang === 'zh' ? '神圣石' : 'Divine'}</span>
            <span
              className={`flex items-center text-xs font-medium ml-auto ${
                (summary?.mirrorChange || 0) >= 0 ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {(summary?.mirrorChange || 0) >= 0 ? (
                <TrendingUp className="w-3 h-3 mr-0.5" />
              ) : (
                <TrendingDown className="w-3 h-3 mr-0.5" />
              )}
              {(summary?.mirrorChange || 0) >= 0 ? '+' : ''}
              {summary?.mirrorChange ?? 0}%
            </span>
          </div>
          <p className="text-[11px] text-slate-400 mt-2 flex items-center">
            <ShieldCheck className="w-3 h-3 text-emerald-400 mr-1" />{' '}
            {isPoe2 && summary?.mirrorDivinePrice && summary?.divineExaltedPrice
              ? `≈ ${Math.round(summary.mirrorDivinePrice * summary.divineExaltedPrice).toLocaleString()} ex`
              : `≈ ${summary?.mirrorChaosPrice?.toLocaleString() ?? '--'} c`}
          </p>
        </div>

        {/* 7D Top Gainer Card */}
        <div className="bg-gradient-to-br from-slate-900 to-slate-800/90 border border-emerald-500/30 rounded-xl p-4 shadow-lg shadow-emerald-500/5 relative overflow-hidden group hover:border-emerald-500/60 transition-all">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-emerald-400/80">{t.topGainer}</span>
            {summary?.topGainerIcon && (
              <div className="w-8 h-8 rounded bg-slate-950 border border-emerald-500/30 p-0.5 flex items-center justify-center">
                <img src={getPoedbIconUrl(summary.topGainerIcon)} alt="Top Gainer" className="w-full h-full object-contain" />
              </div>
            )}
          </div>
          <div className="flex items-baseline space-x-2">
            <span className="text-lg font-bold text-white truncate">
              {lang === 'zh' ? summary?.topGainerNameZh : summary?.topGainerNameEn}
            </span>
            <span className="flex items-center text-xs text-emerald-400 font-bold ml-auto shrink-0">
              +{summary?.topGainerChange ?? 0}%
            </span>
          </div>
          <p className="text-[11px] text-slate-400 mt-2">
            {lang === 'zh' ? '高流动性道具中 7 日涨幅最高' : 'Highest 7D surge (vol ≥ 500)'}
          </p>
        </div>

        {/* Tracked Items Card */}
        <div className="bg-gradient-to-br from-slate-900 to-slate-800/90 border border-blue-500/30 rounded-xl p-4 shadow-lg shadow-blue-500/5 relative overflow-hidden group hover:border-blue-500/60 transition-all">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-blue-400/80">{t.trackedAssets}</span>
            <div className="w-8 h-8 rounded bg-slate-950 border border-blue-500/30 p-0.5 flex items-center justify-center">
              <img
                src={getPoedbIconUrl(
                  (isPoe2 ? summary?.exaltedIcon : summary?.chaosIcon) ||
                    'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQ3VycmVuY3lSZXJvbGxSYXJlIiwidyI6MSwiaCI6MSwic2NhbGUiOjF9XQ/d119a0d734/CurrencyRerollRare.png'
                )}
                alt="Economy"
                className="w-full h-full object-contain"
              />
            </div>
          </div>
          <div className="flex items-baseline space-x-2">
            <span className="text-2xl font-bold text-white">{summary?.totalTrackedItems ?? 0}</span>
            <span className="text-xs text-slate-400">
              {lang === 'zh' ? `个道具 / ${summary?.totalCategories ?? 0} 个分类` : `items / ${summary?.totalCategories ?? 0} categories`}
            </span>
          </div>
          <p className="text-[11px] text-emerald-400 mt-2 flex items-center font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping mr-1.5" />
            {lang === 'zh' ? '实时市场价格已同步' : 'Live market pricing synced'}
          </p>
        </div>
      </div>
    </div>
  );
};

