import express from 'express';
import path from 'path';
import fs from 'fs';
import fsp from 'fs/promises';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '100kb' }));

// Baseline HTTP security headers (iframe-compatible) & OWASP A09 API audit logging
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  if (req.path.startsWith('/api/')) {
    const start = Date.now();
    res.on('finish', () => {
      if (res.statusCode >= 400) {
        const ms = Date.now() - start;
        console.warn(
          JSON.stringify({
            level: res.statusCode >= 500 ? 'error' : 'warn',
            event: 'api_error_or_rejection',
            method: req.method,
            path: req.path,
            status: res.statusCode,
            durationMs: ms,
            ts: new Date().toISOString(),
          })
        );
      }
    });
  }
  next();
});

const apiRateWindows = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(bucket: string, ip: string, maxRequests: number, windowMs: number): boolean {
  const key = `${bucket}:${ip || 'unknown'}`;
  const now = Date.now();
  const entry = apiRateWindows.get(key);
  if (!entry || now >= entry.resetAt) {
    if (apiRateWindows.size >= 5000) {
      const oldest = apiRateWindows.keys().next().value;
      if (oldest) apiRateWindows.delete(oldest);
    }
    apiRateWindows.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxRequests) {
    return false;
  }
  entry.count++;
  return true;
}

function sanitizeLeagueParam(val: unknown, game: GameVersion): string {
  const raw = typeof val === 'string' ? val.trim() : '';
  if (!raw || raw.length > 80 || /[\r\n\0<>]/.test(raw)) {
    return getDefaultLeague(game);
  }
  return raw;
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || '',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

type GameVersion = 'poe1' | 'poe2';

const POE_NINJA_USER_AGENT =
  process.env.POE_NINJA_USER_AGENT ||
  'PoEMarketPulse/1.0 (+https://poe.ninja; contact: market-pulse@poe-economy.app)';

const POEDB_BASE_BY_GAME: Record<GameVersion, string> = {
  poe1: 'https://poedb.tw',
  poe2: 'https://poe2db.tw',
};

const ALLOWED_ICON_HOSTS = new Set([
  'web.poecdn.com',
  'cdn.poedb.tw',
  'poedb.tw',
  'cdn.poe2db.tw',
  'poe2db.tw',
  'poe.ninja',
]);

// Comply with official poe.ninja refresh cadence (~15m PoE1, ~60m PoE2) & rate limits
const CACHE_TTL_MS_BY_GAME: Record<GameVersion, number> = {
  poe1: 10 * 60 * 1000,
  poe2: 15 * 60 * 1000,
};
const SYNC_COOLDOWN_MS = 60 * 1000;
const NINJA_MAX_CONCURRENCY = 2;
const NINJA_MIN_INTERVAL_MS = 220;

function normalizeGame(val: unknown): GameVersion {
  return String(val || '').toLowerCase() === 'poe1' ? 'poe1' : 'poe2';
}

function getNinjaBase(game: GameVersion): string {
  return game === 'poe2' ? 'https://poe.ninja/poe2/api' : 'https://poe.ninja/poe1/api';
}

function getDefaultLeague(game: GameVersion): string {
  return game === 'poe2' ? 'Runes of Aldur' : 'Covens';
}

function makeCacheKey(game: GameVersion, key: string): string {
  return `${game}::${key}`;
}

function roundPriceVal(
  val: number,
  tinyDecimals = 4,
  normalDecimals = 2,
  tinyThreshold = 0.1
): number {
  if (!Number.isFinite(val) || val <= 0) return 0;
  const factor = val < tinyThreshold ? Math.pow(10, tinyDecimals) : Math.pow(10, normalDecimals);
  return Math.round(val * factor) / factor;
}

// Compliant HTTP client for poe.ninja with ETag/If-Modified-Since revalidation,
// concurrency cap, pacing delay, and 429 Retry-After backoff
interface NinjaHttpCacheEntry {
  data: any;
  etag?: string;
  lastModified?: string;
  fetchedAt: number;
  expiresAt: number;
}

const ninjaHttpCache = new Map<string, NinjaHttpCacheEntry>();
const ninjaInflight = new Map<string, Promise<any>>();
let ninjaActiveCount = 0;
let ninjaLastRequestAt = 0;
let ninjaBackoffUntil = 0;
const ninjaWaitQueue: Array<() => void> = [];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function acquireNinjaSlot(): Promise<void> {
  if (ninjaActiveCount < NINJA_MAX_CONCURRENCY) {
    ninjaActiveCount++;
  } else {
    await new Promise<void>((resolve) => ninjaWaitQueue.push(resolve));
  }

  const now = Date.now();
  const waitUntil = Math.max(ninjaLastRequestAt + NINJA_MIN_INTERVAL_MS, ninjaBackoffUntil);
  if (waitUntil > now) {
    await sleep(waitUntil - now);
  }
  ninjaLastRequestAt = Date.now();
}

function releaseNinjaSlot(): void {
  const next = ninjaWaitQueue.shift();
  if (next) {
    next();
  } else {
    ninjaActiveCount = Math.max(0, ninjaActiveCount - 1);
  }
}

function parseCacheMaxAgeMs(cacheControl: string | null): number | null {
  if (!cacheControl) return null;
  if (/no-store/i.test(cacheControl)) return null;
  const match = cacheControl.match(/(?:s-maxage|max-age)=(\d+)/i);
  if (!match) return null;
  const sec = Number(match[1]);
  return Number.isFinite(sec) && sec > 0 ? sec * 1000 : null;
}

async function fetchNinjaJson<T>(url: string, minTtlMs = 10 * 60 * 1000): Promise<T> {
  const cached = ninjaHttpCache.get(url);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.data as T;
  }

  const pending = ninjaInflight.get(url);
  if (pending) {
    return pending as Promise<T>;
  }

  const task = (async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      await acquireNinjaSlot();
      try {
        const headers: Record<string, string> = {
          'User-Agent': POE_NINJA_USER_AGENT,
          Accept: 'application/json',
        };
        if (cached?.etag) headers['If-None-Match'] = cached.etag;
        if (cached?.lastModified) headers['If-Modified-Since'] = cached.lastModified;

        const res = await fetch(url, { headers });

        if (res.status === 304 && cached) {
          const ttl = Math.max(minTtlMs, parseCacheMaxAgeMs(res.headers.get('cache-control')) || 0);
          const refreshed: NinjaHttpCacheEntry = {
            ...cached,
            etag: res.headers.get('etag') || cached.etag,
            lastModified: res.headers.get('last-modified') || cached.lastModified,
            fetchedAt: Date.now(),
            expiresAt: Date.now() + ttl,
          };
          ninjaHttpCache.set(url, refreshed);
          return refreshed.data as T;
        }

        if (res.status === 429) {
          const retryAfter = Number(res.headers.get('retry-after') || '5');
          const delayMs = Math.min(30000, Math.max(2000, retryAfter * 1000));
          ninjaBackoffUntil = Date.now() + delayMs;
          if (attempt === 0) {
            continue;
          }
          if (cached) {
            return cached.data as T;
          }
          throw new Error(`HTTP 429 rate limited by poe.ninja for ${url}`);
        }

        if (!res.ok) {
          if (cached && res.status >= 500) {
            return cached.data as T;
          }
          throw new Error(`HTTP ${res.status} for ${url}`);
        }

        const data = await res.json();
        const ttl = Math.max(minTtlMs, parseCacheMaxAgeMs(res.headers.get('cache-control')) || 0);
        ninjaHttpCache.set(url, {
          data,
          etag: res.headers.get('etag') || undefined,
          lastModified: res.headers.get('last-modified') || undefined,
          fetchedAt: Date.now(),
          expiresAt: Date.now() + ttl,
        });
        return data as T;
      } finally {
        releaseNinjaSlot();
      }
    }

    if (cached) return cached.data as T;
    throw new Error(`Failed to fetch ${url}`);
  })();

  ninjaInflight.set(url, task);
  try {
    return await task;
  } finally {
    ninjaInflight.delete(url);
  }
}

interface PoECategory {
  id: string;
  nameEn: string;
  nameZh: string;
  icon: string;
  count: number;
}

interface ItemModifier {
  text: string;
  optional?: boolean;
}

interface PoEItemDetails {
  rawName?: string;
  gemKind?: string;
  tradeInfo?: Array<{ mod: string; min?: number; max?: number }>;
  tradeFilter?: { query?: Record<string, any> };
  itemClass?: number;
  itemType?: string;
  itemTypeZh?: string;
  baseTypeZh?: string;
  levelRequired?: number;
  corrupted?: boolean;
  gemLevel?: number;
  gemQuality?: number;
  exaltedPrice?: number;
  implicitModifiers?: ItemModifier[];
  explicitModifiers?: ItemModifier[];
  mutatedModifiers?: ItemModifier[];
  craftedModifiers?: ItemModifier[];
  enchantModifiers?: ItemModifier[];
  flavourText?: string;
  maxVolumeCurrency?: string;
  maxVolumeRate?: number;
  stackSize?: string;
  rewardText?: string;
  rewardTextEn?: string;
}

interface PoEItem {
  id: string;
  game: GameVersion;
  ninjaSource: 'exchange' | 'stash';
  ninjaType: string;
  detailsId: string;
  stashId?: number;
  nameEn: string;
  nameZh: string;
  variant?: string;
  baseType?: string;
  links?: number;
  category: string;
  categoryZh: string;
  categoryEn: string;
  icon: string;
  chaosPrice: number;
  divinePrice: number;
  displayUnit: 'chaos' | 'divine' | 'exalted';
  displayValue: number;
  changePercent: number;
  sparklineData: number[];
  volume: number;
  volumeUnit: 'chaos' | 'exalted';
  source: string;
  details?: PoEItemDetails;
}

interface LeagueMarketCache {
  game: GameVersion;
  fetchedAt: number;
  divineChaosPrice: number;
  divineExaltedPrice: number;
  divineChange: number;
  divineIcon: string;
  exaltedIcon: string;
  chaosIcon: string;
  categories: PoECategory[];
  items: PoEItem[];
}

interface HistoryPoint {
  date: string;
  price: number;
  volume: number;
}

interface CachedHistory {
  fetchedAt: number;
  etag: string;
  data: {
    id: string;
    unit: 'chaos' | 'divine' | 'exalted';
    volumeUnit: 'chaos' | 'exalted';
    title: string;
    points: HistoryPoint[];
  };
}

function computeJsonEtag(payload: unknown): string {
  const hash = crypto.createHash('sha1').update(JSON.stringify(payload)).digest('hex').slice(0, 16);
  return `"${hash}"`;
}

function sendConditionalJson(
  req: express.Request,
  res: express.Response,
  payload: unknown,
  etag: string
) {
  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', 'private, no-cache');
  const ifNoneMatch = req.headers['if-none-match'];
  if (
    ifNoneMatch &&
    String(ifNoneMatch)
      .split(',')
      .map((s) => s.trim())
      .includes(etag)
  ) {
    return res.status(304).end();
  }
  return res.json(payload);
}

const leagueMarketCaches = new Map<string, LeagueMarketCache>();
const leagueSyncPromises = new Map<string, Promise<LeagueMarketCache>>();
const historyCache = new Map<string, CachedHistory>();

const cachedLeaguesByGame = new Map<
  GameVersion,
  { fetchedAt: number; leagues: Array<{ id: string; nameEn: string; nameZh: string }> }
>();

