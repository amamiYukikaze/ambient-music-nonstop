# Third-party notices

- The audio visualizer is an independent Web Audio implementation informed by [LyciaMusicPlayer](https://github.com/Billy636/LyciaMusic). Its supplied license is **GNU AGPL-3.0**. This project preserves that license in `LICENSE`; the original reference source is retained in the development records. The Vue/Rust player implementation is not copied into this application.
- Electron, Chromium, Node.js, PyTorch, NumPy, FFmpeg, Hugging Face libraries, audio.cpp and ACE Music v1 Flash retain their respective licenses. Electron distributions contain their bundled license notices. The runtime installer obtains FFmpeg with its archive notices.
- Music weights are not bundled. Installation requires separate acceptance of the upstream model terms. This application license grants no model rights.
- [ACE Music v1 Flash](https://acemusic.ai) and [audio.cpp](https://github.com/0xShug0/audio.cpp/releases/tag/v0.9.8-mr3-acemusic) are separate runtime installations. Keep their licenses and the [model notices](https://huggingface.co/audio-cpp/ACE-Music-V1-Flash-GGUF/tree/992ec990d757354e82d0854ef2a00e7950a8c6c6) with the downloads.
- Every bundled ambience track retains file hashes and modification details in [`builtin-ambience/manifest.json`](builtin-ambience/manifest.json). Original titles, authors, source URLs, license URLs and verification evidence are in [`builtin-ambience/provenance.json`](builtin-ambience/provenance.json); readable credits are in [`AMBIENCE_ATTRIBUTION.md`](AMBIENCE_ATTRIBUTION.md). Preserve these attributions when redistributing the application. These recordings are not all under one license.
- The train recording is distributed under CC BY 3.0. The thunder layer was rebuilt from the official Freesound preview acquired under its displayed CC BY 4.0 license for this release; the previous locally annotated file is excluded. The catalogue records its source and output hashes and the upstream remix indication. The source exporter and package builder exclude any source marked `MANUAL LEGAL/PROVENANCE VERIFICATION REQUIRED`.
- Shipped room illustrations are AI-generated project artwork. Imported user images and recordings remain the user's responsibility and are never included in the public source export.
- The public CLAP screening bank contains text-derived vectors only. No personal music collection, reference recordings, generated private library or audition audio is included.

- Western typography uses [Datto D-DIN](https://github.com/amcchord/datto-d-din), Copyright 2017 Datto Inc., designed by Charles Nix / Monotype, under the **SIL Open Font License 1.1**. Unmodified regular, bold and italic WOFF2 files and original copyright/license/FONTLOG are included in `ui/assets/fonts/`. These font files retain their OFL license.

### [ACE Music](https://acemusic.ai)

ACE Music v1 Flash is licensed under the ACE Music v1 Flash Community License Agreement, Copyright © 2026 TimeDomain, Inc. All Rights Reserved. The upstream code license (Apache-2.0) does not apply to model weights. No weights are included.
See Notices/ACE-Music for the community license with Exhibit A, converter NOTICE, model card, supplemental NOTICE.txt and classifier license. The GGUF converter modified the weights for audio.cpp. The app verifies the accompanying files for both downloads and local imports.
