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
[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-blue.svg?style=flat-square)](https://github.com/capbeard/polaris/blob/main/LICENSE)

**[Open the live PWA](https://polarishub.app/) · [Download the latest iOS IPA](https://github.com/capbeard/polaris/releases/latest)**

</div>

## Preview

<p align="center">
  <img src="docs/assets/preview-en.webp" alt="Polaris iOS Preview" width="820" />
</p>

## Why Polaris?

> You already have LCSign, Feather, SideStore, AltStore, TrollStore, or LiveContainer — why Polaris?
> **Sources are static catalogs and signers only handle installation; Polaris is the discovery and update radar above them.** It gathers apps scattered across open-source catalogs, third-party sources, and GitHub into one place, helps you find good software faster, keeps an eye on new versions the moment they ship, and hands each package to the tool you already use.

| Project | Focus & strengths | Relation to Polaris |
| --- | --- | --- |
| AltStore / SideStore | Signing & installation foundation via Apple ID | Polaris hands off installs to them |
| Feather | Certificate signing & source management | Polaris hands off installs to it |
| AltGallery | AltSource directory for discovering sources | It curates sources; Polaris curates apps |
| Obtainium | The Android benchmark for GitHub update tracking | Polaris brings discovery & tracking to iOS and beyond |
| **Polaris** | Open-source discovery, curated topics, cross-source tracking | The discovery layer above your signer |

## Core Features

- **Curated Open-Source Catalog + Heat Radar**: continuously tracks official Releases of active iOS & Android open-source projects (with direct GitHub search and custom sources for anything beyond the catalog), ranked by release freshness, star baseline, and 7-day star growth (switchable between Recommended / Recently Updated / Most Starred), so long-abandoned projects don't hog the screen and rising newcomers surface on their own. The interface is fully bilingual (English / 简体中文) and follows your system language on first launch. Archived repositories are labeled "Archived" and projects with no release in over a year "No update in 1+ year", so you know whether an app is still alive before installing; on iOS, English release notes can be translated on-device in one tap.
- **Six curated collections**: filter by scenario in one tap — on iOS: Chinese Community Picks, Sideload Essentials, Anime & Manga, Music & Radio, Retro Consoles, and Self-Hosted Geek; Android gets its own six, including Essentials and Proxy & Networking.
- **Favorite once, track updates automatically**: favoriting or downloading remembers the current version and checks upstream directly; apps with updates gather into a compact update list pinned to the top of Favorites, with one-tap install of the new version, plus "mark updated", "skip this version", and "pause tracking" to keep noise down. Search Favorites, Sources, and the Catalog in one place — Chinese scenario keywords match English-named apps, and a dedicated GitHub view searches all of GitHub when nothing is found locally.
- **One-tap handoff to six installers**: each app card uses a split primary button — tap to launch your default tool, tap `▾` to switch between **LCSign / Feather / SideStore / AltStore / TrollStore / LiveContainer** (container runtime that breaks the free Apple ID 3-app limit). If the chosen tool isn't installed, Polaris falls back to copying the direct link; custom installers can be added in Settings via URL scheme templates (e.g. Gonix).
- **Open source compatibility**: subscribe to public **AltSource / Polaris JSON / TeleStore** sources, or import via the system share sheet. Subscribed sources browse as a horizontal 3D layered carousel — swipe to switch, drag to reorder — and custom sources show green/yellow/red health dots with response times, keeping the last cache on screen when a source hiccups.
- **Zero-backend static architecture**: a purely static front end with no accounts, no cloud database, and no server proxy; source fetching and version checks happen directly from your device. All settings and favorites stay on-device, with local JSON import/export backup and one-tap cross-device sync through a private GitHub Gist (the sync token never leaves your device).

## Web App or iOS Client?

| | Web app (PWA) | iOS client (IPA) |
|---|---|---|
| Access | Open [polarishub.app](https://polarishub.app/) and go; "Add to Home Screen" in Safari for a near-native feel | Download the unsigned IPA from GitHub Releases and install it with your usual signer |
| Sources | Subject to browser CORS limits; a few sources may fail to load | Native networking with no CORS limits, including LAN / Tailscale `http://` sources |
| Translation | Not available | On-device translation via Apple's Translation framework, works offline |
| Signers | Not available | Detects signers already installed on your device and recommends them first |
| Sharing | Browser share sheet | Native share-menu source import and home-screen shortcuts |
| Reminders | Not available | Local update reminders plus a 6-day free-signing re-sign reminder |

Start with the web app to discover apps and track updates; install the client when you need LAN sources, translation, or re-sign reminders. Favorites move between the two via JSON export or Gist sync.

## Quick Start

### 1. Install or open

- **Online PWA**: open [polarishub.app](https://polarishub.app/) and choose "Add to Home Screen" in Safari for a near-native experience.
- **Native iOS IPA**: download `polaris-v*-unsigned.ipa` from [GitHub Releases](https://github.com/capbeard/polaris/releases/latest) (fully unsigned, no provisioning profile) and install it with **LCSign / Feather / SideStore / AltStore / TrollStore / LiveContainer**.
  - AltStore Classic users can subscribe to the official standalone source: `https://raw.githubusercontent.com/capbeard/polaris/main/altstore-source.json`
  - The default Bundle ID is `app.polaris.ios` (share extension: `app.polaris.ios.ShareExtension`); if your signing certificate doesn't support extensions, remove `PlugIns/ShareExtension.appex` and sign the main app only.

### 2. Configure your signer and sources

- **Default signing tool**: pick your usual signer under Settings → Default Signing Tool, or tap `▾` on any app card to switch temporarily; the iOS/Android platform switch also lives in Settings, keeping the Apps page clean.
- **Add sources**: enable the preset public sources or paste a third-party source URL under Apps → Sources; on native iOS you can also send a source link to "Import to Polaris" from the system share menu.
- **Raise GitHub rate limits (optional)**: for heavy real-time update checks or GitHub search, add a personal GitHub Token under Settings → Cloud Sync & GitHub Token (stored only in local browser storage, never exported with backups; with cloud sync on, the sync token is reused for higher limits by default).

## Open Data

The catalog ships as static JSON in this repository, free for community scripts and third-party tools to reference read-only:

- iOS catalog: `public/data/apps/ios.json`
- Android catalog: `public/data/apps/android.json`

Please follow AGPL-3.0-only when reusing it: keep attribution and a link back to this project, and license derivative works under AGPL-3.0-only as well. The data is synced from upstream official releases on a schedule and is not real-time; cache it and handle staleness on your side.

## Roadmap & Non-Goals

Near-term: one-tap export of favorites as a standard AltSource JSON; GitHub Issue forms for app and topic submissions; iOS home-screen widget exploration (pending updates & re-sign countdown); continued open static catalog data.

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

Maintained open-source by [capbeard](https://github.com/capbeard) under [AGPL-3.0-only](LICENSE). Feedback and open-source project suggestions are welcome via [GitHub Issues](https://github.com/capbeard/polaris/issues).

The Polaris / 北极星 name and the compass-star logo are brand assets with all rights reserved by the author and are not covered by the AGPL-3.0-only license; forks and derivative works must use a different name and icon.
