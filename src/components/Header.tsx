import React, { useState, useEffect } from 'react';
import { Globe, Languages } from 'lucide-react';
import { translations } from '../i18n';
import { GameVersion, LeagueInfo } from '../types';
import { getPoedbIconUrl } from '../utils/icon';

interface HeaderProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  game: GameVersion;
  setGame: (game: GameVersion) => void;
  selectedLeague: string;
  setSelectedLeague: (league: string) => void;
  lang: 'en' | 'zh';
  setLang: (lang: 'en' | 'zh') => void;
  logoIcon?: string;
}

const FALLBACK_LEAGUES: Record<GameVersion, LeagueInfo[]> = {
  poe1: [
    { id: 'Covens', nameEn: 'Covens', nameZh: '女巫团赛季 (Covens)' },
    { id: 'Hardcore Covens', nameEn: 'Hardcore Covens', nameZh: '专家女巫团 (Hardcore Covens)' },
    { id: 'Standard', nameEn: 'Standard', nameZh: '标准模式 (Standard)' },
    { id: 'Hardcore', nameEn: 'Hardcore', nameZh: '专家模式 (Hardcore)' },
  ],
  poe2: [
    { id: 'Runes of Aldur', nameEn: 'Runes of Aldur', nameZh: '奥尔杜尔符文 (Runes of Aldur)' },
    { id: 'HC Runes of Aldur', nameEn: 'HC Runes of Aldur', nameZh: '专家奥尔杜尔符文 (HC Runes of Aldur)' },
    { id: 'Forbidden Rites', nameEn: 'Forbidden Rites', nameZh: '禁忌仪式 (Forbidden Rites)' },
    { id: 'Standard', nameEn: 'Standard', nameZh: '标准模式 (Standard)' },
    { id: 'Hardcore', nameEn: 'Hardcore', nameZh: '专家模式 (Hardcore)' },
  ],
};

const FALLBACK_LOGO_ICON =
  'https://cdn.poedb.tw/image/Art/2DItems/Currency/CurrencyModValues.webp';

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  setActiveTab,
  game,
  setGame,
  selectedLeague,
  setSelectedLeague,
  lang,
  setLang,
  logoIcon,
}) => {
  const t = translations[lang];
  const [leagues, setLeagues] = useState<LeagueInfo[]>(FALLBACK_LEAGUES[game]);

  useEffect(() => {
    let cancelled = false;
    setLeagues(FALLBACK_LEAGUES[game]);

    fetch(`/api/leagues?game=${game}`)
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        if (data.leagues && Array.isArray(data.leagues) && data.leagues.length > 0) {
          setLeagues(data.leagues);
          if (!data.leagues.some((l: LeagueInfo) => l.id === selectedLeague)) {
            setSelectedLeague(data.leagues[0].id);
          }
        }
      })
      .catch((err) => console.error('Failed to fetch live leagues from official API', err));

    return () => {
      cancelled = true;
    };
  }, [game]);

  const brandTitle = lang === 'zh' ? '流放罗盘' : 'Exile Compass';

  const logoSrc = getPoedbIconUrl(logoIcon || FALLBACK_LOGO_ICON);

  const renderGameSwitch = () => (
    <div
      role="group"
      aria-label={t.gameVersion}
      className="inline-flex items-center bg-slate-950 p-0.5 rounded-lg border border-slate-800 shrink-0"
    >
      <button
        type="button"
        onClick={() => setGame('poe1')}
        className={`px-2.5 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/60 ${
          game === 'poe1'
            ? 'bg-amber-500 text-slate-950 shadow-sm'
            : 'text-slate-400 hover:text-slate-100'
        }`}
      >
        {t.poe1}
      </button>
      <button
        type="button"
        onClick={() => setGame('poe2')}
        className={`px-2.5 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/60 ${
          game === 'poe2'
            ? 'bg-cyan-400 text-slate-950 shadow-sm'
            : 'text-slate-400 hover:text-slate-100'
        }`}
      >
        {t.poe2}
      </button>
    </div>
  );

  const renderLeagueSelect = (fullWidth = false) => (
    <label
      className={`flex items-center gap-1.5 bg-slate-950/90 px-2.5 py-1.5 rounded-lg border border-slate-800 hover:border-slate-700 transition-colors ${
        fullWidth ? 'flex-1 min-w-0' : 'shrink-0'
      }`}
    >
      <Globe className="w-3.5 h-3.5 text-amber-400/90 shrink-0" aria-hidden="true" />
      <select
        aria-label={t.league}
        value={selectedLeague}
        onChange={(e) => setSelectedLeague(e.target.value)}
        className={`bg-transparent text-amber-200 font-medium text-xs focus:outline-none cursor-pointer truncate ${
          fullWidth ? 'w-full' : 'max-w-[148px] 2xl:max-w-[184px]'
        }`}
      >
        {leagues.map((l) => (
          <option key={l.id} value={l.id} className="bg-slate-900 text-slate-200">
            {lang === 'zh' ? l.nameZh : l.nameEn}
          </option>
        ))}
      </select>
    </label>
  );

  const renderLangButton = () => (
    <button
      type="button"
      onClick={() => setLang(lang === 'en' ? 'zh' : 'en')}
      className="inline-flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-slate-200 hover:text-amber-300 px-3 py-1.5 rounded-lg border border-slate-800 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/60"
    >
      <Languages className="w-3.5 h-3.5 text-amber-400/90 shrink-0" aria-hidden="true" />
      <span>{lang === 'en' ? '中文' : 'EN'}</span>
    </button>
  );

  return (
    <>
      {/* Sticky single-row top bar */}
      <header className="bg-slate-950/90 border-b border-slate-800/90 sticky top-0 z-50 backdrop-blur-md">
        <div className="w-full max-w-[1920px] mx-auto px-3 sm:px-6 lg:px-8 xl:px-10">
          <div className="flex items-center justify-between gap-3 sm:gap-4 xl:gap-6 h-13 sm:h-16">
            {/* Zone 1: Brand lockup (single-line) */}
            <button
              type="button"
              onClick={() => setActiveTab('market')}
              className="flex items-center gap-2 sm:gap-2.5 min-w-0 shrink-0 text-left group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/60 rounded-lg"
            >
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-slate-900 flex items-center justify-center border border-amber-500/35 p-1 shrink-0 overflow-hidden group-hover:border-amber-400/60 transition-colors">
                {logoSrc && (
                  <img
                    src={logoSrc}
                    alt={brandTitle}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                )}
              </div>
              <span className="text-sm sm:text-base font-bold tracking-tight bg-gradient-to-r from-amber-100 via-amber-300 to-amber-500 bg-clip-text text-transparent whitespace-nowrap truncate">
                {brandTitle}
              </span>
            </button>

            {/* Zone 2: Controls (PoE 1/2 + League on md+, Language on all sizes) */}
            <div className="flex items-center gap-2 shrink-0">
              <div className="hidden md:flex items-center gap-2 shrink-0">
                {renderGameSwitch()}
                {renderLeagueSelect(false)}
              </div>
              {renderLangButton()}
            </div>
          </div>
        </div>
      </header>

      {/* Non-sticky responsive utility strip for mobile (< md) */}
      <div className="md:hidden bg-slate-900/75 border-b border-slate-800/80">
        <div className="w-full max-w-[1920px] mx-auto px-3 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2 py-2">
            {renderGameSwitch()}
            {renderLeagueSelect(true)}
          </div>
        </div>
      </div>
    </>
  );
};