// PoE 1 Chinese localization dictionary (enriched dynamically from poedb.tw/cn)
const zhNameMap = new Map<string, string>([
  ['chaos orb', '混沌石'],
  ['divine orb', '神圣石'],
  ['mirror of kalandra', '卡兰德的魔镜'],
  ['mirror shard', '卡兰德的魔镜碎片'],
  ["hinekora's lock", '辛格拉的发辫'],
  ['exalted orb', '崇高石'],
  ['orb of alchemy', '点金石'],
  ['orb of fusing', '链接石'],
  ['chromatic orb', '幻色石'],
  ["jeweller's orb", '工匠石'],
  ['orb of alteration', '改造石'],
  ['orb of scouring', '重铸石'],
  ['orb of regret', '后悔石'],
  ['vaal orb', '瓦尔宝珠'],
  ['ancient orb', '远古石'],
  ['orb of annulment', '剥离石'],
  ['fracturing orb', '分裂宝珠'],
  ['sacred orb', '崇高神石'],
  ['tailoring orb', '裁剪宝珠'],
  ['tempering orb', '回火宝珠'],
  ['veiled orb', '隐匿宝珠'],
  ['reflective mist', '映照迷雾'],
  ['eldritch chaos orb', '古灵混沌石'],
  ['eldritch exalted orb', '古灵崇高石'],
  ['eldritch orb of annulment', '古灵剥离石'],
  ['orb of conflict', '冲突宝珠'],
  ['orb of dominance', '统御宝珠'],
  ["awakener's orb", '觉醒者之石'],
  ['mageblood', '法师之血'],
  ['headhunter', '猎首'],
  ['progenesis', '源生'],
  ['nimis', '尼米斯'],
  ['original sin', '原罪'],
  ["kalandra's touch", '卡兰德之触'],
  ['the squire', '侍从'],
  ['ashes of the stars', '星辰灰烬'],
  ['crystallised omniscience', '结晶全知'],
  ['defiance of destiny', '宿命抗争'],
  ['aegis aurora', '曙光之盾'],
  ['bottled faith', '信仰之瓶'],
  ["watcher's eye", '守望之眼'],
  ['unnatural instinct', '非自然本能'],
  ['bloodnotch', '血痕'],
  ['immutable force', '永恒之力'],
  ['impossible escape', '不可能之逃逸'],
  ['that which was taken', '被夺之物'],
  ['the doctor', '医生'],
  ['the apothecary', '药剂师'],
  ['house of mirrors', '明镜'],
  ['the fiend', '恶魔'],
  ['the demon', '恶魔'],
  ['seven years bad luck', '七年厄运'],
  ['unrequited love', '单相思'],
  ['the insane cat', '疯狂之猫'],
  ['enlighten support', '启蒙辅助'],
  ['empower support', '赋予辅助'],
  ['enhance support', '增幅辅助'],
  ['awakened enlighten support', '觉醒·启蒙辅助'],
  ['awakened empower support', '觉醒·赋予辅助'],
  ['awakened enhance support', '觉醒·增幅辅助'],
  ['awakened multistrike support', '觉醒·多重打击辅助'],
  ['awakened spell echo support', '觉醒·施法回响辅助'],
  ['awakened gmp support', '觉醒·高阶多重投射辅助'],
  ['awakened greater multiple projectiles support', '觉醒·高阶多重投射辅助'],
  ['expedition thread', '先祖秘藏丝线'],
  ['abyss thread', '深渊丝线'],
  ['breach thread', '裂隙丝线'],
  ['ritual thread', '仪式丝线'],
  ['ultimatum thread', '致命贪婪丝线'],
  ['legion thread', '军团丝线'],
  ['blight thread', '菌潮丝线'],
  ['bestiary thread', '猎魔丝线'],
  ['betrayal thread', '背叛者丝线'],
  ['incursion thread', '穿越丝线'],
]);

// PoE 2 Chinese localization dictionary (enriched dynamically from poe2db.tw/cn)
const poe2ZhNameMap = new Map<string, string>([
  ['chaos orb', '混沌石'],
  ['divine orb', '神圣石'],
  ['exalted orb', '崇高石'],
  ['greater exalted orb', '高阶崇高石'],
  ['perfect exalted orb', '完美崇高石'],
  ['greater chaos orb', '高阶混沌石'],
  ['perfect chaos orb', '完美混沌石'],
  ['mirror of kalandra', '卡兰德的魔镜'],
  ['orb of alchemy', '点金石'],
  ['regal orb', '富豪石'],
  ['greater regal orb', '高阶富豪石'],
  ['perfect regal orb', '完美富豪石'],
  ['orb of chance', '机会石'],
  ['orb of annulment', '剥离石'],
  ['vaal orb', '瓦尔宝珠'],
  ['orb of augmentation', '增幅石'],
  ['orb of transmutation', '蜕变石'],
  ["artificer's orb", '工匠石'],
  ["gemcutter's prism", '宝石匠的棱镜'],
  ["glassblower's bauble", '玻璃弹珠'],
  ["armourer's scrap", '护甲片'],
  ["blacksmith's whetstone", '磨刀石'],
  ["arcanist's etcher", '奥术蚀刻师'],
  ['fracturing orb', '分裂宝珠'],
  ["hinekora's lock", '辛格拉的发辫'],
  ['uncut skill gem', '未切割的技能宝石'],
  ['uncut spirit gem', '未切割的精魂宝石'],
  ['uncut support gem', '未切割的辅助宝石'],
]);

let zhDictSynced = false;
let zhDictPromise: Promise<void> | null = null;
let poe2ZhDictSynced = false;
let poe2ZhDictPromise: Promise<void> | null = null;

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&#0*39;|&#x0*27;|&apos;|&rsquo;|&lsquo;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .trim();
}

function cleanPoe2Markup(str: string): string {
  return str
    .replace(/\[[^\]|]+\|([^\]]+)\]/g, '$1')
    .replace(/\[([^\]]+)\]/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

async function ensureZhDictionary(): Promise<void> {
  if (zhDictSynced) return;
  if (zhDictPromise) return zhDictPromise;

  const POEDB_BASE = POEDB_BASE_BY_GAME.poe1;

  zhDictPromise = (async () => {
    try {
      const econCats = [
        'Economy_Currency',
        'Economy_Fragments',
        'Economy_Essences',
        'Economy_Delve',
        'Economy_Divination_Cards',
        'Economy_Oils',
        'Economy_Delirium',
        'Economy_Omens',
        'Economy_Tattoos',
        'Economy_Runegrafts',
        'Economy_Catalysts',
        'Economy_Expedition',
        'Economy_Harvest',
      ];
      const rowRegex =
        /<tr><td><div class="d-flex justify-content-between align-items-center"><a href="(Economy_[^"]+)"><img[^>]+src="([^"]+)"[^>]*\/>([\s\S]*?)<\/a>/gi;

      const batchSize = 5;
      for (let i = 0; i < econCats.length; i += batchSize) {
        const batch = econCats.slice(i, i + batchSize);
        await Promise.all(
          batch.map(async (cat) => {
            try {
              const [cnRes, usRes] = await Promise.all([
                fetch(`${POEDB_BASE}/cn/${cat}`, { headers: { 'User-Agent': 'Mozilla/5.0' } }),
                fetch(`${POEDB_BASE}/us/${cat}`, { headers: { 'User-Agent': 'Mozilla/5.0' } }),
              ]);
              if (!cnRes.ok || !usRes.ok) return;
              const [cnHtml, usHtml] = await Promise.all([cnRes.text(), usRes.text()]);

              const slugZh = new Map<string, string>();
              for (const m of cnHtml.matchAll(rowRegex)) {
                const name = decodeHtmlEntities(m[3].replace(/<[^>]+>/g, ''));
                if (name) slugZh.set(m[1].trim(), name);
              }
              for (const m of usHtml.matchAll(rowRegex)) {
                const slug = m[1].trim();
                const en = decodeHtmlEntities(m[3].replace(/<[^>]+>/g, '')).toLowerCase();
                const zh = slugZh.get(slug);
                if (en && zh) {
                  zhNameMap.set(en, zh);
                }
              }
            } catch {
              // ignore individual category error
            }
          })
        );
      }

      const specialPages = [
        'Unique_item',
        'Foulborn',
        'Skill_Gems',
        'Support_Gems',
        'Transfigured_Gems',
        'Beast',
        'Threads',
      ];

      await Promise.all(
        specialPages.map(async (page) => {
          try {
            const [cnRes, usRes] = await Promise.all([
              fetch(`${POEDB_BASE}/cn/${page}`, { headers: { 'User-Agent': 'Mozilla/5.0' } }),
              fetch(`${POEDB_BASE}/us/${page}`, { headers: { 'User-Agent': 'Mozilla/5.0' } }),
            ]);
            if (!cnRes.ok || !usRes.ok) return;
            const [cnHtml, usHtml] = await Promise.all([cnRes.text(), usRes.text()]);

            const slugZh = new Map<string, string>();

            if (page === 'Unique_item' || page === 'Foulborn') {
              const uniqueSpanRe =
                /href="(?:\/(?:cn|us)\/)?([^"#?]+)"[^>]*>\s*<span class="uniqueName">([^<]+)<\/span>/gi;
              const uniqueInlineRe =
                /<a[^>]*class="[^"]*uniqueitem[^"]*"[^>]*href="(?:\/(?:cn|us)\/)?([^"#?]+)"[^>]*>([^<]+)<\/a>/gi;

              for (const re of [uniqueSpanRe, uniqueInlineRe]) {
                for (const m of cnHtml.matchAll(re)) {
                  const slug = m[1].trim();
                  const name = decodeHtmlEntities(m[2]);
                  if (slug && name) slugZh.set(slug, name);
                }
                for (const m of usHtml.matchAll(re)) {
                  const slug = m[1].trim();
                  const en = decodeHtmlEntities(m[2]).toLowerCase();
                  const zh = slugZh.get(slug);
                  if (en && zh) {
                    zhNameMap.set(en, zh);
                  }
                }
              }

              if (page === 'Unique_item') {
                const baseTypePairRe =
                  /href="(?:\/(?:cn|us)\/)?([^"#?]+)"[^>]*>\s*<span class="uniqueName">[^<]+<\/span>\s*<span class="uniqueTypeLine">([^<]+)<\/span>/gi;
                const cnBaseBySlug = new Map<string, string>();
                for (const m of cnHtml.matchAll(baseTypePairRe)) {
                  const slug = m[1].trim();
                  const baseZh = decodeHtmlEntities(m[2]);
                  if (slug && baseZh) cnBaseBySlug.set(slug, baseZh);
                }
                for (const m of usHtml.matchAll(baseTypePairRe)) {
                  const slug = m[1].trim();
                  const baseEn = decodeHtmlEntities(m[2]).toLowerCase();
                  const baseZh = cnBaseBySlug.get(slug);
                  if (baseEn && baseZh) baseTypeZhMap.set(baseEn, baseZh);
                }
              }

              if (page === 'Foulborn') {
                const mutRe =
                  /<span class="mutatedMod"><div>([\s\S]*?)<\/div>(?:<div><span class="item_description">([\s\S]*?)<\/span><\/div>)?<\/span>\s*<i[^>]+data-hover="([^"]+)"/gi;
                const cnMutByHover = new Map<string, string>();
                for (const m of cnHtml.matchAll(mutRe)) {
                  const hoverKey = decodeHtmlEntities(m[3]).trim();
                  const txt = decodeHtmlEntities(m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));
                  if (hoverKey && txt) cnMutByHover.set(hoverKey, txt);
                }
                for (const m of usHtml.matchAll(mutRe)) {
                  const hoverKey = decodeHtmlEntities(m[3]).trim();
                  const enTxt = decodeHtmlEntities(
                    m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
                  ).toLowerCase();
                  const zhTxt = cnMutByHover.get(hoverKey);
                  if (enTxt && zhTxt) {
                    mutatedModZhMap.set(enTxt, zhTxt);
                    mutatedModZhMap.set(enTxt.replace(/\d+(?:\.\d+)?/g, '#'), zhTxt);
                  }
                }
              }
            } else if (page === 'Threads') {
              const threadRe =
                /<a[^>]+class="[^"]*MapFragment[^"]*"[^>]+href="(?:\/(?:cn|us)\/)?([^"#?]+)"[^>]*>([^<]{1,80})<\/a>/gi;
              for (const m of cnHtml.matchAll(threadRe)) {
                const slug = m[1].trim();
                const name = decodeHtmlEntities(m[2]);
                if (slug && name && !slugZh.has(slug)) slugZh.set(slug, name);
              }
              for (const m of usHtml.matchAll(threadRe)) {
                const slug = m[1].trim();
                const en = decodeHtmlEntities(m[2]).toLowerCase();
                const zh = slugZh.get(slug);
                if (en && zh) {
                  zhNameMap.set(en, zh);
                }
              }
            } else {
              const hrefRe = /<a[^>]*href="\/(?:cn|us)\/([^"#?]+)"[^>]*>([^<]{1,80})<\/a>/gi;
              for (const m of cnHtml.matchAll(hrefRe)) {
                const slug = m[1].trim();
                const name = decodeHtmlEntities(m[2]);
                if (slug && name && !slugZh.has(slug)) slugZh.set(slug, name);
              }
              for (const m of usHtml.matchAll(hrefRe)) {
                const slug = m[1].trim();
                const en = decodeHtmlEntities(m[2]).toLowerCase();
                const zh = slugZh.get(slug);
                if (en && zh) {
                  zhNameMap.set(en, zh);
                }
              }
            }
          } catch {
            // ignore individual page error
          }
        })
      );

      try {
        const [cnDivRes, usDivRes] = await Promise.all([
          fetch(`${POEDB_BASE}/cn/Divination_Cards`, { headers: { 'User-Agent': 'Mozilla/5.0' } }),
          fetch(`${POEDB_BASE}/us/Divination_Cards`, { headers: { 'User-Agent': 'Mozilla/5.0' } }),
        ]);
        if (cnDivRes.ok && usDivRes.ok) {
          const [cnDivHtml, usDivHtml] = await Promise.all([cnDivRes.text(), usDivRes.text()]);
          const cardBlockRe =
            /href="(?:\/(?:cn|us)\/)?([^"#?]+)"[^>]*>([^<]+)<\/a><div><div class="property">[^<]*<span class='colourDefault'>([^<]+)<\/span><\/div><div class="separator"><\/div><div class="explicitMod">([\s\S]*?)<\/div><\/div>/gi;
          const cnCardBySlug = new Map<string, { nameZh: string; stackSize: string; rewardZh: string }>();
          for (const m of cnDivHtml.matchAll(cardBlockRe)) {
            const slug = m[1].trim();
            const nameZh = decodeHtmlEntities(m[2]);
            const stackSize = decodeHtmlEntities(m[3]);
            const rewardZh = decodeHtmlEntities(m[4].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));
            if (slug && nameZh) {
              cnCardBySlug.set(slug, { nameZh, stackSize, rewardZh });
            }
          }
          for (const m of usDivHtml.matchAll(cardBlockRe)) {
            const slug = m[1].trim();
            const nameEn = decodeHtmlEntities(m[2]).toLowerCase();
            const stackSize = decodeHtmlEntities(m[3]);
            const rewardEn = decodeHtmlEntities(m[4].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));
            const cnInfo = cnCardBySlug.get(slug);
            if (nameEn && cnInfo) {
              zhNameMap.set(nameEn, cnInfo.nameZh);
              divCardMetaMap.set(nameEn, {
                stackSize: cnInfo.stackSize || stackSize,
                rewardZh: cnInfo.rewardZh,
                rewardEn,
              });
            }
          }
        }
      } catch {
        // ignore divination card metadata error
      }

      zhDictSynced = true;
      console.log(
        `Built PoE1 Chinese dictionary: ${zhNameMap.size} names, ${baseTypeZhMap.size} baseTypes, ${mutatedModZhMap.size} mutatedMods from poedb.tw`
      );
    } finally {
      zhDictPromise = null;
    }
  })();

  return zhDictPromise;
}

