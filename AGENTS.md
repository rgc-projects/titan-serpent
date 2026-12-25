# AGENTS.md — `泰坦巨蟒：拆城狂潮` (`titan-serpent`) 项目工程规范

> 本项目基于 `@rgc/game-kit` 与工作区总架构构建，遵循「1 核 (`src/core` + `src/render`) + 多壳 (`src/shells/*`)」规范。

## 1. 目录与分层铁律
- **`src/core/`**：纯 TypeScript 玩法、数值、配置与存档迁移逻辑，**绝对禁止引用 DOM/Canvas/Audio**，确保 Vitest 无头运行。
- **`src/render/`**：游戏画面与音效表现层，订阅 `TypedEventBus` 解耦核心战斗逻辑。
- **`src/shells/web/`**：Web / TapTap H5 / Android (Capacitor) 共享的 WebView 壳与 HTML/CSS UI。
- **`src/shells/minigame/`**：微信/抖音小游戏无 DOM 壳（仅在立项进军微信原生小游戏时扩展）。
- **`src/dev/`**：仅允许在 `if (import.meta.env.DEV)` 内动态 `import()`，生产打包必须 **0 字节残留**。

## 2. 平台与云服务规范
- 所有广告、登录、本地双槽存档、云同步、远程配置、排行榜、埋点、震动与安全区统一通过 `import { sdk } from 'virtual:rgc-sdk'` 调用；
- 渠道与云服务组合统一在 `rgc.config.ts` 中声明，严禁为多平台开设长期并行 Git 分支；
- 严禁在 `rgc.config.ts` 或前端源码中写入任何服务端私密密钥（AppSecret / API Token）。

## 3. 全生命周期视听一致性与品质原则
- **画风与资产同源**：本项目统一采用「粗黑描边手绘工业机甲风」，正式贴图存放于 `public/sprites/hd/*.webp` 并在 `src/render/SpriteRegistry.ts` 注册；新增实体须同步交付高清资产，并按 2D 剪纸分件骨骼规范驱动可动部件。
- **状态衍生不降级**：无论是敌我攻击特效（统一复用 `GlowBatchRenderer` / 共享光束与粒子管线、零 `shadowBlur`），还是部位破损、阵亡解体与战利品演出，都必须与原实体保持同一高清美术标准与资产同源（直接基于原分件贴图或原图透明安全撕裂，按体量分级），严禁在局部环节退化为简陋几何占位。
- **高频混音防疲劳**：音频设计须面向实战高频并发场景（连射、连续交互、密集拾取、周期被动等），合理控制音色频段、分键冷却与并发上限，杜绝尖刺杂噪或机械重复听觉疲劳。

## 4. 发版前强制门禁
```powershell
npm run check          # tsc --noEmit + vitest run + rgc build (含 0-Dev & 0-跨端泄露门禁)
npm run pack:taptap    # 输出 releases/titan-serpent-taptap-h5.zip
npm run pack:wechat    # 输出 releases/titan-serpent-wechat/
```
所有视听与交互改动交付前，必须以真实玩家视角完成实机浏览器关键帧审图与音频实耳试听，确认无裁切、无违和感、无报错。
