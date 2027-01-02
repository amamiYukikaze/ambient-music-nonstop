# Third-party notices

- The audio visualizer is an independent Web Audio implementation informed by [LyciaMusicPlayer](https://github.com/Billy636/LyciaMusic). Its supplied license is **GNU AGPL-3.0**. This project preserves that license in `LICENSES/AGPL-3.0-only.txt`; the original reference source is retained in the development records. The Vue/Rust player implementation is not copied into this application.
- Every bundled ambience track retains file hashes and modification details in [`builtin-ambience/manifest.json`](builtin-ambience/manifest.json). Original titles, authors, source URLs, license URLs and verification evidence are in [`builtin-ambience/provenance.json`](builtin-ambience/provenance.json); readable credits are in [`AMBIENCE_ATTRIBUTION.md`](AMBIENCE_ATTRIBUTION.md). Preserve these attributions when redistributing the application. These recordings are not all under one license.
- The train recording is distributed under CC BY 3.0. The thunder layer was rebuilt from the official Freesound preview acquired under its displayed CC BY 4.0 license for this release; the previous locally annotated file is excluded. The catalogue records its source and output hashes and the upstream remix indication. The source exporter and package builder exclude any source marked `MANUAL LEGAL/PROVENANCE VERIFICATION REQUIRED`.
- Shipped room illustrations are AI-generated project artwork. Artwork, logos and screenshots are excluded from the 2.0 code license. No rights beyond those already granted are implied. Imported user images and recordings remain the user's responsibility and are never included in the public source export.

- Western typography uses [Datto D-DIN](https://github.com/amcchord/datto-d-din), Copyright 2017 Datto Inc., designed by Charles Nix / Monotype, under the **SIL Open Font License 1.1**. Unmodified regular, bold and italic WOFF2 files and original copyright/license/FONTLOG are included in `ui/assets/fonts/`. These font files retain their OFL license.
- The desktop runtime includes Electron, Chromium and Node.js. See LICENSE and LICENSES.chromium.html in the runtime directory. The 2.0 license applies only to original code the project owner is entitled to relicense. Prior AGPL-3.0-only grants remain in effect for earlier releases. No additional restrictions are placed on third-party components.
- [ACE Music](https://acemusic.ai) v1 Flash may be used by the service. No generation engine, weights or music tracks are distributed with this player. The source license does not grant model or music rights.

The self-hosted AMN server is a separate distribution under AGPL-3.0-only. Its GPL-covered Mutagen integration and its own LICENSE and NOTICE.md are outside the scope of the player license.

### [ACE Music](https://acemusic.ai)

ACE Music v1 Flash is licensed under the ACE Music v1 Flash Community License Agreement, Copyright © 2026 TimeDomain, Inc. All Rights Reserved. The upstream code license (Apache-2.0) does not apply to model weights. No weights are included.
