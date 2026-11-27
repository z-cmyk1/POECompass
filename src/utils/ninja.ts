import { GameVersion, PoEItem } from '../types';

const POE1_SLUG_MAP: Record<string, string> = {
  Currency: 'currency',
  Fragment: 'fragments',
  Thread: 'threads',
  DivinationCard: 'divination-cards',
  Essence: 'essences',
  Fossil: 'fossils',
  Resonator: 'resonators',
  Oil: 'oils',
  DeliriumOrb: 'delirium-orbs',
  Omen: 'omens',
  Tattoo: 'tattoos',
  Runegraft: 'runegrafts',
  AllflameEmber: 'allflame-embers',
  Artifact: 'artifacts',
  UniqueAccessory: 'unique-accessories',
  UniqueWeapon: 'unique-weapons',
  UniqueArmour: 'unique-armours',
  UniqueFlask: 'unique-flasks',
  UniqueJewel: 'unique-jewels',
  UniqueMap: 'unique-maps',
  SkillGem: 'skill-gems',
  Beast: 'beasts',
};

const POE2_SLUG_MAP: Record<string, string> = {
  Currency: 'currency',
  Fragments: 'fragments',
  Ritual: 'ritual',
  Essences: 'essences',
  Runes: 'runes',
  SoulCores: 'soul-cores',
  Idols: 'idols',
  Delirium: 'delirium',
  Breach: 'breach',
  Expedition: 'expedition',
  Abyss: 'abyss',
  UncutGems: 'uncut-gems',
  LineageSupportGems: 'lineage-support-gems',
  UniqueArmours: 'unique-armours',
  UniqueWeapons: 'unique-weapons',
  UniqueAccessories: 'unique-accessories',
  UniqueFlasks: 'unique-flasks',
  UniqueCharms: 'unique-charms',
  UniqueJewels: 'unique-jewels',
  UniqueSanctumRelics: 'unique-sanctum-relics',
  UniqueTablets: 'unique-tablets',
};

export function getNinjaExternalUrl(
  item: PoEItem,
  league: string,
  game: GameVersion
): string {
  const leagueSlug = league.toLowerCase().replace(/\s+/g, '-');
  const activeGame = item.game || game;
  const catSlug =
    activeGame === 'poe2'
      ? POE2_SLUG_MAP[item.ninjaType] || 'currency'
      : POE1_SLUG_MAP[item.ninjaType] || 'currency';
  return `https://poe.ninja/${activeGame}/economy/${leagueSlug}/${catSlug}?name=${encodeURIComponent(item.nameEn)}`;
}

