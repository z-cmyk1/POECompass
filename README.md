# 流放罗盘 (Exile Compass)

[![License: MIT](https://img.shields.io/badge/License-MIT-amber.svg)](https://opensource.org/licenses/MIT)
[![React](https://img.shields.io/badge/React-19-blue.svg)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-blue.svg)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind-v4-cyan.svg)](https://tailwindcss.com/)
[![PoE Version](https://img.shields.io/badge/Path%20of%20Exile-1%20%26%202-amber.svg)](https://www.pathofexile.com/)

**流放罗盘 (Exile Compass)** 是一款为《流放之路》(Path of Exile 1 & Path of Exile 2) 玩家打造的高性能、现代化的**实时市场行情监控与物价查询工具**。

本项目依托官方及社区权威数据接口，打通 **poe.ninja** 实时经济行情与 **poedb.tw** 官方中文本地化映射，并直连 **Path of Exile 官方市集 (Official Trade)**，支持多端全屏自适应与本地磁盘图标离线持久化缓存。

---

## 🌟 核心特性

- 🎮 **双游戏版本一键切换**
  - 完美支持 **PoE 1** 与 **PoE 2**。
  - 自动适配各自通货体系：PoE 1 混沌石/神圣石汇率折算；PoE 2 崇高石/神圣石汇率换算与交易量统计。
  - 自动拉取当前赛季官方活跃赛季列表（如 Covens、Runes of Aldur、Standard 等）。

- 📊 **实时市场行情与物价大盘**
  - **通货基准价**：实时展示神圣石、卡兰德的魔镜、崇高石折算价及 7 日涨跌波动。
  - **7日涨幅榜首**：实时捕捉高流动性道具中的价格飙升黑马。
  - **全量资产检索**：覆盖通货、暗金装备、碎片、预兆与仪式、精华、符文、灵魂核心、神像、惊悸魔药、未切割宝石等全部分类。

- 📈 **历史价格走势图表**
  - 点击任意道具即可呼出交互式价格与挂单量/交易量走势图（基于 Recharts 构建）。
  - 双 Y 轴联动：清晰展示指定时间跨度内的物价波动曲线与市集挂单量/成交量柱状分布。

- 🛡️ **图标本地磁盘缓存与预热机制 (Icon Cache Engine)**
  - 双层离线缓存架构：内存 LRU 高速缓存 + 服务端磁盘持久化存储（`/cache/icons`）。
  - 后台静默预热：防止官方图床 CDN 访问慢、限流或挂掉导致道具图片无法加载。
  - 安全代理：内置 SSRF 白名单防护，杜绝内网穿透漏洞。

- 🔍 **双语映射与官方原汁原味词条卡片**
  - 中英双语随时切换。
  - 鼠标悬停（或移动端轻触）即可查看原汁原味的暗金与通货词条面板（完美呈现需求等级、固定词缀、随机词缀、已腐化状态与掉落风味文字）。

- 🛒 **直达官方市集精准搜索**
  - 每一件道具均配置直达官方市集（Path of Exile Trade）的精准过滤链接，免去手动输入搜索条件的繁琐步骤。

- 📱 **多端全屏幕适配与响应式设计**
  - **全屏/超宽屏铺满**：充分利用 1080P、2K、4K 及带鱼屏宽屏显示区域，彻底告别两侧宽黑边。
  - **横屏与平板优化**：适配各类平板与手机横屏状态，图表弹窗支持内部独立平滑滚动。
  - **手机竖屏优化**：移动端专属紧凑排版，分类标签栏支持横向顺滑滑动，操作体验流畅自如。

---

## 🛠️ 技术架构

### 前端技术栈
- **框架**：React 19 (Hooks, Functional Components)
- **开发语言**：TypeScript 5
- **构建工具**：Vite 8
- **样式**：Tailwind CSS v4 (`@import "tailwindcss";`)
- **图标库**：Lucide React
- **图表库**：Recharts
- **国际化**：轻量级自研中英双语国际化模块 (`i18n`)

### 后端技术栈
- **服务器**：Node.js + Express (生产环境单文件打包 `server.js`)
- **安全性与规范**：
  - 符合 **OWASP** 安全规范：CSP（Content Security Policy）、HSTS、X-Content-Type-Options、X-Frame-Options、Referrer-Policy 安全响应头。
  - 输入参数严格类型与正则白名单校验（防御参数注入与路径穿越）。
  - 严格代理白名单校验（仅放行官方受信域名：`web.poecdn.com`, `poedb.tw`, `poe2db.tw`, `poe.ninja`）。

---

## 🚀 快速开始

### 1. 环境准备
确保您的本地环境已安装以下环境之一：
- **Node.js**: `>= 18.0.0`
- 或 **Bun**: `>= 1.0.0`

### 2. 克隆与安装依赖
```bash
# 进入项目目录
cd poecompass

# 安装 npm 依赖包
npm install
```

### 3. 本地开发调试
```bash
# 启动 Vite + Express 联合开发服务器（监听端口 3000）
npm run dev
```
打开浏览器访问：`http://localhost:3000`

### 4. 生产环境构建与启动
```bash
# 1. 编译前端静态资源，并将 server.ts 打包为生产级单文件 server.js
npm run build

# 2. 启动生产服务器
npm start
```

---

## 🌐 环境变量配置

创建 `.env` 文件（或参考 `.env.example`）：

```env
# 服务运行端口（默认为 3000）
PORT=3000

# 运行环境
NODE_ENV=production
```

---

## 📦 云端一键部署指南

### 部署到 Render / Railway / Heroku
1. **Build Command**:
   ```bash
   npm install && npm run build
   ```
2. **Start Command**:
   ```bash
   npm start
   ```
3. **Environment**:
   - `NODE_ENV`: `production`
   - `PORT`: 自动分配（如 3000 或 10000）

### 部署到 Docker 容器
```dockerfile
FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.js ./server.js
EXPOSE 3000
CMD ["node", "server.js"]
```

---

## 📑 页面目录结构

```text
├── public/                 # 静态资源与游戏图标
├── src/
│   ├── components/         # 核心 UI 组件
│   │   ├── Header.tsx           # 响应式顶栏导航（双游戏切换/赛季/语言）
│   │   ├── MarketOverview.tsx   # 市场大盘概览与四通货指标卡片
│   │   ├── ItemGridTable.tsx    # 响应式市场道具大表与快速分类过滤
│   │   ├── ItemHoverTooltip.tsx # 官方质感装备悬停/轻触词条浮窗
│   │   └── PriceChartModal.tsx  # 价格与交易量双轴历史图表弹窗
│   ├── types.ts            # 全局 TypeScript 接口定义
│   ├── i18n.ts             # 中英双语映射字典
│   ├── index.css           # 全局样式与 Tailwind 引入
│   ├── App.tsx             # 主页面挂载
│   └── main.tsx            # React 根挂载点
├── server.ts               # Express 生产服务器与代理接口（数据整合/图标缓存）
├── vite.config.ts          # Vite 打包配置
├── tsconfig.json           # TypeScript 配置文件
└── README.md               # 项目技术说明文档
```

---

## ⚖️ 数据来源与免责声明

- **数据来源**：
  - 市场物价与挂单数据来自 [poe.ninja](https://poe.ninja)
  - 中文本地化与装备词条信息来自 [poedb.tw](https://poedb.tw) / [poe2db.tw](https://poe2db.tw)
  - 游戏市集交易直链直达 [Path of Exile Official Trade](https://www.pathofexile.com/trade)
- **免责声明**：
  - 本项目为非官方第三方玩家开源社区工具，与 Grinding Gear Games (GGG) 无任何隶属或授权关系。
  - 《流放之路》、《Path of Exile》及相关游戏图标与资产版权均归 Grinding Gear Games 所有。
  - 页面展示的市场行情、汇率换算及历史价格走势数据仅供参考，请以游戏内实际市集挂单与成交为准。

---

## 📄 License

[MIT License](LICENSE) © 2026 流放罗盘开发团队
