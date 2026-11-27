import { PoEItem } from '../types';

const IMPRESENCE_VARIANT_STAT: Record<string, string> = {
  Chaos: 'explicit.stat_450601566', // Despair has no Reservation
  Physical: 'explicit.stat_531868030', // Vulnerability has no Reservation
  Fire: 'explicit.stat_1195140808', // Flammability has no Reservation
  Lightning: 'explicit.stat_1233358566', // Conductivity has no Reservation
  Cold: 'explicit.stat_3062707366', // Frostbite has no Reservation
};

const VOLKUUR_VARIANT_STAT: Record<string, string> = {
  Fire: 'explicit.stat_1985969957', // Your Fire Damage can Poison
  Cold: 'explicit.stat_1917124426', // Your Cold Damage can Poison
  Lightning: 'explicit.stat_1604984482', // Your Lightning Damage can Poison
};

const FOULBORN_FALLBACK_STAT: Record<string, string> = {
  "Foulborn Berek's Respite|Shock Explosion": 'explicit.stat_2706994884',
  'Foulborn Intuitive Leap|Keystone Allocate': 'explicit.stat_1211779989',
  "Foulborn Kalisa's Grace|Mana Efficiency": 'explicit.stat_2814910323',
  'Foulborn The Red Dream|Fire Life': 'explicit.stat_4068640319',
  'Foulborn The Red Nightmare|Fire to Chaos': 'explicit.stat_1124207360',
  'Foulborn The Blue Nightmare|Lightning to Chaos': 'explicit.stat_1525329150',
  'Foulborn The Blue Dream|Lightning to Shield': 'explicit.stat_1348513056',
  'Foulborn The Green Nightmare|Cold to Chaos': 'explicit.stat_248241207',
  'Foulborn The Green Dream|Cold to Mana': 'explicit.stat_1535088208',
};

/**
 * Builds an official Path of Exile Trade search URL matching poe.ninja's
 * Trade link builder for Uniques and Skill Gems.
 */
