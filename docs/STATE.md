# STATE — Polaris 当前状态

## 唯一真相源总控看板（Single Source of Truth）
> 维护规则：仅由 Muse 单点更新；总控、运营、agy、Muse 所有会话均以本节为唯一准绳。

**四方分工（2027-01-01 定稿）**：真人 Owner 最终拍板、真机终验、对外社区真人发声；总控管产品+架构+质检（路线图与宣发策略、公开页面独立复核、精准派单、守红线）；agy 管全部前端与 iOS 代码、Bug 热修、本地构建与类型检查；Muse 管平台运维+仓库管家（Release 发版与产物核验、altstore-source/ipa-source 同步、Cloudflare/Telegram/Google 等外部平台机械操作、单点维护本看板）。
**Muse 执行纪律**：聚焦确定性清单与平台运维，不做开放式 UX 主观评审；汇报线上状态基于源码核实或逐项实测，禁止凭印象推断未验证功能；每次发版、同步或文档更新返回标准 [Polaris 交付回执]。

### 1. 当前基线（截至 2027-01-01）
- 代码基线：`ipa-v0.8.0` 正式版已发布（tag 打在 `84b6a3d`，IPA 2,097,589 字节，buildVersion 32，SHA-256 8dd1d1591205c747720b842a6514224d23efc2f2d1bcc573bd8aaecaffa703c0，dyld 校验通过）
  - 已落地：纯 iOS 聚焦（安卓模块与管线已下线）、GitHub 跨端搜索精确命中 `.ipa`（`9872267`）、设置页底部静态署名 + `去 GitHub 点 Star · 反馈问题`（`95bba51`）、双语 README 与 `suggest_app.yml` 同步（`5d122ac`）、桌面端 Chrome 全站毛玻璃修复（`ffa8755`）
- 线上域名：`https://polarishub.app` 已上线；旧域名 `polaris.finn199502.workers.dev` 保留 2–4 周迁移提示条（元旦不切 301）
- 已执行不可逆外部动作（**严禁重复**）：
  - Reddit `r/sideloaded` Modmail 已于 `2026-12-31` 由 `u/Party-Expression-251` 发送，等版主回复
  - HelloGitHub `#5627` 已提交自荐

### 2. 今天仅剩（2026-12-31）
- [x] 真机最终回归 `v0.8.0`（测搜 `itv` 置顶 `.ipa`、系统语言跟随、归档微标、设置页无安卓切换且底部 Star/反馈外链正常）

### 3. 近期排期（Next）
- **短期（1 月上旬：宣发收割 + v0.8.1 热修，宣发运营由 Muse 负责）**：分波次宣发不扎堆；Linux.do 首发今晚越南时间约 19:30（北京时间 20:30）；Reddit 等版主回复后周二至周四晚发英文帖；消化前两波反馈后再发 V2EX /go/share；跟进 HelloGitHub #5627。v0.8.1 只修真实反馈 Bug 与 P1 细节（含软件源双语复合标题致翻译入口隐藏），不开新功能，记录需求频次。旧域名迁移提示保留 2–4 周，1 月中下旬切 301。
- **中期（1 月中旬起 v0.9.0）**：10 天后按反馈频次排序排队池 4 项（收藏导出 AltSource JSON+独立 Secret Gist、空白图标 UI 兜底、外部源关联星标/微标、详情补包体/协议/预览）。
- **远期（v1.0.0 / Star 200–500+）**：社区共治目录、关于页底克制赞助入口、v0.9.0 闭环后 Show HN / Product Hunt。
- **2027-01-01 元旦正式发版（09:30 +07:00）**
  - [x] 触发 `sync-data.yml` → 打 `ipa-v0.8.0` 正式包 → 同步 `altstore-source.json`（升 `0.8.0`）与 `capbeard/ipa-source` → 更新 `docs/STATE.md`（2027-01-01 完成）
  - 暂缓项 P1-2/3/5/7/8/10/11 归档至 v0.8.1 热修池，节后按反馈排期
  - v0.8.1 热修池补记：更新说明截取函数 pickPreferredReleaseNotes 跟随软件当前语种（中文取 ### 中文、英文取 ### English），并统一剥离产物信息/SHA-256/安装说明尾巴段
  - [x] `@polaris_ipa` 元旦公告已发（帖 14）并转发 `@polaris_ipa_chat`（消息 104）
  - [ ] 发 Linux.do 首发帖（200–400 字、4 要素、`polarishub.app` + GitHub + 预览图、自然求 Star、不提 Telegram）
- **2027-01-02 — 01-08 节后承接**
  - [ ] 获 Reddit 版主同意后，周二至周四 20:00–22:00（越南时间）发 `r/sideloaded` `[Release]` 帖（严禁 `t.me`，勿重发 Modmail）
  - [ ] 吸收首波反馈，必要时发 `v0.8.1` 热修，随后发 V2EX `/go/share` 接力
  - [ ] 2–4 周后再将旧域名切 301

### 4. 未来版本池与否决红线（Backlog & Non-Goals）
- **`v0.8.1` 热修池（1 月上旬轻量收口）**：
  - 软件源图标空白/透明占位时前端自动回退首字母或通用占位图（从 v0.9.0 提前）
  - 搜索页 `GitHub` Tab 双段空状态提示去重并修正按钮文案
  - 软件源双语复合标题（如 `AirBeep`）翻译入口识别修复
  - 首屏可关闭单行定位语、卡片归档/停更微标视觉强化与轻量展开指示、收藏空状态文案「点亮星标」统一为「收藏」
- **`v0.9.0` 排队池（严控 3 项，1 月 10 日按首周真实反馈最终定序）**：
  - 收藏一键导出标准 AltSource JSON + 可选新建独立 Secret Gist 生成个人订阅直链（硬约束：严禁复用云同步 Gist、白名单序列化防漏 PAT、自动剥离 Gist Commit SHA、导入必弹预览确认窗）
  - 应用详情与转签前信息补齐（转签前露出 `minOSVersion`，展开区补 SPDX 开源协议、`.ipa` 包体大小、权限声明及仅展开态懒加载且固定 `9:19.5` 比例的预览截图）
  - 第 3 项按首周反馈二选一：纯前端自定义添加 GitHub 仓库追更（含 Stable/Beta/Nightly 通道分级 + 15–30 分钟本地缓存与限流重置倒计时）或外部源自动关联 GitHub 星标与停更/归档微标
- **`v0.9.5 – v1.0.0` 远期池**：
  - `v0.9.0` 第 3 项未入选的另一项
  - 镜像下载加速升级（精选 2–3 个公益镜像带一键测速 + 支持自定义镜像前缀）
  - GitHub Issue 自动初筛投稿 Bot（自动验活/开源协议/`.ipa` 资产，人工一键 Merge）+ 旧域 `workers.dev` 满 2–4 周切 301
  - 关于页底克制赞助入口 + Show HN / Product Hunt
- **明确否决（Non-Goals，禁止回流）**：不做 iOS 桌面小组件（占免费 Apple ID 名额 + App Group 易碎）、不做快捷指令、不做安卓端、不做账号/服务端代理/签名服务/盗版托管、不做软件内 UGC 公共发帖广场；不降级兼容 iOS 15 IPA（引导 Safari PWA + TrollStore）；不跟进 tvOS 支线；不采纳 IPA-Watch 的 Atom feed 降级与官网/byte-range 散包抓取（PWA 端受 CORS 拦截）

