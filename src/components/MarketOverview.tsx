import React, { useEffect, useState } from 'react';
import { TrendingUp, TrendingDown, ShieldCheck, RefreshCw, Clock } from 'lucide-react';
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

interface NextLeagueSchedule {
  titleZh: string;
  titleEn: string;
  dateNoteZh: string;
  dateNoteEn: string;
  targetMs: number;
}

const NEXT_LEAGUE_BY_GAME: Record<GameVersion, NextLeagueSchedule> = {
  poe2: {
    titleZh: '1.0 瓦尔克拉斯的征服者',
    titleEn: '1.0 Conquerors of Wraeclast',
    dateNoteZh: '12月11日 (PST) · 预计开服',
    dateNoteEn: 'Dec 11 (PST) · Est. Launch',
    targetMs: Date.parse('2026-12-11T21:00:00Z'),
  },
  poe1: {
    titleZh: '3.31 下赛季',
    titleEn: '3.31 Next League',
    dateNoteZh: '预计 2027年3月下旬',
    dateNoteEn: 'Est. Late Mar 2027',
    targetMs: Date.parse('2027-03-26T20:00:00Z'),
  },
};

function formatCountdownParts(diffMs: number) {
  const totalSec = Math.max(0, Math.floor(diffMs / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  return {
    days,
    hours: String(hours).padStart(2, '0'),
    minutes: String(minutes).padStart(2, '0'),
    seconds: String(seconds).padStart(2, '0'),
  };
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
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const schedule = NEXT_LEAGUE_BY_GAME[game];
  const remainingMs = schedule.targetMs - nowMs;
  const countdown = formatCountdownParts(remainingMs);
  const isLive = remainingMs <= 0;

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
      {/* poe.ninja sync + next league countdown banner */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-slate-900/90 border border-amber-500/30 rounded-xl p-3.5 sm:p-4 shadow-lg">
        <div className="flex items-center space-x-3 min-w-0">
          <div className={`w-3 h-3 rounded-full animate-pulse shrink-0 ${isPoe2 ? 'bg-cyan-400' : 'bg-emerald-500'}`} />
          <div className="min-w-0">
            <span className={`text-sm font-bold ${isPoe2 ? 'text-cyan-300' : 'text-amber-300'}`}>
              {isPoe2 ? 'PoE 2' : 'PoE 1'}
            </span>
            <p className="text-xs text-slate-400 truncate">
              {lang === 'zh'
                ? `当前赛季: ${selectedLeague} • 已同步 ${summary?.totalTrackedItems || 0} 个实时道具`
                : `Active League: ${selectedLeague} • ${summary?.totalTrackedItems || 0} live items synced`}
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3 shrink-0">
          {/* New League Countdown */}
          <div
            title={lang === 'zh' ? schedule.dateNoteZh : schedule.dateNoteEn}
            className={`flex items-center justify-between sm:justify-start gap-2.5 px-3 py-2 rounded-lg border ${
              isPoe2
                ? 'bg-cyan-950/35 border-cyan-500/30'
                : 'bg-amber-950/25 border-amber-500/25'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Clock className={`w-3.5 h-3.5 shrink-0 ${isPoe2 ? 'text-cyan-400' : 'text-amber-400'}`} />
              <div className="min-w-0 leading-tight">
                <div className="text-[11px] font-semibold text-slate-200 truncate">
                  {lang === 'zh'
                    ? `新赛季 · ${schedule.titleZh}`
                    : `Next · ${schedule.titleEn}`}
                </div>
                <div className="text-[10px] text-slate-400 truncate">
                  {lang === 'zh' ? schedule.dateNoteZh : schedule.dateNoteEn}
                </div>
              </div>
            </div>

            {isLive ? (
              <span className="text-xs font-bold text-emerald-400 shrink-0">
                {lang === 'zh' ? '新赛季已开启' : 'League Live'}
              </span>
            ) : (
              <div className="flex items-center gap-1 font-mono tabular-nums text-xs shrink-0">
                <span className={`px-1.5 py-0.5 rounded bg-slate-950/90 border border-slate-800 font-bold ${isPoe2 ? 'text-cyan-300' : 'text-amber-300'}`}>
                  {countdown.days}{lang === 'zh' ? '天' : 'd'}
                </span>
                <span className="px-1.5 py-0.5 rounded bg-slate-950/90 border border-slate-800 text-slate-100 font-semibold">
                  {countdown.hours}{lang === 'zh' ? '时' : 'h'}
                </span>
                <span className="px-1.5 py-0.5 rounded bg-slate-950/90 border border-slate-800 text-slate-100 font-semibold">
                  {countdown.minutes}{lang === 'zh' ? '分' : 'm'}
                </span>
                <span className="px-1.5 py-0.5 rounded bg-slate-950/90 border border-slate-800 text-slate-400 font-semibold">
                  {countdown.seconds}{lang === 'zh' ? '秒' : 's'}
                </span>
              </div>
            )}
          </div>

          <button
            onClick={onSync}
            disabled={syncing}
            className="w-full sm:w-auto px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg text-xs transition-colors shadow-md shadow-amber-500/20 flex items-center justify-center space-x-2 disabled:opacity-50 cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? t.syncing : t.syncBtn}</span>
          </button>
        </div>
      </div>

      {syncMessage && (
        <div className="bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 px-4 py-2 rounded-xl text-xs font-semibold">
          {syncMessage}
        </div>
      )}

      {/* Summary Cards with real official icons */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        {/* Divine Orb Card */}
        <div className="bg-gradient-to-br from-slate-900 to-slate-800/90 border border-amber-500/30 rounded-xl p-3 sm:p-4 shadow-lg shadow-amber-500/5 relative overflow-hidden group hover:border-amber-500/60 transition-all flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-1.5 sm:mb-2">
              <span className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-amber-400/80 truncate">{t.divineOrb}</span>
              {summary?.divineIcon && (
                <div className="w-7 h-7 sm:w-8 sm:h-8 rounded bg-slate-950 border border-amber-500/30 p-0.5 flex items-center justify-center shrink-0">
                  <img src={getPoedbIconUrl(summary.divineIcon)} alt="Divine Orb" className="w-full h-full object-contain" />
                </div>
              )}
            </div>
            <div className="flex items-baseline space-x-1.5 sm:space-x-2 flex-wrap">
              <span className="text-xl sm:text-2xl font-bold text-white">
                {isPoe2 ? summary?.divineExaltedPrice ?? '--' : summary?.divinePrice ?? '--'}
              </span>
              {(isPoe2 ? summary?.exaltedIcon : summary?.chaosIcon) && (
                <img
                  src={getPoedbIconUrl(isPoe2 ? summary?.exaltedIcon : summary?.chaosIcon)}
                  alt={isPoe2 ? 'Exalted' : 'Chaos'}
                  className="w-3.5 h-3.5 sm:w-4 sm:h-4 inline-block self-center shrink-0"
                />
              )}
              <span className="text-[11px] sm:text-xs text-slate-400">
                {isPoe2
                  ? lang === 'zh'
                    ? '崇高石'
                    : 'Exalted'
                  : lang === 'zh'
                  ? '混沌石'
                  : 'Chaos'}
              </span>
              <span
                className={`flex items-center text-[11px] sm:text-xs font-medium ml-auto ${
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
          </div>
          <p className="text-[10px] sm:text-[11px] text-slate-400 mt-1.5 sm:mt-2 flex items-center truncate">
            <ShieldCheck className="w-3 h-3 text-emerald-400 mr-1 shrink-0" />{' '}
            <span className="truncate">
              {isPoe2
                ? `≈ ${summary?.divinePrice ?? '--'} ${lang === 'zh' ? '混沌石' : 'Chaos'}`
                : 'Live Rate • Divine'}
            </span>
          </p>
        </div>

        {/* Mirror of Kalandra Card */}
        <div className="bg-gradient-to-br from-slate-900 to-slate-800/90 border border-purple-500/30 rounded-xl p-3 sm:p-4 shadow-lg shadow-purple-500/5 relative overflow-hidden group hover:border-purple-500/60 transition-all flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-1.5 sm:mb-2">
              <span className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-purple-400/80 truncate">{t.mirrorOfKalandra}</span>
              {summary?.mirrorIcon && (
                <div className="w-7 h-7 sm:w-8 sm:h-8 rounded bg-slate-950 border border-purple-500/30 p-0.5 flex items-center justify-center shrink-0">
                  <img src={getPoedbIconUrl(summary.mirrorIcon)} alt="Mirror of Kalandra" className="w-full h-full object-contain" />
                </div>
              )}
            </div>
            <div className="flex items-baseline space-x-1.5 sm:space-x-2 flex-wrap">
              <span className="text-xl sm:text-2xl font-bold text-white">
                {summary?.mirrorDivinePrice ? Math.round(summary.mirrorDivinePrice).toLocaleString() : '--'}
              </span>
              {summary?.divineIcon && (
                <img src={getPoedbIconUrl(summary.divineIcon)} alt="Divine" className="w-3.5 h-3.5 sm:w-4 sm:h-4 inline-block self-center shrink-0" />
              )}
              <span className="text-[11px] sm:text-xs text-slate-400">{lang === 'zh' ? '神圣' : 'div'}</span>
              <span
                className={`flex items-center text-[11px] sm:text-xs font-medium ml-auto ${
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
          </div>
          <p className="text-[10px] sm:text-[11px] text-slate-400 mt-1.5 sm:mt-2 flex items-center truncate">
            <ShieldCheck className="w-3 h-3 text-emerald-400 mr-1 shrink-0" />{' '}
            <span className="truncate">
              {isPoe2 && summary?.mirrorDivinePrice && summary?.divineExaltedPrice
                ? `≈ ${Math.round(summary.mirrorDivinePrice * summary.divineExaltedPrice).toLocaleString()} ex`
                : `≈ ${summary?.mirrorChaosPrice?.toLocaleString() ?? '--'} c`}
            </span>
          </p>
        </div>

        {/* 7D Top Gainer Card */}
        <div className="bg-gradient-to-br from-slate-900 to-slate-800/90 border border-emerald-500/30 rounded-xl p-3 sm:p-4 shadow-lg shadow-emerald-500/5 relative overflow-hidden group hover:border-emerald-500/60 transition-all flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-1.5 sm:mb-2">
              <span className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-emerald-400/80 truncate">{t.topGainer}</span>
              {summary?.topGainerIcon && (
                <div className="w-7 h-7 sm:w-8 sm:h-8 rounded bg-slate-950 border border-emerald-500/30 p-0.5 flex items-center justify-center shrink-0">
                  <img src={getPoedbIconUrl(summary.topGainerIcon)} alt="Top Gainer" className="w-full h-full object-contain" />
                </div>
              )}
            </div>
            <div className="flex items-baseline space-x-1.5 sm:space-x-2">
              <span className="text-base sm:text-lg font-bold text-white truncate max-w-[120px] sm:max-w-none">
                {lang === 'zh' ? summary?.topGainerNameZh : summary?.topGainerNameEn}
              </span>
              <span className="flex items-center text-[11px] sm:text-xs text-emerald-400 font-bold ml-auto shrink-0">
                +{summary?.topGainerChange ?? 0}%
              </span>
            </div>
          </div>
          <p className="text-[10px] sm:text-[11px] text-slate-400 mt-1.5 sm:mt-2 truncate">
            {lang === 'zh' ? '7 日涨幅榜首' : 'Highest 7D surge'}
          </p>
        </div>

        {/* Tracked Items Card */}
        <div className="bg-gradient-to-br from-slate-900 to-slate-800/90 border border-blue-500/30 rounded-xl p-3 sm:p-4 shadow-lg shadow-blue-500/5 relative overflow-hidden group hover:border-blue-500/60 transition-all flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-1.5 sm:mb-2">
              <span className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-blue-400/80 truncate">{t.trackedAssets}</span>
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded bg-slate-950 border border-blue-500/30 p-0.5 flex items-center justify-center shrink-0">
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
            <div className="flex items-baseline space-x-1 sm:space-x-2">
              <span className="text-xl sm:text-2xl font-bold text-white">{summary?.totalTrackedItems ?? 0}</span>
              <span className="text-[10px] sm:text-xs text-slate-400 truncate">
                {lang === 'zh' ? `个 / ${summary?.totalCategories ?? 0} 类` : `items / ${summary?.totalCategories ?? 0} cats`}
              </span>
            </div>
          </div>
          <p className="text-[10px] sm:text-[11px] text-emerald-400 mt-1.5 sm:mt-2 flex items-center font-medium truncate">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping mr-1.5 shrink-0" />
            <span className="truncate">{lang === 'zh' ? '实时价格已同步' : 'Live rates synced'}</span>
          </p>
        </div>
      </div>
    </div>
  );
};