async function ensurePoe2ZhDictionary(): Promise<void> {
  if (poe2ZhDictSynced) return;
  if (poe2ZhDictPromise) return poe2ZhDictPromise;

  const POE2DB_BASE = POEDB_BASE_BY_GAME.poe2;

  poe2ZhDictPromise = (async () => {
    try {
      const econCats = [
        'Economy_Currency',
        'Economy_Fragments',
        'Economy_Ritual',
        'Economy_Essences',
        'Economy_Breach',
        'Economy_Delirium',
        'Economy_Expedition',
        'Economy_Runes',
        'Economy_Soul_Cores',
        'Economy_Idols',
        'Economy_Uncut_Gems',
        'Economy_Abyss',
        'Economy_Gems',
        'Economy_Atziris_Temple',
      ];

      const rowRegex =
        /<tr><td><div class="d-flex justify-content-between align-items-center"><a href="(Economy_[^"]+)"><img[^>]+src="([^"]+)"[^>]*\/>([\s\S]*?)<\/a>/gi;

      const batchSize = 5;
      for (let i = 0; i < econCats.length; i += batchSize) {
        const batch = econCats.slice(i, i + batchSize);
        await Promise.all(
          batch.map(async (cat) => {
            try {
              const [cnRes, usRes] = await Promise.all([
                fetch(`${POE2DB_BASE}/cn/${cat}`, { headers: { 'User-Agent': 'Mozilla/5.0' } }),
                fetch(`${POE2DB_BASE}/us/${cat}`, { headers: { 'User-Agent': 'Mozilla/5.0' } }),
              ]);
              if (!cnRes.ok || !usRes.ok) return;
              const [cnHtml, usHtml] = await Promise.all([cnRes.text(), usRes.text()]);

              const slugZh = new Map<string, string>();
              for (const m of cnHtml.matchAll(rowRegex)) {
                const name = decodeHtmlEntities(m[3].replace(/<[^>]+>/g, ''));
                if (name) slugZh.set(m[1].trim(), name);
              }
              for (const m of usHtml.matchAll(rowRegex)) {
                const slug = m[1].trim();
                const en = decodeHtmlEntities(m[3].replace(/<[^>]+>/g, '')).toLowerCase();
                const zh = slugZh.get(slug);
                if (en && zh) {
                  poe2ZhNameMap.set(en, zh);
                }
              }
            } catch {
              // ignore individual table error
            }
          })
        );
      }

      // Also fetch PoE 2 Unique items and their baseTypes from poe2db.tw/Unique_item
      try {
        const [cnUniRes, usUniRes] = await Promise.all([
          fetch(`${POE2DB_BASE}/cn/Unique_item`, { headers: { 'User-Agent': 'Mozilla/5.0' } }),
          fetch(`${POE2DB_BASE}/us/Unique_item`, { headers: { 'User-Agent': 'Mozilla/5.0' } }),
        ]);
        if (cnUniRes.ok && usUniRes.ok) {
          const [cnUniHtml, usUniHtml] = await Promise.all([cnUniRes.text(), usUniRes.text()]);
          const uniqueSpanRe =
            /href="(?:\/(?:cn|us)\/)?([^"#?]+)"[^>]*>\s*<span class="uniqueName">([^<]+)<\/span>/gi;
          const uniqueInlineRe =
            /<a[^>]*class="[^"]*uniqueitem[^"]*"[^>]*href="(?:\/(?:cn|us)\/)?([^"#?]+)"[^>]*>([^<]+)<\/a>/gi;
          const slugZh = new Map<string, string>();
          for (const re of [uniqueSpanRe, uniqueInlineRe]) {
            for (const m of cnUniHtml.matchAll(re)) {
              const slug = m[1].trim();
              const name = decodeHtmlEntities(m[2]);
              if (slug && name) slugZh.set(slug, name);
            }
            for (const m of usUniHtml.matchAll(re)) {
              const slug = m[1].trim();
              const en = decodeHtmlEntities(m[2]).toLowerCase();
              const zh = slugZh.get(slug);
              if (en && zh) {
                poe2ZhNameMap.set(en, zh);
              }
            }
          }

          const baseTypePairRe =
            /href="(?:\/(?:cn|us)\/)?([^"#?]+)"[^>]*>\s*<span class="uniqueName">[^<]+<\/span>\s*<span class="uniqueTypeLine">([^<]+)<\/span>/gi;
          const cnBaseBySlug = new Map<string, string>();
          for (const m of cnUniHtml.matchAll(baseTypePairRe)) {
            const slug = m[1].trim();
            const baseZh = decodeHtmlEntities(m[2]);
            if (slug && baseZh) cnBaseBySlug.set(slug, baseZh);
          }
          for (const m of usUniHtml.matchAll(baseTypePairRe)) {
            const slug = m[1].trim();
            const baseEn = decodeHtmlEntities(m[2]).toLowerCase();
            const baseZh = cnBaseBySlug.get(slug);
            if (baseEn && baseZh) poe2BaseTypeZhMap.set(baseEn, baseZh);
          }
        }
      } catch {
        // ignore Unique_item error
      }

      poe2ZhDictSynced = true;
      console.log(
        `Built PoE2 Chinese dictionary: ${poe2ZhNameMap.size} names, ${poe2BaseTypeZhMap.size} baseTypes from poe2db.tw`
      );
    } finally {
      poe2ZhDictPromise = null;
    }
  })();

  return poe2ZhDictPromise;
}

const ITEM_TYPE_ZH_MAP: Record<string, string> = {
  Belt: '腰带',
  Ring: '戒指',
  Amulet: '项链',
  'Body Armour': '胸甲',
  Helmet: '头盔',
  Boots: '鞋子',
  Gloves: '手套',
  Shield: '盾牌',
  Focus: '法器',
  Buckler: '轻盾',
  Quiver: '箭袋',
  Bow: '弓',
  Crossbow: '战弩',
  Quarterstaff: '细杖',
  Spear: '长矛',
  Flail: '链锤',
  Wand: '法杖',
  Staff: '长杖',
  Warstaff: '征战长杖',
  Dagger: '匕首',
  'Rune Dagger': '符文匕首',
  Claw: '爪',
  'Fishing Rod': '鱼竿',
  'One Hand Sword': '单手剑',
  'One Handed Sword': '单手剑',
  'Thrusting One Hand Sword': '细剑',
  'Two Hand Sword': '双手剑',
  'Two Handed Sword': '双手剑',
  'One Hand Axe': '单手斧',
  'One Handed Axe': '单手斧',
  'Two Hand Axe': '双手斧',
  'Two Handed Axe': '双手斧',
  'One Hand Mace': '单手锤',
  'One Handed Mace': '单手锤',
  'Two Hand Mace': '双手锤',
  'Two Handed Mace': '双手锤',
  Sceptre: '短杖',
  Flask: '药剂',
  'Utility Flask': '功能药剂',
  'Life Flask': '生命药剂',
  'Mana Flask': '魔力药剂',
  'Hybrid Flask': '复合药剂',
  Charm: '护符',
  Jewel: '珠宝',
  'Cluster Jewel': '星团珠宝',
  'Abyss Jewel': '深渊珠宝',
  Map: '地图',
  Talisman: '魔符',
  Relic: '圣物',
  Tablet: '碑牌',
};

const baseTypeZhMap = new Map<string, string>([
  ['map (tier 16)', '地图 (T16)'],
  ['map (tier 17)', '地图 (T17)'],
]);
const poe2BaseTypeZhMap = new Map<string, string>();
const mutatedModZhMap = new Map<string, string>();
const divCardMetaMap = new Map<string, { stackSize: string; rewardZh: string; rewardEn: string }>();
const tooltipExtraCache = new Map<
  string,
  {
    fetchedAt: number;
    etag: string;
    data: {
      baseTypeZh?: string;
      itemTypeZh?: string;
      properties: string[];
      implicitMods?: string[];
      mods: string[];
      mutatedMods?: string[];
      flavourText?: string;
      description?: string;
    };
  }
>();

function getZhName(enName: string, game: GameVersion = 'poe1'): string {
  const lower = enName.toLowerCase().trim();
  if (game === 'poe2') {
    const direct2 = poe2ZhNameMap.get(lower);
    if (direct2) return direct2;

    // Handle Uncut Gem level suffixes like "Uncut Skill Gem (Level 20)"
    const uncutMatch = enName.match(/^(Uncut (?:Skill|Spirit|Support) Gem)\s+\(Level\s+(\d+)\)$/i);
    if (uncutMatch) {
      const baseZh = poe2ZhNameMap.get(uncutMatch[1].toLowerCase()) || uncutMatch[1];
      return `${baseZh} (等级 ${uncutMatch[2]})`;
    }
    return zhNameMap.get(lower) || enName;
  }

  const direct = zhNameMap.get(lower);
  if (direct) return direct;

  if (lower.startsWith('foulborn ')) {
    const base = lower.slice('foulborn '.length).trim();
    const baseZh = zhNameMap.get(base);
    if (baseZh) return `秽生·${baseZh}`;
  }

  if (lower.startsWith('replica ')) {
    const base = lower.slice('replica '.length).trim();
    const baseZh = zhNameMap.get(base);
    if (baseZh) return `仿品·${baseZh}`;
  }

  return enName;
}



const POE1_EXCHANGE_CONFIGS = [
  { ninjaType: 'Currency', catId: 'Currency', nameEn: 'Currency', nameZh: '通货' },
  { ninjaType: 'Fragment', catId: 'Fragments', nameEn: 'Fragments & Scarabs', nameZh: '碎片与圣甲虫' },
  { ninjaType: 'Thread', catId: 'Thread', nameEn: 'Threads', nameZh: '丝线' },
  { ninjaType: 'DivinationCard', catId: 'DivinationCard', nameEn: 'Divination Cards', nameZh: '命运卡' },
  { ninjaType: 'Essence', catId: 'Essence', nameEn: 'Essences', nameZh: '精华' },
  { ninjaType: 'Fossil', catId: 'Fossil', nameEn: 'Fossils', nameZh: '化石' },
  { ninjaType: 'Resonator', catId: 'Fossil', nameEn: 'Fossils', nameZh: '化石' },
  { ninjaType: 'Oil', catId: 'Oil', nameEn: 'Oils', nameZh: '圣油' },
  { ninjaType: 'DeliriumOrb', catId: 'DeliriumOrb', nameEn: 'Delirium Orbs', nameZh: '惊悸宝珠' },
  { ninjaType: 'Omen', catId: 'Omen', nameEn: 'Omens', nameZh: '预兆' },
  { ninjaType: 'Tattoo', catId: 'Tattoo', nameEn: 'Tattoos', nameZh: '文身' },
  { ninjaType: 'Runegraft', catId: 'Runegraft', nameEn: 'Runegrafts', nameZh: '符文嵌板' },
  { ninjaType: 'AllflameEmber', catId: 'AllflameEmber', nameEn: 'Allflame Embers', nameZh: '永火余烬' },
  { ninjaType: 'Artifact', catId: 'Artifact', nameEn: 'Artifacts', nameZh: '先祖秘藏' },
];