### 5. 数据快照（2026-12-31）
- 7 日 Cloudflare Analytics：833 Visits / 1.83k PV（iOS 66.15%、Desktop 20.28%、Android 5.52%）
- 累计下载：1,924 ｜ GitHub Star：49（下载/星标比约 39:1）｜ iOS 收录：176 款

---

更新：2026-12-31（Muse · **Polaris v0.8.0 待发**：中英双语跟随系统、6 大场景专题、更新说明端侧翻译、已归档/超 1 年未更新微标、60px 液态玻璃底栏；安卓模块与数据管线已完整下线，纯 iOS 定位；正式版定于 2027-01-01 打 tag，当前最新 Release 仍为 v0.7.2，分支 `main`）

- 仓库地址：https://github.com/capbeard/polaris
- 生产域名：https://polarishub.app/（隔离 Cloudflare 账号 Worker `polaris` 自定义域名，2026-12-31 绑定验证 200；旧域 https://polaris.finn199502.workers.dev/ 保留服务并挂迁移横幅，2–4 周后上 301）
- 旧域名 301 跳转桩：https://newworld.finn199502.workers.dev/（已断开 Git 自动部署，仅保留为 301 跳转桩：`ENABLE_LEGACY_REDIRECT=true` + `assets.run_worker_first=true`）
- 域名隔离红线：`polarishub.app` 为 Polaris 公开产品域名，子域名不给家庭 NAS 用；私人域名 `fnhubx.com` 永不用于 Polaris 推广，两域名永不交叉。
- 主分支：`main`
- **产品形态**：纯净第三方应用目录，三底栏 **应用（`/`）/ 收藏（`/favorites`）/ 设置（`/settings`）**；对外 Slogan 统一为 **「Polaris — 开源应用与侧载雷达」**（英文副标 `Open-source app & sideload radar.`），首页顶栏保持极简 `[北极星图标] Polaris` 不加口号。
- **历史 Release**：
  - `ipa-v0.1.0`：https://github.com/capbeard/polaris/releases/tag/ipa-v0.1.0
  - `ipa-v0.2.0`：https://github.com/capbeard/polaris/releases/tag/ipa-v0.2.0
  - `ipa-v0.2.1`：https://github.com/capbeard/polaris/releases/tag/ipa-v0.2.1
  - `ipa-v0.3.0`：https://github.com/capbeard/polaris/releases/tag/ipa-v0.3.0（Actions run `51539727377`）
  - `ipa-v0.3.1`：https://github.com/capbeard/polaris/releases/tag/ipa-v0.3.1（Actions run `51548135064`）
  - `ipa-v0.3.2`：https://github.com/capbeard/polaris/releases/tag/ipa-v0.3.2（Actions run `51559621967`）
  - `ipa-v0.3.3`：https://github.com/capbeard/polaris/releases/tag/ipa-v0.3.3
  - `ipa-v0.4.0`：https://github.com/capbeard/polaris/releases/tag/ipa-v0.4.0（`57cf3f1`，Actions run `51736851261`）
  - `ipa-v0.4.2`：https://github.com/capbeard/polaris/releases/tag/ipa-v0.4.2
  - `ipa-v0.4.3`：https://github.com/capbeard/polaris/releases/tag/ipa-v0.4.3
  - `ipa-v0.4.4`：https://github.com/capbeard/polaris/releases/tag/ipa-v0.4.4（Actions run `52196852742`）
  - `ipa-v0.5.0`：https://github.com/capbeard/polaris/releases/tag/ipa-v0.5.0（Actions run `52214120458`）
  - `ipa-v0.5.1`：https://github.com/capbeard/polaris/releases/tag/ipa-v0.5.1（Actions run `52245807025`）
  - `ipa-v0.5.2`：https://github.com/capbeard/polaris/releases/tag/ipa-v0.5.2（Actions run `52284269784`）
  - `ipa-v0.5.3`：https://github.com/capbeard/polaris/releases/tag/ipa-v0.5.3（Actions run `52307510753`）
  - `ipa-v0.6.0`：https://github.com/capbeard/polaris/releases/tag/ipa-v0.6.0（Actions run `52323610963`）
  - `ipa-v0.6.1`：https://github.com/capbeard/polaris/releases/tag/ipa-v0.6.1（Actions run `52460838474`）
  - `ipa-v0.7.0`：https://github.com/capbeard/polaris/releases/tag/ipa-v0.7.0（tag commit `1fc2e7e`，Actions run `52495601547`，IPA `2,026,353` 字节，`buildVersion` 25，`ipa-source` 同步 `18715ee`）
  - `ipa-v0.7.1`：https://github.com/capbeard/polaris/releases/tag/ipa-v0.7.1（tag commit `7c22cdb`，Actions run `52657940624`，IPA `2,032,607` 字节，`buildVersion` 26，`ipa-source` 同步 `2c513e4`）
  - `ipa-v0.7.2`：https://github.com/capbeard/polaris/releases/tag/ipa-v0.7.2（tag commit `345e551`，Actions run `52677139939`，IPA `2,033,994` 字节，`buildVersion` 27，`ipa-source` 同步 `509f993`）