export function buildPoENinjaTradeUrl(item: PoEItem, league: string): string | null {
  if (item.category !== 'Uniques' && item.category !== 'SkillGem') {
    return null;
  }

  const rawName = (
    item.details?.rawName ||
    item.nameEn.replace(/\s+\([^)]+\)$/, '')
  ).trim();

  if (item.game === 'poe2') {
    if (item.category !== 'Uniques') return null;
    const query2: Record<string, any> = {
      status: { option: 'available' },
      name: rawName,
    };
    if (item.baseType && !/^runemastered\s+/i.test(item.baseType)) {
      query2.type = item.baseType;
    }
    if (item.details?.corrupted === true) {
      query2.filters = {
        misc_filters: {
          filters: {
            corrupted: { option: 'true' },
          },
        },
      };
    }
    return `https://www.pathofexile.com/trade2/search/poe2/${encodeURIComponent(league)}?q=${encodeURIComponent(
      JSON.stringify({ query: query2, sort: { price: 'asc' } })
    )}`;
  }

  // Skill Gems: prefer poe.ninja's native tradeFilter (handles Transfigured, Vaal Transfigured, Trarthus discriminators)
  if (item.category === 'SkillGem') {
    const ninjaQuery = item.details?.tradeFilter?.query;
    if (ninjaQuery) {
      const mergedQuery: Record<string, any> = {
        status: { option: 'available' },
        ...ninjaQuery,
      };
      const payload = {
        query: mergedQuery,
        sort: { price: 'asc' },
      };
      return `https://www.pathofexile.com/trade/search/${encodeURIComponent(league)}?q=${encodeURIComponent(
        JSON.stringify(payload)
      )}`;
    }

    const query: Record<string, any> = {
      status: { option: 'available' },
      type: rawName,
    };

    const miscFilters: Record<string, any> = {};
    if (typeof item.details?.gemLevel === 'number' && item.details.gemLevel > 0) {
      miscFilters.gem_level = { min: item.details.gemLevel };
    }
    if (typeof item.details?.gemQuality === 'number' && item.details.gemQuality > 0) {
      miscFilters.quality = { min: item.details.gemQuality };
    }
    if (item.details?.corrupted === true) {
      miscFilters.corrupted = { option: true };
    }
    if (Object.keys(miscFilters).length > 0) {
      query.filters = { misc_filters: { filters: miscFilters } };
    }

    const payload = {
      query,
      sort: { price: 'asc' },
    };

    return `https://www.pathofexile.com/trade/search/${encodeURIComponent(league)}?q=${encodeURIComponent(
      JSON.stringify(payload)
    )}`;
  }

  // Uniques
  const query: Record<string, any> = {
    status: { option: 'available' },
  };
  const filters: Record<string, any> = {};
  const miscFilters: Record<string, any> = {};
  const typeFilters: Record<string, any> = {};

  const isFoulborn = /^foulborn\s+/i.test(rawName);
  const cleanUniqueName = isFoulborn
    ? rawName.replace(/^foulborn\s+/i, '').trim()
    : rawName;

  query.name = cleanUniqueName;

  // Include baseType except for Maps (which use "Map (Tier 16)" placeholder in poe.ninja)
  if (item.baseType && !/^map\s*\(/i.test(item.baseType)) {
    query.type = item.baseType;
  }

  // Relic / Foil Uniques (itemClass === 10)
  if (item.details?.itemClass === 10) {
    typeFilters.rarity = { option: 'uniquefoil' };
  }

  // 5-Link / 6-Link
  if (item.links && item.links >= 5) {
    filters.socket_filters = {
      filters: {
        links: {
          min: item.links,
          ...(item.links === 5 ? { max: 5 } : {}),
        },
      },
    };
  }

  if (isFoulborn) {
    miscFilters.foulborn_item = { option: 'yes' };
  }

  if (Object.keys(typeFilters).length > 0) {
    filters.type_filters = { filters: typeFilters };
  }
  if (Object.keys(miscFilters).length > 0) {
    filters.misc_filters = { filters: miscFilters };
  }
  if (Object.keys(filters).length > 0) {
    query.filters = filters;
  }

  // Stat filters from poe.ninja tradeInfo + variant-specific stat disambiguation
  const statFilters: Array<{ id: string; value?: { min?: number; max?: number } }> = [];
  const addedStatIds = new Set<string>();

  const flaskMatch = item.variant?.match(/^(\d+)\s+Flasks?$/i);
  const flaskCount = flaskMatch ? Number(flaskMatch[1]) : undefined;

  if (item.details?.tradeInfo && item.details.tradeInfo.length > 0) {
    for (const t of item.details.tradeInfo) {
      const val: { min?: number; max?: number } = {};
      if (typeof t.min === 'number' && t.min !== 0) val.min = t.min;
      if (typeof t.max === 'number' && t.max !== 0) val.max = t.max;

      // Foulborn Mageblood tradeInfo omits flask count roll (min:0,max:0)
      if (t.mod === 'explicit.stat_2651470813' && flaskCount) {
        val.min = flaskCount;
        val.max = flaskCount;
      }

      statFilters.push({
        id: t.mod,
        ...(Object.keys(val).length > 0 ? { value: val } : {}),
      });
      addedStatIds.add(t.mod);
    }
  }

  // Mageblood / Foulborn Mageblood flask count filter
  if (cleanUniqueName === 'Mageblood' && flaskCount) {
    const statId = isFoulborn ? 'explicit.stat_2651470813' : 'explicit.stat_2388347909';
    if (!addedStatIds.has(statId)) {
      statFilters.push({ id: statId, value: { min: flaskCount, max: flaskCount } });
      addedStatIds.add(statId);
    }
  }

  // Voices passive count filter (1, 3, 5, 7)
  if (cleanUniqueName === 'Voices') {
    let passives: number | undefined;
    const varMatch = item.variant?.match(/^(\d+)\s+passives?$/i);
    if (varMatch) {
      passives = Number(varMatch[1]);
    } else {
      const expText = item.details?.explicitModifiers?.map((m) => m.text).join(' ') || '';
      const modMatch = expText.match(/Adds\s+(\d+)\s+Small Passive Skills?\s+which grants?\s+nothing/i);
      if (modMatch) passives = Number(modMatch[1]);
    }
    if (passives && !addedStatIds.has('explicit.stat_1085446536')) {
      statFilters.push({
        id: 'explicit.stat_1085446536',
        value: { min: passives, max: passives },
      });
      addedStatIds.add('explicit.stat_1085446536');
    }
  }

  // Abyssal socket count variants (Lightpoacher, Tombfist, Shroud of the Lightless, Bubonic Trail)
  const abyssMatch = item.variant?.match(/^(\d+)\s+Jewels?$/i);
  if (abyssMatch && !addedStatIds.has('explicit.stat_3527617737')) {
    const sockets = Number(abyssMatch[1]);
    statFilters.push({
      id: 'explicit.stat_3527617737',
      value: { min: sockets, max: sockets },
    });
    addedStatIds.add('explicit.stat_3527617737');
  }

  // Impresence element variant
  if (cleanUniqueName === 'Impresence' && item.variant && IMPRESENCE_VARIANT_STAT[item.variant]) {
    const statId = IMPRESENCE_VARIANT_STAT[item.variant];
    if (!addedStatIds.has(statId)) {
      statFilters.push({ id: statId });
      addedStatIds.add(statId);
    }
  }

  // Volkuur's Guidance element variant
  if (
    cleanUniqueName === "Volkuur's Guidance" &&
    item.variant &&
    VOLKUUR_VARIANT_STAT[item.variant]
  ) {
    const statId = VOLKUUR_VARIANT_STAT[item.variant];
    if (!addedStatIds.has(statId)) {
      statFilters.push({ id: statId });
      addedStatIds.add(statId);
    }
  }

  // Foulborn items where poe.ninja omits tradeInfo
  if (isFoulborn && item.variant) {
    const fallbackStat = FOULBORN_FALLBACK_STAT[`${rawName}|${item.variant}`];
    if (fallbackStat && !addedStatIds.has(fallbackStat)) {
      statFilters.push({ id: fallbackStat });
      addedStatIds.add(fallbackStat);
    }
  }

  if (statFilters.length > 0) {
    query.stats = [
      {
        type: 'and',
        filters: statFilters,
      },
    ];
  }

  const payload = {
    query,
    sort: { price: 'asc' },
  };

  return `https://www.pathofexile.com/trade/search/${encodeURIComponent(league)}?q=${encodeURIComponent(
    JSON.stringify(payload)
  )}`;
}