const POE1_STASH_CONFIGS = [
  { ninjaType: 'UniqueAccessory', catId: 'Uniques', nameEn: 'Uniques', nameZh: '暗金装备', limit: 220 },
  { ninjaType: 'UniqueWeapon', catId: 'Uniques', nameEn: 'Uniques', nameZh: '暗金装备', limit: 200 },
  { ninjaType: 'UniqueArmour', catId: 'Uniques', nameEn: 'Uniques', nameZh: '暗金装备', limit: 220 },
  { ninjaType: 'UniqueFlask', catId: 'Uniques', nameEn: 'Uniques', nameZh: '暗金装备', limit: 60 },
  { ninjaType: 'UniqueJewel', catId: 'Uniques', nameEn: 'Uniques', nameZh: '暗金装备', limit: 150 },
  { ninjaType: 'UniqueMap', catId: 'Uniques', nameEn: 'Uniques', nameZh: '暗金装备', limit: 40 },
  { ninjaType: 'SkillGem', catId: 'SkillGem', nameEn: 'Skill Gems', nameZh: '技能石', limit: 200 },
  { ninjaType: 'Beast', catId: 'Beast', nameEn: 'Beasts', nameZh: '狩猎魔物', limit: 60 },
];

const POE1_CAT_ORDER = [
  'Currency',
  'Uniques',
  'DivinationCard',
  'Fragments',
  'Thread',
  'SkillGem',
  'Essence',
  'Fossil',
  'Oil',
  'DeliriumOrb',
  'Omen',
  'Tattoo',
  'Runegraft',
  'AllflameEmber',
  'Beast',
  'Artifact',
];

const POE2_EXCHANGE_CONFIGS = [
  { ninjaType: 'Currency', catId: 'Currency', nameEn: 'Currency', nameZh: '通货' },
  { ninjaType: 'Fragments', catId: 'Fragments', nameEn: 'Fragments', nameZh: '碎片' },
  { ninjaType: 'Ritual', catId: 'Ritual', nameEn: 'Omens & Ritual', nameZh: '预兆与仪式' },
  { ninjaType: 'Essences', catId: 'Essences', nameEn: 'Essences', nameZh: '精华' },
  { ninjaType: 'Runes', catId: 'Runes', nameEn: 'Runes', nameZh: '符文' },
  { ninjaType: 'SoulCores', catId: 'SoulCores', nameEn: 'Soul Cores & Talismans', nameZh: '灵魂核心与护符' },
  { ninjaType: 'Idols', catId: 'Idols', nameEn: 'Idols', nameZh: '神像' },
  { ninjaType: 'Delirium', catId: 'Delirium', nameEn: 'Delirium Emotions', nameZh: '惊悸魔药' },
  { ninjaType: 'Breach', catId: 'Breach', nameEn: 'Breach Catalysts', nameZh: '裂隙催化剂' },
  { ninjaType: 'Expedition', catId: 'Expedition', nameEn: 'Expedition', nameZh: '先祖秘藏' },
  { ninjaType: 'Abyss', catId: 'Abyss', nameEn: 'Abyss', nameZh: '深渊' },
  { ninjaType: 'UncutGems', catId: 'UncutGems', nameEn: 'Uncut Gems', nameZh: '未切割宝石' },
  { ninjaType: 'LineageSupportGems', catId: 'LineageSupportGems', nameEn: 'Lineage Supports', nameZh: '血脉辅助宝石' },
];

const POE2_STASH_CONFIGS = [
  { ninjaType: 'UniqueArmours', catId: 'Uniques', nameEn: 'Uniques', nameZh: '暗金装备', limit: 220 },
  { ninjaType: 'UniqueWeapons', catId: 'Uniques', nameEn: 'Uniques', nameZh: '暗金装备', limit: 200 },
  { ninjaType: 'UniqueAccessories', catId: 'Uniques', nameEn: 'Uniques', nameZh: '暗金装备', limit: 150 },
  { ninjaType: 'UniqueFlasks', catId: 'Uniques', nameEn: 'Uniques', nameZh: '暗金装备', limit: 60 },
  { ninjaType: 'UniqueCharms', catId: 'Uniques', nameEn: 'Uniques', nameZh: '暗金装备', limit: 60 },
  { ninjaType: 'UniqueJewels', catId: 'Uniques', nameEn: 'Uniques', nameZh: '暗金装备', limit: 100 },
  { ninjaType: 'UniqueSanctumRelics', catId: 'Uniques', nameEn: 'Uniques', nameZh: '暗金装备', limit: 40 },
  { ninjaType: 'UniqueTablets', catId: 'Uniques', nameEn: 'Uniques', nameZh: '暗金装备', limit: 40 },
];

const POE2_CAT_ORDER = [
  'Currency',
  'Uniques',
  'Fragments',
  'Ritual',
  'Essences',
  'Runes',
  'SoulCores',
  'Idols',
  'Delirium',
  'Breach',
  'Expedition',
  'Abyss',
  'UncutGems',
  'LineageSupportGems',
];

const CACHE_ROOT_DIR = path.resolve(process.cwd(), '.cache');
const ICON_CACHE_DIR = path.join(CACHE_ROOT_DIR, 'icons');
const ICON_URL_MAP_PATH = path.join(CACHE_ROOT_DIR, 'icon-url-map.json');
const ICON_MEMORY_CACHE_MAX = 500;

try {
  fs.mkdirSync(ICON_CACHE_DIR, { recursive: true });
} catch (err) {
  console.warn('Unable to initialize local icon cache directory:', err);
}

const itemIconUrlMap = new Map<string, string>();
try {
  if (fs.existsSync(ICON_URL_MAP_PATH)) {
    const raw = JSON.parse(fs.readFileSync(ICON_URL_MAP_PATH, 'utf8'));
    if (raw && typeof raw === 'object') {
      for (const [k, v] of Object.entries(raw)) {
        if (typeof v === 'string' && v) itemIconUrlMap.set(k, v);
      }
      console.log(`Loaded ${itemIconUrlMap.size} cached icon URLs from local disk`);
    }
  }
} catch (err) {
  console.warn('Failed to load local icon URL cache:', err);
}

let iconMapSaveTimer: NodeJS.Timeout | null = null;
function scheduleSaveIconUrlMap() {
  if (iconMapSaveTimer) return;
  iconMapSaveTimer = setTimeout(async () => {
    iconMapSaveTimer = null;
    try {
      await fsp.mkdir(CACHE_ROOT_DIR, { recursive: true });
      const obj = Object.fromEntries(itemIconUrlMap.entries());
      const tmpPath = `${ICON_URL_MAP_PATH}.tmp`;
      await fsp.writeFile(tmpPath, JSON.stringify(obj), 'utf8');
      await fsp.rename(tmpPath, ICON_URL_MAP_PATH);
    } catch (err) {
      console.warn('Failed to persist local icon URL map:', err);
    }
  }, 1500);
  iconMapSaveTimer.unref?.();
}

function resolveIconUrl(rawImage: string): string {
  if (!rawImage) return '';
  return rawImage.startsWith('http') ? rawImage : `https://web.poecdn.com${rawImage}`;
}

function resolveCachedItemIcon(
  game: GameVersion,
  itemId: string,
  nameEn: string,
  rawImage: string
): string {
  const resolved = resolveIconUrl(rawImage);
  const idKey = `${game}::${itemId}`;
  const nameKey = `${game}::name::${nameEn.toLowerCase().trim()}`;

  if (resolved) {
    if (itemIconUrlMap.get(idKey) !== resolved || itemIconUrlMap.get(nameKey) !== resolved) {
      itemIconUrlMap.set(idKey, resolved);
      itemIconUrlMap.set(nameKey, resolved);
      scheduleSaveIconUrlMap();
    }
    return resolved;
  }

  return itemIconUrlMap.get(idKey) || itemIconUrlMap.get(nameKey) || '';
}

interface CachedIconEntry {
  buffer: Buffer;
  contentType: string;
}

const iconMemCache = new Map<string, CachedIconEntry>();
const iconInflight = new Map<string, Promise<CachedIconEntry>>();
const iconPrewarmQueue: string[] = [];
const iconPrewarmQueued = new Set<string>();
let iconPrewarmRunning = false;

function getIconCachePaths(url: string) {
  const hash = crypto.createHash('sha256').update(url).digest('hex');
  return {
    binPath: path.join(ICON_CACHE_DIR, `${hash}.bin`),
    metaPath: path.join(ICON_CACHE_DIR, `${hash}.json`),
  };
}

function putIconMemCache(url: string, entry: CachedIconEntry) {
  if (iconMemCache.has(url)) iconMemCache.delete(url);
  iconMemCache.set(url, entry);
  if (iconMemCache.size > ICON_MEMORY_CACHE_MAX) {
    const oldestKey = iconMemCache.keys().next().value;
    if (oldestKey) iconMemCache.delete(oldestKey);
  }
}

const MAX_ICON_BYTES = 2 * 1024 * 1024;
const ALLOWED_ICON_MIME_RE = /^image\/(png|webp|jpeg|jpg|gif|avif|x-icon|vnd\.microsoft\.icon)\b/i;