- **现行下线项（v0.3.1 起）**：已彻底下线私服容器（Docker）、「今日种草」、全部 RSS/TG 信息流管线与 Telegram 推送残留；`run-all.mjs` 仅保留 `sync-ios.mjs` + `sync-android.mjs`。
- **Polaris v0.3.3 变更摘要**：
  1. **iOS 搜索防放大 & GitHub 搜索净化**：全站 `<input>`/`<textarea>` 移动端字号设为 `text-[16px] lg:text-xs`，`AppLayout.astro` viewport 补 `maximum-scale=1, viewport-fit=cover`；GitHub 公开搜索容器加 `overflow-x-hidden`、标题 `break-all min-w-0`、卡片对齐 `AppCard`（补 Star 图标、作者头像、版本与 IPA/APK 徽章），缓存升至 `v2`，自动识别并折叠 `homebrew-*` / CLI / dotfiles 等非安装包噪音仓库。
  2. **收藏页分段指标条 & 消红点闭环**：顶部三张统计卡与筛选胶囊合并为一体化 3 格毛玻璃 Segmented Metric Bar（`全部` / `已下载` / `可更新`），空收藏夹隐藏统计条与搜索框；新增 `ignoredVersion` 字段与 `标为已装` / `跳过此版` / `全部标为已装` 操作，Polaris 内下载/转签自动推进 `downloadedVersion` 并清除 `ignoredVersion`。
  3. **ETag 实时追更 & 零闪烁水合**：新增 `src/lib/githubReleases.ts`（并发 4、持久化 `ETag` + `If-None-Match` 省流、30 分钟静默节流），收藏页顶栏新增「检查更新」按钮与诚实时效文案；主目录显示 `目录同步于 X 前`；「设置 → 进阶」新增可选本地 **GitHub Personal Access Token**（仅存 `localStorage`，不随备份导出，限额提至 5,000 次/时）；`/favorites` 与 `/settings` 改为 `client:only="react"` + 同步读取 `localStorage`，消除 `0 → 1` 与 `LCSign → Feather` 闪烁。
  4. **TeleStore 兼容 & 门面装潢**：增强 `url.ts` 与 `altsource.ts` 对缺失 `bundleIdentifier`、中文/空格 URL、字符串 `size`/数字 `version` 的容错及清晰可读的 CORS/超时/JSON 错误提示；`CustomSourcesPanel` 补兼容性说明；统一对外 Slogan 并重构 `README.md` 首屏门面；版本号全仓升至 `0.3.3`。
  5. **出包前最终精修（浅色极黑 + 5 项体验收口）**：深色黑金保持不变，浅色模式主按钮与大块选中态改为 `#111318` 深炭黑 + 白字、底栏激活态改为 `rgba(17,19,24,0.06)` + `#111318`、琥珀 `#D97706` 仅作微点缀；新增 `polaris:apps-tab:v1` 记忆视图；自定义源有订阅默认折叠表单并显示 `管理源 (N)` / `+ 添加源`；补齐源与源内应用图标及 `tintColor` 回退；`isGitHubDownloadUrl` 仅代理 `/releases/download/` 等二进制直链（修复 Joplin 发布页误走镜像）；安卓 APK 架构优先级改为 `arm64-v8a` > `universal`/无架构 > `arm32v7` 并重新同步 `android.json`。
  6. **最终补丁与出包规范（`f9c0e15` → `ea55fe7` + Release 修复）**：自定义源列表 PC 端补齐双列网格、搜索框一键清空按钮、设置页按使用频率重排为 3 组并补齐左侧图标对齐；全站 `AppCard` 操作栏统一单行布局（iOS 左侧 `[收藏][复制][下载]`、右侧实心分裂按钮 `[LCSign | ▾]`；安卓保留右侧 `[下载]`）；支持 Tailscale / 局域网 `http://` 自定义源（iOS 原生 `CapacitorHttp` + `NSAllowsArbitraryLoads=true` 直连，HTTPS 网页端给出明确 Mixed Content 引导）；补齐 Polaris 自身在自定义源中的图标回退与 `/apple-touch-icon.png` 静态资源；新用户默认主题改为 `system`（跟随系统）；新增 `src/lib/customSourceCache.ts`（30 分钟 SWR 缓存、单源与一键全部强刷、后台静默刷新失败不弹报错 Toast）；修复 `build-ipa.yml` 中 `gh release edit` 补充 `--draft=false --tag "${TAG_NAME}"` 并更新 v0.3.3 发版说明，避免重打 tag 后 Release 卡在草稿态。
- **Polaris v0.4.0 变更摘要**：
  1. **搜 GitHub → 无限应用库闭环**：GitHub 公开搜索结果全部升级为一等 `AppCard`，支持一键收藏纳入 ETag 实时追更、展开按需解析 Latest Release 资产（`.ipa` / `.apk`，`arm64-v8a` 优先）、直接唤起 `[LCSign | ▾]` 分裂转签与 GHProxy 镜像直链；混排场景展示克制 `IPA` / `APK` 微标。
  2. **排序引擎、历史版本与停更预警**：管线新增隐藏 `heatScore`（累加最近 5 个 Release 对应平台安装包 `download_count`，卡片不显数字）并优先选取正式稳定版（过滤 `nightly / beta / dev / canary` 日构）；「高星热门」更名「精选库」，移除「宝藏精选」与「精选」徽章，仅保留 `热度` / `最近更新` / `高星` 三维并收进 `共 N 款` 同行轻量下拉 `按热度 ⌄`；详情抽屉按需懒加载最近 5 个含安装包的「历史版本」；超过 180 天 / 1 年未发新版的项目在右侧时间位提示停更预警。
  3. **收藏页高频主场进化**：砍掉「已下载」分组，升级为「收藏即追踪」（收藏即记录 `trackedVersion`）；顶部重构为单行 2 格 `44px` 紧凑分段条（`全部 N` | `可更新 M`）+ 并排「检查更新」按钮；支持可更新自动置顶、常用置顶（Pin）、点击版本对比条直看更新日志。
  4. **自定义源升维**：常驻跨源搜索框（检索全部已订阅源含折叠源并标注 `来自 XXX 源`）、多源筛选胶囊、主动点击「粘贴并添加」（绝不自动读剪贴板）、推荐公开源扩展至 4 个官方/开源标杆源并标「第三方公开源」，非 URL 关键词支持一键检索 GitHub 开源源（`topic:altsource`）。
  5. **设置页精简与 iOS 18 原生微质感**：外观改为内联 `浅色 | 深色 | 系统` 三格分段控件，新增内联「默认首页：`应用 | 收藏`」；移除「本地更新通知」冗余「立即检查」按钮、新增可选「6 天重签提醒」开关；补齐公开 Telegram 交流反馈群与 GitHub Issues 入口；移除站内更新提示弹窗（`#polaris-update-popup`）；配齐 `Any / Dark / Tinted` 三版北极星图标、接入 `@capacitor/haptics` 轻触觉反馈，`ShareExtension` 同时支持导入 JSON 源与 GitHub 仓库。
- **出包前瘦身与 Bug 修复**：GitHub 仓库收藏严格按小写 `owner/repo` 精确匹配，修复同名仓库（如 `TwinDesk`）收藏状态碰撞问题；首页去除独立排序行释放 ~40px 首屏空间。
- **v0.4.0 发布前 4 项真机修复与增强**：
  1. **镜像加速默认关闭**：`getDefaultPrefs().mirror.enabled` 改为 `false`（默认直连 GitHub 官方源，避免海外/代理环境被镜像卡住）；设置页补充 wrap 提示说明。
  2. **更新说明 5 秒超时与 4 态闭环**：`fetchLatestGitHubReleaseBody` 与 `fetchReleaseNotesWithStatus` 统一增加 5s `AbortController` 超时保护；`AppCard` 移除不稳定依赖数组，严格区分 `loading / success / empty / error`（空正文显示「该版本暂无更新说明」，超时/限流/失败立即收起骨架屏并附「重试」按钮，不阻塞下方仓库与历史版本）。
  3. **自定义源支持 Android `.apk`**：复用 AltSource / Polaris JSON 链路识别 `.apk` URL 或显式 `platform: "android"` / `type: "apk"`（不引入 F-Droid 巨型 `index-v2.json`）；`.apk` 卡片自动隐藏 `[LCSign | ▾]`，主按钮切换为实心 `[下载]`；`customSourceCache`、`FavoritesPanel`、底栏红点与本地通知同步支持 `.apk` 自定义源版本追踪。
  4. **GitHub Token 真实 `/rate_limit` 校验**：保存时真实直连 `GET /rate_limit`（5s 超时，不耗配额，绝不输出日志或写入备份）；200 动态展示真实 `剩余 / 总量`，401/403 拒绝保存并红字报错，断网/超时允许本地暂存并提示稍后点击「测试」。
