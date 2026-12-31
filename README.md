简体中文 | [English](README_EN.md)

<div align="center">

<img src="public/icons/icon-512.png" width="88" height="88" alt="Polaris" />

# Polaris

**开源应用与侧载雷达**

AGPL-3.0 开源 · 无需登录 · 数据仅存本地 · 纯净无广告追踪

[![Latest Release](https://img.shields.io/github/v/release/capbeard/polaris?filter=ipa-v*&label=Release&color=f5c04f&style=flat-square)](https://github.com/capbeard/polaris/releases/latest)
[![iOS Unsigned IPA](https://img.shields.io/badge/iOS-Unsigned%20IPA-111827?style=flat-square&logo=apple&logoColor=white)](https://github.com/capbeard/polaris/releases)
[![Live PWA](https://img.shields.io/badge/PWA-Online-0ea5e9?style=flat-square&logo=cloudflare&logoColor=white)](https://polarishub.app/)
[![Downloads](https://img.shields.io/github/downloads/capbeard/polaris/total?style=flat-square&color=8b5cf6&label=Downloads)](https://github.com/capbeard/polaris/releases)
[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-blue.svg?style=flat-square)](https://github.com/capbeard/polaris/blob/main/LICENSE)

**[立即打开在线 PWA](https://polarishub.app/) · [下载最新 iOS IPA](https://github.com/capbeard/polaris/releases/latest) · [Telegram 官方频道](https://t.me/polaris_ipa) · [交流反馈群](https://t.me/polaris_ipa_chat)**

</div>

## 界面预览

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/preview.webp" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/preview-light.webp" />
    <img src="docs/assets/preview.webp" alt="Polaris iOS Preview" width="820" />
  </picture>
</p>

## 为什么需要 Polaris？

> 已经有 LCSign、Feather、SideStore、AltStore、TrollStore 或 LiveContainer 了，为什么还要 Polaris？
> **软件源只是静态仓库，签名器只管安装；Polaris 是它们之上的发现与追更雷达**——把散落在开源库、第三方源和 GitHub 上的应用聚到一处，帮你更快找到好软件、第一时间盯住新版本，再一键交给熟悉的工具安装。

| 项目 | 定位与强项 | 与 Polaris 的关系 |
| --- | --- | --- |
| AltStore / SideStore | 签名与安装地基，靠 Apple ID 自签或无线重签 | Polaris 一键转交它们安装 |
| Feather | 证书签名与源管理，侧载圈常用安装器 | Polaris 一键转交它安装 |
| AltGallery | AltSource 源目录，收录与发现软件源 | 它管「源」，Polaris 管「应用」 |
| Obtainium | 安卓端 GitHub 追更标杆 | Polaris 把发现与追更带到 iOS 与双端 |
| **Polaris** | 开源发现、场景专题与跨源追更 | 站在签名器之上补齐发现层 |

## 核心特点

- **精选开源库 + 热度雷达**：持续收录 iOS 与安卓活跃开源项目的官方 Release（库里没有的也可随时直连 GitHub 全网搜索或订阅任意外部软件源），按发版新鲜度、星标基线与 7 日增速综合推荐（支持切换「综合推荐 / 最近更新 / 最多星标」），不让老牌停更项目霸屏，近期蹿升的黑马自动浮现；双端收录应用均配精炼中文简介，中英双语界面首次打开自动跟随系统语言；仓库已归档标注「已归档」、超 1 年未发版标注「超 1 年未更新」，装之前先知道它还活不活着；iOS 端英文更新说明可一键端侧翻译对照。
- **6 大场景专题**：按使用场景一键筛选精选应用——iOS 有中文圈热门、侧载必备、追番漫画、听歌电台、复古主机、极客自建，安卓另有装机必备、代理与组网等 6 个专题，不用自己在大列表里翻。
- **收藏即追更，有新版自动置顶**：收藏或下载自动记住当前版本并直连核对更新；待更新应用自动聚拢为紧凑更新清单置顶收藏页，点「更新」一键直装新版；支持「标记已更」「跳过此版」或「暂停追踪」彻底降噪；一处同时检索「收藏 / 软件源 / 开源库」，搜「漫画」「听歌」等中文场景词也能命中英文开源应用，本地没找到可切换 GitHub 独立视图直搜全网仓库。
- **六大安装工具一键转签**：应用卡片采用分裂主按钮，左点直接唤起默认工具，右点 `▾` 随时切换 **LCSign / Feather / SideStore / AltStore / TrollStore / LiveContainer**（免安装容器运行，突破免费 Apple ID 的 3 应用限制）；未安装对应工具时自动回退复制直链；也可在设置中按 URL Scheme 模板添加自定义安装器（如 Gonix）。
- **开放软件源兼容**：支持订阅公开的 **AltSource / Polaris JSON / TeleStore** 源及系统分享一键导入；已订阅源以横向 3D 叠层轮播浏览、滑动即切源并可拖拽调整顺序，自定义源带绿/黄/红健康度状态点与响应耗时提示，源站波动时保留上次缓存不白屏。
- **零后端静态架构、纯净克制**：纯静态前端，无账号、无云端数据库、无服务端代理，软件源拉取与版本核对全部由你的设备直接发起；全部配置与收藏仅存本机，支持本地 JSON 导入导出备份，也可通过私有 GitHub Gist 一键跨设备同步（同步令牌仅存本机）。

## 网页版还是 iOS 客户端？

| | 网页版（PWA） | iOS 客户端（IPA） |
|---|---|---|
| 入口 | 打开 [polarishub.app](https://polarishub.app/) 即开即用，Safari「添加到主屏幕」接近原生体验 | 从 GitHub Releases 下载未签名 IPA，用熟悉的签名器安装 |
| 软件源 | 受浏览器跨域限制，个别源可能拉取失败 | 原生网络零跨域，含局域网 / Tailscale 内网 `http://` 源 |
| 更新翻译 | 无 | 系统端侧翻译（Translation 框架），离线可用 |
| 签名器 | 无 | 自动识别本机已装的签名器并优先推荐 |
| 系统分享 | 浏览器分享 | 原生分享菜单导入源、桌面快捷方式 |
| 提醒 | 无 | 本地更新提醒 + 免费签 6 天续签提醒 |

先用网页版找应用、收藏追更；需要拉内网源、看翻译或续签提醒时，再装客户端，两边收藏可通过 JSON / Gist 互通。

## 快速上手

### 1. 安装或打开

- **在线网页版（PWA）**：直接访问 [polarishub.app](https://polarishub.app/)，在 Safari 中选择「添加到主屏幕」即可接近原生体验使用。
- **iOS 原生 IPA**：前往 [GitHub Releases](https://github.com/capbeard/polaris/releases/latest) 下载附件中的 `polaris-v*-unsigned.ipa`（纯未签名包，不含描述文件），使用 **LCSign / Feather / SideStore / AltStore / TrollStore / LiveContainer** 安装即可。
  - AltStore Classic 用户也可直接订阅官方独立源：`https://raw.githubusercontent.com/capbeard/polaris/main/altstore-source.json`
  - 默认 Bundle ID 为 `app.polaris.ios`（分享扩展为 `app.polaris.ios.ShareExtension`）；若签名证书不支持扩展，移除 `PlugIns/ShareExtension.appex` 后仅签主包即可。

### 2. 配置签名器与软件源

- **默认签名工具**：进入「设置 → 默认签名工具」选定常用签名器，也可在任意应用卡片右下角点击 `▾` 临时切换；iOS / 安卓平台切换也已收口至「设置」页，应用页更清爽。
- **添加软件源**：在「应用 → 软件源」中启用预置公开源或粘贴第三方源链接；iOS 原生端也可直接通过系统分享菜单将源链接发送到「导入到 Polaris」。
- **突破 GitHub 限额（可选）**：如高频使用实时查更或 GitHub 搜索，可在「设置 → 云端同步与 GitHub 令牌」填入个人 GitHub Token（仅存本机浏览器存储，不随备份导出；开启云端同步后默认自动复用同步令牌提额）。

## 开放数据

开源库目录以静态 JSON 形式公开在仓库中，社区脚本与第三方工具可只读引用：

- iOS 目录：`public/data/apps/ios.json`
- 安卓目录：`public/data/apps/android.json`

引用时请遵守 AGPL-3.0-only：保留署名与来源链接，衍生作品同样以 AGPL-3.0-only 开源。目录数据由管线定期同步上游官方 Release，不保证实时，引用方请自行做缓存与容错。

## 路线与边界

近期方向：收藏一键导出标准 AltSource JSON；GitHub Issue 表单开放应用与专题投稿；iOS 桌面小组件探索（待更新与重签倒计时）；静态开源目录开放数据持续完善。

明确不做：不做签名服务或证书销售；不托管安装包与盗版/破解软件；不建账号体系与商业广告追踪。

## 合规与隐私原则

- **仅做开源索引**：仅聚合公开开源项目官方直链，不托管任何安装包本体，不提供盗版、破解或侵权软件，不提供签名服务或证书销售。
- **零后端、零追踪**：纯静态前端架构，无账号体系、无云端数据库、无服务端代理；软件源拉取与版本核对全部由用户设备直接发起。
- **数据完全归你**：收藏、软件源与个人偏好仅保存在本地设备，可随时通过 JSON 导出备份或迁移。
- **客观展示**：界面仅呈现来源类型、版本号、发布时间与维护状态等公开事实，不对第三方应用及外部软件源作安全担保。
- **非隶属声明**：Polaris 与 Apple、GitHub 及文档中提及的任何第三方签名器或软件源项目无隶属或官方背书关系，相关名称与商标归各自权利人所有。
- **按现状提供**：本软件按 AGPL-3.0-only 协议按现状提供，侧载与订阅外部源的风险及当地合规责任由用户自行承担；若任意项目作者希望从索引中移除，请通过 GitHub Issues 联系，将第一时间处理。

## 本地开发与构建

环境要求：Node.js >= 24

```bash
npm ci
npm run dev          # 启动本地开发服务
npm run test         # 运行核心单测
npm run build        # 类型检查并构建静态产物到 dist/
npm run pipeline:sync # 同步开源库目录数据
```

iOS 未签名 IPA 由 `.github/workflows/build-ipa.yml` 在 `macos-15` 上自动构建并发布至 GitHub Releases（推送 `ipa-v*` tag 或手动触发）。

## 致谢

- AltSource 开放源规范与开源侧载生态的先行者与维护者；
- 所有持续在 GitHub 发布官方 Release 的开源应用作者；
- Astro、Capacitor 等上游开源框架。

---

由 [capbeard](https://github.com/capbeard) 以 [AGPL-3.0-only](LICENSE) 协议开源维护，欢迎前往 [GitHub Issues](https://github.com/capbeard/polaris/issues) 提交反馈或开源项目收录建议。

Polaris / 北极星名称与指南针星标 Logo 为作者保留权利的品牌标识，不在 AGPL-3.0-only 授权范围内；Fork 与衍生作品请使用不同的名称与图标。
