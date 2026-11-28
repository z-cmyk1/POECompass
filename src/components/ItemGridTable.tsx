import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Search,
  TrendingUp,
  TrendingDown,
  BarChart2,
  ExternalLink,
  ArrowDown,
  ArrowUpDown,
  ShoppingCart,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { PoEItem, PoECategory, GameVersion } from '../types';
import { translations } from '../i18n';
import { getPoedbIconUrl } from '../utils/icon';
import { buildPoENinjaTradeUrl } from '../utils/trade';
import { getNinjaExternalUrl } from '../utils/ninja';
import { ItemHoverTooltip } from './ItemHoverTooltip';

interface ItemGridTableProps {
  items: PoEItem[];
  categories: PoECategory[];
  loading: boolean;
  onSelectItemForChart: (item: PoEItem) => void;
  lang: 'en' | 'zh';
  game: GameVersion;
  selectedLeague: string;
  divineIcon?: string;
  chaosIcon?: string;
  exaltedIcon?: string;
  marketUpdatedAt?: string;
}

const DEFAULT_DIVINE_ICON =
  'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQ3VycmVuY3lNb2RWYWx1ZXMiLCJ3IjoxLCJoIjoxLCJzY2FsZSI6MX1d/e1a54ff97d/CurrencyModValues.png';
const DEFAULT_CHAOS_ICON =
  'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQ3VycmVuY3lSZXJvbGxSYXJlIiwidyI6MSwiaCI6MSwic2NhbGUiOjF9XQ/d119a0d734/CurrencyRerollRare.png';
const DEFAULT_EXALTED_ICON =
  'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQ3VycmVuY3lBZGRNb2RUb1JhcmUiLCJzY2FsZSI6MX1d/b102771c23/CurrencyAddModToRare.png';

