# 第一阶段验收记录

日期：2026-12-02。交付目录：`D:/gam1/shenzhen-subway-builder`。架构入口：`SPEC.md`。

## 类型检查

`npm run typecheck`（`tsc --noEmit`）通过，无 TypeScript 错误。

## 单元测试

Vitest：2 个测试文件，27 项通过，执行总耗时 0.486 秒，测试体合计 18ms。覆盖曲线曲率、物理限速、四种工程敷设与造价、穿楼补偿、站台与制式、段场面积及用地、付费换乘距离、严格存档校验、源数据完整性、年代过滤、撤销刚创建线路后的状态恢复。

## Electron 交互验收

`npm run verify`：46 项断言通过，完整交互验收约 166 秒；没有挂机、长视频或压力测试。Chromium 网络仿真从重新载入前设为 offline，本地应用通过 `metro://app/` 加载。城市就绪时间 4.569 秒。

- 外部网络请求：0。
- 页面 / 控制台错误：0。
- 本地资源加载失败：0（主动重新载入引起的正常导航取消不计入资源错误）。
- 离线中文字体与史实地图真实渲染；1992 年不提前出现未来线网；日出剧场 OGG 真实解码播放。
- 真实鼠标连续落站、自动站台与首末双渡线、区间控制点拖拽、浅埋强制覆盖、拆迁高亮与补偿。
- 两条玩家线路、站厅旋转、地下出入口、付费换乘通道、四线越行配线、切换浅色主题。
- JSON 文件实际落盘、重新读取、错误存档不覆盖当前蓝图。
- 陆地空地圈画车辆段、计算驻车、入段线接入正线。
- 旧源 8 个指定 JSON 与 178 个 gzip 的 SHA-256 均与编译时一致；旧仓库未作写入操作。

原始机器记录见 `verification-report.json`。

## 独立发行版验收

`npm run package` 已生成 `release/ShenzhenSubwayBuilder/ShenzhenSubwayBuilder.exe`，本地运行目录约 427MB（含 Electron / Chromium）。不需要 Node、npm、Vite 服务或旧仓库即可游玩。

`node tools/smoke-package.mjs` 对独立 EXE 重新执行断网启动、中文地图与 1992 年历史节点检查；确认 `app.isPackaged = true`，外部请求和控制台错误均为 0。见 `packaged-smoke-report.json`。发行文件扫描确认不存在 `ffmpeg.exe` / `ffprobe.exe`。

## 1600 × 980 实机截图

| 截图 | 验收内容 |
|---|---|
| `screenshots/stage1/01-dark-shenzhen-ghost.png` | 深色 3D 城市、真实海岸路网、史实透视镜 |
| `screenshots/stage1/02-smart-blueprint-cost.png` | 连续落站成线、曲线半径与速度、工程概算 |
| `screenshots/stage1/03-xray-hall-exits-transfer-trackwork.png` | 地下站厅、四出入口、手绘地下通道、付费换乘、四线越行配线 |
| `screenshots/stage1/04-history-richu-audio.png` | 日出剧场站史实与工程检视、报站入口 |
| `screenshots/stage1/05-curve-demolition.png` | 曲线精修、强制浅埋、建筑拆迁范围 |
| `screenshots/stage1/06-light-engineering.png` | 浅色工程图主题 |
| `screenshots/stage1/07-depot-polygon.png` | 地面车辆段圈地、面积与驻车列位 |

可在游戏右上角“读取”中选择 `screenshots/stage1/acceptance-blueprint.json`，恢复截图中的双线换乘方案。

## 数据边界与后续阶段

所有底图、字形、OGG 均已打包。140122 个建筑轮廓、50879 条道路、78 个历史事件、109 组分期/公开方案、449 段报站。缺失建筑高度与山体等高轮廓采用示意模型；补偿、绕行、驻车为游戏工程规则。原始史实与关键人工核查记录分别保存在 `public/data/archive/` 与 `tools/verified-history.json`。主界面不展示开发研究缺口或资料免责声明。

本阶段完成地图与建造闭环；实际运营、列车调度、客流与财务经营接后续阶段。
