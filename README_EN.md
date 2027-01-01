[简体中文](README.md) | English

<div align="center">

<img src="public/icons/icon-512.png" width="88" height="88" alt="Polaris" />

# Polaris

**Open-source app & sideload radar**

AGPL-3.0 open source · No account · Data stays on your device · No ads, no tracking

[![Latest Release](https://img.shields.io/github/v/release/capbeard/polaris?filter=ipa-v*&label=Release&color=f5c04f&style=flat-square)](https://github.com/capbeard/polaris/releases/latest)
[![iOS Unsigned IPA](https://img.shields.io/badge/iOS-Unsigned%20IPA-111827?style=flat-square&logo=apple&logoColor=white)](https://github.com/capbeard/polaris/releases)
[![Live PWA](https://img.shields.io/badge/PWA-Online-0ea5e9?style=flat-square&logo=cloudflare&logoColor=white)](https://polarishub.app/)
[![Downloads](https://img.shields.io/github/downloads/capbeard/polaris/total?style=flat-square&color=8b5cf6&label=Downloads)](https://github.com/capbeard/polaris/releases)
[![Stars](https://img.shields.io/github/stars/capbeard/polaris?style=flat-square&color=f59e0b&label=Stars)](https://github.com/capbeard/polaris/stargazers)
[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-blue.svg?style=flat-square)](https://github.com/capbeard/polaris/blob/main/LICENSE)

**[Open the live PWA](https://polarishub.app/) · [Download the latest iOS IPA](https://github.com/capbeard/polaris/releases/latest) · [Telegram Channel](https://t.me/polaris_ipa) · [Community Group](https://t.me/polaris_ipa_chat)**

</div>

## Preview

<p align="center">
  <img src="docs/assets/preview-en.webp" alt="Polaris iOS Preview" width="820" />
</p>

## Why Polaris?

> You already have LCSign, Feather, SideStore, AltStore, TrollStore, or LiveContainer — why Polaris?
> **Sources are static catalogs and signers only handle installation; Polaris is the discovery and update radar above them.** It gathers apps scattered across open-source catalogs, third-party sources, and GitHub into one place, helps you find good software faster, keeps an eye on new versions the moment they ship, and hands each package to the tool you already use.

- Tracking updates means joining a pile of Telegram channels and getting flooded daily → favorite once, and new versions gather into one tidy pinned list
- Finding apps means digging through forums and repos, often hitting abandoned projects → curated catalog, six collections, heat radar, and archived/stale badges
- Installing means downloading first, then switching to your signer to import → one tap from the card straight to six installers or your custom scheme
- Duplicate listings across sources and silent abandonment → cross-source dedup with maintenance badges, plus on-device translation of release notes on iOS

| Project | Focus & strengths | Relation to Polaris |
| --- | --- | --- |
| AltStore / SideStore | Signing & installation foundation via Apple ID | Polaris hands off installs to them |
| Feather | Certificate signing & source management | Polaris hands off installs to it |
| AltGallery | AltSource directory for discovering sources | It curates sources; Polaris curates apps |
| Obtainium | The Android benchmark for GitHub update tracking | Polaris brings discovery & tracking to iOS |
| **Polaris** | Open-source discovery, curated topics, cross-source tracking | The discovery layer above your signer |

## Core Features

- **Curated catalog + anti-abandonment heat radar**: continuously tracks official iOS open-source Releases with heat ranking; archived and 1+ year stale projects are labeled before you install.
- **Six curated collections**: Chinese Community Picks, Sideload Essentials, Anime & Manga, Music & Radio, Retro Consoles, Self-Hosted Geek — straight to the scenario, no endless scrolling.
- **Favorites tracking + cross-source search**: updates pin to a compact list with mark-updated/skip/pause; search favorites, sources, and all of GitHub in one place.
- **Six installers + custom schemes**: one-tap handoff to LCSign / Feather / SideStore / AltStore / TrollStore / LiveContainer, plus your own URL scheme templates.
- **Open source carousel**: AltSource / Polaris JSON / TeleStore compatible, with 3D swipe-to-switch cards, drag reordering, and green/yellow/red health indicators.
- **Zero backend + on-device bilingual**: purely static, no accounts, private GitHub Gist sync and local JSON backup; English/Chinese follows your system, with on-device release-note translation on iOS.

## Web App or iOS Client?

| | Web app (PWA) | iOS client (IPA) |
|---|---|---|
| Access | Open [polarishub.app](https://polarishub.app/) and go; "Add to Home Screen" in Safari for a near-native feel | Download the unsigned IPA from GitHub Releases and install it with your usual signer |
| Sources | Subject to browser CORS limits; a few sources may fail to load | Native networking with no CORS limits, including LAN / Tailscale `http://` sources |
| Translation | Not available | On-device translation via Apple's Translation framework, works offline |
| Signers | Not available | Detects signers already installed on your device and recommends them first |
| Sharing | Browser share sheet | Native share-menu source import and home-screen shortcuts |
| Reminders | Not available | 6-day free-signing re-sign reminder |

Start with the web app to discover apps and track updates; install the client when you need LAN sources, translation, or re-sign reminders. Favorites move between the two via JSON export or Gist sync.

## Quick Start

### 1. Install or open

- **Online PWA**: open [polarishub.app](https://polarishub.app/) and choose "Add to Home Screen" in Safari for a near-native experience.
- **Native iOS IPA**: download `polaris-v*-unsigned.ipa` from [GitHub Releases](https://github.com/capbeard/polaris/releases/latest) (fully unsigned, no provisioning profile) and install it with **LCSign / Feather / SideStore / AltStore / TrollStore / LiveContainer**.
  - AltStore Classic users can subscribe to the official standalone source: `https://raw.githubusercontent.com/capbeard/polaris/main/altstore-source.json`
  - The default Bundle ID is `app.polaris.ios` (share extension: `app.polaris.ios.ShareExtension`); if your signing certificate doesn't support extensions, remove `PlugIns/ShareExtension.appex` and sign the main app only.

### 2. Configure your signer and sources

- **Default signing tool**: pick your usual signer under Settings → Default Signing Tool, or tap `▾` on any app card to switch temporarily.
- **Add sources**: enable the preset public sources or paste a third-party source URL under Apps → Sources; on native iOS you can also send a source link to "Import to Polaris" from the system share menu.
- **Raise GitHub rate limits (optional)**: for heavy real-time update checks or GitHub search, add a personal GitHub Token under Settings → Cloud Sync & GitHub Token (stored only in local browser storage, never exported with backups; with cloud sync on, the sync token is reused for higher limits by default).

## Open Data

The catalog ships as static JSON in this repository, free for community scripts and third-party tools to reference read-only:

- iOS catalog: `public/data/apps/ios.json`

Please follow AGPL-3.0-only when reusing it: keep attribution and a link back to this project, and license derivative works under AGPL-3.0-only as well. The data is synced from upstream official releases on a schedule and is not real-time; cache it and handle staleness on your side.

## Roadmap & Non-Goals

Near-term: one-tap export of favorites as a standard AltSource JSON; GitHub Issue forms for app and topic submissions; continued open static catalog data.

Non-goals: no signing service or certificate sales; no hosting of IPAs or pirated/cracked software; no accounts, ads, or commercial tracking.

## Compliance & Privacy

- **Open-source index only**: Polaris aggregates official direct links from public open-source projects. It hosts no binaries, offers no pirated, cracked, or infringing software, and provides no signing service or certificate sales.
- **Zero backend, zero tracking**: a purely static front end with no accounts, no cloud database, and no server proxy; source fetching and version checks happen directly from your device.
- **Your data is yours**: favorites, sources, and preferences live only on your device and can be exported as JSON for backup or migration at any time.
- **Objective presentation**: the UI shows public facts only — source type, version, release time, and maintenance status — and makes no safety guarantee for third-party apps or external sources.
- **No affiliation**: Polaris is not affiliated with or endorsed by Apple, GitHub, or any third-party signer or source project mentioned in this document; all names and trademarks belong to their respective owners.
- **Provided as-is**: this software is provided as-is under AGPL-3.0-only; you assume the risks of sideloading and subscribing to external sources, along with any local compliance responsibility. If any project author would like their app removed from the index, please contact us via GitHub Issues and we will act promptly.

## Local Development & Build

Requirements: Node.js >= 24

```bash
npm ci
npm run dev          # start the local dev server
npm run test         # run core unit tests
npm run build        # type-check and build static assets to dist/
npm run pipeline:sync # sync open-source catalog data
```

The unsigned iOS IPA is built automatically by `.github/workflows/build-ipa.yml` on `macos-15` and published to GitHub Releases (on `ipa-v*` tags or manual dispatch).

## Acknowledgments

- The pioneers and maintainers of the AltSource open specification and the open-source sideloading ecosystem;
- Every open-source app author who keeps publishing official releases on GitHub;
- Upstream open-source frameworks such as Astro and Capacitor.

---

Maintained open-source by [capbeard](https://github.com/capbeard) under [AGPL-3.0-only](LICENSE). If Polaris is useful to you, a ⭐ Star on GitHub helps a lot; feedback and app suggestions are welcome via [GitHub Issues](https://github.com/capbeard/polaris/issues).

The Polaris / 北极星 name and the compass-star logo are brand assets with all rights reserved by the author and are not covered by the AGPL-3.0-only license; forks and derivative works must use a different name and icon.