function isAllowedIconUrl(rawUrl: string): string | null {
  if (!rawUrl || rawUrl.length > 1000) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (!ALLOWED_ICON_HOSTS.has(parsed.hostname)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

async function fetchAllowedIconWithRedirects(initialUrl: string): Promise<Response> {
  let currentUrl = initialUrl;
  for (let hop = 0; hop < 3; hop++) {
    const res = await fetch(currentUrl, {
      headers: {
        'User-Agent': POE_NINJA_USER_AGENT,
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) throw new Error('Redirect without location');
      const resolved = new URL(loc, currentUrl).toString();
      const allowedNext = isAllowedIconUrl(resolved);
      if (!allowedNext) {
        throw new Error('Blocked icon redirect to disallowed host');
      }
      currentUrl = allowedNext;
      continue;
    }
    return res;
  }
  throw new Error('Too many icon redirects');
}

async function getOrFetchIcon(
  rawUrl: string
): Promise<CachedIconEntry & { fromCache: boolean }> {
  const normalizedUrl = isAllowedIconUrl(rawUrl);
  if (!normalizedUrl) {
    throw new Error('Invalid or disallowed icon URL');
  }

  const memHit = iconMemCache.get(normalizedUrl);
  if (memHit) {
    putIconMemCache(normalizedUrl, memHit);
    return { ...memHit, fromCache: true };
  }

  const { binPath, metaPath } = getIconCachePaths(normalizedUrl);
  try {
    const [bin, metaRaw] = await Promise.all([
      fsp.readFile(binPath),
      fsp.readFile(metaPath, 'utf8'),
    ]);
    if (bin.length > 0) {
      const meta = JSON.parse(metaRaw);
      const entry: CachedIconEntry = {
        buffer: bin,
        contentType: typeof meta?.contentType === 'string' ? meta.contentType : 'image/png',
      };
      putIconMemCache(normalizedUrl, entry);
      return { ...entry, fromCache: true };
    }
  } catch {
    // Disk cache miss; fetch upstream below
  }

  const existingInflight = iconInflight.get(normalizedUrl);
  if (existingInflight) {
    const res = await existingInflight;
    return { ...res, fromCache: false };
  }

  const fetchTask = (async (): Promise<CachedIconEntry> => {
    const imgRes = await fetchAllowedIconWithRedirects(normalizedUrl);
    if (!imgRes.ok) {
      throw new Error(`Upstream icon HTTP ${imgRes.status}`);
    }
    const contentType = imgRes.headers.get('content-type') || 'image/png';
    if (!ALLOWED_ICON_MIME_RE.test(contentType)) {
      throw new Error(`Disallowed icon content-type: ${contentType}`);
    }
    const contentLen = Number(imgRes.headers.get('content-length') || 0);
    if (contentLen > MAX_ICON_BYTES) {
      throw new Error('Icon exceeds max allowed size');
    }
    const buffer = Buffer.from(await imgRes.arrayBuffer());
    if (buffer.length === 0 || buffer.length > MAX_ICON_BYTES) {
      throw new Error('Invalid icon payload size');
    }

    const entry: CachedIconEntry = { buffer, contentType };
    putIconMemCache(normalizedUrl, entry);

    try {
      await fsp.mkdir(ICON_CACHE_DIR, { recursive: true });
      await Promise.all([
        fsp.writeFile(binPath, buffer),
        fsp.writeFile(
          metaPath,
          JSON.stringify({ url: normalizedUrl, contentType, cachedAt: Date.now() }),
          'utf8'
        ),
      ]);
    } catch (writeErr) {
      console.warn('Failed to write icon to local disk cache:', writeErr);
    }

    return entry;
  })();

  iconInflight.set(normalizedUrl, fetchTask);
  try {
    const entry = await fetchTask;
    return { ...entry, fromCache: false };
  } finally {
    iconInflight.delete(normalizedUrl);
  }
}

async function runIconPrewarmWorker() {
  if (iconPrewarmRunning) return;
  iconPrewarmRunning = true;
  const CONCURRENCY = 3;

  try {
    while (iconPrewarmQueue.length > 0) {
      const batch = iconPrewarmQueue.splice(0, CONCURRENCY);
      await Promise.all(
        batch.map(async (url) => {
          try {
            await getOrFetchIcon(url);
          } catch {
            // Skip transient upstream failures silently during background warming
          } finally {
            iconPrewarmQueued.delete(url);
          }
        })
      );
      if (iconPrewarmQueue.length > 0) {
        await sleep(40);
      }
    }
  } finally {
    iconPrewarmRunning = false;
  }
}

function enqueueIconsForLocalCache(urls: Array<string | undefined>) {
  for (const raw of urls) {
    if (!raw) continue;
    const normalized = isAllowedIconUrl(raw);
    if (!normalized) continue;
    if (iconMemCache.has(normalized) || iconPrewarmQueued.has(normalized)) continue;
    const { binPath } = getIconCachePaths(normalized);
    if (fs.existsSync(binPath)) continue;
    iconPrewarmQueued.add(normalized);
    iconPrewarmQueue.push(normalized);
  }
  if (iconPrewarmQueue.length > 0) {
    runIconPrewarmWorker().catch(() => {});
  }
}

async function syncLeagueFromNinja(
  game: GameVersion,
  league: string,
  force = false
): Promise<LeagueMarketCache & { fromCooldown?: boolean }> {
  const cacheKey = makeCacheKey(game, league);
  const ttlMs = CACHE_TTL_MS_BY_GAME[game];
  const existing = leagueMarketCaches.get(cacheKey);

  if (!force && existing && Date.now() - existing.fetchedAt < ttlMs) {
    return existing;
  }

  // Enforce cooldown on manual refresh so upstream poe.ninja is never hammered
  if (force && existing && Date.now() - existing.fetchedAt < SYNC_COOLDOWN_MS) {
    return { ...existing, fromCooldown: true };
  }

  const inProgress = leagueSyncPromises.get(cacheKey);
  if (inProgress) {
    return inProgress;
  }

  const task = (async () => {
    try {
      if (game === 'poe2') {
        await ensurePoe2ZhDictionary();
      } else {
        await ensureZhDictionary();
      }

      const ninjaBase = getNinjaBase(game);
      const allItems: PoEItem[] = [];
      const seenIds = new Set<string>();
      const categoryCounts = new Map<string, { nameEn: string; nameZh: string; icon: string; count: number }>();

      let divineChaosPrice = game === 'poe2' ? 7 : 171.2;
      let divineExaltedPrice = game === 'poe2' ? 500 : 12;
      let divineChange = 0;
      let divineIcon =
        'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQ3VycmVuY3lNb2RWYWx1ZXMiLCJzY2FsZSI6MX1d/ec48896769/CurrencyModValues.png';
      let exaltedIcon =
        'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQ3VycmVuY3lBZGRNb2RUb1JhcmUiLCJzY2FsZSI6MX1d/b102771c23/CurrencyAddModToRare.png';
      let chaosIcon =
        'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQ3VycmVuY3lSZXJvbGxSYXJlIiwic2NhbGUiOjF9XQ/46a2347805/CurrencyRerollRare.png';

      if (game === 'poe2') {
        // Fetch Currency first so divineExaltedPrice & divineChaosPrice are known for all categories
        const [currencyCfg, ...restConfigs] = POE2_EXCHANGE_CONFIGS;

        const convertPrimaryToDivine = (
          pv: number,
          primaryCurr: string,
          rates: Record<string, number>
        ): number => {
          if (!Number.isFinite(pv) || pv <= 0) return 0;
          if (primaryCurr === 'chaos') {
            if (rates.divine && rates.divine > 0) return pv * rates.divine;
            return divineChaosPrice > 0 ? pv / divineChaosPrice : 0;
          }
          if (primaryCurr === 'exalted') {
            if (rates.divine && rates.divine > 0) return pv * rates.divine;
            return divineExaltedPrice > 0 ? pv / divineExaltedPrice : 0;
          }
          return pv;
        };

        const currencyUrl = `${ninjaBase}/economy/exchange/current/overview?league=${encodeURIComponent(league)}&type=${currencyCfg.ninjaType}`;
        const currencyData = await fetchNinjaJson<any>(currencyUrl, ttlMs);
        const currPrimary: string = currencyData.core?.primary || 'divine';
        const currRates: Record<string, number> = currencyData.core?.rates || {};
        let hasExaltedRate = false;

        if (currPrimary === 'divine') {
          if (currRates.exalted && currRates.exalted > 0) {
            divineExaltedPrice = Math.round(currRates.exalted * 100) / 100;
            hasExaltedRate = true;
          }
          if (currRates.chaos && currRates.chaos > 0) {
            divineChaosPrice = Math.round(currRates.chaos * 100) / 100;
          }
        } else if (currPrimary === 'chaos') {
          if (currRates.divine && currRates.divine > 0) {
            divineChaosPrice = Math.round((1 / currRates.divine) * 100) / 100;
          }
          if (currRates.exalted && currRates.exalted > 0 && divineChaosPrice > 0) {
            divineExaltedPrice = Math.round(currRates.exalted * divineChaosPrice * 100) / 100;
            hasExaltedRate = true;
          }
        } else if (currPrimary === 'exalted') {
          if (currRates.divine && currRates.divine > 0) {
            divineExaltedPrice = Math.round((1 / currRates.divine) * 100) / 100;
            hasExaltedRate = true;
          }
          if (currRates.chaos && currRates.chaos > 0 && divineExaltedPrice > 0) {
            divineChaosPrice = Math.round(currRates.chaos * divineExaltedPrice * 100) / 100;
          }
        }

        // Some HC leagues omit exalted from Currency core.rates; peek UniqueArmours (cached for later)
        if (!hasExaltedRate) {
          try {
            const armourUrl = `${ninjaBase}/economy/stash/current/item/overview?league=${encodeURIComponent(league)}&type=UniqueArmours`;
            const armourData = await fetchNinjaJson<any>(armourUrl, ttlMs);
            const armRates: Record<string, number> = armourData.core?.rates || {};
            if (armRates.exalted && armRates.exalted > 0) {
              divineExaltedPrice = Math.round(armRates.exalted * 100) / 100;
              hasExaltedRate = true;
            }
          } catch {
            // keep fallback divineExaltedPrice
          }
        }

        const processPoe2ExchangeData = (
          cfg: (typeof POE2_EXCHANGE_CONFIGS)[number],
          data: any
        ) => {
          const coreItems: any[] = data.core?.items || [];
          const rates: Record<string, number> = data.core?.rates || {};
          const primaryCurr: string = data.core?.primary || 'divine';
          const lines: any[] = data.lines || [];
          const itemsMeta: any[] = data.items || [];

          if (cfg.ninjaType === 'Currency') {
            const divCore = coreItems.find((c) => c.id === 'divine');
            const exCore = coreItems.find((c) => c.id === 'exalted');
            const chaosCore = coreItems.find((c) => c.id === 'chaos');

            if (divCore?.image) divineIcon = resolveIconUrl(divCore.image);
            if (exCore?.image) exaltedIcon = resolveIconUrl(exCore.image);
            if (chaosCore?.image) chaosIcon = resolveIconUrl(chaosCore.image);
          }

          const metaMap = new Map<string, any>();
          for (const m of itemsMeta) {
            metaMap.set(m.id, m);
          }

          for (const line of lines) {
            const meta = metaMap.get(line.id);
            if (!meta) continue;
            const detailsId = meta.detailsId || line.id;
            const itemId = `exchange:${cfg.ninjaType}:${detailsId}`;
            if (seenIds.has(itemId)) continue;
            seenIds.add(itemId);

            const nameEn = meta.name || line.id;
            const iconUrl = resolveCachedItemIcon('poe2', itemId, nameEn, meta.image || '');
            const rawDiv = convertPrimaryToDivine(Number(line.primaryValue || 0), primaryCurr, rates);
            const divinePrice = roundPriceVal(rawDiv, 6, 4, 0.01);
            const exaltedPrice =
              line.id === 'exalted'
                ? 1
                : roundPriceVal(rawDiv * divineExaltedPrice, 4, 2, 0.1);
            const chaosPrice =
              line.id === 'chaos'
                ? 1
                : roundPriceVal(rawDiv * divineChaosPrice, 4, 2, 0.1);

            if (line.id === 'divine') {
              divineChange = Math.round((line.sparkline?.totalChange || 0) * 10) / 10;
              if (iconUrl) divineIcon = iconUrl;
            } else if (line.id === 'exalted' && iconUrl) {
              exaltedIcon = iconUrl;
            } else if (line.id === 'chaos' && iconUrl) {
              chaosIcon = iconUrl;
            }

            const useDivine = divinePrice >= 1 && line.id !== 'divine';
            const displayUnit: 'divine' | 'exalted' = useDivine ? 'divine' : 'exalted';
            const displayValue = useDivine ? roundPriceVal(rawDiv, 4, 2, 0.1) : exaltedPrice;

            const nameZh = getZhName(nameEn, 'poe2');
            const volumeDiv = convertPrimaryToDivine(
              Number(line.volumePrimaryValue || 0),
              primaryCurr,
              rates
            );
            const volumeExalted = Math.round(volumeDiv * divineExaltedPrice);

            allItems.push({
              id: itemId,
              game: 'poe2',
              ninjaSource: 'exchange',
              ninjaType: cfg.ninjaType,
              detailsId,
              nameEn,
              nameZh,
              category: cfg.catId,
              categoryEn: cfg.nameEn,
              categoryZh: cfg.nameZh,
              icon: iconUrl,
              chaosPrice,
              divinePrice,
              displayUnit,
              displayValue,
              changePercent: Math.round((line.sparkline?.totalChange || 0) * 10) / 10,
              sparklineData: Array.isArray(line.sparkline?.data) ? line.sparkline.data : [],
              volume: volumeExalted,
              volumeUnit: 'exalted',
              source: 'poe.ninja PoE2 API',
              details: {
                exaltedPrice,
                maxVolumeCurrency: line.maxVolumeCurrency,
                maxVolumeRate: line.maxVolumeRate,
              },
            });

            const catEntry = categoryCounts.get(cfg.catId) || {
              nameEn: cfg.nameEn,
              nameZh: cfg.nameZh,
              icon: iconUrl,
              count: 0,
            };
            catEntry.count++;
            categoryCounts.set(cfg.catId, catEntry);
          }
        };

        processPoe2ExchangeData(currencyCfg, currencyData);

        const processPoe2ExchangeConfig = async (cfg: (typeof POE2_EXCHANGE_CONFIGS)[number]) => {
          try {
            const url = `${ninjaBase}/economy/exchange/current/overview?league=${encodeURIComponent(league)}&type=${cfg.ninjaType}`;
            const data = await fetchNinjaJson<any>(url, ttlMs);
            processPoe2ExchangeData(cfg, data);
          } catch (err) {
            console.error(`poe.ninja PoE2 exchange ${cfg.ninjaType} error:`, err);
          }
        };

        for (let i = 0; i < restConfigs.length; i += NINJA_MAX_CONCURRENCY) {
          const batch = restConfigs.slice(i, i + NINJA_MAX_CONCURRENCY);
          await Promise.all(batch.map(processPoe2ExchangeConfig));
        }

        // Fetch PoE2 Unique items (stash endpoints with plural types)
        for (let i = 0; i < POE2_STASH_CONFIGS.length; i += NINJA_MAX_CONCURRENCY) {
          const batch = POE2_STASH_CONFIGS.slice(i, i + NINJA_MAX_CONCURRENCY);
          await Promise.all(
            batch.map(async (cfg) => {
              try {
                const url = `${ninjaBase}/economy/stash/current/item/overview?league=${encodeURIComponent(league)}&type=${cfg.ninjaType}`;
                const data = await fetchNinjaJson<any>(url, ttlMs);
                const stashPrimary: string = data.core?.primary || 'divine';
                const stashRates: Record<string, number> = data.core?.rates || {};
                const rawLines: any[] = (data.lines || [])
                  .filter((l: any) => {
                    const pv = Number(l.primaryValue || 0);
                    const listings = Number(l.listingCount || l.count || 0);
                    if (pv <= 0 || listings <= 0) return false;
                    const estDiv = convertPrimaryToDivine(pv, stashPrimary, stashRates);
                    // Exclude extreme single-listing price manipulation outliers (e.g. 43M div)
                    if (listings < 2 && estDiv > 10000) return false;
                    return true;
                  })
                  .sort((a: any, b: any) => (b.primaryValue || 0) - (a.primaryValue || 0))
                  .slice(0, cfg.limit);

                for (const line of rawLines) {
                  const itemId = `stash:${cfg.ninjaType}:${line.id}`;
                  if (seenIds.has(itemId)) continue;
                  seenIds.add(itemId);

                  const rawDiv = convertPrimaryToDivine(
                    Number(line.primaryValue || 0),
                    stashPrimary,
                    stashRates
                  );
                  const divinePrice = roundPriceVal(rawDiv, 6, 4, 0.01);
                  const exaltedPrice = roundPriceVal(rawDiv * divineExaltedPrice, 4, 2, 0.1);
                  const chaosPrice = roundPriceVal(rawDiv * divineChaosPrice, 4, 2, 0.1);

                  const useDivine = divinePrice >= 1;
                  const displayUnit: 'divine' | 'exalted' = useDivine ? 'divine' : 'exalted';
                  const displayValue = useDivine ? roundPriceVal(rawDiv, 4, 2, 0.1) : exaltedPrice;

                  const nameEn = line.name || 'Unknown';
                  const baseZh = getZhName(nameEn, 'poe2');
                  const rawBaseType = line.baseType ? String(line.baseType) : undefined;
                  const isRunemastered = Boolean(rawBaseType && /^runemastered\s+/i.test(rawBaseType));
                  const suffix = line.variant
                    ? ` (${line.variant})`
                    : isRunemastered
                    ? ' (Runemastered)'
                    : '';
                  const zhSuffix = line.variant
                    ? ` (${line.variant})`
                    : isRunemastered
                    ? ' (符文大师)'
                    : '';
                  const nameZh = baseZh + zhSuffix;
                  const fullNameEn = nameEn + suffix;

                  let resolvedBaseZh: string | undefined;
                  if (rawBaseType) {
                    const lowerBase = rawBaseType.toLowerCase().trim();
                    resolvedBaseZh = poe2BaseTypeZhMap.get(lowerBase);
                    if (!resolvedBaseZh && isRunemastered) {
                      const strippedBase = lowerBase.replace(/^runemastered\s+/i, '').trim();
                      const strippedZh = poe2BaseTypeZhMap.get(strippedBase);
                      if (strippedZh) resolvedBaseZh = `符文大师·${strippedZh}`;
                    }
                  }

                  const cleanedCategory = line.category ? cleanPoe2Markup(String(line.category)) : undefined;
                  const iconUrl = resolveCachedItemIcon('poe2', itemId, fullNameEn, line.icon || '');

                  const cleanMods = (arr: any) =>
                    Array.isArray(arr)
                      ? arr.map((m: any) => ({ ...m, text: cleanPoe2Markup(String(m.text || '')) }))
                      : undefined;

                  allItems.push({
                    id: itemId,
                    game: 'poe2',
                    ninjaSource: 'stash',
                    ninjaType: cfg.ninjaType,
                    detailsId: line.detailsId || String(line.id),
                    stashId: line.id,
                    nameEn: fullNameEn,
                    nameZh,
                    variant: line.variant,
                    baseType: rawBaseType,
                    category: cfg.catId,
                    categoryEn: cfg.nameEn,
                    categoryZh: cfg.nameZh,
                    icon: iconUrl,
                    chaosPrice,
                    divinePrice,
                    displayUnit,
                    displayValue,
                    changePercent: Math.round((line.sparkLine?.totalChange || 0) * 10) / 10,
                    sparklineData: Array.isArray(line.sparkLine?.data) ? line.sparkLine.data : [],
                    volume: line.listingCount || line.count || 0,
                    volumeUnit: 'exalted',
                    source: 'poe.ninja PoE2 API',
                    details: {
                      rawName: nameEn,
                      itemType: cleanedCategory,
                      itemTypeZh: cleanedCategory
                        ? ITEM_TYPE_ZH_MAP[cleanedCategory] || cleanedCategory
                        : undefined,
                      baseTypeZh: resolvedBaseZh,
                      levelRequired: line.levelRequired,
                      corrupted: line.corrupted === true ? true : undefined,
                      exaltedPrice,
                      implicitModifiers: cleanMods(line.implicitModifiers),
                      explicitModifiers: cleanMods(line.explicitModifiers),
                      flavourText: line.flavourText ? String(line.flavourText) : undefined,
                    },
                  });

                  const catEntry = categoryCounts.get(cfg.catId) || {
                    nameEn: cfg.nameEn,
                    nameZh: cfg.nameZh,
                    icon: iconUrl,
                    count: 0,
                  };
                  catEntry.count++;
                  categoryCounts.set(cfg.catId, catEntry);
                }
              } catch (err) {
                console.error(`poe.ninja PoE2 stash ${cfg.ninjaType} error:`, err);
              }
            })
          );
        }

        const categories: PoECategory[] = [];
        for (const catId of POE2_CAT_ORDER) {
          const entry = categoryCounts.get(catId);
          if (entry && entry.count > 0) {
            categories.push({
              id: catId,
              nameEn: entry.nameEn,
              nameZh: entry.nameZh,
              icon: entry.icon,
              count: entry.count,
            });
          }
        }

        const result: LeagueMarketCache = {
          game: 'poe2',
          fetchedAt: Date.now(),
          divineChaosPrice,
          divineExaltedPrice,
          divineChange,
          divineIcon,
          exaltedIcon,
          chaosIcon,
          categories,
          items: allItems,
        };
        leagueMarketCaches.set(cacheKey, result);
        enqueueIconsForLocalCache([
          divineIcon,
          exaltedIcon,
          chaosIcon,
          ...categories.map((c) => c.icon),
          ...allItems.map((i) => i.icon),
        ]);
        console.log(
          `Synced ${allItems.length} live PoE2 poe.ninja items for "${league}" (1 div = ${divineExaltedPrice} ex / ${divineChaosPrice} c)`
        );
        return result;
      }

      // PoE 1: Fetch Currency first so divineChaosPrice is accurate, then Exchange & Stash batches (concurrency 2)
      const [poe1CurrencyCfg, ...poe1RestExchange] = POE1_EXCHANGE_CONFIGS;

      const processPoe1Exchange = async (cfg: (typeof POE1_EXCHANGE_CONFIGS)[number]) => {
        try {
          const url = `${ninjaBase}/economy/exchange/current/overview?league=${encodeURIComponent(league)}&type=${cfg.ninjaType}`;
          const data = await fetchNinjaJson<any>(url, ttlMs);
          const coreItems: any[] = data.core?.items || [];
          const rates: Record<string, number> = data.core?.rates || {};
          const lines: any[] = data.lines || [];
          const itemsMeta: any[] = data.items || [];

          if (cfg.ninjaType === 'Currency') {
            const chaosCore = coreItems.find((c) => c.id === 'chaos');
            const divCore = coreItems.find((c) => c.id === 'divine');
            if (chaosCore?.image) chaosIcon = resolveIconUrl(chaosCore.image);
            if (divCore?.image) divineIcon = resolveIconUrl(divCore.image);
            if (rates.divine && rates.divine > 0) {
              divineChaosPrice = Math.round((1 / rates.divine) * 100) / 100;
            }
          }

          const metaMap = new Map<string, any>();
          for (const m of itemsMeta) {
            metaMap.set(m.id, m);
          }

          for (const line of lines) {
            const meta = metaMap.get(line.id);
            if (!meta) continue;
            const detailsId = meta.detailsId || line.id;
            const itemId = `exchange:${cfg.ninjaType}:${detailsId}`;
            if (seenIds.has(itemId)) continue;
            seenIds.add(itemId);

            const divCardFallback =
              cfg.ninjaType === 'DivinationCard'
                ? 'https://web.poecdn.com/image/Art/2DItems/Divination/InventoryIcon.png'
                : '';
            const nameEn = meta.name || line.id;
            const iconUrl = resolveCachedItemIcon('poe1', itemId, nameEn, meta.image || divCardFallback);

            const chaosPrice = Math.round((line.primaryValue || 0) * 100) / 100;
            const divinePrice =
              divineChaosPrice > 0
                ? Math.round((chaosPrice / divineChaosPrice) * 1000) / 1000
                : 0;

            if (line.id === 'divine') {
              divineChaosPrice = chaosPrice || divineChaosPrice;
              divineChange = Math.round((line.sparkline?.totalChange || 0) * 10) / 10;
              if (iconUrl) divineIcon = iconUrl;
            }

            const useDivine = divinePrice >= 1 && line.id !== 'divine';
            const displayUnit: 'chaos' | 'divine' = useDivine ? 'divine' : 'chaos';
            const displayValue = useDivine ? Math.round(divinePrice * 100) / 100 : chaosPrice;

            const nameZh = getZhName(nameEn, 'poe1');
            const divMeta =
              cfg.ninjaType === 'DivinationCard'
                ? divCardMetaMap.get(nameEn.toLowerCase().trim())
                : undefined;

            allItems.push({
              id: itemId,
              game: 'poe1',
              ninjaSource: 'exchange',
              ninjaType: cfg.ninjaType,
              detailsId,
              nameEn,
              nameZh,
              category: cfg.catId,
              categoryEn: cfg.nameEn,
              categoryZh: cfg.nameZh,
              icon: iconUrl,
              chaosPrice,
              divinePrice,
              displayUnit,
              displayValue,
              changePercent: Math.round((line.sparkline?.totalChange || 0) * 10) / 10,
              sparklineData: Array.isArray(line.sparkline?.data) ? line.sparkline.data : [],
              volume: Math.round(line.volumePrimaryValue || 0),
              volumeUnit: 'chaos',
              source: 'poe.ninja API',
              details: {
                maxVolumeCurrency: line.maxVolumeCurrency,
                maxVolumeRate: line.maxVolumeRate,
                stackSize: divMeta?.stackSize,
                rewardText: divMeta?.rewardZh,
                rewardTextEn: divMeta?.rewardEn,
              },
            });

            const catEntry = categoryCounts.get(cfg.catId) || {
              nameEn: cfg.nameEn,
              nameZh: cfg.nameZh,
              icon: iconUrl,
              count: 0,
            };
            catEntry.count++;
            categoryCounts.set(cfg.catId, catEntry);
          }
        } catch (err) {
          console.error(`poe.ninja exchange ${cfg.ninjaType} error:`, err);
        }
      };

      await processPoe1Exchange(poe1CurrencyCfg);
      for (let i = 0; i < poe1RestExchange.length; i += NINJA_MAX_CONCURRENCY) {
        const batch = poe1RestExchange.slice(i, i + NINJA_MAX_CONCURRENCY);
        await Promise.all(batch.map(processPoe1Exchange));
      }

      for (let i = 0; i < POE1_STASH_CONFIGS.length; i += NINJA_MAX_CONCURRENCY) {
        const batch = POE1_STASH_CONFIGS.slice(i, i + NINJA_MAX_CONCURRENCY);
        await Promise.all(
          batch.map(async (cfg) => {
            try {
              const url = `${ninjaBase}/economy/stash/current/item/overview?league=${encodeURIComponent(league)}&type=${cfg.ninjaType}`;
              const data = await fetchNinjaJson<any>(url, ttlMs);
              const rawLines: any[] = (data.lines || [])
                .filter((l: any) => (l.chaosValue || 0) > 0 && (l.count || 0) > 0)
                .sort((a: any, b: any) => (b.chaosValue || 0) - (a.chaosValue || 0))
                .slice(0, cfg.limit);

              for (const line of rawLines) {
                const itemId = `stash:${cfg.ninjaType}:${line.id}`;
                if (seenIds.has(itemId)) continue;
                seenIds.add(itemId);

                const chaosPrice = Math.round((line.chaosValue || 0) * 100) / 100;
                const divinePrice =
                  typeof line.divineValue === 'number'
                    ? Math.round(line.divineValue * 1000) / 1000
                    : Math.round((chaosPrice / divineChaosPrice) * 1000) / 1000;

                const useDivine = divinePrice >= 1;
                const displayUnit: 'chaos' | 'divine' = useDivine ? 'divine' : 'chaos';
                const displayValue = useDivine ? Math.round(divinePrice * 100) / 100 : chaosPrice;

                const nameEn = line.name || 'Unknown';
                const baseZh = getZhName(nameEn, 'poe1');
                const suffix =
                  line.links && line.links >= 5
                    ? ` (${line.links}L)`
                    : line.variant
                    ? ` (${line.variant})`
                    : '';
                const nameZh = baseZh + suffix;
                const fullNameEn = nameEn + suffix;

                const iconUrl = resolveCachedItemIcon('poe1', itemId, fullNameEn, line.icon || '');

                allItems.push({
                  id: itemId,
                  game: 'poe1',
                  ninjaSource: 'stash',
                  ninjaType: cfg.ninjaType,
                  detailsId: line.detailsId || String(line.id),
                  stashId: line.id,
                  nameEn: fullNameEn,
                  nameZh,
                  variant: line.variant,
                  baseType: line.baseType,
                  links: line.links,
                  category: cfg.catId,
                  categoryEn: cfg.nameEn,
                  categoryZh: cfg.nameZh,
                  icon: iconUrl,
                  chaosPrice,
                  divinePrice,
                  displayUnit,
                  displayValue,
                  changePercent: Math.round((line.sparkLine?.totalChange || 0) * 10) / 10,
                  sparklineData: Array.isArray(line.sparkLine?.data) ? line.sparkLine.data : [],
                  volume: line.listingCount || line.count || 0,
                  volumeUnit: 'chaos',
                  source: 'poe.ninja API',
                  details: {
                    rawName: nameEn,
                    gemKind: line.metadata?.gemKind,
                    tradeInfo: Array.isArray(line.tradeInfo) ? line.tradeInfo : undefined,
                    tradeFilter:
                      line.tradeFilter && typeof line.tradeFilter === 'object' ? line.tradeFilter : undefined,
                    itemClass: line.itemClass,
                    itemType: line.itemType,
                    itemTypeZh: line.itemType ? ITEM_TYPE_ZH_MAP[line.itemType] || line.itemType : undefined,
                    baseTypeZh: line.baseType
                      ? baseTypeZhMap.get(String(line.baseType).toLowerCase().trim()) ||
                        (cfg.ninjaType === 'Beast' ? '魔物印记' : undefined)
                      : undefined,
                    levelRequired: line.levelRequired,
                    corrupted: line.corrupted === true ? true : undefined,
                    gemLevel: line.gemLevel,
                    gemQuality: line.gemQuality,
                    exaltedPrice:
                      typeof line.exaltedValue === 'number'
                        ? Math.round(line.exaltedValue * 100) / 100
                        : undefined,
                    implicitModifiers: Array.isArray(line.implicitModifiers) ? line.implicitModifiers : undefined,
                    explicitModifiers: Array.isArray(line.explicitModifiers) ? line.explicitModifiers : undefined,
                    mutatedModifiers: Array.isArray(line.mutatedModifiers) ? line.mutatedModifiers : undefined,
                    craftedModifiers: Array.isArray(line.craftedModifiers) ? line.craftedModifiers : undefined,
                    enchantModifiers: Array.isArray(line.enchantModifiers) ? line.enchantModifiers : undefined,
                    flavourText: line.flavourText ? String(line.flavourText) : undefined,
                  },
                });

                const catEntry = categoryCounts.get(cfg.catId) || {
                  nameEn: cfg.nameEn,
                  nameZh: cfg.nameZh,
                  icon: iconUrl,
                  count: 0,
                };
                catEntry.count++;
                categoryCounts.set(cfg.catId, catEntry);
              }
            } catch (err) {
              console.error(`poe.ninja stash ${cfg.ninjaType} error:`, err);
            }
          })
        );
      }

      const categories: PoECategory[] = [];
      for (const catId of POE1_CAT_ORDER) {
        const entry = categoryCounts.get(catId);
        if (entry && entry.count > 0) {
          categories.push({
            id: catId,
            nameEn: entry.nameEn,
            nameZh: entry.nameZh,
            icon: entry.icon,
            count: entry.count,
          });
        }
      }



      const result: LeagueMarketCache = {
        game: 'poe1',
        fetchedAt: Date.now(),
        divineChaosPrice,
        divineExaltedPrice,
        divineChange,
        divineIcon,
        exaltedIcon,
        chaosIcon,
        categories,
        items: allItems,
      };
      leagueMarketCaches.set(cacheKey, result);
      enqueueIconsForLocalCache([
        divineIcon,
        exaltedIcon,
        chaosIcon,
        ...categories.map((c) => c.icon),
        ...allItems.map((i) => i.icon),
      ]);
      console.log(
        `Synced ${allItems.length} live PoE1 poe.ninja items for "${league}" (1 div = ${divineChaosPrice} c)`
      );
      return result;
    } finally {
      leagueSyncPromises.delete(cacheKey);
    }
  })();

  leagueSyncPromises.set(cacheKey, task);
  return task;
}

// Local disk + memory cached icon proxy for web.poecdn.com / cdn.poedb.tw / cdn.poe2db.tw / poe.ninja
app.get('/api/icon-proxy', async (req, res) => {
  const rawUrl = String(req.query.url || '');
  if (!rawUrl) return res.status(400).send('Missing url');

  const safeUrl = isAllowedIconUrl(rawUrl);
  if (!safeUrl) {
    return res.status(403).send('Disallowed icon url');
  }

  try {
    const { buffer, contentType, fromCache } = await getOrFetchIcon(safeUrl);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=2592000, stale-while-revalidate=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'");
    res.setHeader('X-Icon-Cache', fromCache ? 'HIT' : 'MISS');
    res.send(buffer);
  } catch (err: any) {
    console.warn('Icon proxy upstream error:', err?.message || err);
    res.status(502).send('Icon unavailable');
  }
});

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    uptimeSec: Math.round(process.uptime()),
  });
});