- **Polaris v0.4.1 变更摘要（纯体验精修）**：
  1. **收藏卡片降噪（正常静默、异常显性）**：主卡片移除「已是最新」「已跳过此版」「已暂停追踪」常态灰色横条（释放 ~44px 高度），仅在 `hasUpdate === true` 且未暂停追踪时渲染醒目的版本更新对比条（`有新版本 vX → vY` + `标记已更` / `跳过`）；常态追踪信息收进展开区顶部一行轻量状态栏。
  2. **收藏「暂停追踪」全链路静默**：`FavoriteRecord` 新增可选 `trackingPaused?: boolean`（默认 `false`，兼容旧数据与备份导入导出）；`storage.ts` 新增 `toggleFavoriteTrackingPaused`，`recordDownloadFavorite` 保留该标志；展开区顶部状态行提供「暂停追踪 / 恢复追踪」切换按钮；暂停后 `hasUpdate` 强制为 `false`，不计入可更新数量、不进可更新筛选、不点亮底栏红点、`runLiveCheck` 跳过请求以省 GitHub 配额、`notifications.ts` 不发送本地更新通知。
  3. **「钉（Pin）」三层排序与右上角降噪**：收藏页严格按 `可更新（按最新更新时间倒序）> 已置顶（按 pinnedAt 倒序）> 普通收藏（按 savedAt 倒序）` 排序；未置顶卡片右上角不再显示空心 `Pin` 按钮（置顶/取消置顶操作收进展开区顶部状态行），仅已置顶卡片右上角常驻克制的实心小钉子（点击可直接取消置顶）。
  4. **自定义源默认折叠自适应 + 会话级记忆选中源**：「全部源」视图下仅 1 个源默认展开、2 个及以上源默认折叠为紧凑概览卡（含图标、源名、应用数、更新时间与单源刷新按钮），选中具体源胶囊直接展开，跨源搜索不受折叠影响；使用 `sessionStorage` 按平台（`polaris:active-custom-source:v1:ios|android`）记忆选中源，MPA 切页返回自动恢复，源被删除则回退「全部」。
  5. **版本号同步**：全仓版本号升至 `0.4.1`（`package.json`、`src/lib/version.ts`、`public/data/config/site.json`、`project.pbxproj`）。
- **Polaris v0.4.2 变更摘要（液态玻璃质感 + 分级触觉反馈）**：
  1. **双色材质与液态玻璃悬浮层**：浅色模式采用苹果冷灰 `#F2F2F7` + 纯白卡 `#FFFFFF`（`1px rgba(17,19,24,0.06)` 细描边与柔光投影）+ 曜石黑主按钮 `#111318`（琥珀 `#B45309`/`#D97706` 仅作可更新与已收藏微点缀）；深色模式采用 `#090B10` + `#11141C` 微纵深渐变与顶部镜面高光线 `inset 0 1px 0 rgba(255,255,255,0.08)`；仅固定悬浮层（顶部导航、状态栏遮罩、底部 Dock、Modal Sheet 与 Toast）使用 `blur(24px) saturate(180%)` 液态玻璃，滚动卡片 `.polaris-card` 严禁添加 `backdrop-filter` 保障 120Hz 滚动性能。
  2. **卡片排版精修（消灭胶囊汤）**：移除彩色分类胶囊与版本/体积灰框，统一为一行极简纯文字元数据 `效率工具 · v1.0.19 · 7.1 MB · 19 小时前`（左对齐图标左边缘，停更预警仅末尾用克制琥珀色）；右上角 GitHub 章鱼猫胶囊替换为无外框精致实心星 `★`（维持仅已置顶卡显示实心小钉子）；第三方图标统一 `rounded-[22.5%]` 超椭圆 + 极细内描边 + 柔阴影；操作栏左侧次级按钮去硬描边改极轻半透明底色，拉开与右侧实心主按钮的主次层次。
  3. **SF Symbols 双态 Dock**：底部三栏保留 `10px` 文字，图标升级为未选中 `1.75px` 描边 / 选中实心填充（圆角四宫格、书签、齿轮），叠加柔和选中高光胶囊。
  4. **物理微动效与分级触觉反馈**：新增 `.polaris-btn-press` 阻尼按压缩放（`scale(0.96)`，150ms `cubic-bezier(0.22,1,0.36,1)`），展开区维持 `grid-template-rows` 200ms 平滑过渡且遵守 `prefers-reduced-motion`；补齐并校准分级触觉（轻触感 `selection`/`light` 用于 Tab、筛选、收藏、复制、置顶、暂停追踪与设置切换；中触感 `medium` 用于转签、下载、标记已更、全部标为已装与 Token 保存；列表滚动/展开收起/搜索聚焦严禁震动）。
  5. **版本号同步**：全仓版本号升至 `0.4.2`（`package.json`、`src/lib/version.ts`、`public/data/config/site.json`、`project.pbxproj`）。
  6. **出包前收口升级（星标管线 + 分体底栏 + 全局 Spotlight 搜索）**：
     - `scripts/pipeline/sync-ios.mjs`：`repoTargets` 按小写去重，有 `GITHUB_TOKEN` 时取消 160 上限全量补星标，单批偶发失败兜底保留旧 `ios.json` 已有星标，防止 `SideStore/SideStore` 等应用星标缺失或被清空。
     - 分体液态玻璃底栏 & 21–22px Apple Hierarchical 双层透叠定制图标：左侧 3 栏胶囊 Dock（叠层应用栈、圆润饱满 SF 书签、精密三滑块）+ 右侧等高 `54px` 独立正圆形液态玻璃搜索按钮（SF 黄金比例放大镜），点击带 `selection` 触觉；`/` 与 `Cmd+K`/`Ctrl+K` 直开浮层。
     - 同页 `GlobalSearchModal` 全站四维聚合搜索浮层：经 `ModalPortal` + `flushSync` 同步唤起并自动聚焦输入框（防 iOS 自动放大且弹出系统键盘）；按「收藏 / 已订自定义源 / 精选库 / GitHub 公开仓库」分组复用 `AppCard` 渲染；移除「精选库 / 自定义源 / 收藏」顶部各自冗余搜索框（保留 `+ 添加源` 表单内「粘贴源地址 / 搜 GitHub 开源源」及外部 `importRepo` 展示）。
  7. **A+ 极简光学切面图标全量升级**：`public/icons/` 写入 4 份满铺无圆角权威 SVG（`icon.svg` / `icon-maskable.svg` / `icon-light.svg` / `icon-tinted.svg`），含单道雷达缺口弧线（58° 扫描缺口）、暖金锁相光点与 8 切面光学立体北极星（托底层防亚像素接缝）；新增 `scripts/generate-icons.mjs`（复用内置 `sharp`）全量导出 13 张无 Alpha 纯 RGB PNG（Web/PWA 9 张 + 根 `public/apple-touch-icon.png` + iOS 18 `AppIcon-Light/Dark/Tinted.png`）；图标缓存版本统一由 `?v=21` 升至 `?v=22`（`sw.js` `CACHE_NAME` 升至 `polaris-cache-v3`）。
