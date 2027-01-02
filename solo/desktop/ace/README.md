---
license: other
license_name: ace-music-v1-flash-community
license_link: https://huggingface.co/ACE-Music/ACE-Music-V1-Flash/blob/main/LICENSE
base_model: ACE-Music/ACE-Music-V1-Flash
pipeline_tag: text-to-audio
library_name: audio.cpp
tags:
- gguf
- music-generation
- audio.cpp
---

> [!WARNING]
> The performance metrics are from the initial port and are already outdated.
>
> This model is available in [released prebuilts](https://github.com/0xShug0/audio.cpp/releases/tag/v0.9.8-mr3-acemusic).

# ACE Music V1 Flash · GGUF

Self-contained GGUF packages of [ACE Music v1 Flash](https://acemusic.ai), for native music and song generation in [audio.cpp](https://github.com/0xShug0/audio.cpp). Describe the music and optionally supply lyrics. Output is 48 kHz stereo audio, with offline and streaming generation.

Each file includes the language model, loop state, text encoders, diffusion transformer, waveform decoder, tokenizers and lyric-language classifier. No Python inference process or separate VAE download is required. The optional upstream speculative drafter is not included.


Update: commit 5c0720
Preset = cuda_perf
| Package | RTF, default → preset | Realtime, default → preset | Throughput gain | TTFA, seconds | Peak VRAM, MiB |
|---|---|---|---:|---|---|
| Q4_0 | 0.1547 → 0.1346 | 6.46× → **7.43×** | +15.0% | 3.89 → 3.74 | 6,812 → 6,862 |
| Q8_0 | 0.1730 → 0.1476 | 5.78× → **6.78×** | +17.3% | 4.46 → 4.52 | 8,608 → 8,660 |
| F16 | 0.1973 → 0.1753 | 5.07× → **5.70×** | +12.5% | 5.40 → 5.59 | 11,974 → 12,028 |

Update: commit 231079a

| Implementation                                              | RTF    | Realtime speed | TTFA   | Peak process VRAM |
|-------------------------------------------------------------|--------|----------------|--------|-------------------|
| Before 231079a Q8_0                                          | 0.2348 | 4.26×          | 5.04 s | 9,850 MiB         |
| 231079a Q8_0                                                 | 0.1692 | 5.91×          | 4.44 s | 8,608 MiB         |
| 231079a Q8_0, memory saver                                   | 0.1961 | 5.10×          | 5.21 s | 6,506 MiB         |
| Before 231079a Q4_0                                          | 0.2218 | 4.51×          | 4.57 s | 8,054 MiB         |
| 231079a Q4_0                                                 | 0.1547 | 6.46×          | 3.89 s | 6,812 MiB         |
| 231079a Q4_0, memory saver                                   | 0.1844 | 5.42×          | 4.84 s | 5,186 MiB         |
| 231079a Q4_0, cuDNN                                          | 0.1525 | 6.56×          | 4.09 s | 7,340 MiB         |
## Listen

### Light Beside the Water · 90-second song

Original English lyrics, acoustic guitar, piano, bass and drums. Both packages use the same caption, lyrics and seed 42.

**Q8_0**

<audio controls src="https://huggingface.co/audio-cpp/ACE-Music-V1-Flash-GGUF/resolve/main/demos/light-beside-the-water-q8.wav"></audio>

[Download WAV](demos/light-beside-the-water-q8.wav)

**F16**

<audio controls src="https://huggingface.co/audio-cpp/ACE-Music-V1-Flash-GGUF/resolve/main/demos/light-beside-the-water-f16.wav"></audio>

[Download WAV](demos/light-beside-the-water-f16.wav) · [Lyrics](demos/light-beside-the-water-lyrics.txt)

Caption:

> An English indie pop song with a clear warm lead vocal, acoustic guitar, piano, bass and steady drums. Sing the supplied lyrics in order with verse, chorus and bridge sections. A flowing melody, a consistent mid-tempo groove and a complete musical ending.

### Light Beside the Water · Q4_0 · 30-second song

Q4_0, seed 42, with a shorter verse-and-chorus lyric input than the 90-second demos above.

<audio controls src="https://huggingface.co/audio-cpp/ACE-Music-V1-Flash-GGUF/resolve/main/demos/light-beside-the-water-q4_0-30s.wav"></audio>

[Download WAV](demos/light-beside-the-water-q4_0-30s.wav) · [Lyrics](demos/light-beside-the-water-q4_0-lyrics.txt)

Caption:

> An English indie pop song with a clear warm lead vocal, acoustic guitar, piano, bass and steady drums. Sing the supplied lyrics in order with verse and chorus sections. A flowing melody and a consistent mid-tempo groove.

### Piano trio · 30-second instrumental

Q8_0, seed 42.

<audio controls src="https://huggingface.co/audio-cpp/ACE-Music-V1-Flash-GGUF/resolve/main/demos/piano-trio-q8.wav"></audio>

[Download WAV](demos/piano-trio-q8.wav)

Caption:

> An instrumental piano trio with warm upright bass, brushed drums and a clear flowing piano melody, relaxed jazz, studio recording.

## Packages

| File | Download size |
|---|---:|
| `ace-music-v1-flash-q8_0.gguf` (default) | 6.77 GB |
| `ace-music-v1-flash-q4_0.gguf` | 4.89 GB |
| `ace-music-v1-flash-f16.gguf` | 10.30 GB |

These are download sizes, not RAM or VRAM requirements. All packages retain higher precision for selected control and decoder tensors.

## Run

Build audio.cpp from source, then generate an instrumental:

```bash
build/debug/bin/audiocpp_cli --task gen --family ace_music \
  --model ace-music-v1-flash-q8_0.gguf --backend cuda --threads 8 \
  --text "An instrumental piano trio with warm upright bass, brushed drums and a clear flowing piano melody, relaxed jazz, studio recording." \
  --request-option duration_sec=30 --seed 42 --out piano.wav --log
```

For the song demo, download the linked lyrics file and run:

```bash
lyrics=$(cat light-beside-the-water-lyrics.txt)
build/debug/bin/audiocpp_cli --task gen --family ace_music \
  --model ace-music-v1-flash-q8_0.gguf --backend cuda --threads 8 \
  --text "An English indie pop song with a clear warm lead vocal, acoustic guitar, piano, bass and steady drums. Sing the supplied lyrics in order with verse, chorus and bridge sections. A flowing melody, a consistent mid-tempo groove and a complete musical ending." \
  --request-option "lyrics=$lyrics" --request-option duration_sec=90 \
  --seed 42 --out song.wav --log
```

Use `--mode streaming` for incremental generation. The CLI writes the completed audio to `--out`; server streaming delivers audio packets during generation. The tested 90-second Q8 song produces the same final WAV in offline and streaming modes.

For lower Q8 VRAM usage, add `--session-option mem_saver=true` to either command. This runs the text encoders on CPU and uses decoder tiles of 64 latent frames, including the existing 32-frame overlap. The language model, diffusion transformer and waveform decoder stay on CUDA. Weights keep their native package precision.

For independent CPU placement and tiling, use `--session-option 'exec_plan={"text_encoder":{"backend":"cpu"},"decoder":{"impl":"ggml"}}' --session-option decoder_tile_frames=64`. `decoder_tile_frames` alone keeps text encoding on the selected backend. Smaller tiles repeat more context computation. `--session-option mem_saver=true` is a shortcut that selects CPU text encoding and caps decoder tiles at 64 frames.

The standard GGML decoder does not require cuDNN. In a source build that includes cuDNN, select the standard decoder explicitly with `--session-option 'exec_plan={"decoder":{"impl":"ggml"}}'`.

## Performance

Measured December 11, 2026 on an RTX 5090, Linux, eight CPU threads and an audio.cpp Debug build. Same 30-second piano-trio caption, seed 42, 15 AB3 intervals and loop depth 2. Implementations ran sequentially; RTF uses the warm request after one first request.

| Implementation | RTF | Peak VRAM |
|---|---:|---:|
| Official Python | 0.577 | 10,312 MiB |
| audio.cpp Q8_0, standard GGML | 0.235 | 9,600 MiB |
| audio.cpp Q8_0, standard GGML + 64-frame tiles | 0.261 | 8,444 MiB |
| audio.cpp Q8_0, standard GGML + CPU text encoders + 64-frame tiles | 0.270 | 6,432 MiB |

All audio.cpp measurements above use the standard GGML decoder, **without cuDNN**. Python uses the official Transformers language-model backend and PyTorch audio backend with its default NF4 text encoders. Peak VRAM is process memory sampled at 100 ms intervals, summing Python's simultaneously resident workers.

Memory-saving checks with long lyrics and maximum loop depth peaked at **6,954 MiB**. A 600-second request generated 444.68 seconds of audio at **0.358 RTF**; the model can finish before the requested duration when it emits its end token.

### Optional cuDNN decoder

Previously collected warm measurements for the same 30-second workload and hardware:

| Configuration | RTF | Peak VRAM |
|---|---:|---:|
| Q8_0, cuDNN, default tiles and GPU text encoders | 0.199 | 9,856 MiB |
| F16, cuDNN, default tiles and GPU text encoders | 0.224 | 13,220 MiB |
| Q8_0, cuDNN, CPU text encoders + 64-frame tiles | 0.229 | 6,552 MiB |

cuDNN requires a source build with `GGML_CUDA_CUDNN_CONV2D=ON`. Official prebuilts do not include it. These measurements were collected earlier than the standard GGML results.

## License and attribution

Based on **[ACE Music v1 Flash](https://acemusic.ai)** by TimeDomain. The weights and these conversions use the [ACE Music v1 Flash Community License Agreement](LICENSE), not Apache-2.0. It requires visible ACE Music attribution and includes commercial and music-generation-service conditions; read the agreement before deployment or redistribution.

The packaged py3langid classifier retains its [BSD-3-Clause license](LICENSE-py3langid). See [NOTICE](NOTICE) for conversion details.

## Q4_0

Q4_0 is a self-contained 4.89 GB package; Q8_0 remains the default.

Measured December 11, 2026, on an RTX 5090, Linux, eight CPU threads and a Debug build. Same 30-second English song caption and supplied verse/chorus lyrics, seed 42, 15 AB3 intervals and loop depth 2. One first request followed by one measured warm request per configuration, run sequentially. All four produce 30 seconds of finite, non-silent audio. This lyric workload differs from the piano-trio workload above.

| Configuration | RTF | Peak VRAM |
|---|---:|---:|
| Q4_0, standard GGML, default memory settings | 0.212 | 7,816 MiB |
| Q4_0, standard GGML, `mem_saver=true` | 0.249 | 5,122 MiB |
| Q4_0, cuDNN, default memory settings | 0.185 | 8,074 MiB |
| Q4_0, cuDNN, `mem_saver=true` | 0.211 | 5,242 MiB |

On the matched lyric sample, ASR recovered six of eight supplied lines from Q4_0 and all eight from Q8_0. Q8_0 remains recommended for lyric coverage. The Q4_0 file is prepared locally; its upload is pending.
