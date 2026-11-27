export type GameVersion = 'poe1' | 'poe2';

export interface PoECategory {
  id: string;
  nameEn: string;
  nameZh: string;
  icon: string;
  count: number;
}

export interface ItemModifier {
  text: string;
  optional?: boolean;
}

export interface TradeFilterInfo {
  mod: string;
  min?: number;
  max?: number;
}

export interface PoEItemDetails {
  rawName?: string;
  gemKind?: string;
  tradeInfo?: TradeFilterInfo[];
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

export interface PoEItem {
  id: string;
  game?: GameVersion;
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
  volumeUnit?: 'chaos' | 'exalted';
  source: string;
  details?: PoEItemDetails;
}

export interface ItemTooltipExtra {
  baseTypeZh?: string;
  itemTypeZh?: string;
  properties: string[];
  implicitMods?: string[];
  mods: string[];
  mutatedMods?: string[];
  flavourText?: string;
  description?: string;
}

export interface HistoryPoint {
  date: string;
  price: number;
  volume: number;
}

export interface ItemHistoryResponse {
  id: string;
  unit: 'chaos' | 'divine' | 'exalted';
  volumeUnit?: 'chaos' | 'exalted';
  title: string;
  points: HistoryPoint[];
}

export interface MarketSummary {
  game?: GameVersion;
  league: string;
  divinePrice: number;
  divineExaltedPrice?: number;
  divineChange: number;
  divineIcon: string;
  exaltedIcon?: string;
  mirrorDivinePrice: number;
  mirrorChaosPrice: number;
  mirrorChange: number;
  mirrorIcon: string;
  chaosIcon: string;
  topGainerNameEn: string;
  topGainerNameZh: string;
  topGainerChange: number;
  topGainerIcon: string;
  totalTrackedItems: number;
  totalCategories: number;
  lastUpdated: string;
}



export interface LeagueInfo {
  id: string;
  nameEn: string;
  nameZh: string;
}