- **Polaris v0.4.3 变更摘要（数据可信度 + 卡片视觉纪律 + 工程防呆收口）**：
  1. **iOS 精选库中文简介 + 管线防呆闸门**：接入 `scripts/pipeline/ios-summaries-zh.json`（88 款精炼中文一句话映射），`sync-ios.mjs` 按 `canonicalId`（回退 `ios:${bundleId}`）优先写入并无损同步 `ios.json` / `ios-index.json`（168 条、152 星标、164 heatScore、168 更新说明零丢失）；`sync-ios.mjs` 与 `sync-android.mjs` 写入前新增校验闸门（新条目为 0 或骤降 >30% 直接 `process.exit(1)`）。
  2. **卡片简介 2 行截断与展开看全文**：`AppCard` 主卡简介加 `line-clamp-2`，展开区顶部完整展示全文 `app.summary`。
  3. **数据可信度 3 项硬修复**：`githubSearch.ts` 取消第三方搜索结果误标 `isOfficial: true`；`githubReleases.ts` 新增并导出 `cleanReleaseNotesText` 清洗注释/HTML 标签/常见实体并折叠空行（复用到 `AppCard`）；`mirror.ts` 新增 `isPrereleaseVersion`，元数据行预发布版旁显示克制微标 `测试版`，且正式版追踪用户不因上游预发布版误报「可更新」。
  4. **交互与排版细节收口**：`CustomSourcesPanel` 修正折叠文案（`展开添加源` / `收起添加面板`）；`FavoritesPanel` 检查更新期间以旋转微图标替代突兀的 `0` 并补 `aria-busy`；`AppLayout` `<main>` 底部留白升为 `pb-[calc(7rem+env(safe-area-inset-bottom))]`。
  5. **零依赖自动化单测**：新增 `tests/core.test.mjs` 与 `npm test`（`node:test` + `node:assert/strict`），覆盖版本比对与预发布防误催更、更新日志清洗、自定义源解析（AltSource / Polaris JSON / `.apk` / 容错）及备份导入导出（保留既有数据、`trackingPaused` 兼容、不含 GitHub Token）。
  6. **版本号同步**：全仓升至 `0.4.3`（`package.json`、`src/lib/version.ts`、`public/data/config/site.json`、`project.pbxproj`），新增 `docs/releases/v0.4.3.md`。
- **Polaris v0.4.4 变更摘要（iOS 16/17 防闪退 + 社区收口 + 原生静默更新 + 体验精修）**：
  1. **[P0] iOS 16/17 启动闪退修复 & CI 强链接拦截**：`ios/App/App.xcodeproj/project.pbxproj` 为 `App` Target（Debug / Release）添加独立数组项 `OTHER_LDFLAGS = ("$(inherited)", "-weak_framework", SwiftUICore)`；核查 `ios/` 全部 Swift 源码与 Entitlements 均兼容 iOS 16+ 且保留 ATS 开启；`build-ipa.yml` 锁定 `macos-15`，并在打包前新增 `otool -l` 动态库校验步骤，发现 `LC_LOAD_DYLIB` 强链接 `SwiftUICore` 立即拦截报错。
  2. **Telegram 官方社区链接切换 & 默认推荐源精简**：`site.json` 与 `src/lib/data.ts` 切换 `telegramGroupUrl` 为 `https://t.me/polaris_ipa_chat`、填入 `telegramChannelUrl` 为 `https://t.me/polaris_ipa`（设置页新增「Telegram 官方频道」行）；`presetSources` 移除 `preset-capbeard-lcsign`，保留 3 个纯开源源，自定义源底部增加 TG 交流群引导小字。
  3. **IPA 原生端启动静默检查更新**：新增 `src/lib/native/appUpdate.ts`（12h 冷却 + ETag + 预发布版过滤，无打断式弹窗），由 `bootstrap.ts` 延迟 2.5s 触发；有新正式版时底栏「设置」显示提示点，设置页「检查更新」行直显 `发现新版本 vX.Y.Z` 与更新入口。
  4. **UI 细节修复**：`global.css` + `FavoritesPanel.tsx` 补齐高对比度 Apple Segmented Control 深/浅双主题 Token；`GlobalSearchModal.tsx` 精简 placeholder 为 `搜应用、软件源或 GitHub` 并补全空态说明。
  5. **自定义源 Telegram 链接白名单与展开区直跳**：`url.ts` 新增 `sanitizeTelegramUrl`（仅放行 `https://t.me/`、`https://telegram.me/`、`tg://`）；`altsource.ts` 提取显式/内联 TG 链接；`externalLinks.ts` 新增 `openTelegramUrl` 原生直唤客户端；`AppCard.tsx` 仅在展开区显示次级按钮「在 Telegram 打开 · 免中转高速下载」。
  6. **工程收口与单测**：`sync-data.yml` 升 `node-version: '24'`；`ReleaseNotesView.tsx` 复用 `cleanReleaseNotesText`；`tests/core.test.mjs` 新增 TG 链接提取与白名单拦截测试；全仓版本号升至 `0.4.4`，新增 `docs/releases/v0.4.4.md`。
- **Polaris v0.5.0 变更摘要（热度雷达排序 + 卡片原位展开 + 设置页极简瘦身）**：
  1. **反“唯星标论”热度雷达排序算法**：新增纯函数模块 `src/lib/radar.ts`（`computeRadarScore` 融合 35% 发版新鲜度 45 天半衰期平滑衰减、40% 对数星标基本盘 `log10(stars + 10)`、25% 7 日星标增速，兼顾高口碑精品感与活跃度，对 >365 天停更项目执行降权沉底，并带基于 `YYYY-MM-DD` + `canonicalId` 的 ±3% 按日确定性微扰）；`sync-ios.mjs` 与 `sync-android.mjs`（及 `sync-data.yml`）接入 14 天星标历史快照 `scripts/pipeline/stars-history.json`，输出 `starsDelta7d`、静态 `heatScore` 与稀缺蹿升微标 `radarBadge`；应用页默认排序升级为 `综合推荐`（保留 `综合推荐` / `最近更新` / `最多星标` 轻量切换）。
  2. **卡片简介原位展开去重 & 稀缺微标与 24h 时间轻强调**：`AppCard.tsx` 移除展开详情区中重复渲染的 `app.summary`，改为折叠态 `line-clamp-2`、展开态原位舒展全文；移除泛滥的「刚更新」胶囊，元数据行首仅保留稀缺 `近期蹿升`（7 日增速前 10% 且增量 ≥ 20）微标，24 小时内发版应用仅对行尾相对时间文字做柔和暖金高亮；收藏页 >365 天未发版应用改为静默灰色小字 `超 1 年未更新`。
  3. **设置页极简瘦身（第 3 组 8 行精简至 3 行）**：`SettingsPanel.tsx` 保持第 1 组与第 2 组不变，第 3 组精简为 `Telegram 交流反馈群`、`检查更新`（保留原生端新版本提示点与 `发现新版本 vX.Y.Z`）、`关于 Polaris`（二级抽屉统一收纳开源仓库与新手指南 `GitHub`、官方发布频道 `@polaris_ipa`、`GitHub Issues` 反馈及可展开的用户协议与隐私说明）；页脚改为安静的纯文本版本落款 `Polaris v0.5.0`。
  4. **单测与版本收口**：`tests/core.test.mjs` 新增热度雷达算法单测套件；全仓版本号统一升至 `0.5.0`（`package.json`、`src/lib/version.ts`、`public/data/config/site.json`、`project.pbxproj` 4 处 `MARKETING_VERSION`、`build-ipa.yml`），新增 `docs/releases/v0.5.0.md`。