// Live leagues from poe.ninja index-state (supports game=poe1 | poe2)
app.get('/api/leagues', async (req, res) => {
  const game = normalizeGame(req.query.game);
  const ninjaBase = getNinjaBase(game);
  const ttlMs = CACHE_TTL_MS_BY_GAME[game];

  try {
    const cached = cachedLeaguesByGame.get(game);
    if (cached && Date.now() - cached.fetchedAt < ttlMs) {
      return res.json({
        game,
        source: `poe.ninja/${game}/api/data/index-state`,
        syncedAt: new Date(cached.fetchedAt).toISOString(),
        leagues: cached.leagues,
      });
    }

    const idx = await fetchNinjaJson<any>(`${ninjaBase}/data/index-state`, ttlMs);
    const economyLeagues: Array<{ name: string; displayName?: string }> = idx.economyLeagues || [];

    const zhMapByGame: Record<GameVersion, Record<string, string>> = {
      poe1: {
        Covens: '女巫团赛季 (Covens)',
        'Hardcore Covens': '专家女巫团 (Hardcore Covens)',
        Standard: '标准模式 (Standard)',
        Hardcore: '专家模式 (Hardcore)',
      },
      poe2: {
        'Runes of Aldur': '奥尔杜尔符文 (Runes of Aldur)',
        'HC Runes of Aldur': '专家奥尔杜尔符文 (HC Runes of Aldur)',
        'Forbidden Rites': '禁忌仪式 (Forbidden Rites)',
        'HC Forbidden Rites': '专家禁忌仪式 (HC Forbidden Rites)',
        Standard: '标准模式 (Standard)',
        Hardcore: '专家模式 (Hardcore)',
      },
    };

    let leagues = economyLeagues.map((l) => ({
      id: l.name,
      nameEn: l.displayName || l.name,
      nameZh: zhMapByGame[game][l.name] || l.displayName || l.name,
    }));

    if (leagues.length === 0) {
      leagues =
        game === 'poe2'
          ? [
              { id: 'Runes of Aldur', nameEn: 'Runes of Aldur', nameZh: '奥尔杜尔符文 (Runes of Aldur)' },
              { id: 'HC Runes of Aldur', nameEn: 'HC Runes of Aldur', nameZh: '专家奥尔杜尔符文 (HC Runes of Aldur)' },
              { id: 'Forbidden Rites', nameEn: 'Forbidden Rites', nameZh: '禁忌仪式 (Forbidden Rites)' },
              { id: 'Standard', nameEn: 'Standard', nameZh: '标准模式 (Standard)' },
              { id: 'Hardcore', nameEn: 'Hardcore', nameZh: '专家模式 (Hardcore)' },
            ]
          : [
              { id: 'Covens', nameEn: 'Covens', nameZh: '女巫团赛季 (Covens)' },
              { id: 'Hardcore Covens', nameEn: 'Hardcore Covens', nameZh: '专家女巫团 (Hardcore Covens)' },
              { id: 'Standard', nameEn: 'Standard', nameZh: '标准模式 (Standard)' },
              { id: 'Hardcore', nameEn: 'Hardcore', nameZh: '专家模式 (Hardcore)' },
            ];
    }

    cachedLeaguesByGame.set(game, { fetchedAt: Date.now(), leagues });

    res.json({
      game,
      source: `poe.ninja/${game}/api/data/index-state`,
      syncedAt: new Date().toISOString(),
      leagues,
    });
  } catch (err: any) {
    console.error('Error in /api/leagues:', err?.message || err);
    res.status(500).json({ error: 'Failed to fetch leagues' });
  }
});

