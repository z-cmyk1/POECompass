import React, { useState, useEffect, useCallback } from 'react';
import { Header } from './components/Header';
import { MarketOverview } from './components/MarketOverview';
import { ItemGridTable } from './components/ItemGridTable';
import { PriceChartModal } from './components/PriceChartModal';
import { PoEItem, PoECategory, MarketSummary, GameVersion } from './types';

export default function App() {
  const [activeTab] = useState('market');
  const [game, setGame] = useState<GameVersion>('poe2');
  const [selectedLeague, setSelectedLeague] = useState('Runes of Aldur');
  const [lang, setLang] = useState<'en' | 'zh'>('zh');
  const [allItems, setAllItems] = useState<PoEItem[]>([]);
  const [categories, setCategories] = useState<PoECategory[]>([]);
  const [summary, setSummary] = useState<MarketSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState('');
  const [selectedItemForChart, setSelectedItemForChart] = useState<PoEItem | null>(null);

  const handleGameChange = (nextGame: GameVersion) => {
    if (nextGame === game) return;
    setSelectedItemForChart(null);
    setSyncMessage('');
    setGame(nextGame);
    setSelectedLeague(nextGame === 'poe2' ? 'Runes of Aldur' : 'Covens');
  };

  const handleLeagueChange = (nextLeague: string) => {
    setSelectedItemForChart(null);
    setSyncMessage('');
    setSelectedLeague(nextLeague);
  };

  const loadMarketData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = `game=${game}&league=${encodeURIComponent(selectedLeague)}`;
      const [itemsRes, summaryRes] = await Promise.all([
        fetch(`/api/items?${qs}`),
        fetch(`/api/market/summary?${qs}`),
      ]);
      const itemsJson = await itemsRes.json();
      const summaryJson = await summaryRes.json();

      setAllItems(itemsJson.items || []);
      setCategories(itemsJson.categories || []);
      setSummary(summaryJson);
    } catch (err) {
      console.error('Failed to load market data:', err);
    } finally {
      setLoading(false);
    }
  }, [game, selectedLeague]);

  useEffect(() => {
    loadMarketData();
  }, [loadMarketData]);

  const handleSyncNinja = async () => {
    setSyncing(true);
    setSyncMessage('');
    try {
      const res = await fetch('/api/ninja/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ game, league: selectedLeague }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        await loadMarketData();
        setSyncMessage(
          data.cached
            ? lang === 'zh'
              ? `当前展示 ${data.totalItems} 个道具最新缓存数据（60s 内已同步）。`
              : `Using cached data (${data.totalItems} items synced within 60s).`
            : lang === 'zh'
            ? `已实时同步 ${data.totalItems} 个 ${game.toUpperCase()} 道具价格与图标！`
            : `Synced ${data.totalItems} live ${game.toUpperCase()} items & icons!`
        );
      } else {
        setSyncMessage(
          lang === 'zh' ? '同步失败，请稍后重试。' : 'Sync failed, please try again.'
        );
      }
    } catch (err) {
      console.error('Sync error:', err);
      setSyncMessage(
        lang === 'zh' ? '同步失败，请检查网络连接。' : 'Sync failed due to network error.'
      );
    } finally {
      setSyncing(false);
      setTimeout(() => setSyncMessage(''), 4000);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-amber-500 selection:text-slate-950">
      {/* Header */}
      <Header
        activeTab={activeTab}
        setActiveTab={() => {}}
        game={game}
        setGame={handleGameChange}
        selectedLeague={selectedLeague}
        setSelectedLeague={handleLeagueChange}
        lang={lang}
        setLang={setLang}
        logoIcon={summary?.divineIcon}
      />

      {/* Main Container */}
      <main className="flex-1 w-full max-w-[1920px] mx-auto px-3 sm:px-6 lg:px-8 xl:px-10 py-4 sm:py-6">
        <div className="space-y-4 sm:space-y-6 animate-fadeIn">
          <MarketOverview
            lang={lang}
            game={game}
            selectedLeague={selectedLeague}
            summary={summary}
            loading={loading}
            syncing={syncing}
            syncMessage={syncMessage}
            onSync={handleSyncNinja}
          />
          <ItemGridTable
            items={allItems}
            categories={categories}
            loading={loading}
            onSelectItemForChart={(item) => setSelectedItemForChart(item)}
            lang={lang}
            game={game}
            selectedLeague={selectedLeague}
            divineIcon={summary?.divineIcon}
            chaosIcon={summary?.chaosIcon}
            exaltedIcon={summary?.exaltedIcon}
            marketUpdatedAt={summary?.lastUpdated}
          />
        </div>
      </main>

      {/* Footer: Data Sources & Disclaimer */}
      <footer className="border-t border-slate-800/80 bg-slate-900/60 py-5 sm:py-6 px-3 sm:px-6 lg:px-8 xl:px-10 text-xs text-slate-400">
        <div className="w-full max-w-[1920px] mx-auto space-y-2.5 text-center sm:text-left">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-slate-300">
            <div className="font-semibold text-amber-300/90">
              {lang === 'zh' ? '流放罗盘 (Exile Compass)' : 'Exile Compass (流放罗盘)'}
            </div>
            <div className="flex flex-wrap items-center justify-center sm:justify-end gap-x-3 gap-y-1 text-slate-400">
              <span className="font-medium text-slate-300">
                {lang === 'zh' ? '数据来源：' : 'Data Sources:'}
              </span>
              <a
                href="https://poe.ninja"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-amber-300 underline decoration-slate-700 underline-offset-2 transition-colors"
              >
                poe.ninja
              </a>
              <span className="text-slate-600">•</span>
              <a
                href={game === 'poe2' ? 'https://poe2db.tw' : 'https://poedb.tw'}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-amber-300 underline decoration-slate-700 underline-offset-2 transition-colors"
              >
                {game === 'poe2' ? 'poe2db.tw' : 'poedb.tw'}
              </a>
              <span className="text-slate-600">•</span>
              <a
                href={
                  game === 'poe2'
                    ? 'https://www.pathofexile.com/trade2'
                    : 'https://www.pathofexile.com/trade'
                }
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-amber-300 underline decoration-slate-700 underline-offset-2 transition-colors"
              >
                {lang === 'zh' ? 'Path of Exile 官方市集' : 'Path of Exile Official Trade'}
              </a>
            </div>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-500 border-t border-slate-800/70 pt-2.5">
            {lang === 'zh'
              ? '免责声明：本站为非官方第三方社区工具，与 Grinding Gear Games 无任何隶属或授权关系；《流放之路》《Path of Exile》及相关游戏图标与资产版权均归 Grinding Gear Games 所有。页面展示的市场行情、汇率换算及历史价格趋势数据仅供参考，游戏内交易价格实时波动，请以官方市集及游戏内实际成交价格为准。'
              : 'Disclaimer: This is an unofficial community tool and is not affiliated with, endorsed by, or associated with Grinding Gear Games. Path of Exile, Path of Exile 2, and all related game icons and assets are trademarks of Grinding Gear Games. Market prices, exchange rates, and historical trends are provided for informational purposes only; please refer to the official trade site and in-game listings for live trade values.'}
          </p>
        </div>
      </footer>

      {/* Price Chart Modal */}
      {selectedItemForChart && (
        <PriceChartModal
          item={selectedItemForChart}
          game={game}
          selectedLeague={selectedLeague}
          onClose={() => setSelectedItemForChart(null)}
          lang={lang}
          marketUpdatedAt={summary?.lastUpdated}
        />
      )}
    </div>
  );
}