- **Polaris v0.5.1 变更摘要（交互减法与单手体验打磨）**：
  1. **收藏页「有新版本」自动置顶区块**：`FavoritesPanel.tsx` 在「全部」视图存在待更新应用时，自动拆分渲染顶部「有新版本 · N」区块（含快捷「全部标为已装」）与下方「其他收藏」区块，零重复渲染；无更新时保持平铺无空标题，保留顶部「全部 / 可更新」Segmented Control 且未新增整页左右滑手势。
  2. **设置页「通知与提醒」收纳抽屉**：`SettingsPanel.tsx` 将「本地更新通知」与「6 天重签提醒」收拢为单行入口「通知与提醒」（右侧展示「未开启 / 已开启 N 项」），点击唤起与「关于 Polaris」风格一致的半屏抽屉，内置「应用更新提醒」与「6 天重签提醒」两个独立开关；`storage.ts` 与 `notifications.ts` 将默认提醒状态调整为关闭（仅用户主动开启时请求系统授权），同时完整兼容老用户已有存储配置。
  3. **全局搜索「本地 / GitHub」作用域切换与前 5 条折叠**：`GlobalSearchModal.tsx` 搜索框下方新增轻量「本地 | GitHub」分段切换栏；默认停留在「本地」视图不自动请求 GitHub，单个本地分组超过 5 条默认折叠并提供「展开其余 N 项」按钮；点击「搜 GitHub」自动切至「GitHub」视图首行直接展示加载态与仓库结果；清空搜索词或重新打开弹窗自动重置回「本地」视图。
  4. **版本号、单测与文档同步**：全仓版本号升至 `0.5.1`（`package.json`、`src/lib/version.ts`、`public/data/config/site.json`、`project.pbxproj` 4 处 `MARKETING_VERSION`、`build-ipa.yml`），新增面向用户的精炼发布说明 `docs/releases/v0.5.1.md`，并在 `tests/core.test.mjs` 补充通知偏好默认值与老用户兼容单测。
- **Polaris v0.5.2 变更摘要（全站命名与分类文案提纯）**：
  1. **应用分类两字化**：`src/types/contract.ts` 中 `APP_CATEGORY_META` 精简为 `媒体 / 工具 / 网络 / 游戏 / 其他`，手机一屏完整展示无需横滑。
  2. **目录与搜索命名统一**：`AppsHub.tsx`、`GlobalSearchModal.tsx`、`FavoritesPanel.tsx`、`GuideActions.tsx`、`CustomSourcesPanel.tsx` 中用户可见文案统一替换为「开源库」与「软件源」（内部变量名、类型名与 `localStorage` 键名保持不变）。
  3. **版本号与文档同步**：全仓版本号升至 `0.5.2`（`package.json`、`src/lib/version.ts`、`public/data/config/site.json`、`project.pbxproj` 4 处 `MARKETING_VERSION`、`build-ipa.yml`），新增 `docs/releases/v0.5.2.md`。
- **Polaris v0.5.3 变更摘要（5 项真机体验修复收口）**：
  1. **非标准 Tag 前缀清洗与展示格式化**：`src/lib/mirror.ts` 新增 `normalizeVersionTag` 与 `formatVersionBadge`，升级 `parseSemverParts` 与 `compareVersions` 支持从 `ipa-v0.5.1`、`vipa-v0.5.1`、`mobile-v0.4.21`、`vmobile-v0.4.21` 等带前缀 Tag 提取语义版本并准确比对；`AppCard.tsx`、`CustomSourcesPanel.tsx` 与 `notifications.ts` 统一使用 `formatVersionBadge` 杜绝 `vipa-v0.5.1` 等重复前缀。
  2. **收藏页合并开源库与订阅源较新版本**：`FavoritesPanel.tsx` 的 `resolveAppEntryWithLive`（及 `notifications.ts`）同时命中 `appCatalog` 与 `customCatalog` 时不再直接丢弃订阅源，而是按 `compareVersions` 取较新版本并保留开源库元数据，再叠加 `liveReleases` 实时核对结果。
  3. **更新说明长文默认折叠 & 发版模板瘦身**：`AppCard.tsx` 展开区新增 `CollapsibleReleaseNotes`（超 `160px` 默认折叠配渐隐遮罩与「展开全文 / 收起」轻按钮，短说明直接完整展示）；`.github/workflows/build-ipa.yml` 将「签名与安装说明」收进 `<details>` 折叠块，让 Release 首屏直出当版精炼变更。
  4. **修复 GitHub 搜索结果误标 `IPA ·`**：`AppCard.tsx` 仅在 `primary?.action` 为 `'ipa'` 或 `'apk'` 时展示平台标签，配合 `GlobalSearchModal.tsx` 与 `AppsHub.tsx` 在未检测到真实安装包资产（`action === 'page'`）时隐藏 `IPA` / `APK` 元信息标签。
  5. **分类胶囊条去掉括号数字**：`AppsHub.tsx` 移除分类筛选胶囊后的 `({categoryCounts[cat]})` 与右侧渐隐遮罩，仅保留两字分类名，确保 6 个分类在手机首屏一排完整展示无截断。
  6. **单测、版本号与文档同步**：`tests/core.test.mjs` 新增非标准 Tag 前缀清洗与语义比对单测；全仓版本号升至 `0.5.3`（`package.json`、`src/lib/version.ts`、`public/data/config/site.json`、`project.pbxproj` 4 处 `MARKETING_VERSION`、`build-ipa.yml`），新增 `docs/releases/v0.5.3.md`。
