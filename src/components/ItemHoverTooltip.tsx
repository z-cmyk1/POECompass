import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { PoEItem, ItemTooltipExtra, GameVersion } from '../types';
import { getPoedbIconUrl } from '../utils/icon';
import { tooltipDetailCache, shouldRevalidateDetail } from '../utils/detailCache';

interface ItemHoverTooltipProps {
  item: PoEItem | null;
  anchorRect: DOMRect | null;
  lang: 'en' | 'zh';
  game: GameVersion;
  selectedLeague: string;
  divineIconSrc?: string;
  chaosIconSrc?: string;
  exaltedIconSrc?: string;
  interactive?: boolean;
  onClose?: () => void;
  marketUpdatedAt?: string;
}

const TOOLTIP_REVALIDATE_INTERVAL_MS = 30 * 60 * 1000;

type ThemeStyle = {
  border: string;
  headerBg: string;
  titleColor: string;
  subColor: string;
  separator: string;
  badgeBg: string;
};

function translateVariantZh(variant?: string): string | undefined {
  if (!variant) return undefined;
  return variant
    .replace(/\bFlasks\b/gi, '药剂位')
    .replace(/\bFlask\b/gi, '药剂')
    .replace(/\bPassives?\b/gi, '天赋点')
    .replace(/\bCulling Strike\b/gi, '终结')
    .replace(/\bMinimap Icons\b/gi, '小地图图标')
    .replace(/\bSoul Eater\b/gi, '噬魂')
    .replace(/\bGem Level\b/gi, '技能等级+1')
    .replace(/\bNo Requirements\b/gi, '无属性需求')
    .replace(/\bGrant Notables\b/gi, '赋予核心天赋')
    .replace(/\bOtherworldly Lure\b/gi, '异界诱饵')
    .replace(/\bLarge\b/gi, '大范围')
    .replace(/\bMedium\b/gi, '中范围')
    .replace(/\bSmall\b/gi, '小范围');
}

function getItemTheme(item: PoEItem): ThemeStyle {
  if (item.category === 'Uniques' || item.details?.itemClass === 3) {
    return {
      border: 'border-[#af6025]/90 shadow-[0_0_24px_rgba(175,96,37,0.32)]',
      headerBg: 'bg-gradient-to-r from-[#2c1507] via-[#4a240e] to-[#2c1507] border-b border-[#af6025]/60',
      titleColor: 'text-[#ff9c59]',
      subColor: 'text-[#d98c57]',
      separator: 'via-[#af6025]/60',
      badgeBg: 'bg-[#af6025]/20 text-[#ff9c59] border-[#af6025]/40',
    };
  }
  if (item.category === 'SkillGem' || item.details?.itemClass === 4) {
    return {
      border: 'border-[#1ba29b]/90 shadow-[0_0_24px_rgba(27,162,155,0.28)]',
      headerBg: 'bg-gradient-to-r from-[#092927] via-[#104744] to-[#092927] border-b border-[#1ba29b]/60',
      titleColor: 'text-[#5eead4]',
      subColor: 'text-[#2dd4bf]',
      separator: 'via-[#1ba29b]/60',
      badgeBg: 'bg-[#1ba29b]/20 text-[#5eead4] border-[#1ba29b]/40',
    };
  }
  if (item.category === 'DivinationCard') {
    return {
      border: 'border-[#38bdf8]/80 shadow-[0_0_24px_rgba(56,189,248,0.25)]',
      headerBg: 'bg-gradient-to-r from-[#0a2239] via-[#123d63] to-[#0a2239] border-b border-[#38bdf8]/50',
      titleColor: 'text-[#7dd3fc]',
      subColor: 'text-[#93c5fd]',
      separator: 'via-[#38bdf8]/50',
      badgeBg: 'bg-[#38bdf8]/15 text-[#7dd3fc] border-[#38bdf8]/40',
    };
  }
  if (item.category === 'Beast' || item.details?.itemClass === 2) {
    return {
      border: 'border-[#eab308]/75 shadow-[0_0_24px_rgba(234,179,8,0.22)]',
      headerBg: 'bg-gradient-to-r from-[#2b2206] via-[#45360b] to-[#2b2206] border-b border-[#eab308]/50',
      titleColor: 'text-[#fef08a]',
      subColor: 'text-[#fde047]',
      separator: 'via-[#eab308]/50',
      badgeBg: 'bg-[#eab308]/15 text-[#fef08a] border-[#eab308]/40',
    };
  }
  return {
    border: 'border-[#aa9e82]/80 shadow-[0_0_24px_rgba(170,158,130,0.25)]',
    headerBg: 'bg-gradient-to-r from-[#242018] via-[#3b3426] to-[#242018] border-b border-[#aa9e82]/50',
    titleColor: 'text-[#f3dec0]',
    subColor: 'text-[#c9b79c]',
    separator: 'via-[#aa9e82]/50',
    badgeBg: 'bg-[#aa9e82]/15 text-[#f3dec0] border-[#aa9e82]/40',
  };
}

