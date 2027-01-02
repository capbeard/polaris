<div align="center">

[简体中文](README.md) · English

<img src="public/icons/icon-512.png" width="88" height="88" alt="Polaris" />

# Polaris

**Open-source app & sideload radar**

App sources are static lists. Signers only install. Polaris is the discovery & update radar above them — built for iOS.

Fully static · No account · No certificate selling · AGPL-3.0 open source

[Web App (PWA)](https://polarishub.app/) · [Download IPA](https://github.com/capbeard/polaris/releases/latest) · [AltStore Source](https://raw.githubusercontent.com/capbeard/polaris/main/altstore-source.json) · [Telegram Channel](https://t.me/polaris_ipa) · [Community Group](https://t.me/polaris_ipa_chat)

[![Release](https://img.shields.io/github/v/release/capbeard/polaris?filter=ipa-v*&label=Release&color=24292f&style=flat-square)](https://github.com/capbeard/polaris/releases/latest)
[![License](https://img.shields.io/badge/License-AGPL--3.0-24292f?style=flat-square)](LICENSE)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/preview-en.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/preview-en-light.webp" />
  <img src="docs/assets/preview-en.webp" alt="Polaris iOS Preview" width="820" />
</picture>

</div>

## Why Polaris

You already have LCSign, Feather, SideStore, AltStore, TrollStore, or LiveContainer — why Polaris? Because they solve "how to install", and nobody solves "what to install, and when it updates". Polaris gathers apps scattered across open-source catalogs, third-party sources, and GitHub into one place, helps you find good software faster, keeps an eye on new versions the moment they ship, and hands each package to the tool you already use.

| Project | Focus & strengths | Relation to Polaris |
| --- | --- | --- |
| AltStore / SideStore | Signing & installation foundation via Apple ID | Polaris hands off installs to them |
| Feather | Certificate signing & source management | Polaris hands off installs to it |
| AltGallery | AltSource directory for discovering sources | It curates sources; Polaris curates apps |
| Obtainium | The Android benchmark for GitHub update tracking | Polaris brings discovery & tracking to iOS |
| **Polaris** | Open-source discovery, curated topics, cross-source tracking | The discovery layer above your signer |

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/workflow-en-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/workflow-en-light.svg" />
    <img src="docs/assets/workflow-en-dark.svg" alt="Polaris workflow" width="820" />
  </picture>
</p>

## Highlights

| | | |
| --- | --- | --- |
| **Anti-abandonment heat radar**<br/>Curated catalog with heat ranking; archived and 1+ year stale projects labeled before you install | **Six curated collections**<br/>Chinese Community Picks, Sideload Essentials, Anime & Manga, Music & Radio, Retro Consoles, Self-Hosted Geek | **Cross-source tracking & search**<br/>Favorite once and updates pin themselves; search favorites, sources, and all of GitHub in one place |
| **Six signers, one tap**<br/>Handoff to LCSign / Feather / SideStore / AltStore / TrollStore / LiveContainer, plus custom URL schemes | **Open-source health carousel**<br/>AltSource / Polaris JSON / TeleStore compatible, 3D swipe-to-switch, green/yellow/red latency indicators | **Zero backend, on-device translation**<br/>Purely static, no accounts, Gist sync and local backup; release notes translated on-device on iOS |

## Web App vs iOS App & Quick Start

| | Web app (PWA) | iOS client (IPA) |
|---|---|---|
| Access | Open [polarishub.app](https://polarishub.app/) and go; "Add to Home Screen" in Safari for a near-native feel | Download the unsigned IPA from GitHub Releases and install it with your usual signer |
| Sources | Subject to browser CORS limits; a few sources may fail to load | Native networking with no CORS limits, including LAN / Tailscale `http://` sources |
| Translation | Not available | On-device translation via Apple's Translation framework, works offline |
| Signers | Not available | Detects signers already installed on your device and recommends them first |
| Sharing | Browser share sheet | Native share-menu source import and home-screen shortcuts |
| Reminders | Not available | 6-day free-signing re-sign reminder |

**Two steps**: ① Open [polarishub.app](https://polarishub.app/) to discover and track apps, or download the [unsigned IPA](https://github.com/capbeard/polaris/releases/latest) and install it with any signer (AltStore Classic can subscribe to the official source `https://raw.githubusercontent.com/capbeard/polaris/main/altstore-source.json`); ② pick your usual signer under Settings → Default Signing Tool, and enable preset sources or paste a third-party source URL under Apps → Sources. Favorites move between the two via JSON export or Gist sync.

<details>
<summary>Tips & Hidden Gems</summary>

1. **Tap any card for full details**: Expand any app card to view full release notes, one-tap on-device translation, multi-platform tags, and the last 5 historical releases.
2. **Track any public GitHub repo**: Even if an app isn't in the curated catalog, switch Global Search to `GitHub` to find `.ipa` releases and save them for automatic ETag update tracking.
3. **Cross-source search & drag-to-reorder**: Add multiple AltStore / Polaris feeds to browse in a 3D carousel, drag to reorder, and search across all subscribed sources at once.
4. **Custom signer URL schemes**: Configure custom URL scheme templates for any third-party signer or container under **Settings → Default Signer**.
5. **Zero-backend private Gist sync**: Sync your Favorites, custom sources, and preferences via a private GitHub Gist (tokens stay strictly on-device and are never exported or uploaded).
6. **One-handed iOS touches**: Tap the active bottom tab while scrolled to smoothly return to top and refresh; in-app `.ipa` downloads show live progress and open the native share sheet when ready.

</details>

<details>
<summary>Local Development & Build</summary>

Requirements: Node.js >= 24

```bash
npm ci
npm run dev          # start the local dev server
npm run test         # run core unit tests
npm run build        # type-check and build static assets to dist/
npm run pipeline:sync # sync open-source catalog data
```

The unsigned iOS IPA is built automatically by `.github/workflows/build-ipa.yml` on `macos-15` and published to GitHub Releases (on `ipa-v*` tags or manual dispatch). The default Bundle ID is `app.polaris.ios` (share extension: `app.polaris.ios.ShareExtension`); if your signing certificate doesn't support extensions, remove `PlugIns/ShareExtension.appex` and sign the main app only. For heavy update checks, add a personal GitHub Token under Settings → Cloud Sync & GitHub Token to raise rate limits (stored only on your device, never exported with backups).

</details>

<details>
<summary>Open Data</summary>

The catalog ships as static JSON in this repository, free for community scripts and third-party tools to reference read-only: iOS catalog `public/data/apps/ios.json`. Please follow AGPL-3.0-only when reusing it: keep attribution and a link back to this project, and license derivative works under AGPL-3.0-only as well. The data is synced from upstream official releases on a schedule and is not real-time; cache it and handle staleness on your side.

</details>

<details>
<summary>Roadmap & Non-Goals</summary>

Near-term: one-tap export of favorites as a standard AltSource JSON; GitHub Issue forms for app and topic submissions; continued open static catalog data.

Non-goals: no signing service or certificate sales; no hosting of IPAs or pirated/cracked software; no accounts, ads, or commercial tracking.

</details>

<details>
<summary>Compliance & Privacy</summary>

- **Open-source index only**: Polaris aggregates official direct links from public open-source projects. It hosts no binaries, offers no pirated, cracked, or infringing software, and provides no signing service or certificate sales.
- **Zero backend, zero tracking**: a purely static front end with no accounts, no cloud database, and no server proxy; source fetching and version checks happen directly from your device.
- **Your data is yours**: favorites, sources, and preferences live only on your device and can be exported as JSON for backup or migration at any time.
- **Objective presentation**: the UI shows public facts only — source type, version, release time, and maintenance status — and makes no safety guarantee for third-party apps or external sources.
- **No affiliation**: Polaris is not affiliated with or endorsed by Apple, GitHub, or any third-party signer or source project mentioned in this document; all names and trademarks belong to their respective owners.
- **Provided as-is**: this software is provided as-is under AGPL-3.0-only; you assume the risks of sideloading and subscribing to external sources, along with any local compliance responsibility. If any project author would like their app removed from the index, please contact us via GitHub Issues and we will act promptly.

</details>

<details>
<summary>Acknowledgments</summary>

- The pioneers and maintainers of the AltSource open specification and the open-source sideloading ecosystem;
- Every open-source app author who keeps publishing official releases on GitHub;
- Upstream open-source frameworks such as Astro and Capacitor;
- The [LINUX DO](https://linux.do/) community for feedback and suggestions.

</details>

---

Maintained open-source by [capbeard](https://github.com/capbeard) under [AGPL-3.0-only](LICENSE). If Polaris is useful to you, a Star on GitHub helps a lot; feedback and app suggestions are welcome via [GitHub Issues](https://github.com/capbeard/polaris/issues).

The Polaris / 北极星 name and the compass-star logo are brand assets with all rights reserved by the author and are not covered by the AGPL-3.0-only license; forks and derivative works must use a different name and icon.