- **Polaris v0.6.0 变更摘要（P0 直链同步与同平台门禁 + 收藏页双密度重构 + 体验打磨）**：
  1. **[P0] 实时追更真实安装包直链同步 + 同平台资产门禁**：`src/lib/githubReleases.ts` 扩展 `LiveReleaseInfo`（`ipaUrl` / `ipaSize` / `apkUrl` / `apkSize`），`fetchLatestWithEtag` 复用 `pickBestReleaseAssetClient` 解析并缓存真实资产直链与体积，`ETAG_CACHE_KEY` 升级为 `polaris:gh-etag-cache:v2`；新增 `overlayLiveReleaseOnApp` 与安全红线守卫 `enforceChannelVersionSafety`，严格要求 iOS 命中 `live.ipaUrl`、Android 命中 `live.apkUrl` 才触发更新并同步替换主通道 `url` 与 `sizeBytes`，跨平台单端发版（如仅含 `.apk` 无 `.ipa`）一律静默忽略，极端缺失直装包 URL 时安全回退至 `releaseUrl` 发布页，杜绝“显示新版却静默透传旧版直链”。
  2. **收藏页双密度重构 + 移除「可更新」切换栏 + 上次安装器记忆**：`src/lib/storage.ts` 新增设备本地 `getLastUsedSigner` / `setLastUsedSigner`（默认回退 `prefs.defaultSigner` / `LCSign`，不随备份导出）；`FavoritesPanel.tsx`（及 `AppLayout.astro`、`notifications.ts`、`me.astro`）移除 `全部 | 可更新` 分段条与 `?filter=updatable` 状态，顶栏收口为单行标题/待更新计数与「刷新」按钮；新建 `src/components/apps/UpdatableAppRow.tsx`，将「有新版本 · N」包裹于单个大圆角分组容器 + `1px` 分割线（约 `66px` 紧凑行：图标、应用名与置顶黄钉、`旧版 → 新版 · 相对时间`、琥珀金分体按钮 `[更新 | ▾]` 一键用上次安装器打开新版直链或展开切换安装器/直接下载/复制链接，点击行本体就地展开更新说明、标记已更、跳过、下载、复制、历史版本与官方仓库），「其他收藏 · N」保持完整 `AppCard` 卡片形态。
  3. **刚收藏 5 分钟静默基线校准**：`src/lib/storage.ts` 新增 `shouldCalibrateFreshFavorite` 与 `calibrateFreshFavorites`（配合 `FavoritesPanel.tsx`），仅当同时满足未下载过（`!fav.downloadedVersion`）、未暂停追踪（`!fav.trackingPaused`）、距 `savedAt` 不足 5 分钟时，发现更高同平台版本静默将 `trackedVersion` 校准为当前最新真实版本，避免因目录快照延迟刚收藏立刻误报「有新版本」；已下载或收藏超 5 分钟记录维持正常更新提醒，展开区基线文案精简为 `已追踪 vX.Y.Z`。
  4. **设置页 GitHub Token 创建引导**：`SettingsPanel.tsx` 进阶区新增紧凑外链 `前往 GitHub 创建令牌`（指向 `https://github.com/settings/tokens/new?description=Polaris`）及浅灰提示 `仅读取公开仓库，无需勾选任何权限`，并将面向用户的 `localStorage` 表述统一替换为纯白话 `当前设备本地`。
  5. **单测、版本号与文档同步**：`tests/core.test.mjs` 新增同平台资产门禁/直链同步/防旧链透传与 5 分钟静默基线校准/安装器记忆单测；全仓版本号升至 `0.6.0`（`package.json`、`src/lib/version.ts`、`public/data/config/site.json`、`project.pbxproj` 4 处 `MARKETING_VERSION`、`build-ipa.yml`），新增 `docs/releases/v0.6.0.md`。
- **Polaris v0.6.1 变更摘要（全局搜索降噪去重 + 更新说明精准化 + 收藏/设置页打磨）**：
  1. **全局搜索同实体去重、图标复用、降噪与排版保护**：`src/lib/githubSearch.ts` 与 `src/components/GlobalSearchModal.tsx` 新增 `getAppEntityDedupKey` 与 `dedupeLocalSearchGroups`，按 `extractGitHubRepoKey(repoUrl / url)`（回退 `canonicalId`）严格以 **`收藏` > `开源库` > `软件源`** 优先级消除跨分组克隆卡；GitHub 搜索命中已收录仓库时优先复用本地真实 `iconUrl`（排除默认 GitHub 像素/作者头像）并同步 `canonicalId` / `isOfficial` 状态；`AppCard.tsx`（及 `UpdatableAppRow.tsx`）对 `summary` 施加收起 `line-clamp-2`、展开 `line-clamp-4` 上限，且仅命中真实 `ipa`/`apk` 安装包时才对 24h 内时间做暖金高亮；收紧 `isNoiseRepo` 折叠规则（教程、文档、词库、油猴脚本、API 集合、规则源、`awesome` 等非安装包，以及 iOS 视角下仅含 `.apk` 无 `.ipa` 的跨平台仓库统一收进底部折叠区不删除），折叠按钮文案升级为 `查看其他结果（规则源 / 跨平台包等）· N` 并标注灰色 `仅 APK` / `非安装包` 标签。
  2. **更新说明精准化（中文小节直取 + Alert 轻标签 + 居中展开 + 按安装包 Tag 抓取 + 支持平台轻提示）**：`src/lib/githubReleases.ts`（并由 `ReleaseNotesView.tsx` 导出）增强 `pickPreferredReleaseNotes`，检测到独立 `中文` / `简体中文` / `更新内容` 小节标题且后续含足够中文时直接截取该小节正文，新增 `parseGitHubAlertMarker` 将引用块首行 `[!NOTE]` / `[!TIP]` / `[!IMPORTANT]` / `[!WARNING]` / `[!CAUTION]` 转为中文轻标签；`AppCard.tsx` 的 `CollapsibleReleaseNotes` 将「展开全文 / 收起」改为居中显示避免与左下角「历史版本」堆叠；`src/types/contract.ts` 新增可选 `supportedPlatforms`，`scripts/pipeline/lib.mjs`（及 `sync-ios.mjs` / `sync-android.mjs`）零额外配额从既有 Release 资产后缀提取多平台集合，多端应用在展开区底部展示 `支持平台：...` 轻提示；同步管线与客户端懒加载均优先按当前安装包对应的 Release Tag 抓取说明。
  3. **收藏页、设置页与版本号体验打磨**：`FavoritesPanel.tsx` 移除顶部左侧重复的待更新胶囊（仅留 `收藏` 与 `刷新`）；`UpdatableAppRow.tsx` 展开区顶部精简为单行（左侧 `已追踪 vX.Y.Z · 体积`，右侧仅保留 `标记已更` 与 `跳过`）；`AppsHub.tsx` 移除次顶栏 `iOS | 安卓` 胶囊切换组（右侧仅留排序下拉，安卓视图下左侧展示 `安卓 · 共 N 款` 轻提示）并将「应用平台（iOS | 安卓）」收口至 `SettingsPanel.tsx` 第 1 组核心偏好；`src/lib/classify.ts` 从 `TOOL_RE` 移除 `ipa`/`apk` 避免缺分类搬运包被误标为「工具」；`src/lib/mirror.ts` 自动剥离 `-release` 尾缀，在 `formatVersionBadge` 中剥离 `+...` 构建元数据并收敛超长日期构建号（如 `v0.7.0-20261027.1507` → `v0.7.0-dev`），同时在 `PRERELEASE_MARKER_RE` 补充识别 8 位日期构建号防误催更；`SettingsPanel.tsx` 页脚精简为 `Polaris · by capbeard`；`src/lib/altsource.ts` 与 `src/lib/data.ts` 改为子模块直引消除 Vite 循环分块提示。
  4. **全仓深度审计回归收口（3 项 P0 + 7 项 P1）**：`src/lib/data.ts` 补齐 `supportedPlatforms` 与 `telegramUrl` 校验透传并接入 `enforceChannelVersionSafety`（同步覆盖 `altsource.ts` 的 `parseNewWorldApps` 与 `githubReleases.ts` 缺失通道版本时的 URL Tag 兜底、`AppCard.tsx` 的 `action !== 'page'` 守卫）；`src/lib/native/externalLinks.ts` 移除捕获阶段的 `stopPropagation()` 确保原生 iOS 点击外链「下载」正常触发已装记录与菜单收起；`src/lib/mirror.ts` 剥离 `+...` 构建元数据后再判定预发布（避免 `1.2.0+20261027` 吞掉正式版更新），补齐 `_` 后缀与 `YYYY-MM-DD`/8 位日期数值段解析并将不可解析 Tag 比对改为返回 `'unknown'` 防反向覆盖；`AppLayout.astro` 与 `notifications.ts` 统一复用 `isVersionUpdatePending` / `shouldCalibrateFreshFavorite` / `getCachedLiveReleases()` 消除跨页幽灵红点；`githubSearch.ts` 区分 `404` 与 `401/403/429/超时` 防限流误标「非安装包」污染 20 分钟缓存，并先清洗 HTML 再截断说明；`AppCard.tsx` 与 `UpdatableAppRow.tsx` 将下载记录与 6 天续签计时移入 `onOpened` 回调防未装签名器抢跑，并随版本标识重置 `lazyNotes`（`CustomSourcesPanel.tsx` 与 `GlobalSearchModal.tsx` 补齐请求代次/飞行去重守卫防关闭弹窗诈尸）；`storage.ts` 与 `customSourceCache.ts` 补齐 `writeJson` 满配额返回校验、直接过滤 `t.me` 源并仅聚合活跃源缓存/导入时修剪孤儿缓存；`global.css` 校准浅色模式 `--polaris-amber` 至 `#b45309`（WCAG AA 5.02:1）。
  5. **单测与版本预备**：`tests/core.test.mjs` 补充本地搜索去重优先级、`pickPreferredReleaseNotes` 截取 `中文` 小节、`-release` 与超长构建号紧凑展示/日期构建预发布识别、无分类 `Telegram IPA` 回退 `other`、GitHub Alert 识别、多平台资产后缀提取及 P0/P1 审计回归单测（共 37 项单测全绿）；版本号与 `docs/releases/v0.6.1.md` 同步预备至 `0.6.1`（当前仅推送 `main` 供 Web 线上预览，未打 Tag / 未建 Release）。
