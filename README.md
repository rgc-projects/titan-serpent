# 《泰坦巨蟒：星核狂潮》（`titan-serpent`）

逐梦星空工作室（DreamStar Studio）原创三星域动作肉鸽蛇形机甲拆城游戏。采用「1 核（`src/core` + `src/render`）+ 双壳（`src/shells/web` + `src/shells/minigame`）」全 Canvas 架构，基于 `@rgc/game-kit@v0.1.6` 统一支持 Web / TapTap H5 / 微信小游戏 / Capacitor Android 四端构建。

- **在线试玩（工作室官网 R2 托管）**：https://games.gcrdev.top/play/titan-serpent
- **工程协作规范**：[AGENTS.md](AGENTS.md)
- **当前发版状态与交接手册**：[docs/HANDOFF.md](docs/HANDOFF.md)
- **第三方素材许可**：[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)

## 本地开发与验证命令

```powershell
npm install
npm run dev                     # 启动 Web 开发服务器（Vite）
npm run typecheck               # TypeScript 类型检查（tsc --noEmit）
npm run test                    # 运行全量 Vitest 无头单测
npm run check                   # typecheck + test + Web 生产构建与门禁
```

## 多端打包命令

```powershell
npm run pack:taptap             # 生成 TapTap H5 竖屏包 releases/titan-serpent-taptap-h5.zip
npm run pack:wechat             # 生成微信小游戏目录 releases/titan-serpent-wechat/
npx rgc build --target android  # 验证 Capacitor Android 构建门禁
```

## 目录结构

```text
src/
  core/       # 纯 TypeScript 玩法、数值、存档迁移与经济系统（零 DOM/Canvas/Audio）
  render/     # 全 Canvas 渲染管线、大厅/军械库 UI 与 Web Audio 音效引擎
  shells/     # 共享业务动作（armoryActions / battleActions / cloudSync / transitions）与双端入口
    web/      # Web / TapTap H5 / Capacitor Android 入口
    minigame/ # 微信小游戏无 DOM 入口
  dev/        # 仅开发环境按需加载的特效与实战实验室（生产 0 字节剥离）
tests/        # Vitest 自动化回归与数值压测套件
public/       # 高清机甲贴图、音频与静态资源
docs/         # 交接手册（HANDOFF.md）与历史设计归档
```
