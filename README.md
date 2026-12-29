<div align="center">

<img src="public/icons/icon-512.png" width="88" height="88" alt="Polaris" />

# Polaris

**开源应用与侧载雷达 · Open-source app & sideload radar.**

AGPL-3.0 开源 · 无需登录 · 数据仅存本地 · 纯净无广告追踪

[![Latest Release](https://img.shields.io/github/v/release/capbeard/polaris?filter=ipa-v*&label=Release&color=f5c04f&style=flat-square)](https://github.com/capbeard/polaris/releases/latest)
[![iOS Unsigned IPA](https://img.shields.io/badge/iOS-Unsigned%20IPA-111827?style=flat-square&logo=apple&logoColor=white)](https://github.com/capbeard/polaris/releases)
[![Live PWA](https://img.shields.io/badge/PWA-Online-0ea5e9?style=flat-square&logo=cloudflare&logoColor=white)](https://polaris.finn199502.workers.dev/)
[![Downloads](https://img.shields.io/github/downloads/capbeard/polaris/total?style=flat-square&color=8b5cf6&label=Downloads)](https://github.com/capbeard/polaris/releases)
[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-blue.svg?style=flat-square)](https://github.com/capbeard/polaris/blob/main/LICENSE)

**[立即打开在线 PWA](https://polaris.finn199502.workers.dev/) · [下载最新 iOS IPA](https://github.com/capbeard/polaris/releases/latest) · [Telegram 官方频道](https://t.me/polaris_ipa) · [交流反馈群](https://t.me/polaris_ipa_chat)**

</div>

## 界面预览

<p align="center"><img src="docs/assets/preview.webp" alt="Polaris iOS Preview" width="820" /></p>

## 为什么需要 Polaris？

> 已经有 LCSign、Feather、SideStore、AltStore、TrollStore 或 LiveContainer 了，为什么还要 Polaris？  
> **软件源只是静态仓库，签名器只管安装；Polaris 是它们之上的发现与追更雷达**——把散落在开源库、第三方源和 GitHub 上的应用聚到一处，帮你更快找到好软件、第一时间盯住新版本，再一键交给熟悉的工具安装。

## 核心特点

- **开源库 + 热度雷达**：收录活跃开源项目官方 Release，按发版新鲜度、星标基线与 7 日增速综合推荐（支持切换「综合推荐 / 最近更新 / 最多星标」），不让老牌停更项目霸屏，近期蹿升的黑马自动浮现。
- **跨源秒搜，直连 GitHub**：一处同时检索「收藏 / 软件源 / 开源库」，单组过多自动折叠不刷屏，搜「漫画」「听歌」「去广告」等中文场景词也能命中对应的英文开源应用；本地没找到一键切换至 **GitHub 独立视图**直接搜索全网开源仓库。
- **收藏即追更，有新版自动置顶**：收藏或下载自动记住当前版本并直连核对更新；待更新应用自动聚拢为紧凑更新清单置顶收藏页，点「更新」一键直装新版；支持「标记已更」「跳过此版」或「暂停追踪」彻底降噪。
- **六大安装工具一键转签**：应用卡片采用分裂主按钮，左点直接唤起默认工具，右点 `▾` 随时切换 **LCSign / Feather / SideStore / AltStore / TrollStore / LiveContainer**（免安装容器运行，突破免费 Apple ID 的 3 应用限制）；未安装对应工具时自动回退复制直链。
- **开放软件源兼容**：支持订阅公开的 **AltSource / Polaris JSON / TeleStore** 源及系统分享一键导入；原生 iOS 端支持局域网与 Tailscale 内网 `http://` 源，并识别合规 Telegram 来源一键直跳客户端；自定义源带绿/黄/红健康度状态点与响应耗时提示，源站波动时保留上次缓存不白屏。
- **双端形态、纯净克制**：提供免安装的在线 PWA 与原生 iOS IPA（支持按需开启本地更新提醒与免费签 6 天重签提醒），全部配置与收藏仅存本机，支持本地 JSON 导入导出备份，也可通过私有 GitHub Gist 一键跨设备同步（零后端，同步令牌仅存本机）。

## 快速上手

### 1. 安装或打开

- **iOS 原生 IPA**：前往 [GitHub Releases](https://github.com/capbeard/polaris/releases/latest) 下载附件中的 `polaris-v*-unsigned.ipa`（纯未签名包，不含描述文件），使用 **LCSign / Feather / SideStore / AltStore / TrollStore / LiveContainer** 安装即可。
  - AltStore Classic 用户也可直接订阅官方独立源：`https://raw.githubusercontent.com/capbeard/polaris/main/altstore-source.json`
  - 默认 Bundle ID 为 `app.polaris.ios`（分享扩展为 `app.polaris.ios.ShareExtension`）；若签名证书不支持扩展，移除 `PlugIns/ShareExtension.appex` 后仅签主包即可。
- **在线网页版（PWA）**：直接访问 [Polaris PWA](https://polaris.finn199502.workers.dev/)，在 Safari 中选择「添加到主屏幕」即可接近原生体验使用。

### 2. 配置签名器与软件源

- **默认签名工具**：进入「设置 → 默认签名工具」选定常用签名器，也可在任意应用卡片右下角点击 `▾` 临时切换；iOS / 安卓平台切换也已收口至「设置」页，应用页更清爽。
- **添加软件源**：在「应用 → 软件源」中启用预置公开源或粘贴第三方源链接；iOS 原生端也可直接通过系统分享菜单将源链接发送到「导入到 Polaris」。
- **突破 GitHub 限额（可选）**：如高频使用实时查更或 GitHub 搜索，可在「设置 → 进阶」填入个人 GitHub Token（仅存本机浏览器存储，不随备份导出）。

## 合规与隐私原则

- **仅做开源索引**：仅聚合公开开源项目官方直链，不托管任何安装包本体，不提供盗版、破解或侵权软件，不提供签名服务或证书销售。
- **零后端、零追踪**：纯静态前端架构，无账号体系、无云端数据库、无服务端代理；软件源拉取与版本核对全部由用户设备直接发起。
- **数据完全归你**：收藏、软件源与个人偏好仅保存在本地设备，可随时通过 JSON 导出备份或迁移。
- **客观展示**：界面仅呈现来源类型、版本号与发布时间等公开事实，不对第三方应用及外部软件源作安全担保。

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

<details>
<summary>从 v0.2.x 旧版（newworld）升级迁移说明</summary>

- 本项目原名 `capbeard/newworld`，已更名为 `capbeard/polaris`；旧域名 `newworld.finn199502.workers.dev` 保留 301 跳转。
- 包名已收口为 `app.polaris.ios`，`v0.2.x` 及更早版本（`app.newworld.ios`）用户请先在旧版「设置 → 备份与恢复」导出 JSON，卸载旧包并安装新版后导入恢复（向下兼容 v1–v4 备份格式，同时保留 `polaris://` 与 `newworld://` 双协议过渡）。

</details>

---

由 [capbeard](https://github.com/capbeard) 以 [AGPL-3.0](LICENSE) 协议开源维护。欢迎前往 [GitHub Issues](https://github.com/capbeard/polaris/issues) 提交反馈或开源项目收录建议。
