# 造一座地铁：深圳（Metro Shenzhen）

**从 1998 年的深南大道第一座车站开始，在真实比例的 3D 离线深圳里亲手修地铁、通列车、看红堵变绿、建 TOD 摩天大楼。**

- **引擎与架构**：团结引擎 / Unity URP + 独立纯 C# 模拟核心（`MetroCore`，零引擎依赖）+ UI Toolkit + Windows x64 IL2CPP 原生发布
- **纯离线运行**：内置深圳全城 **140,122 栋建筑**、**50,879 条道路**、海岸山体水系与 **1998–2026 历史线网档案**，全离线编译包仅 **14.9 MiB**
- **轻量高性能**：Windows 免安装压缩包仅 **48.5 MiB**（解压 119.8 MiB），1080p 实机稳跑 **375–938 FPS**，引擎内存占用约 **60–137 MiB**

> **[前往 Releases 下载 Windows x64 免安装版（v5.0.0 / 48.5 MiB）](https://github.com/lumeng-Agt/metro-atlas/releases/latest)**  
> 解压后双击 `开始游戏.cmd`（或直接运行 `Metro.exe`），无需安装、无需联网、无需配置运行库。  
> *旧版 Electron / MapLibre 源码已归档于 [`archive/electron-v3.10.0`](https://github.com/lumeng-Agt/metro-atlas/tree/archive/electron-v3.10.0) 分支。*

---

## 实机画面

### 3D 深圳活城与瑞士导视风主菜单
![主菜单](docs/screenshots/m5/01-main-menu.png)

### 看红堵变绿：实时立体修轨、高架与地下穿行
| 开局深南大道拥堵 | 建线职住提示与换乘磁吸 |
| --- | --- |
| ![开局拥堵](docs/screenshots/m3/01-before-congestion.png) | ![建线预览](docs/screenshots/m3/02-build-preview.png) |

| 3D 高架桥墩与多节实体列车 | 地下 X-Ray 透视与付费换乘通道 |
| --- | --- |
| ![3D高架列车](docs/screenshots/m3/03-3d-tracks-trains.png) | ![地下透视实跑](docs/screenshots/m3/05-xray-live-trains.png) |

### TOD 站城生长与夜景天际线
| 投资 TOD 后玻璃幕墙超级塔与周边楼群拔高 | 夜景灯光下的福田站城天际线 |
| --- | --- |
| ![TOD地标生长](docs/screenshots/m4/02-tod-landmark-growth.png) | ![夜景天际线](docs/screenshots/m4/03-tod-night-skyline.png) |

### 1998–2034 时代战役、实景台风与离线轨道年鉴
| 3D 历史线网立体叠印对照 | 台风实景雨幕、露天限速与战术应对 |
| --- | --- |
| ![历史叠印](docs/screenshots/m5/04-history-3d-compare.png) | ![台风实景危机](docs/screenshots/m5/05-typhoon-crisis.png) |

| 总工模式：自定义工法 / 140 km/h 快线 / 区间小交路 | 一键导出 1200 × 1680 深圳轨道年鉴 PNG |
| --- | --- |
| ![总工模式小交路](docs/screenshots/m6/03-expert-shortturn.png) | ![深圳轨道年鉴](docs/screenshots/m6/06-yearbook-final.png) |

---

## 核心玩法

### 1. 面向大众的「标准模式」（默认）
所有客流、候车、拥堵、票款与建筑生长都由统一实时时钟下的真实乘客与列车驱动：
- **四尺度 3D 深圳**：从 35 km 全市俯瞰丝滑俯冲到 120 m 街区近景，支持日/夜切换与一键地下 X-Ray 透视（`X`）。
- **无痛立体修轨**：按 `B` 建线，自动吸附 140 m 内主次干道、220 m 内既有站自动磁吸共站并建通付费换乘，按海陆/山体/建筑密度自动判定高架、地面、浅埋或盾构并程序化生成 3D 桥墩、隧道与站口。
- **实时客流与四档调车**：看着多节 3D 列车把深南大道的红色拥堵抽成畅通浅绿；点击线路可在「稀疏 / 均衡 / 加密 / 高峰满编」四档间一键调度。
- **TOD 造城正循环**：通车后周边楼群随站龄自然拔高；在旺站投资「便民商业 / 枢纽综合体 / 站城超级塔」，亲眼看到玻璃幕墙地标拔地而起、带动周边客流与月租金反哺下一条大线。
- **1998–2034 五章时代战役与实景危机**：从「破冰深南」「冲出二线关」「快线与超级枢纽」「全域成网」到「湾区未来」，过章弹出「你的深圳 vs 同期真实深圳」数据与 3D 历史线网叠印；8–9 月台风带来实景雨幕与露天区间 45 km/h 限速，2/10 月深港通关潮与 4 月信号降级考验临场应变。
- **深圳轨道年鉴与本机续玩**：随时一键导出 1200 × 1680 瑞士海报风离线 PNG 年鉴，存档支持跨版本升级与自动备份。

### 2. 折叠式「总工模式」（右上角切换 / `Ctrl+E`）
随时与标准模式热切换，不中断城市运行：
- **手动工法与三类制式**：自由指定 `自动 / 浅埋 / 盾构 / 高架 / 地面`，切换 `6A 普线（80 km/h）`、`8A 大运量（80 km/h）`、`城际快线（140 km/h）`。
- **精细班距与区间小交路**：60–600 秒连续班距滑块，支持指定核心区段折返站开行小交路（金色车标），显著削减中心段候车积压。
- **换乘断点缝合**：识别 450 m 内未连通付费区的邻近异线站，一键修建地下付费换乘通道并在 X-Ray 透视下立体可见。
- **16× 超高速推演**：长周期加速验证线网与城市生长。

---

## 快捷操作

| 按键 / 手势 | 功能 |
| --- | --- |
| 左键拖动 / `WASD`（`Shift` 加速） | 平移地图 |
| 滚轮 / 右键拖动 / `R` | 围绕光标缩放 / 旋转俯仰 / 恢复正北 |
| `B` / 左键 / 右键 / `Enter` / `Esc` | 修地铁 / 落站 / 撤回 / 建成通车 / 放弃草案 |
| `Space` / `1`–`4`（总工模式支持 `5`） | 暂停与继续 / 1× / 2× / 4× / 8× / 16× |
| `N` / `X` / `H` / `Ctrl+E` | 日夜切换 / 地下透视 / 2026 历史参考线网 / 总工模式 |

---

## 技术架构与多城扩展

```text
深圳原始地理 JSON（只读） ─► MetroDataTool ─► data/compiled/ (14.9 MiB MSZ1 二进制 + city_profile.json)
                                                   │
                                                   ▼
                                     src/MetroCore (纯 C# netstandard2.1，0 UnityEngine 引用)
                                     ├── Geo / Network / Curve / Engineering
                                     ├── CityProfile（多城数据驱动配置）
                                     ├── Demand / Router / Simulation（固定 1 秒步长，人数严格守恒）
                                     └── Business / TOD / EraCampaign / Save
                                                   │
                                  ┌────────────────┴────────────────┐
                                  ▼                                 ▼
                       MetroSimBench / xUnit               unity/ (团结引擎 URP + IL2CPP)
                       无画面全天仿真与 44 项单测          ├── 分块流式 3D 建筑 + 自定义 URP 着色器
                                                           ├── 程序化 3D 高架/隧道/站口/列车/TOD 地标
                                                           ├── UI Toolkit 瑞士导视界面 + 程序化音效
                                                           └── Editor 菜单：Metro → 城市数据中心
```

- **纯 C# 独立模拟核心**：`src/MetroCore` 零外部依赖、零 `UnityEngine` 引用；无画面模拟 2026 深圳 17 线全网 85.9 万日客流全天运营仅需 **1.05 秒、85.5 MiB 内存**，乘客守恒误差恒为 **0**。
- **多城数据驱动**：深圳的投影原点、地标、片区、章节和历史统计已抽离至 [city_profile.json](data/compiled/city_profile.json)，并由独立合成海港城市单测验证无需修改核心代码即可接入新城市。

---

## 实测性能（1920 × 1080，Windows x64 IL2CPP）

测试环境：团结引擎 `2022.3.62t21`（URP）、Direct3D 11、NVIDIA GeForce RTX 5060 Laptop GPU，控制台错误 **0**、乘客守恒误差 **0**。

| 画质预设 | 平均 FPS | P95 帧时 | 同屏建筑数 | 已加载分块 | MSAA |
| --- | ---: | ---: | ---: | ---: | :---: |
| **流畅** | **683.4** | 2.30 ms | 2,318 | 21 | 关闭 |
| **均衡** | **506.4** | 2.95 ms | 4,434 | 33 | 2× |
| **精致** | **386.4** | 3.64 ms | 7,085 | 61 | 4× |

完整验收数据与历史阶段记录见 [docs/m6-verification.json](docs/m6-verification.json) 与 [docs/m1-benchmark.json](docs/m1-benchmark.json)。

---

## 从源码构建与运行

环境要求：`.NET 8 SDK`、团结引擎 `2022.3.62t21`（或兼容 Unity URP 版本，含 Windows IL2CPP 模块）。

```powershell
# 1. 运行纯 C# 核心全部 44 项单元测试
dotnet test -c Release

# 2. 运行无画面全天仿真压力基准（1998 双线 & 2026 深圳 17 线全网）
dotnet run --project src/MetroSimBench -c Release

# 3. 同步 MetroCore 源码与离线数据包到 Unity 工程（克隆后首次打开编辑器前运行）
./tools/Sync-Metro.ps1

# 4. 打开 unity/ 工程中的 Assets/Scenes/Shenzhen.scene 点击 Play，或一键打包 Windows x64 发布包
./tools/Pack-Release.ps1
```

---

## 数据与开源许可说明

- 深圳离线道路、水系与建筑轮廓源自 OpenStreetMap 公开地理数据（© OpenStreetMap contributors, ODbL-1.0），缺失楼高与山体等高线采用确定性示意值。
- 历史线路与里程口径参考深圳地铁公开资料与深圳市统计公报；游戏内客流、票款、造价与 TOD 收益为模拟玩法参数。
- 中文字体采用开源 Noto Sans SC 子集（SIL OFL 1.1），多边形三角化使用 LibTessDotNet（SGI FreeB 2.0），完整许可见 [unity/Assets/Metro/ThirdParty/](unity/Assets/Metro/ThirdParty/)。
- 本项目**不包含任何 AI 合成语音文件**，所有交互提示音均为运行期程序化波形合成。