app.get('/api/items', async (req, res) => {
  try {
    const game = normalizeGame(req.query.game);
    const league = sanitizeLeagueParam(req.query.league, game);
    const market = await syncLeagueFromNinja(game, league, false);

    const { category, search } = req.query;
    let filtered = [...market.items];

    if (category && category !== 'All') {
      filtered = filtered.filter(
        (i) => i.category.toLowerCase() === String(category).toLowerCase()
      );
    }

    if (search) {
      const q = String(search).slice(0, 120).toLowerCase();
      filtered = filtered.filter(
        (i) => i.nameEn.toLowerCase().includes(q) || i.nameZh.toLowerCase().includes(q)
      );
    }

    res.json({
      game,
      league,
      source: `poe.ninja ${game.toUpperCase()} API`,
      timestamp: new Date(market.fetchedAt).toISOString(),
      categories: market.categories,
      items: filtered,
    });
  } catch (err: any) {
    console.error('Error in /api/items:', err?.message || err);
    res.status(500).json({ error: 'Failed to load items' });
  }
});

// Lazy item tooltip details from poedb.tw / poe2db.tw
app.get('/api/items/:id/tooltip', async (req, res) => {
  const id = String(req.params.id || '').slice(0, 200);
  const game = normalizeGame(req.query.game);
  const league = sanitizeLeagueParam(req.query.league, game);
  const lang = req.query.lang === 'en' ? 'us' : 'cn';
  const cacheKey = `${game}::${lang}::${id}`;
  const poedbBase = POEDB_BASE_BY_GAME[game];

  const cached = tooltipExtraCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS_BY_GAME[game] * 3) {
    return sendConditionalJson(req, res, cached.data, cached.etag);
  }

  try {
    const market = await syncLeagueFromNinja(game, league, false);
    const item = market.items.find((i) => i.id === id);
    if (!item) {
      return res.json({ properties: [], mods: [] });
    }

    const mutatedMods: string[] = [];
    if (game === 'poe1' && lang === 'cn' && item.details?.mutatedModifiers?.length) {
      for (const m of item.details.mutatedModifiers) {
        const lower = m.text.toLowerCase().trim();
        const direct = mutatedModZhMap.get(lower);
        if (direct) {
          mutatedMods.push(direct);
        } else {
          const pattern = lower.replace(/\d+(?:\.\d+)?/g, '#');
          const patternZh = mutatedModZhMap.get(pattern);
          if (patternZh) {
            const nums = m.text.match(/\d+(?:\.\d+)?/g) || [];
            let idx = 0;
            mutatedMods.push(patternZh.replace(/\d+(?:\.\d+)?/g, () => nums[idx++] || ''));
          } else {
            mutatedMods.push(m.text);
          }
        }
      }
    }

    const baseNameEn = item.nameEn
      .replace(/\s+\([^)]+\)$/, '')
      .replace(/^(?:Foulborn|Replica)\s+/i, '')
      .trim();
    const slug = baseNameEn.replace(/\s+/g, '_');

    const pageRes = await fetch(`${poedbBase}/${lang}/${encodeURIComponent(slug)}`, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
    });
    if (!pageRes.ok) {
      const partial = {
        baseTypeZh: item.details?.baseTypeZh,
        itemTypeZh: item.details?.itemTypeZh,
        properties: [],
        mods: [],
        mutatedMods: mutatedMods.length > 0 ? mutatedMods : undefined,
      };
      const etag = computeJsonEtag(partial);
      tooltipExtraCache.set(cacheKey, { fetchedAt: Date.now(), etag, data: partial });
      return sendConditionalJson(req, res, partial, etag);
    }

    const html = await pageRes.text();
    const popupIdx = html.indexOf('newItemPopup');
    if (popupIdx === -1) {
      const partial = {
        baseTypeZh: item.details?.baseTypeZh,
        itemTypeZh: item.details?.itemTypeZh,
        properties: [],
        mods: [],
        mutatedMods: mutatedMods.length > 0 ? mutatedMods : undefined,
      };
      const etag = computeJsonEtag(partial);
      tooltipExtraCache.set(cacheKey, { fetchedAt: Date.now(), etag, data: partial });
      return sendConditionalJson(req, res, partial, etag);
    }

    const snippet = html.slice(popupIdx, popupIdx + 6000);
    if (snippet.includes('BuffGroupsID')) {
      const partial = { properties: [], mods: [] };
      const etag = computeJsonEtag(partial);
      tooltipExtraCache.set(cacheKey, { fetchedAt: Date.now(), etag, data: partial });
      return sendConditionalJson(req, res, partial, etag);
    }

    const typeLineMatch = snippet.match(/<div class="itemName typeLine">\s*<span class="lc">([^<]+)<\/span>/i);
    const parsedTypeLine = typeLineMatch ? decodeHtmlEntities(typeLineMatch[1]) : undefined;
    const baseTypeZh =
      item.ninjaSource === 'stash' && item.category !== 'SkillGem'
        ? parsedTypeLine || item.details?.baseTypeZh
        : item.details?.baseTypeZh;

    const properties: string[] = [];
    for (const m of snippet.matchAll(/<div class="property">([\s\S]*?)<\/div>/gi)) {
      const txt = decodeHtmlEntities(m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));
      if (txt) properties.push(txt);
    }

    const implicitMods: string[] = [];
    for (const m of snippet.matchAll(/<div class="implicitMod">([\s\S]*?)<\/div>/gi)) {
      const raw = m[1].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '');
      for (const line of decodeHtmlEntities(raw).split('\n')) {
        const clean = line.replace(/\s+/g, ' ').trim();
        if (clean) implicitMods.push(clean);
      }
    }

    const mods: string[] = [];
    for (const m of snippet.matchAll(/<div class="(?:explicitMod|secDescrText|qualityMod)">([\s\S]*?)<\/div>/gi)) {
      const raw = m[1].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '');
      for (const line of decodeHtmlEntities(raw).split('\n')) {
        const clean = line.replace(/\s+/g, ' ').trim();
        if (clean) mods.push(clean);
      }
    }

    const flavourMatch = snippet.match(/<div class="FlavourText">([\s\S]*?)<\/div>/i);
    const flavourText = flavourMatch
      ? decodeHtmlEntities(flavourMatch[1].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''))
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
          .join('\n')
      : undefined;

    const descMatch = snippet.match(/<div class="default fst-italic">([\s\S]*?)<\/div>/i);
    const description = descMatch
      ? decodeHtmlEntities(descMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '))
      : undefined;

    const result = {
      baseTypeZh,
      itemTypeZh: item.details?.itemTypeZh,
      properties: properties.slice(0, 6),
      implicitMods: implicitMods.length > 0 ? implicitMods.slice(0, 5) : undefined,
      mods: mods.slice(0, 10),
      mutatedMods: mutatedMods.length > 0 ? mutatedMods : undefined,
      flavourText,
      description,
    };
    const etag = computeJsonEtag(result);
    if (tooltipExtraCache.size >= 2000) {
      const oldestKey = tooltipExtraCache.keys().next().value;
      if (oldestKey) tooltipExtraCache.delete(oldestKey);
    }
    tooltipExtraCache.set(cacheKey, { fetchedAt: Date.now(), etag, data: result });
    return sendConditionalJson(req, res, result, etag);
  } catch {
    res.json({ properties: [], mods: [] });
  }
});

