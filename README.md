# 栖声 · Roostone

**无尽生长的背景音乐，Ambient Music Nonstop**

推开一扇窗，听一听此刻房间里的声音。栖声把持续生长的背景音乐、空间环境声与动态窗景放在同一处。写代码、读书、画画，或只是想给房间留一点声音时，都可以把这扇窗留在桌角。

![窗景主界面，示例服务器尚未入库](docs/screenshots/roostone-window-room.png)

## 它是怎么运作的

- 🎵 **背景音乐**　独享版按配方在本机生成并补新。分翼版由管理员把有权提供的曲目分批加入自建曲库，听众从中轮换收听。各组件均不附带音乐曲库。
- 🌿 **空间环境声**　可以分别调节音乐和环境声，轻轻铺开房间的底色，也可以只留下窗外的声音。
- 🪟 **动态窗景**　多层画面随声音变化，适应不同窗口比例。
- **本地缓存**　窗景会缓存曲目，重新打开时恢复有效会话。弱网下能否继续播放，取决于已完整缓存的曲目、播放授权和连接恢复情况。

![窗景的环境声和本地缓存设置](docs/screenshots/roostone-window-settings.png)

## 我该下哪个？

[2.2.0 · Build 110 发行版](https://github.com/amamiYukikaze/ambient-music-nonstop/releases/tag/v2.2.0) 提供 **Solo** 和 **Wing Window** 两个 Windows 播放器。两者都能在完整窗口、悬浮小窗和任务栏灵动岛之间切换，音乐进度和音量保持同步。详见[新版操作与升级说明](docs/ROOSTONE-2.2.md)。

分翼版的自建后端 **Wing Roost** 继续使用兼容的 [2.1.0 版本](https://github.com/amamiYukikaze/ambient-music-nonstop/releases/tag/v2.1.0)。已部署 Roost 2.1.0 的用户只需更新 Window。

| 使用方式 | 下载文件 | 运行位置 |
| --- | --- | --- |
| 独享版 · Solo，本机生成和播放 · [ACE Music](https://acemusic.ai) | [`Roostone-Solo-2.2.0-Build110-win32-x64.zip`](https://github.com/amamiYukikaze/ambient-music-nonstop/releases/download/v2.2.0/Roostone-Solo-2.2.0-Build110-win32-x64.zip) | 有兼容 NVIDIA 显卡的 Windows x64 电脑 |
| 分翼版 · 窗景 Window，只负责收听 | [`Roostone-Wing-Window-2.2.0-Build110-win32-x64.zip`](https://github.com/amamiYukikaze/ambient-music-nonstop/releases/download/v2.2.0/Roostone-Wing-Window-2.2.0-Build110-win32-x64.zip) | Windows x64，无需模型和生成显卡 |
| 分翼版 · 栖所 Roost，管理自建曲库和账号 | [`Roostone-Wing-Roost-2.1.0.zip`](https://github.com/amamiYukikaze/ambient-music-nonstop/releases/download/v2.1.0/Roostone-Wing-Roost-2.1.0.zip) | 自建服务主机，另备有权提供的音频 |

下载后用 PowerShell 的 `Get-FileHash -Algorithm SHA256 文件名.zip` 对照[Windows 2.2.0 校验表](docs/SHA256SUMS-2.2.0-windows.txt)或 [Roost 2.1.0 校验表](docs/SHA256SUMS-2.1.0.txt)。Windows 包未签名，请完整解压到新的可写文件夹。若系统阻止启动，请先停下并核实来源，保留安全防护。旧版用户请先看[备份、升级和回退说明](docs/ROOSTONE-2.1.md)。

## 首次使用

### 独享版 · Roostone Solo

1. 运行 `Roostone-Solo.exe`。允许向导检查设备，按提示安装本地运行环境。初装需要联网，建议预留至少 25 GB，再为曲库单独留出空间。
2. 按向导确认本地文件位置、模型目录和兼容量化。Solo 使用 [ACE Music v1 Flash](https://acemusic.ai)，权重另行获取，使用前请阅读[模型许可](https://huggingface.co/ACE-Music/ACE-Music-V1-Flash/blob/main/LICENSE)。
3. 等待首次生成、质检和入库完成，再开始播放。可在设置里调整配方与自动补库偏好。

![Solo 首次启动的设备检查](docs/screenshots/roostone-solo-start.png)

建议至少 16 GB 系统内存、8 GB NVIDIA 显存和兼容 CUDA 13.3 的驱动。在 RTX 4060 Laptop 8 GB 上，Q4_0 已通过 30 秒短样测试，也已从首次向导按默认设置生成 180 秒原创音乐，通过质检、入库并在播放器中播放。Q8_0 和 F16 尚无实机结论，详见[权重大小和显存参考](docs/ROOSTONE-2.1.md)。

### 分翼版 · 窗景 Window

1. 运行 `Roostone-Wing-Window.exe`，先选择缓存、环境声和壁纸的存放位置。
2. 在下一步填写默认留空的**服务器地址**。优先使用可信 HTTPS，例如 `https://music.example.org:8443/roost`。反向代理须正确处理基础路径，地址末尾不要加 `/v2`。
3. 在可信局域网也可填写私有 IPv4 地址和端口。只有明确勾选局域网或本机 HTTP 才使用明文连接，账号和登录凭据可能被截获。证书校验失败时请修复证书。
4. 检查连接，用自建服务管理员创建的听众账号登录，再选择风格。日后可在高级设置的**服务器与曲库**里更改地址。不同服务的会话与缓存相互隔离。

### 分翼版 · 栖所 Roost

解压后进入 `amn-server` 目录。准备 Node.js 18 或以上版本（建议 22）和 Python 3.12。首次安装 Python 依赖需要联网。

```sh
npm ci --offline --ignore-scripts
npm run setup
npm test
npm start
```

1. 在服务主机浏览器打开 `http://127.0.0.1:17866/`，用启动终端给出的一次性设置密钥创建管理员。管理端口只留在本机。
2. 依照[部署和入库说明](roost/DEPLOY.md)设置存储与听众账号。SQLite 留在本机，媒体可以使用已挂载的独立 NAS 目录。
3. 导入有权提供、已经质检的 WAV、FLAC 或 Ogg Opus。Roost 不生成音乐。每个风格的主池每批 40 首，应急池每批 8 首，各审核并封存三批后启用该风格，共需 144 个独立文件。
4. 用 `npm run roost -- doctor` 查看库存。播放接口默认在本机 17864 端口。跨机使用时只向听众开放播放服务，推荐配置受信 HTTPS 反向代理。将听众实际能访问的地址填入 Window。

## 常见问题

**Solo 打开后为什么没有立即播放？**

首次运行需准备模型并生成第一首合格曲目。检查向导中的设备检测、权重校验和入库进度。

**Window 为什么没有默认服务器？**

请先部署 Roost，或向自建服务管理员获取地址和听众账号。听众端不需要安装生成环境。

**能登录但没有音乐怎么办？**

先核对选定风格是否已经启用。管理员可检查播放端的 `/ready`。空库或存储异常会返回 503，返回 200 也不保证每个账号都有剩余可播曲目。

**验证服务器失败怎么办？**

检查两台设备间的连通性、服务端口、证书和反向代理路径。不要把管理页地址填入 Window。

## 许可与署名

请分别阅读 [Window 许可](LICENSE)、[Solo 许可](solo/LICENSE)、[Roost 许可](roost/LICENSE)、[第三方声明](THIRD_PARTY_NOTICES.md)和[环境声署名](AMBIENCE_ATTRIBUTION.md)。模型权重与曲目各自适用其原有许可。