function buildMiniSparkPath(data: number[], width = 76, height = 22): string {
  if (!data || data.length < 2) return '';
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min;
  const padY = 2;
  const innerH = height - padY * 2;
  return data
    .map((val, idx) => {
      const x = (idx / (data.length - 1)) * width;
      const y = range === 0 ? height / 2 : padY + innerH - ((val - min) / range) * innerH;
      return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

function simplifyItemName(name: string): string {
  if (!name) return '';
  return name.replace(/\s*[\(（][A-Za-z0-9\s·_'/+&-]+[\)）]/g, '').trim() || name;
}

export const ItemHoverTooltip: React.FC<ItemHoverTooltipProps> = ({
  item,
  anchorRect,
  lang,
  game,
  selectedLeague,
  divineIconSrc,
  chaosIconSrc,
  exaltedIconSrc,
  interactive = false,
  onClose,
  marketUpdatedAt,
}) => {
  const [extra, setExtra] = useState<ItemTooltipExtra | null>(null);
  const [loadingExtra, setLoadingExtra] = useState(false);

  useEffect(() => {
    if (!item) {
      setExtra(null);
      setLoadingExtra(false);
      return;
    }

    // Divination cards already have full Chinese stackSize + rewardText preloaded
    if (item.category === 'DivinationCard' && item.details?.rewardText) {
      setExtra(null);
      setLoadingExtra(false);
      return;
    }

    // In English mode, stash items already have complete poe.ninja details
    if (lang === 'en' && item.ninjaSource === 'stash') {
      setExtra(null);
      setLoadingExtra(false);
      return;
    }

    const activeGame = item.game || game;
    const cacheKey = `${activeGame}::${lang}::${item.id}`;
    const cached = tooltipDetailCache.get(cacheKey);

    if (cached) {
      setExtra(cached.data);
      setLoadingExtra(false);
      if (!shouldRevalidateDetail(cached, marketUpdatedAt, TOOLTIP_REVALIDATE_INTERVAL_MS)) {
        return;
      }
    } else {
      setLoadingExtra(true);
      setExtra(null);
    }

    const controller = new AbortController();
    let cancelled = false;

    const headers: Record<string, string> = {};
    if (cached?.etag) {
      headers['If-None-Match'] = cached.etag;
    }

    fetch(
      `/api/items/${encodeURIComponent(item.id)}/tooltip?game=${activeGame}&league=${encodeURIComponent(selectedLeague)}&lang=${lang}`,
      { headers, signal: controller.signal }
    )
      .then(async (res) => {
        if (res.status === 304) {
          if (!cancelled) {
            tooltipDetailCache.touch(cacheKey, marketUpdatedAt);
          }
          return;
        }
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const etag = res.headers.get('etag') || undefined;
        const data: ItemTooltipExtra = await res.json();
        if (cancelled) return;
        const normalized: ItemTooltipExtra = {
          baseTypeZh: data?.baseTypeZh,
          itemTypeZh: data?.itemTypeZh,
          properties: Array.isArray(data?.properties) ? data.properties : [],
          implicitMods: Array.isArray(data?.implicitMods) ? data.implicitMods : undefined,
          mods: Array.isArray(data?.mods) ? data.mods : [],
          mutatedMods: Array.isArray(data?.mutatedMods) ? data.mutatedMods : undefined,
          flavourText: data?.flavourText,
          description: data?.description,
        };
        tooltipDetailCache.set(cacheKey, {
          data: normalized,
          etag,
          marketUpdatedAt,
          checkedAt: Date.now(),
        });
        setExtra(normalized);
        setLoadingExtra(false);
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        if (!cancelled) setLoadingExtra(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [item, game, lang, selectedLeague, marketUpdatedAt]);

  if (!item || !anchorRect) return null;

  const theme = getItemTheme(item);
  const details = item.details;
  const displayName = lang === 'zh' ? item.nameZh : item.nameEn;
  const secondaryName = lang === 'zh' ? item.nameEn : item.nameZh;
  const isPositive = item.changePercent >= 0;
  const sparkPath = buildMiniSparkPath(item.sparklineData);

  const displayBaseType =
    lang === 'zh'
      ? extra?.baseTypeZh || details?.baseTypeZh || item.baseType
      : item.baseType;

  const displayItemType =
    lang === 'zh'
      ? extra?.itemTypeZh || details?.itemTypeZh || details?.itemType
      : details?.itemType;

  const displayVariant = lang === 'zh' ? translateVariantZh(item.variant) : item.variant;

  const displayImplicits: string[] =
    lang === 'zh' && extra?.implicitMods && extra.implicitMods.length > 0
      ? extra.implicitMods
      : (details?.implicitModifiers || []).map((m) => m.text);

  const displayExplicits: string[] =
    extra?.mods && extra.mods.length > 0
      ? extra.mods
      : (details?.explicitModifiers || []).map((m) => m.text);

  const displayMutateds: string[] =
    lang === 'zh' && extra?.mutatedMods && extra.mutatedMods.length > 0
      ? extra.mutatedMods
      : (details?.mutatedModifiers || []).map((m) => m.text);

  const displayFlavour =
    lang === 'zh' && extra?.flavourText ? extra.flavourText : details?.flavourText;

  // Smart fixed positioning within viewport
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const isMobileOrLandscape = vw < 768 || (vh < 550 && vw < 1024);
  const cardWidth = isMobileOrLandscape ? Math.min(285, vw - 20) : Math.min(376, Math.max(280, vw - 24));
  const approxHeight = isMobileOrLandscape ? Math.min(320, vh - 20) : Math.min(380, vh - 32);
  const gap = isMobileOrLandscape ? 6 : 10;

  const titleToDisplay = isMobileOrLandscape && lang === 'zh' ? simplifyItemName(displayName) : displayName;
  const secondaryTitleToDisplay =
    isMobileOrLandscape && lang === 'zh' ? simplifyItemName(secondaryName) : secondaryName;

  let left = anchorRect.right + gap;
  if (left + cardWidth > vw - 12) {
    left = Math.max(12, anchorRect.left - cardWidth - gap);
  }
  if (left + cardWidth > vw - 12) {
    left = Math.max(12, (vw - cardWidth) / 2);
  }
  let top = anchorRect.top - 16;
  if (top + approxHeight > vh - 12) {
    top = Math.max(12, vh - approxHeight - 12);
  }
  if (top < 12) top = 12;

  const hasProps =
    Boolean(displayItemType) ||
    Boolean(details?.levelRequired) ||
    Boolean(item.links && item.links >= 5) ||
    Boolean(details?.gemLevel) ||
    Boolean(details?.gemQuality) ||
    Boolean(details?.stackSize) ||
    Boolean(details?.corrupted) ||
    Boolean(extra?.properties?.length);

  const hasMods =
    Boolean(details?.enchantModifiers?.length) ||
    displayImplicits.length > 0 ||
    displayExplicits.length > 0 ||
    Boolean(details?.craftedModifiers?.length) ||
    displayMutateds.length > 0 ||
    Boolean(details?.rewardText);

  const Separator = () => (
    <div className={`h-px w-full bg-gradient-to-r from-transparent ${theme.separator} to-transparent my-2`} />
  );

  return createPortal(
    <div
      data-item-tooltip-card="true"
      style={{
        left: `${left}px`,
        top: `${top}px`,
        width: `${cardWidth}px`,
        maxHeight: isMobileOrLandscape ? 'calc(100vh - 16px)' : 'calc(100vh - 24px)',
      }}
      className={`fixed z-[9999] max-w-[94vw] ${
        interactive ? 'pointer-events-auto' : 'pointer-events-none'
      } rounded-lg bg-[#0b0c10]/95 backdrop-blur-md border ${theme.border} overflow-y-auto no-scrollbar text-xs transition-opacity duration-100 shadow-2xl`}
    >
      {/* PoE Item Header */}
      <div className={`px-2.5 py-2 sm:px-3.5 sm:py-2.5 flex items-center space-x-2.5 sm:space-x-3 relative ${theme.headerBg}`}>
        <div className="w-8 h-8 sm:w-11 sm:h-11 rounded bg-black/60 border border-white/15 p-0.5 sm:p-1 flex items-center justify-center shrink-0">
          {item.icon && (
            <img
              src={getPoedbIconUrl(item.icon)}
              alt={titleToDisplay}
              className="max-w-full max-h-full object-contain drop-shadow"
            />
          )}
        </div>
        <div className="min-w-0 flex-1 text-center pr-4">
          <div className={`font-bold text-xs sm:text-sm leading-snug truncate ${theme.titleColor}`}>
            {titleToDisplay}
          </div>
          {(displayBaseType || secondaryTitleToDisplay !== titleToDisplay) && (
            <div className={`text-[10px] sm:text-[11px] truncate ${theme.subColor}`}>
              {displayBaseType || secondaryTitleToDisplay}
            </div>
          )}
          <div className="flex items-center justify-center gap-1 sm:gap-1.5 mt-0.5 sm:mt-1 flex-wrap">
            <span className={`px-1.5 py-0.5 rounded border text-[9px] sm:text-[10px] ${theme.badgeBg}`}>
              {lang === 'zh' ? item.categoryZh : item.categoryEn}
            </span>
            {displayVariant && (
              <span className="px-1.5 py-0.5 rounded bg-black/40 border border-white/15 text-slate-300 text-[9px] sm:text-[10px] font-mono">
                {displayVariant}
              </span>
            )}
            {displayMutateds.length > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[9px] sm:text-[10px] font-semibold">
                {lang === 'zh' ? '秽生' : 'Foulborn'}
              </span>
            )}
          </div>
        </div>
        {interactive && onClose && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            aria-label={lang === 'zh' ? '关闭详情' : 'Close details'}
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0 self-start"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* PoE Item Body */}
      <div className="px-2.5 py-2 sm:px-4 sm:py-3 text-center space-y-1">
        {/* Item Properties */}
        {hasProps && (
          <div className="space-y-0.5 text-[11px]">
            {displayItemType && (
              <div className="text-slate-400">
                {lang === 'zh' ? '物品类型' : 'Item Type'}:{' '}
                <span className="text-slate-200">{displayItemType}</span>
              </div>
            )}
            {details?.gemLevel !== undefined && (
              <div className="text-slate-400">
                {lang === 'zh' ? '宝石等级' : 'Level'}:{' '}
                <span className="text-slate-100 font-semibold">{details.gemLevel}</span>
              </div>
            )}
            {details?.gemQuality !== undefined && details.gemQuality > 0 && (
              <div className="text-slate-400">
                {lang === 'zh' ? '品质' : 'Quality'}:{' '}
                <span className="text-[#8888ff] font-semibold">+{details.gemQuality}%</span>
              </div>
            )}
            {item.links !== undefined && item.links >= 5 && (
              <div className="text-slate-400">
                {lang === 'zh' ? '插槽连线' : 'Links'}:{' '}
                <span className="text-amber-300 font-semibold">{item.links}L</span>
              </div>
            )}
            {details?.stackSize && (
              <div className="text-slate-400">
                {lang === 'zh' ? '堆叠数量' : 'Stack Size'}:{' '}
                <span className="text-slate-100 font-mono">{details.stackSize}</span>
              </div>
            )}
            {details?.levelRequired !== undefined && details.levelRequired > 0 && (
              <div className="text-slate-400">
                {lang === 'zh' ? '需求等级' : 'Requires Level'}{' '}
                <span className="text-slate-100 font-semibold">{details.levelRequired}</span>
              </div>
            )}
            {extra?.properties
              ?.filter((p) => !p.startsWith('品质:') && !p.startsWith('等级:') && p !== displayItemType)
              .map((p, idx) => (
                <div key={idx} className="text-slate-300">
                  {p}
                </div>
              ))}
            {details?.corrupted && (
              <div className="text-[#ef4444] font-semibold pt-0.5">
                {lang === 'zh' ? '已腐化 (Corrupted)' : 'Corrupted'}
              </div>
            )}
          </div>
        )}

        {/* Modifiers */}
        {hasProps && hasMods && <Separator />}

        {details?.enchantModifiers && details.enchantModifiers.length > 0 && (
          <div className="space-y-0.5 text-[#b8daf2]">
            {details.enchantModifiers.map((m, idx) => (
              <div key={idx}>{m.text}</div>
            ))}
          </div>
        )}

        {displayImplicits.length > 0 && (
          <>
            <div className="space-y-0.5 text-[#8888ff]">
              {displayImplicits.map((txt, idx) => (
                <div key={idx}>{txt}</div>
              ))}
            </div>
            {(displayExplicits.length > 0 || displayMutateds.length > 0) && <Separator />}
          </>
        )}

        {displayExplicits.length > 0 && (
          <div className="space-y-0.5 text-[#8888ff] leading-relaxed">
            {displayExplicits.map((txt, idx) => (
              <div key={idx}>{txt}</div>
            ))}
          </div>
        )}

        {details?.craftedModifiers && details.craftedModifiers.length > 0 && (
          <div className="space-y-0.5 text-[#b8daf2] pt-0.5">
            {details.craftedModifiers.map((m, idx) => (
              <div key={idx}>{m.text}</div>
            ))}
          </div>
        )}

        {displayMutateds.length > 0 && (
          <div className="space-y-0.5 text-emerald-400 font-medium pt-0.5">
            {displayMutateds.map((txt, idx) => (
              <div key={idx}>{txt}</div>
            ))}
          </div>
        )}

        {/* Divination Card Reward */}
        {details?.rewardText && (
          <div className="py-1">
            <div className="text-[10px] text-slate-500 uppercase tracking-wider mb-0.5">
              {lang === 'zh' ? '集齐兑换奖励' : 'Card Reward'}
            </div>
            <div className="text-amber-300 font-semibold text-xs">
              {lang === 'zh' ? details.rewardText : details.rewardTextEn || details.rewardText}
            </div>
          </div>
        )}

        {/* Loading indicator for Chinese poedb details */}
        {loadingExtra && (
          <div className="text-[11px] text-slate-500 py-1 animate-pulse">
            {lang === 'zh'
              ? `正在加载 ${(item.game || game) === 'poe2' ? 'poe2db.tw' : 'poedb.tw'} 中文词条...`
              : 'Loading item details...'}
          </div>
        )}

        {extra?.description && (
          <>
            <Separator />
            <div className="text-[11px] text-slate-400 italic leading-relaxed">
              {extra.description}
            </div>
          </>
        )}

        {/* Flavour Text */}
        {displayFlavour && (
          <>
            <Separator />
            <div className="text-[11px] text-[#af6025] italic leading-relaxed whitespace-pre-line">
              {displayFlavour}
            </div>
          </>
        )}

        {/* poe.ninja Live Market Snapshot Footer */}
        <Separator />
        <div className="bg-slate-950/80 border border-slate-800/90 rounded-md p-2 sm:p-2.5 text-left space-y-1.5 sm:space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              {selectedLeague}
            </span>
            <span
              className={`text-[11px] font-mono font-bold ${
                isPositive ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {isPositive ? '+' : ''}
              {item.changePercent}% (7D)
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="space-y-0.5 font-mono">
              <div className="flex items-center space-x-1.5 text-xs">
                {(item.game || game) === 'poe2' ? (
                  <>
                    <span className="font-bold text-amber-300">
                      {item.displayValue.toLocaleString(undefined, {
                        maximumFractionDigits: item.displayValue < 0.1 ? 4 : 3,
                      })}
                    </span>
                    {(item.displayUnit === 'divine' ? divineIconSrc : exaltedIconSrc) && (
                      <img
                        src={item.displayUnit === 'divine' ? divineIconSrc : exaltedIconSrc}
                        alt={item.displayUnit}
                        className="w-4 h-4 object-contain"
                      />
                    )}
                    <span className="text-slate-400 text-[11px]">
                      {item.displayUnit === 'divine' ? 'div' : 'ex'}
                    </span>
                    {item.displayUnit === 'divine' && item.details?.exaltedPrice !== undefined && (
                      <span className="text-slate-500 text-[11px]">
                        ({item.details.exaltedPrice.toLocaleString()} ex)
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    <span className="font-bold text-amber-300">
                      {item.divinePrice >= 0.01
                        ? `${item.divinePrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}`
                        : item.chaosPrice.toLocaleString()}
                    </span>
                    {(item.divinePrice >= 0.01 ? divineIconSrc : chaosIconSrc) && (
                      <img
                        src={item.divinePrice >= 0.01 ? divineIconSrc : chaosIconSrc}
                        alt="unit"
                        className="w-4 h-4 object-contain"
                      />
                    )}
                    <span className="text-slate-400 text-[11px]">
                      {item.divinePrice >= 0.01 ? 'div' : 'c'}
                    </span>
                    {item.divinePrice >= 0.01 && (
                      <span className="text-slate-500 text-[11px]">
                        ({item.chaosPrice.toLocaleString()} c)
                      </span>
                    )}
                  </>
                )}
              </div>
              <div className="text-[11px] text-slate-400">
                {item.ninjaSource === 'exchange' ? (
                  (() => {
                    const isExVol = item.volumeUnit === 'exalted';
                    const unitPrice = isExVol ? item.details?.exaltedPrice || 0 : item.chaosPrice;
                    return (
                      <>
                        {lang === 'zh' ? '24h 交易量' : '24h Vol'}:{' '}
                        <span className="text-sky-300">
                          {item.volume.toLocaleString()} {isExVol ? 'ex' : 'c'}
                        </span>
                        {unitPrice > 0 && item.volume > 0 && (
                          <span className="text-slate-500">
                            {' '}
                            (≈ {Math.max(1, Math.round(item.volume / unitPrice)).toLocaleString()}{' '}
                            {lang === 'zh' ? '个' : 'units'})
                          </span>
                        )}
                      </>
                    );
                  })()
                ) : (
                  <>
                    {lang === 'zh' ? '市集挂单' : 'Listings'}:{' '}
                    <span className="text-purple-300">
                      {item.volume.toLocaleString()} {lang === 'zh' ? '件' : 'listed'}
                    </span>
                  </>
                )}
              </div>
            </div>

            {sparkPath && (
              <svg width="76" height="22" className="shrink-0 overflow-visible">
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
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

