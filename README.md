# 栖声 · Ambient Music Nonstop 2.0.6

![Windows x64](https://img.shields.io/badge/Windows-x64-31556d) ![Source available](https://img.shields.io/badge/source--available-ApacheNC--1.0-486852)

**让音乐一直放下去。** 选一台喜欢的电台，叠上窗外的雨、远处的列车或壁炉的声音。房间会跟随曲风、时间和天气改变，播放列表由服务端接续。

**官方曲库仅限受邀，自建服务不受此限制。** 官方免费收听不授予下载、转载、转售或再分发曲目的权利。

官方曲库音乐生成技术署名　[ACE Music](https://acemusic.ai)

![栖声 2.0 播放器主界面](docs/screenshots/room-2.png)

## 下载与第一次播放

1. 前往[栖声官网](https://amn.amamiykkz.work/)查看下载状态，选择 AMN-2.0.6-client-win32-x64.zip。Windows 客户端未签名，请核对 SHA-256。
2. 将 Windows x64 压缩包完整解压到本机，运行 `AMN.exe`。客户端不需要 Python、独立模型或管理员密钥。
3. 首次启动先确认本地文件保存位置，再登录曲库。已有官方账号直接登录。首次激活时选择「有邀请码」，输入收到的 16 位邀请码（英文字母区分大小写，可含数字），设置 1–40 位用户名（字母、数字、下划线或短横线）和 12–128 位密码，确认密码后点击「激活并登录」。请勿公开邀请码、密码或令牌。自建用户无需官方邀请码，在登录页选择「使用自建服务」，确认地址并重启后，使用该服务管理员创建的听众账号。登录后直接进入房间，无需另存设置。默认服务为 `https://amn-api.amamiykkz.work`。登录成功后，系统安全存储会保管续期凭据。可在高级设置退出。
4. 若当前风格暂无曲目，播放器会等待并重试。可改选有可用曲目的风格。登录失效时，请用该服务的账号重新登录。

![首次登录的空白账号栏](docs/screenshots/login-2.png)

## 帮助与诊断

首次设置、登录和高级设置均可打开「帮助与诊断」。检查连接会向当前选择的服务发送空登录请求，不带账号、密码或会话。连接成功仅表明服务可达。复制诊断仅包含最近一项的版本、时间、平台、类别及可用的状态码、耗时与请求标识。最多 20 项诊断留在本次运行的内存中，只有主动导出才写入本地文件，不会自动上传。

若出现 AMN-P01，当前风格暂无可播曲目，播放器将自动重试。AMN-D01 表示请检查可用空间和写入权限。上次异常退出时会先暂停，确认设置后再播放。支持的服务器会提供断点续传和短时离线授权；普通缓存不代表离线播放权。不提供这些能力的服务照常联网播放。

## 给房间调音

在设置里选择音频输出。雨声、海浪、风声等 13 层环境声可分别调整。切换曲风时，动态画面可以跟随音乐，也可以固定在喜欢的场景。

![栖声 2.0 环境声、输出与本地缓存](docs/screenshots/settings-2.png)

高级设置保留文件保存、缓存曲库、本地白噪声和壁纸目录。可选择最多两种优先缓存风格。缓存由客户端自动管理，保留原有设置。支持跨批次的服务可混合派发仍有资格的新旧曲目。切换时优先保障当前播放。客户端按服务器提供的批次与曲目规则处理播放上限，已缓存音频仍需服务端派发和授权。旧批次保留原有规则，已退役的曲目不会因上限调整而恢复。

实际播放达到一首曲目时长的 60% 时，客户端发送一次 `played`。暂停、缓冲、跳进度和预取不计入。断网后有限次退避重试，同一会话只计一次。手动弃听单独处理。生成、曲库配置和用户管理由服务端负责。

## 连接自建服务

在高级设置的服务地址栏输入自己的 HTTPS 根地址，不加 `/v2`、路径、账号或密钥。核对弹窗里的域名并确认重启，随后使用该服务的普通账号。选择「使用官方服务」可切回。各服务分别存储登录凭据、播放记录和缓存。只支持受信任的 HTTPS 证书。局域网可填写标准私有 IPv4 地址，证书的 IP 地址必须匹配。客户端不提供忽略证书错误的选项。

使用 Synology DS218j 时，可将曲库音频放在 NAS 的 SMB 共享目录。播放服务、管理网页、生成任务和 SQLite 数据库都留在应用宿主的本地磁盘。请勿把 SQLite 数据库及其日志放在 SMB 共享上。下文采用 Python 方式部署，Docker 部署尚未验证。

自建服务是独立发行包，采用 **AGPL-3.0-only**，其中 Mutagen 集成保留 GPL 许可与上游声明。服务端以其随附的 LICENSE 和 NOTICE.md 为准，客户端的 ApacheNC 限制不适用于服务端。以下是 Python 3.12 版的部署步骤。Windows x64 客户端已在独立配置中连接另一台 Mac 的 Python 服务，验证了 HTTPS 播放、续期和切换服务。验收使用合成测试音和仅测试进程信任的证书，部署时请提供受信任的证书。请先解压服务端包，在 `amn-server` 目录创建虚拟环境，激活后安装依赖。

```sh
python -m venv .venv
# Windows PowerShell 使用 .\.venv\Scripts\Activate.ps1
# macOS / Linux 使用 source .venv/bin/activate
python -m pip install -r requirements.txt
python -m pip check
python test_server.py
python -m amn_server init --admin owner
python -m amn_server import "example.flac" --style ambient --title "Example"
python -m amn_server serve
```

把示例文件换成有权向听众提供的音频。初始化时设置自己的管理员口令。管理网页仅在服务主机的 `http://127.0.0.1:17866/` 提供，登录后可注册、改密或撤销听众账号。管理员凭据不能用于播放。按服务端的 `Caddyfile.example` 配置域名与 HTTPS，只反代播放服务。不要公开管理端口，不要记录请求体或授权头。

## 构建客户端

使用 Windows x64、Node.js 24 和 npm，在全新源码目录运行以下命令。

```sh
npm ci
npm test
npm run build
npm run package
```

可执行文件位于 `dist/AMN-win32-x64/AMN.exe`。本目录只包含客户端及构建所需的公开资源。

## 授权与来源

仅本仓库 2.0 播放客户端中项目权利人有权重新授权的原创代码采用 [ApacheNC-1.0](LICENSE)，标识为 `LicenseRef-ApacheNC-1.0`。这是附有限制的 source-available 许可，区别于 Apache-2.0，未向普通用户明确授予专利许可，也不属于 OSI 开源许可。请阅读其排除条款和下游通知义务。

旧版本已授予的 [AGPL-3.0-only](LICENSES/AGPL-3.0-only.txt) 权利继续有效。第三方代码、字体、商标、插画、动态壁纸、截图及环境录音不受上述新代码许可覆盖，各自的原有声明与授权继续适用。详见[第三方声明](THIRD_PARTY_NOTICES.md)、[环境声署名](AMBIENCE_ATTRIBUTION.md)、[录音来源与许可](builtin-ambience/provenance.json)和[字体许可](ui/assets/fonts/OFL-1.1.txt)。模型和曲目授权须另行核实。
