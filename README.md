<div align="center">

简体中文 · [English](README_EN.md)

<img src="public/icons/icon-512.png" width="88" height="88" alt="Polaris" />

# Polaris

**开源应用与侧载雷达**

软件源只是静态仓库，签名器只管安装；Polaris 是它们之上的 iOS 开源发现与追更雷达。

纯静态 · 无账号 · 不卖证书 · AGPL-3.0 开源

[在线 PWA](https://polarishub.app/) · [下载 iOS IPA](https://github.com/capbeard/polaris/releases/latest) · [AltStore 源](https://raw.githubusercontent.com/capbeard/polaris/main/altstore-source.json) · [Telegram 频道](https://t.me/polaris_ipa) · [交流群](https://t.me/polaris_ipa_chat)

[![Release](https://img.shields.io/github/v/release/capbeard/polaris?filter=ipa-v*&label=Release&color=24292f&style=flat-square)](https://github.com/capbeard/polaris/releases/latest)
[![License](https://img.shields.io/badge/License-AGPL--3.0-24292f?style=flat-square)](LICENSE)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/preview.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/preview-light.webp" />
  <img src="docs/assets/preview.webp" alt="Polaris iOS Preview" width="820" />
</picture>

</div>

## 为什么需要 Polaris

已经有 LCSign、Feather、SideStore、AltStore、TrollStore 或 LiveContainer 了，为什么还要 Polaris？因为它们解决的是「怎么装」，没人解决「装什么、什么时候更新」。Polaris 把散落在开源库、第三方源和 GitHub 上的应用聚到一处，帮你更快找到好软件、第一时间盯住新版本，再一键交给熟悉的工具安装。

| 项目 | 定位与强项 | 与 Polaris 的关系 |
| --- | --- | --- |
| AltStore / SideStore | 签名与安装地基，靠 Apple ID 自签或无线重签 | Polaris 一键转交它们安装 |
| Feather | 证书签名与源管理，侧载圈常用安装器 | Polaris 一键转交它安装 |
| AltGallery | AltSource 源目录，收录与发现软件源 | 它管「源」，Polaris 管「应用」 |
| Obtainium | 安卓端 GitHub 追更标杆 | Polaris 把发现与追更带到 iOS |
| **Polaris** | 开源发现、场景专题与跨源追更 | 站在签名器之上补齐发现层 |

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/workflow-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/workflow-light.svg" />
    <img src="docs/assets/workflow-dark.svg" alt="Polaris 工作流" width="820" />
  </picture>
</p>

## 核心特点

| | | |
| --- | --- | --- |
| **热度防停更**<br/>精选开源库配中文简介与热度排序，自动标注已归档 / 超 1 年未更新，装前先看还活不活着 | **6 大场景专题**<br/>中文圈热门、侧载必备、追番漫画、听歌电台、复古主机、极客自建，按场景直达 | **跨源追更与全网搜**<br/>收藏即追更，新版自动置顶；一处秒搜收藏、软件源与 GitHub 全网仓库 |
| **6 大签名器直连**<br/>一键转交 LCSign / Feather / SideStore / AltStore / TrollStore / LiveContainer，支持自定义协议 | **开放源健康度轮播**<br/>兼容 AltSource / Polaris JSON / TeleStore，3D 卡片切源，绿/黄/红延迟提示 | **零后端与端侧翻译**<br/>纯静态无账号，Gist 同步与本地备份；中英跟随系统，iOS 端本地翻译更新日志 |

## 网页版 vs iOS 客户端 & 快速上手

| | 网页版（PWA） | iOS 客户端（IPA） |
|---|---|---|
| 入口 | 打开 [polarishub.app](https://polarishub.app/) 即开即用，Safari「添加到主屏幕」接近原生 | 从 GitHub Releases 下载未签名 IPA，用熟悉的签名器安装 |
| 软件源 | 受浏览器跨域限制，个别源可能拉取失败 | 原生网络零跨域，含局域网 / Tailscale 内网 `http://` 源 |
| 更新翻译 | 无 | 系统端侧翻译（Translation 框架），离线可用 |
| 签名器 | 无 | 自动识别本机已装的签名器并优先推荐 |
| 系统分享 | 浏览器分享 | 原生分享菜单导入源、桌面快捷方式 |
| 提醒 | 无 | 免费签 6 天续签提醒 |

**两步上手**：① 打开 [polarishub.app](https://polarishub.app/) 找应用、收藏追更，或下载[未签名 IPA](https://github.com/capbeard/polaris/releases/latest) 用任意签名器安装（AltStore Classic 也可订阅官方源 `https://raw.githubusercontent.com/capbeard/polaris/main/altstore-source.json`）；② 在「设置 → 默认签名工具」选定常用签名器，在「应用 → 软件源」启用预置源或粘贴第三方源链接。两边收藏可通过 JSON / Gist 互通。

<details>
<summary>隐藏技巧与进阶玩法</summary>

1. **点开任意卡片看完整细节**：点击卡片空白处可展开完整更新日志、一键端侧翻译、多平台支持标记及最近 5 个历史版本。
2. **搜任意 GitHub 开源仓库追更**：哪怕开源库未收录，在全局搜索切到 `GitHub` 即可直搜公开仓库、解析 `.ipa` 并一键收藏纳入自动追更。
3. **跨源聚合搜索与拖拽排序**：添加多个 AltStore / Polaris 软件源后，支持 3D 卡片轮播切换、三横拖拽排序与全局搜索跨源直查。
4. **自定义安装器 URL Scheme**：在「设置 → 默认签名工具」底部可自定义任意第三方签名器或容器的协议模板。
5. **零后端私有 Gist 云同步**：在设置中绑定最小权限 GitHub 令牌，即可将收藏夹、订阅源与偏好无损同步至个人私有 Gist（令牌仅存本机，绝不上传）。
6. **iOS 单手微交互**：已滚动时点按当前底栏标签可平滑回顶并刷新；应用内下载 `.ipa` 支持原地显示进度并完成后自动唤起系统分享。

</details>

<details>
<summary>本地开发与构建</summary>

环境要求：Node.js >= 24

```bash
npm ci
npm run dev          # 启动本地开发服务
npm run test         # 运行核心单测
npm run build        # 类型检查并构建静态产物到 dist/
npm run pipeline:sync # 同步开源库目录数据
```

iOS 未签名 IPA 由 `.github/workflows/build-ipa.yml` 在 `macos-15` 上自动构建并发布至 GitHub Releases（推送 `ipa-v*` tag 或手动触发）。默认 Bundle ID 为 `app.polaris.ios`（分享扩展为 `app.polaris.ios.ShareExtension`）；若签名证书不支持扩展，移除 `PlugIns/ShareExtension.appex` 后仅签主包即可。高频查更可到「设置 → 云端同步与 GitHub 令牌」填个人 GitHub Token 提额（仅存本机，不随备份导出）。

</details>

<details>
<summary>开放数据</summary>

开源库目录以静态 JSON 形式公开在仓库中，社区脚本与第三方工具可只读引用：iOS 目录 `public/data/apps/ios.json`。引用时请遵守 AGPL-3.0-only：保留署名与来源链接，衍生作品同样以 AGPL-3.0-only 开源。目录数据由管线定期同步上游官方 Release，不保证实时，引用方请自行做缓存与容错。

</details>

<details>
<summary>路线与边界</summary>

近期方向：收藏一键导出标准 AltSource JSON；GitHub Issue 表单开放应用与专题投稿；静态开源目录开放数据持续完善。

明确不做：不做签名服务或证书销售；不托管安装包与盗版/破解软件；不建账号体系与商业广告追踪。

</details>

<details>
<summary>合规与隐私原则</summary>

- **仅做开源索引**：仅聚合公开开源项目官方直链，不托管任何安装包本体，不提供盗版、破解或侵权软件，不提供签名服务或证书销售。
- **零后端、零追踪**：纯静态前端架构，无账号体系、无云端数据库、无服务端代理；软件源拉取与版本核对全部由用户设备直接发起。
- **数据完全归你**：收藏、软件源与个人偏好仅保存在本地设备，可随时通过 JSON 导出备份或迁移。
- **客观展示**：界面仅呈现来源类型、版本号、发布时间与维护状态等公开事实，不对第三方应用及外部软件源作安全担保。
- **非隶属声明**：Polaris 与 Apple、GitHub 及文档中提及的任何第三方签名器或软件源项目无隶属或官方背书关系，相关名称与商标归各自权利人所有。
- **按现状提供**：本软件按 AGPL-3.0-only 协议按现状提供，侧载与订阅外部源的风险及当地合规责任由用户自行承担；若任意项目作者希望从索引中移除，请通过 GitHub Issues 联系，将第一时间处理。

</details>

<details>
<summary>致谢</summary>

- AltSource 开放源规范与开源侧载生态的先行者与维护者；
- 所有持续在 GitHub 发布官方 Release 的开源应用作者；
- Astro、Capacitor 等上游开源框架；
- [LINUX DO](https://linux.do/) 社区佬友们的反馈与建议。

</details>

---

由 [capbeard](https://github.com/capbeard) 以 [AGPL-3.0-only](LICENSE) 协议开源维护。如果 Polaris 帮到了你，欢迎点一颗 Star 支持持续维护；有任何反馈或想收录的开源项目，欢迎前往 [GitHub Issues](https://github.com/capbeard/polaris/issues) 提交。

Polaris / 北极星名称与指南针星标 Logo 为作者保留权利的品牌标识，不在 AGPL-3.0-only 授权范围内；Fork 与衍生作品请使用不同的名称与图标。