function buildSparklinePath(data: number[], width = 60, height = 22): string {
  if (!data || data.length < 2) return '';
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min;
  const padY = 2;
  const innerH = height - padY * 2;

  return data
    .map((val, idx) => {
      const x = (idx / (data.length - 1)) * width;
      const y =
        range === 0 ? height / 2 : padY + innerH - ((val - min) / range) * innerH;
      return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

function simplifyItemName(name: string): string {
  if (!name) return '';
  return name.replace(/\s*[\(（][A-Za-z0-9\s·_'/+&-]+[\)）]/g, '').trim() || name;
}

export const ItemGridTable: React.FC<ItemGridTableProps> = ({
  items,
  categories,
  loading,
  onSelectItemForChart,
  lang,
  game,
  selectedLeague,
  divineIcon,
  chaosIcon,
  exaltedIcon,
  marketUpdatedAt,
}) => {
  const t = translations[lang];
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [visibleCount, setVisibleCount] = useState(60);
  const [sortMode, setSortMode] = useState<'rate-desc' | 'trend-desc'>('rate-desc');
  const [hoveredTooltip, setHoveredTooltip] = useState<{
    item: PoEItem;
    rect: DOMRect;
    trigger: 'hover' | 'click';
  } | null>(null);
  const lastTouchAtRef = useRef<number>(0);
  const [isMobileOrLandscape, setIsMobileOrLandscape] = useState(false);
  const [categoriesExpanded, setCategoriesExpanded] = useState(false);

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

  useEffect(() => {
    setSelectedCategory('All');
    setVisibleCount(60);
    setHoveredTooltip(null);
    setCategoriesExpanded(false);
  }, [game]);

  useEffect(() => {
    setVisibleCount(60);
    setHoveredTooltip(null);
  }, [selectedLeague]);

  useEffect(() => {
    const clearHover = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (target && typeof target.closest === 'function' && target.closest('[data-item-tooltip-card="true"]')) {
        return;
      }
      setHoveredTooltip(null);
    };
    window.addEventListener('scroll', clearHover, true);
    return () => window.removeEventListener('scroll', clearHover, true);
  }, []);

  useEffect(() => {
    if (!hoveredTooltip) return;
    const handleOutsidePointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || typeof target.closest !== 'function') {
        setHoveredTooltip(null);
        return;
      }
      if (
        target.closest('[data-item-tooltip-card="true"]') ||
        target.closest('[data-tooltip-trigger="true"]')
      ) {
        return;
      }
      setHoveredTooltip(null);
    };
    document.addEventListener('pointerdown', handleOutsidePointerDown, true);
    return () => document.removeEventListener('pointerdown', handleOutsidePointerDown, true);
  }, [hoveredTooltip]);

  const divIconSrc = getPoedbIconUrl(divineIcon || DEFAULT_DIVINE_ICON);
  const chaosIconSrc = getPoedbIconUrl(chaosIcon || DEFAULT_CHAOS_ICON);
  const exaltedIconSrc = getPoedbIconUrl(exaltedIcon || DEFAULT_EXALTED_ICON);

  const handleToggleTrendSort = () => {
    setSortMode((prev) => (prev === 'trend-desc' ? 'rate-desc' : 'trend-desc'));
    setVisibleCount(60);
  };

  const filteredItems = useMemo(() => {
    let result = [...items];
    if (selectedCategory !== 'All') {
      result = result.filter((i) => i.category.toLowerCase() === selectedCategory.toLowerCase());
    }
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      result = result.filter(
        (i) =>
          i.nameZh.toLowerCase().includes(q) ||
          i.nameEn.toLowerCase().includes(q) ||
          i.id.toLowerCase().includes(q) ||
          (i.variant && i.variant.toLowerCase().includes(q))
      );
    }

    if (sortMode === 'trend-desc') {
      result.sort((a, b) => b.changePercent - a.changePercent);
    } else if (game === 'poe2') {
      result.sort((a, b) => b.divinePrice - a.divinePrice);
    } else {
      result.sort((a, b) => b.chaosPrice - a.chaosPrice);
    }

    return result;
  }, [items, selectedCategory, searchQuery, sortMode, game]);

  const displayedItems = filteredItems.slice(0, visibleCount);

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-xl shadow-xl overflow-hidden">
      {/* Table Header & Search */}
      <div className="p-3.5 sm:p-5 border-b border-slate-800 space-y-3 sm:space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
          <div className="relative w-full sm:w-80 md:w-96">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              inputMode="search"
              enterKeyHint="search"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder={t.searchPlaceholder}
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setVisibleCount(60);
              }}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg pl-9 pr-4 py-2 text-base sm:text-sm placeholder:text-xs sm:placeholder:text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:border-amber-500 transition-colors"
            />
          </div>
          <div className="text-xs text-slate-400 shrink-0">
            {lang === 'zh'
              ? `共匹配 ${filteredItems.length} 个实时道具`
              : `Showing ${displayedItems.length} of ${filteredItems.length} items`}
          </div>
        </div>

        {/* Category Filter Grid with real icons */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <button
            onClick={() => {
              setSelectedCategory('All');
              setVisibleCount(60);
            }}
            className={`px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-medium transition-colors cursor-pointer shrink-0 ${
              selectedCategory === 'All'
                ? 'bg-amber-500 text-slate-950 font-semibold shadow-md shadow-amber-500/20'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white'
            }`}
          >
            {t.all} ({items.length})
          </button>

          {categories.map((cat, idx) => {
            const isVisibleOnCollapsedMobile = idx < 5 || selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                onClick={() => {
                  setSelectedCategory(cat.id);
                  setVisibleCount(60);
                }}
                className={`${
                  categoriesExpanded || isVisibleOnCollapsedMobile ? 'flex' : 'hidden sm:flex'
                } items-center space-x-1 sm:space-x-1.5 px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-medium transition-colors cursor-pointer shrink-0 ${
                  selectedCategory === cat.id
                    ? 'bg-amber-500 text-slate-950 font-semibold shadow-md shadow-amber-500/20'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white'
                }`}
              >
                {cat.icon && (
                  <img
                    src={getPoedbIconUrl(cat.icon)}
                    alt={cat.nameZh}
                    className="w-3.5 h-3.5 sm:w-4 sm:h-4 object-contain shrink-0"
                  />
                )}
                <span>{lang === 'zh' ? cat.nameZh : cat.nameEn}</span>
                <span className="opacity-70 text-[10px]">({cat.count})</span>
              </button>
            );
          })}

          {(categoriesExpanded ||
            categories.some((c, i) => i >= 5 && c.id !== selectedCategory)) && (
            <button
              type="button"
              onClick={() => setCategoriesExpanded((prev) => !prev)}
              className="sm:hidden flex items-center space-x-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-slate-800/80 border border-slate-700 text-amber-300 hover:bg-slate-700 transition-colors cursor-pointer shrink-0"
            >
              {categoriesExpanded ? (
                <>
                  <span>{lang === 'zh' ? '收起' : 'Less'}</span>
                  <ChevronUp className="w-3.5 h-3.5" />
                </>
              ) : (
                <>
                  <span>
                    {lang === 'zh'
                      ? `更多 (+${categories.filter((c, i) => i >= 5 && c.id !== selectedCategory).length})`
                      : `More (+${categories.filter((c, i) => i >= 5 && c.id !== selectedCategory).length})`}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Items Table */}
      <div className="overflow-x-auto min-w-0">
        <table className="w-full text-left border-collapse table-fixed">
          <thead>
            <tr className="bg-slate-950/60 border-b border-slate-800 text-xs font-semibold text-slate-400 uppercase tracking-wider">
              <th className="py-2.5 sm:py-3 px-2.5 sm:px-4 text-left w-[44%] md:w-[32%] lg:w-[28%]">{t.itemName}</th>
              <th className="hidden md:table-cell py-2.5 sm:py-3 px-2 sm:px-4 text-center md:w-[17%] lg:w-[14%]">{t.category}</th>
              <th className="py-2.5 sm:py-3 px-1.5 sm:px-4 text-center w-[22%] md:w-[18%] lg:w-[15%]">
                <button
                  type="button"
                  onClick={() => {
                    setSortMode('rate-desc');
                    setVisibleCount(60);
                  }}
                  className={`inline-flex items-center justify-center space-x-1 w-full transition-colors cursor-pointer ${
                    sortMode === 'rate-desc' ? 'text-amber-400' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span>{t.exchangeRate}</span>
                  <ArrowDown
                    className={`w-3.5 h-3.5 ${sortMode === 'rate-desc' ? 'text-amber-400' : 'opacity-40'}`}
                  />
                </button>
              </th>
              <th className="py-2.5 sm:py-3 px-1.5 sm:px-4 text-center w-[20%] md:w-[17%] lg:w-[14%]">
                <button
                  type="button"
                  onClick={handleToggleTrendSort}
                  title={
                    lang === 'zh'
                      ? '点击按7日涨幅从高到低排序，再次点击复原'
                      : 'Click to sort by 7D trend high-to-low, click again to reset'
                  }
                  className={`inline-flex items-center justify-center space-x-1 w-full transition-colors cursor-pointer ${
                    sortMode === 'trend-desc' ? 'text-amber-400' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span>{t.trend7d}</span>
                  {sortMode === 'trend-desc' ? (
                    <ArrowDown className="w-3.5 h-3.5 text-amber-400" />
                  ) : (
                    <ArrowUpDown className="w-3.5 h-3.5 opacity-60" />
                  )}
                </button>
              </th>
              <th className="hidden lg:table-cell py-2.5 sm:py-3 px-2 sm:px-4 text-center lg:w-[15%]">{t.volume}</th>
              <th className="py-2.5 sm:py-3 px-2 sm:px-4 text-right w-[14%] md:w-[16%] lg:w-[14%]">{t.actions}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60 text-sm">
            {loading && items.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-slate-400">
                  <div className="flex items-center justify-center space-x-2">
                    <div className="w-5 h-5 rounded-full border-2 border-amber-500 border-t-transparent animate-spin" />
                    <span>
                      {lang === 'zh'
                        ? '正在同步全部实时价格与图标...'
                        : 'Fetching live prices & official icons...'}
                    </span>
                  </div>
                </td>
              </tr>
            ) : displayedItems.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-slate-400">
                  {lang === 'zh' ? '未找到符合条件的道具。' : 'No items found matching your search criteria.'}
                </td>
              </tr>
            ) : (
              displayedItems.map((item) => {
                const isPositive = item.changePercent >= 0;
                const displayName = lang === 'zh' ? item.nameZh : item.nameEn;
                const secondaryName = lang === 'zh' ? item.nameEn : item.nameZh;
                const cleanDisplayName =
                  isMobileOrLandscape && lang === 'zh' ? simplifyItemName(displayName) : displayName;
                const cleanSecondaryName =
                  isMobileOrLandscape && lang === 'zh' ? simplifyItemName(secondaryName) : secondaryName;
                const sparkPath = buildSparklinePath(item.sparklineData);
                const ninjaUrl = getNinjaExternalUrl(item, selectedLeague, game);
                const tradeUrl = buildPoENinjaTradeUrl(item, selectedLeague);
                const unitPriceForVol =
                  item.volumeUnit === 'exalted' ? item.details?.exaltedPrice || 0 : item.chaosPrice;

                return (
                  <tr key={item.id} className="hover:bg-slate-800/40 transition-colors group">
                    <td className="py-2.5 px-2.5 sm:px-4">
                      <div className="flex items-center space-x-2 sm:space-x-3 min-w-0">
                        <div
                          data-tooltip-trigger="true"
                          onTouchStart={() => {
                            lastTouchAtRef.current = Date.now();
                          }}
                          onPointerEnter={(e) => {
                            if (e.pointerType !== 'mouse') return;
                            if (Date.now() - lastTouchAtRef.current < 800) return;
                            const rect = e.currentTarget.getBoundingClientRect();
                            setHoveredTooltip({ item, rect, trigger: 'hover' });
                          }}
                          onPointerLeave={(e) => {
                            if (e.pointerType !== 'mouse') return;
                            setHoveredTooltip((prev) => (prev?.trigger === 'hover' ? null : prev));
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            const rect = e.currentTarget.getBoundingClientRect();
                            setHoveredTooltip((prev) =>
                              prev?.item.id === item.id && prev.trigger === 'click'
                                ? null
                                : { item, rect, trigger: 'click' }
                            );
                          }}
                          className="w-8 h-8 sm:w-10 sm:h-10 rounded-md bg-slate-950 border border-amber-500/30 flex items-center justify-center p-1 shrink-0 overflow-hidden shadow-md shadow-amber-500/5 hover:border-amber-400 hover:scale-105 hover:shadow-amber-500/20 transition-all cursor-help"
                        >
                          {item.icon && (
                            <img
                              src={getPoedbIconUrl(item.icon)}
                              alt={displayName}
                              loading="lazy"
                              className="max-h-full max-w-full object-contain drop-shadow"
                            />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center space-x-1.5 flex-wrap">
                            <button
                              onClick={() => {
                                setHoveredTooltip(null);
                                onSelectItemForChart(item);
                              }}
                              className="font-semibold text-amber-200 group-hover:text-amber-300 transition-colors text-left truncate block cursor-pointer text-xs sm:text-sm max-w-full"
                              title={displayName}
                            >
                              {cleanDisplayName}
                            </button>
                            {item.links && item.links >= 5 && (
                              <span className="hidden sm:inline-block px-1.5 py-0.2 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-mono shrink-0">
                                {item.links}L
                              </span>
                            )}
                            {item.variant && (
                              <span className="hidden sm:inline-block px-1.5 py-0.2 rounded bg-slate-800 border border-slate-700 text-slate-300 text-[10px] font-mono shrink-0">
                                {item.variant}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate flex items-center space-x-1.5 flex-wrap gap-y-0.5">
                            <span className="md:hidden inline-block px-1.5 py-0.2 rounded text-[10px] bg-slate-800 text-slate-300 border border-slate-700 shrink-0">
                              {lang === 'zh' ? item.categoryZh : item.categoryEn}
                            </span>
                            <span className="truncate">{cleanSecondaryName !== cleanDisplayName ? cleanSecondaryName : item.baseType || item.ninjaType}</span>
                            <a
                              href={ninjaUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center text-slate-400 hover:text-amber-400 transition-colors shrink-0"
                              title="poe.ninja"
                            >
                              <span className="border border-slate-700 rounded px-1 text-[10px] inline-flex items-center">
                                ninja <ExternalLink className="w-2.5 h-2.5 ml-0.5" />
                              </span>
                            </a>
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="hidden md:table-cell py-2.5 px-3 sm:px-4 text-center">
                      <span className="inline-block px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-800 text-slate-300 border border-slate-700 whitespace-nowrap">
                        {lang === 'zh' ? item.categoryZh : item.categoryEn}
                      </span>
                    </td>

                    <td className="py-2.5 px-2 sm:px-4 text-center">
                      <div className="inline-flex items-center space-x-1 sm:space-x-1.5 font-mono text-xs whitespace-nowrap">
                        <span
                          className={`font-bold text-xs sm:text-sm ${
                            item.displayUnit === 'divine'
                              ? 'text-amber-300'
                              : item.displayUnit === 'exalted'
                              ? 'text-cyan-200'
                              : 'text-slate-100'
                          }`}
                        >
                          {item.displayValue.toLocaleString(undefined, {
                            maximumFractionDigits: item.displayValue < 0.1 ? 4 : 3,
                          })}
                        </span>
                        <img
                          src={
                            item.displayUnit === 'divine'
                              ? divIconSrc
                              : item.displayUnit === 'exalted'
                              ? exaltedIconSrc
                              : chaosIconSrc
                          }
                          alt={item.displayUnit}
                          loading="lazy"
                          className="w-4 h-4 sm:w-5 sm:h-5 object-contain shrink-0"
                        />
                        <span className="text-slate-400 text-[11px] sm:text-xs">
                          {item.displayUnit === 'divine'
                            ? lang === 'zh'
                              ? '神圣'
                              : 'div'
                            : item.displayUnit === 'exalted'
                            ? lang === 'zh'
                              ? '崇高'
                              : 'ex'
                            : lang === 'zh'
                              ? '混沌'
                              : 'c'}
                        </span>
                      </div>
                      <div className="lg:hidden text-[10px] text-slate-500 font-mono mt-0.5 text-center">
                        {item.ninjaSource === 'exchange'
                          ? `${lang === 'zh' ? '量' : 'Vol'}: ${item.volume >= 1000 ? `${(item.volume / 1000).toFixed(1)}k` : item.volume}`
                          : `${lang === 'zh' ? '挂单' : 'Listed'}: ${item.volume}`}
                      </div>
                    </td>

                    <td className="py-2.5 px-2 sm:px-4 text-center">
                      <div className="inline-flex items-center justify-center space-x-1.5">
                        {sparkPath && (
                          <svg width="48" height="20" className="hidden sm:inline-block shrink-0 overflow-visible">
                            <path
                              d={sparkPath}
                              fill="none"
                              stroke={isPositive ? '#34d399' : '#f87171'}
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        )}
                        <span
                          className={`inline-flex items-center px-1.5 py-0.5 rounded text-[11px] sm:text-xs font-semibold whitespace-nowrap ${
                            isPositive ? 'text-emerald-400 bg-emerald-500/10' : 'text-red-400 bg-red-500/10'
                          }`}
                        >
                          {isPositive ? (
                            <TrendingUp className="w-3 h-3 mr-0.5" />
                          ) : (
                            <TrendingDown className="w-3 h-3 mr-0.5" />
                          )}
                          {isPositive ? '+' : ''}
                          {item.changePercent}%
                        </span>
                      </div>
                    </td>

                    <td className="hidden lg:table-cell py-2.5 px-3 sm:px-4 text-center font-mono text-xs text-slate-300 whitespace-nowrap">
                      {item.ninjaSource === 'exchange' ? (
                        <div className="flex flex-col items-center">
                          <div className="inline-flex items-center space-x-1.5">
                            <span className="text-[10px] font-sans px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-300 border border-sky-500/30">
                              {lang === 'zh' ? '交易量' : 'Vol'}
                            </span>
                            <span className="font-semibold text-slate-200">
                              {item.volume.toLocaleString()}
                            </span>
                            <img
                              src={item.volumeUnit === 'exalted' ? exaltedIconSrc : chaosIconSrc}
                              alt={item.volumeUnit === 'exalted' ? 'ex' : 'c'}
                              loading="lazy"
                              className="w-4 h-4 object-contain"
                            />
                          </div>
                          {unitPriceForVol > 0 && item.volume > 0 && (
                            <span className="text-[10px] text-slate-500 mt-0.5 text-center">
                              ≈ {Math.max(1, Math.round(item.volume / unitPriceForVol)).toLocaleString()}{' '}
                              {lang === 'zh' ? '个' : 'units'}
                            </span>
                          )}
                        </div>
                      ) : (
                        <div className="flex flex-col items-center">
                          <div className="inline-flex items-center space-x-1.5">
                            <span className="text-[10px] font-sans px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-300 border border-purple-500/30">
                              {lang === 'zh' ? '挂单' : 'Listed'}
                            </span>
                            <span className="font-semibold text-slate-200">
                              {item.volume.toLocaleString()}
                            </span>
                            {item.icon && (
                              <img
                                src={getPoedbIconUrl(item.icon)}
                                alt=""
                                loading="lazy"
                                className="w-4 h-4 object-contain opacity-85"
                              />
                            )}
                          </div>
                          <span className="text-[10px] text-slate-500 mt-0.5 text-center">
                            {lang === 'zh' ? '市集在售件数' : 'Stash listings'}
                          </span>
                        </div>
                      )}
                    </td>

                    <td className="py-2.5 px-2.5 sm:px-4 text-right space-x-1 whitespace-nowrap">
                      {tradeUrl && (
                        <a
                          href={tradeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={
                            lang === 'zh'
                              ? '前往官方市集搜索购买'
                              : 'Buy on Official PoE Trade'
                          }
                          className="hidden sm:inline-flex p-1.5 sm:px-2.5 sm:py-1.5 bg-emerald-500/15 hover:bg-emerald-500 text-emerald-300 hover:text-slate-950 rounded-lg transition-colors border border-emerald-500/40 items-center justify-center space-x-1 text-xs font-semibold cursor-pointer align-middle"
                        >
                          <ShoppingCart className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">{lang === 'zh' ? '购买' : 'Buy'}</span>
                        </a>
                      )}
                      <button
                        onClick={() => {
                          setHoveredTooltip(null);
                          onSelectItemForChart(item);
                        }}
                        title={
                          lang === 'zh'
                            ? '查看历史价格走势图'
                            : 'View Historical Price Chart'
                        }
                        className="p-1.5 bg-slate-800 hover:bg-amber-500 hover:text-slate-950 text-amber-400 rounded-lg transition-colors border border-slate-700 inline-flex items-center justify-center cursor-pointer align-middle"
                      >
                        <BarChart2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Load More Pagination */}
      {visibleCount < filteredItems.length && (
        <div className="p-4 border-t border-slate-800 bg-slate-950/40 flex justify-center">
          <button
            onClick={() => setVisibleCount((prev) => prev + 60)}
            className="px-6 py-2 bg-slate-800 hover:bg-amber-500 hover:text-slate-950 text-amber-300 font-semibold text-xs rounded-lg border border-slate-700 transition-colors cursor-pointer"
          >
            {t.showMore} ({filteredItems.length - visibleCount}{' '}
            {lang === 'zh' ? '个剩余' : 'remaining'})
          </button>
        </div>
      )}

      {/* poe.ninja Style Hover Item Detail Card */}
      <ItemHoverTooltip
        item={hoveredTooltip?.item || null}
        anchorRect={hoveredTooltip?.rect || null}
        lang={lang}
        game={game}
        selectedLeague={selectedLeague}
        divineIconSrc={divIconSrc}
        chaosIconSrc={chaosIconSrc}
        exaltedIconSrc={exaltedIconSrc}
        interactive={hoveredTooltip?.trigger === 'click'}
        onClose={() => setHoveredTooltip(null)}
        marketUpdatedAt={marketUpdatedAt}
      />
    </div>
  );
};

