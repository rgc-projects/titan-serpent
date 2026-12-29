# AGENTS.md — 《泰坦巨蟒：星核狂潮》（`titan-serpent`）项目工程规范

> 当前代码基线版本：`v1.0.0`（`@rgc/game-kit@v0.1.7`）。项目采用「1 核（`src/core` + `src/render`）+ 双壳（`src/shells/web` + `src/shells/minigame`）」全 Canvas 架构。完整发版状态、TapTap 后台草稿与待办见 [docs/HANDOFF.md](docs/HANDOFF.md)。

## 1. 目录与分层铁律
- **`src/core/`**：纯 TypeScript 玩法、数值、配置与存档迁移逻辑，**绝对禁止引用 DOM / Canvas / Audio**，确保 Vitest 无头运行。
- **`src/render/`**：全 Canvas 渲染与 Web Audio 表现层（主战斗 `CanvasRenderer`、大厅与面板 `CanvasUiRenderer`、军械库 `ArmoryHangarRenderer`、音频 `SoundEngine`），订阅 `TypedEventBus` 解耦核心战斗逻辑。
- **`src/shells/`**：共享业务动作与服务（`armoryActions.ts`、`battleActions.ts`、`cloudSync.ts`、`platformServices.ts`、`transitions.ts`）；
  - `src/shells/web/main.ts`：Web / TapTap H5 / Capacitor Android 共享纯 Canvas 入口（生产无 DOM UI）；
  - `src/shells/minigame/game.ts` + `storage.ts`：微信小游戏无 DOM 入口，**已落地并保持功能对齐**，任何 UI / 交互动作改动必须同步双壳。
- **`src/dev/`**：仅允许在 `if (import.meta.env.DEV)` 内动态 `import()`，生产打包必须 **0 字节残留**。

## 2. 平台、云服务与多端红线
- 所有广告、登录、本地双槽存档、云同步、远程配置、排行榜、成就、埋点、震动与安全区统一通过 `import { sdk } from 'virtual:rgc-sdk'` 调用；渠道配置统一声明于 `rgc.config.ts`，严禁为多平台开设并行 Git 分支或写入服务端密钥。
- **战斗零 IPC 隔离**：战斗进行中与普通暂停严禁调用 TapTap JSBridge / 云存档 / 排行榜 / 埋点，仅在结算、返回大厅或显式手动同步时 flush，防止移动端音频卡顿。
- **旧版 WebView（Chrome 70）与 Apple WebKit 兼容**：`vite.config.ts` 锁定 `['es2018', 'chrome70', 'safari13']` 与 `cssTarget: 'chrome70'`，`src/polyfills.ts` 须于入口首行导入，TapTap 产物 JS 中 `??` 运算符数量必须为 `0`；音频管线须维持 `pauseReasons` 状态机、限并发（2）错峰解码与宽容时钟 Watchdog。
- **微信 4MB 硬顶预算**：微信包体当前已接近 `4096 KiB` 上限（见 `docs/HANDOFF.md`），每次改动源码或 `public/` 资源后必须复核 `npm run pack:wechat` 不超 4MB。
- **GitHub 操作**：推送 `rgc-projects/titan-serpent` 统一通过 WSL 中的 `gh` 与 WSL `git` 执行（见工作区上级 `AGENTS.md`）。

## 3. 全生命周期视听一致性与品质原则
- **画风与资产同源**：统一采用「粗黑描边手绘工业机甲风」，正式贴图存放于 `public/sprites/hd/*.webp` 并在 `src/render/SpriteRegistry.ts` 注册；新增实体须同步交付高清资产，具象 Boss / 载具须采用 2D 剪纸分件骨骼。
- **状态衍生不降级**：攻击特效统一复用 `GlowBatchRenderer` / 共享渲染管线（严禁 `ctx.shadowBlur`、严禁战斗每帧 `createRadialGradient`、严禁无保护 `ctx.roundRect`）；部位破损、阵亡解体与治疗/受击反馈须基于原高清视觉风格衍生。
- **高频混音防疲劳**：面向连射、滑动悬停、连续拾取等高频并发场景约束频段、冷却与并发上限，音频调整交付前必须实耳试听。

## 4. 发版前强制门禁
```powershell
npm run check                  # tsc --noEmit + vitest run + rgc build --target web (含 0-DEV & 0-跨端泄露门禁)
npm run pack:taptap            # 输出 releases/titan-serpent-taptap-h5.zip (<= 5 MB, Chrome 70 零 ??)
npm run pack:wechat            # 输出 releases/titan-serpent-wechat/ (<= 4 MB)
npx rgc build --target android # 验证 Capacitor Android 构建门禁 (<= 12 MB)
```
所有视觉、交互与音频改动交付前，必须以真实玩家视角完成 `390×844` 竖屏实机浏览器关键帧审图（0 报错、0 重叠裁切）与音频试听。