// Real item price history from poe.ninja API (compliant cache & rate limits)
app.get('/api/items/:id/history', async (req, res) => {
  const { id } = req.params;
  const game = normalizeGame(req.query.game);
  const league = String(req.query.league || getDefaultLeague(game));
  const ttlMs = CACHE_TTL_MS_BY_GAME[game];
  const cacheKey = `${game}::${league}::${id}`;

  const cached = historyCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < ttlMs) {
    return sendConditionalJson(req, res, cached.data, cached.etag);
  }

  try {
    const market = await syncLeagueFromNinja(game, league, false);
    const item = market.items.find((i) => i.id === id);
    if (!item) {
      return res.status(404).json({ error: 'Item not found in poe.ninja cache' });
    }

    const ninjaBase = getNinjaBase(game);
    let unit: 'chaos' | 'divine' | 'exalted' = game === 'poe2' ? 'exalted' : 'chaos';
    const volumeUnit: 'chaos' | 'exalted' = game === 'poe2' ? 'exalted' : 'chaos';
    const title = `${item.nameZh} (${item.nameEn})`;
    let points: HistoryPoint[] = [];

    if (item.ninjaSource === 'exchange') {
      const url = `${ninjaBase}/economy/exchange/current/details?league=${encodeURIComponent(league)}&type=${encodeURIComponent(item.ninjaType)}&id=${encodeURIComponent(item.detailsId)}`;
      const det = await fetchNinjaJson<any>(url, ttlMs);
      const pairs: any[] = det.pairs || [];
      const withHistory = pairs.filter((p) => Array.isArray(p.history) && p.history.length > 0);

      if (game === 'poe2') {
        const targetUnit: 'divine' | 'exalted' =
          item.displayUnit === 'divine' ? 'divine' : 'exalted';
        const maxVolId = item.details?.maxVolumeCurrency;
        const chosen =
          (item.detailsId === 'divine-orb' &&
            withHistory.find((p) => p.id === 'exalted' && p.rate != null)) ||
          (maxVolId && withHistory.find((p) => p.id === maxVolId)) ||
          withHistory.find((p) => p.id === targetUnit && p.rate != null) ||
          withHistory.find((p) => p.rate != null) ||
          withHistory.find((p) => p.id === targetUnit) ||
          withHistory[0];

        if (chosen) {
          const detPrimary: string = det.core?.primary || 'divine';
          const detRates: Record<string, number> = det.core?.rates || {};
          const volScale =
            detPrimary === 'chaos'
              ? (detRates.divine && detRates.divine > 0
                  ? detRates.divine
                  : 1 / Math.max(1, market.divineChaosPrice)) * market.divineExaltedPrice
              : detPrimary === 'exalted'
              ? 1
              : market.divineExaltedPrice;
          const chaosToEx =
            market.divineChaosPrice > 0 ? market.divineExaltedPrice / market.divineChaosPrice : 72;

          unit = targetUnit;
          points = [...chosen.history]
            .sort((a: any, b: any) => String(a.timestamp).localeCompare(String(b.timestamp)))
            .map((h: any) => {
              const rawRate = Number(h.rate ?? 0);
              let converted = rawRate;
              if (targetUnit === 'divine') {
                if (chosen.id === 'exalted') {
                  converted =
                    market.divineExaltedPrice > 0 ? rawRate / market.divineExaltedPrice : rawRate;
                } else if (chosen.id === 'chaos') {
                  converted =
                    market.divineChaosPrice > 0 ? rawRate / market.divineChaosPrice : rawRate;
                }
              } else {
                if (chosen.id === 'divine') {
                  converted = rawRate * market.divineExaltedPrice;
                } else if (chosen.id === 'chaos') {
                  converted = rawRate * chaosToEx;
                }
              }
              return {
                date: String(h.timestamp).slice(0, 10),
                price: roundPriceVal(converted, 4, 2, 0.1),
                volume: Math.round(Number(h.volumePrimaryValue ?? 0) * volScale),
              };
            });
        }
      } else {
        const chaosPair = withHistory.find((p) => p.id === 'chaos');
        const divPair = withHistory.find((p) => p.id === 'divine');
        const chosen = chaosPair || divPair || withHistory[0];
        if (chosen) {
          unit = chosen.id === 'divine' ? 'divine' : 'chaos';
          points = [...chosen.history]
            .sort((a: any, b: any) => String(a.timestamp).localeCompare(String(b.timestamp)))
            .map((h: any) => ({
              date: String(h.timestamp).slice(0, 10),
              price: Number(h.rate ?? 0),
              volume: Math.round(Number(h.volumePrimaryValue ?? 0)),
            }));
        }
      }
    } else if (item.stashId) {
      const url = `${ninjaBase}/economy/stash/current/item/history?league=${encodeURIComponent(league)}&type=${encodeURIComponent(item.ninjaType)}&id=${item.stashId}`;
      const hist = await fetchNinjaJson<Array<{ count: number; value: number; daysAgo: number }>>(url, ttlMs);
      const now = Date.now();
      if (game === 'poe2') {
        const useDiv = item.divinePrice >= 1;
        unit = useDiv ? 'divine' : 'exalted';
        points = [...hist]
          .sort((a, b) => b.daysAgo - a.daysAgo)
          .map((h) => {
            const d = new Date(now - h.daysAgo * 86400 * 1000);
            const rawDiv = Number(h.value || 0);
            const price = useDiv
              ? Math.round(rawDiv * 100) / 100
              : Math.round(rawDiv * market.divineExaltedPrice * 100) / 100;
            return {
              date: d.toISOString().slice(0, 10),
              price,
              volume: h.count || 0,
            };
          });
      } else {
        unit = 'chaos';
        points = [...hist]
          .sort((a, b) => b.daysAgo - a.daysAgo)
          .map((h) => {
            const d = new Date(now - h.daysAgo * 86400 * 1000);
            return {
              date: d.toISOString().slice(0, 10),
              price: Math.round((h.value || 0) * 100) / 100,
              volume: h.count || 0,
            };
          });
      }
    }

    const result = { id, unit, volumeUnit, title, points };
    const etag = computeJsonEtag(result);
    if (historyCache.size >= 2000) {
      const oldestKey = historyCache.keys().next().value;
      if (oldestKey) historyCache.delete(oldestKey);
    }
    historyCache.set(cacheKey, { fetchedAt: Date.now(), etag, data: result });
    return sendConditionalJson(req, res, result, etag);
  } catch (err: any) {
    console.error(`Failed to load history for ${id}:`, err?.message || err);
    res.status(500).json({ error: 'Failed to fetch item history' });
  }
});

app.post('/api/ninja/sync', async (req, res) => {
  if (!checkRateLimit('sync', req.ip || '', 15, 60 * 1000)) {
    return res.status(429).json({ error: 'Too many sync requests, please wait' });
  }
  try {
    const game = normalizeGame(req.body?.game);
    const league = sanitizeLeagueParam(req.body?.league, game);
    const market = await syncLeagueFromNinja(game, league, true);

    if (!market.fromCooldown) {
      for (const k of historyCache.keys()) {
        if (k.startsWith(`${game}::${league}::`)) historyCache.delete(k);
      }
    }

    res.json({
      success: true,
      game,
      league,
      cached: Boolean(market.fromCooldown),
      totalItems: market.items.length,
      totalCategories: market.categories.length,
      syncedAt: new Date(market.fetchedAt).toISOString(),
    });
  } catch (err: any) {
    console.error('Sync failed:', err?.message || err);
    res.status(500).json({ error: 'Market sync failed' });
  }
});

app.get('/api/market/summary', async (req, res) => {
  try {
    const game = normalizeGame(req.query.game);
    const league = sanitizeLeagueParam(req.query.league, game);
    const market = await syncLeagueFromNinja(game, league, false);

    const divine = market.items.find(
      (i) => i.detailsId === 'divine-orb' || i.nameEn.toLowerCase() === 'divine orb'
    );
    const mirror = market.items.find(
      (i) => i.detailsId === 'mirror-of-kalandra' || i.nameEn.toLowerCase() === 'mirror of kalandra'
    );

    const topGainer = [...market.items]
      .filter((i) => i.volume >= 500)
      .sort((a, b) => b.changePercent - a.changePercent)[0];

    res.json({
      game,
      league,
      divinePrice: divine?.chaosPrice || market.divineChaosPrice,
      divineExaltedPrice: market.divineExaltedPrice,
      divineChange: divine?.changePercent ?? market.divineChange,
      divineIcon: divine?.icon || market.divineIcon,
      exaltedIcon: market.exaltedIcon,
      mirrorDivinePrice: mirror?.divinePrice || 0,
      mirrorChaosPrice: mirror?.chaosPrice || 0,
      mirrorChange: mirror?.changePercent || 0,
      mirrorIcon: mirror?.icon || '',
      chaosIcon: market.chaosIcon,
      topGainerNameEn: topGainer?.nameEn || '',
      topGainerNameZh: topGainer?.nameZh || '',
      topGainerChange: topGainer?.changePercent || 0,
      topGainerIcon: topGainer?.icon || '',
      totalTrackedItems: market.items.length,
      totalCategories: market.categories.length,
      lastUpdated: new Date(market.fetchedAt).toISOString(),
    });
  } catch (err: any) {
    console.error('Market summary error:', err?.message || err);
    res.status(500).json({ error: 'Failed to compute market summary' });
  }
});





async function startServer() {
  const PORT = process.env.PORT || 3000;

  // Warm up default PoE2 league from poe.ninja in background respecting rate limits
  syncLeagueFromNinja('poe2', 'Runes of Aldur', false).catch((err) =>
    console.error('Initial poe.ninja sync error:', err)
  );

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'Not found' });
      }
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
}

startServer();