- **Polaris v0.7.0 变更摘要（LiveContainer 安装器 + Gist 同步 + 双端中文简介 + 搜索与源健康度精修）**：
  1. **新增第 6 款内置安装器 LiveContainer**：应用卡片、待更新清单与设置页默认签名工具均支持一键拉起至 LiveContainer 免安装容器运行，突破免费 Apple ID 的 3 应用数量限制，并记住上次使用偏好。
  2. **私有 GitHub Gist 双向无损同步**：设置页新增零后端云端同步入口，跳转 GitHub 自动勾选最小权限生成同步令牌，自动查找或新建私有 Gist；收藏夹、自定义软件源与个人偏好双向无损合并，支持云端合并恢复、本机覆盖云端与断开同步，令牌仅存本机、绝不写入云端或导出文件。
  3. **双端开源库 100% 中文简介**：全部 iOS 与安卓收录应用补齐自然精炼的中文简介。
  4. **意图同义词与 GitHub 搜索优化**：本地搜索支持中文场景词（漫画/听歌/播放器/去广告/自签等）命中英文开源应用、英文关键词关联中文简介；GitHub 搜索防拆字与单括号限定词优化，避免双层括号 OR 误拆。
  5. **自定义源健康度指示点与卡片界面精修**：软件源列表新增绿/黄/红三态健康度指示点与实时响应耗时，刷新失败保留上次缓存兜底不白屏；卡片无框三微标、标题行实心火苗提示、顶部 6 等宽分类条，预发布版本号比对精度、软件源链接防误填校验与关于页文案同步精修。
- **Polaris v0.7.1 变更摘要（软件源 3D 轮播 + 双色光学玻璃 + 自定义安装器 + Gist 令牌复用）**：
  1. **Apple Wallet 风格横向 3D 软件源轮播与悬浮液态玻璃微条**：已订阅软件源升级为横向景深卡片轮播，左右滑动、点按露边卡片或分页圆点切源并即时展开下方全尺寸应用卡片；轮播下方液态玻璃操作控制组支持添加源、刷新当前源与更多管理菜单；上滑浏览应用时顶部浮现极薄玻璃图标微条，单手随时切换软件源。
  2. **深浅双色光学玻璃与浅色黑曜石镜面视觉升级**：深色沉黑至纯黑基底，常规卡片主按钮收敛为深炭镜面胶囊配暖金文字，待更新按钮液态鎏金；浅色底栏与独立工具按钮升级高透水晶液态玻璃，待更新按钮黑曜石镜面胶囊；应用页顶栏去除硬横线与厚重模糊，全站图标收细。
  3. **自定义安装器 URL Scheme 模板**：「设置 → 默认签名工具」底部可配置自定义安装器名称与协议模板，兼容 Gonix 等第三方工具，自动出现在默认签名器选择与应用卡片菜单，随本地备份与云端同步保存迁移。
  4. **Gist 同步令牌自动复用提额**：开启 GitHub Gist 云端同步后，应用更新核对与 GitHub 搜索自动复用同步令牌享每小时 5,000 次配额，无需进阶设置重复填写；支持单独只读令牌覆盖，断开同步状态即时刷新。
  5. **设置/收藏页与全站性能收口**：桌面宽屏收藏页「有新版本」双列卡片布局互不撑高；移除本地更新弹窗通知仅保留 6 天重签提醒；补齐设置页顶部标题，镜像下载加速升级标准滑动开关，减少卡片近期时间暖色干扰，优化小屏添加软件源表单对齐。
- **Polaris v0.7.2 变更摘要（软件源拖拽排序 + 添加面板精简 + 令牌入口合并 + 搜索容错与源兼容修复）**：
  1. **软件源三横拖拽排序**：订阅两个及以上软件源时，轮播下方更多菜单「调整顺序」打开半屏抽屉，按住右侧三横手柄拖拽排序，顺序随本地备份与云端同步持久保存。
  2. **「添加软件源」面板精简**：输入框置顶为第一视觉焦点，空栏按钮显示「粘贴并添加」、键入链接切换为「添加」；推荐公开源取消复选框多步勾选，单点胶囊一键添加并解析。
  3. **设置页合并 GitHub 令牌**：云端同步与独立进阶令牌入口合并为「云端同步与 GitHub 令牌」，开启云端同步默认自动复用提额配额；仅需只读提额可在抽屉底部折叠区单独配置，既有配置无缝保留。
  4. **本地搜索英文单字母拼写容错**：搜索英文应用名允许单字母拼写误差，精确命中与同义词联想仍优先排序。
  5. **AltStore 直链修复与旧址无感迁移**：修正 AltStore 官方公开源直链，升级后老用户旧地址自动迁移至新直链并去重，无需手动删源重添。
  6. **严格源 404 纯净重试**：部分软件源强制刷新携带防缓存参数返回错误时，自动回退纯净地址重试一次，提升拉取成功率。
  7. **简介标签前缀净化**：自动去除外部软件源简介开头的搬运分类标签前缀；收藏页合并展示优先保留开源库干净简介。
  8. **原生端 Polaris 自身更新基线对齐**：iOS 收藏页中 Polaris 自身更新追踪基线与真机安装版本严格对齐，与设置页「检查更新」一致。
- **下一步**：2027-01-01 正式发布 v0.8.0（打 tag、出包验收、同步 ipa-source 与独立 AltStore Classic 源）；生产域名已定版 polarishub.app，旧域迁移横幅挂 2–4 周后上 301。
- **低优备忘与明确不做**：
  1. **可选极客扩展（低优）**：视需要评估将 GitHub 搜索收藏项纳入本地通知检查；在「备份与恢复」中提供次级「导出为 AltSource JSON」。
  2. **明确不做**：不做自定义源横滑胶囊长按拖拽排序（iOS 手势冲突高、频次低）；不做面向普通用户的“收藏夹一键生成订阅源”主功能（零后端无公网托管 URL）。
