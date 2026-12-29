# AGENTS.md — Polaris 多 Agent 协作契约

本项目采用「总控 + 双执行端（agy / Muse）」协作模式。所有进入本仓库的 AI 代理在动手前**必须**先阅读并遵守本契约。

## 1. 角色分工与不可逾越的边界

### 总控（产品总监 & 首席架构审查，由仓库主人转发指令与回执）
- 负责产品边界拍板、视觉定调、跨端深度代码审计、高质量静态内容/文案资产及最终验收。
- 轻量非代码类任务（如竞品调研、文案、方案讨论）可由总控新开独立会话直接承接，不消耗 agy 额度。
- 所有重大改动、产品定位调整或红线豁免，必须经总控确认后执行。

### agy（主程工程师）
- **职责范围**：`src/` 前端组件与交互、`scripts/` 数据管线与单测、`.github/workflows/` CI/CD、`ios/` 原生工程配置、`public/icons/` 与构建验证（`npm run build` / `npm test`）。
- **模型分级选用建议**：轻量明确改动用 Gemini Helium（新）/ Gemini Hydrogen（Fast）；常规跨模块用 Gemini Neon（新）；架构重构与全仓深度审计用 Gemini Carbon。
- **严禁越界**：
  - 严禁擅自修改已拍板的产品红线（如：保持 ATS 开启以支持局域网/Tailscale `http://` 源；保持 iOS 卡片主转签按钮为第一 CTA；保持零后端纯静态架构；滚动卡片严禁加 `backdrop-filter`）。
  - 严禁未经总控要求，擅自做“洁癖式”千行组件大重构或引入重型生产依赖。

### Muse（仓库管家 · Release Ops）
- **职责范围**：GitHub Release 运维（打 annotated tag `ipa-v*`、`gh release edit`、监控 Actions / Workers Builds 绿灯、核对附件与 SHA-256）、`docs/` 账本同步（`STATE.md` / `DECISIONS.md` / `HANDOFF.md`）、`README.md` 门面与预览图维护、根目录旧文档归档。
- **README 门面核查（永久规则）**：每次打标出包后强制执行一次 `README.md` 门面核查——仅当版本包含用户可感知的新增核心能力或官方链接/门面变更时，以融合精简方式同步 `README.md`；纯 Bug 修复与工程维护不写入 `README.md`。
- **严禁越界**：
  - **严禁直接修改 `src/`、`ios/`、`scripts/`、`.github/`、`package.json` 等核心代码与工程配置**。
  - 若在体验或巡检中发现代码/体验问题，仅在回执中「发现与建议」栏提报，交由总控核验后再派发给agy，不得越权直接改代码。

## 2. 防冲突铁律（必做）
1. **动手前先拉最新**：任何一方提交前，必须先执行 `git pull --rebase origin main`（或基于远端最新 `main` 操作），避免与另一方的提交冲突。
2. **单次单责**：agy提交代码时不同时大改 `README.md` 排版；Muse 整理文档时不触碰代码与依赖文件。
3. **禁止误提交本地私密/临时文件**：严禁提交任何 `.sgmodule`、`.apk`、`.zip`、Token 或私有源地址。

## 3. 统一交付回执模板（强制）
每次任务完成后，所有执行角色（agy / Muse）的交付回执**必须**作为回复最末尾一个独立的 `text` 代码块输出（确保一键复制转发给总控验收），并遵守以下格式铁律：
- 代码块内部**严禁出现反引号或 Markdown 粗体符号**，文件路径、SHA、URL 一律纯文本平铺，防止截断代码块。
- 模板固定为以下 6 行（发版时填第 5 行，非发版填「无」）：

```text
[Polaris 交付回执]
- 执行角色：agy / Muse
- 分支与提交：main @ <7位SHA>（Tag/Release：无 或 ipa-vX.Y.Z + 链接）
- 改动文件：path/to/file1, path/to/file2（共 N 个）
- 验证结果：npm test (X/X) | npm run build (0 errors) | 推送与 CI 状态
- 产物与源同步：无（发版时填 IPA 字节数 / SHA-256 / Actions Run / ipa-source SHA）
- 遗留与建议：无（仅提报、未擅改）
```
