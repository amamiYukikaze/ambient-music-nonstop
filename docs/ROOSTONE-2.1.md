# 栖声 / Roostone

无尽生长的背景音乐，Ambient Music Nonstop

三件产品共用根目录 VERSION 中的版本号。下载后请核对[三包 SHA-256](SHA256SUMS-2.1.0.txt)。

| 产品 | 文件 | 适用场景 |
| --- | --- | --- |
| 独享版 / Roostone Solo | Roostone-Solo-2.1.0-win32-x64.zip | Windows 本机生成、质检、入库和播放 |
| 分翼版 / Roostone Wing · 窗景 / Window | Roostone-Wing-Window-2.1.0-win32-x64.zip | Windows 听众连接自己选择的服务器，无需本机音乐生成模型 |
| 分翼版 / Roostone Wing · 栖所 / Roost | Roostone-Wing-Roost-2.1.0.zip | 管理员部署自建服务。具体部署步骤以同版本服务包为准 |

Windows 包完整解压到新的可写文件夹，运行同名产品的 exe。两款程序均未签名。请核对来源与发布校验值，遇到系统拦截请停止，不要关闭安全保护。

## 从旧版升级

- **1.5.0 一体版 → Solo**。先关闭旧程序，备份整个原数据目录和配置，再启动新程序。沿用既有本地曲库、数据库、播放历史、生成时长、自动补库偏好、模型目录及用户改过的配方。未改动的默认配方使用 roostone-flash-2.1.0-r1，八种风格各三种变化，默认 180 秒，古筝用自由节拍。配置迁移前保存原始 config.before-solo-摘要.json。运行环境独立，首次需重新验证权重。旧模型的未完任务请核对后按新模型重新创建。原版浏览器存储中的房间偏好保持原位，新版独立档需重新设置这部分。不要同时运行两个本地生成器。回退时关闭新程序，从升级前完整备份恢复到独立位置并使用原来的 1.5.0，保留新版产生的文件以免丢失。
- **2.x 听众版 → Window**。保留原应用数据目录。已保存的自建服务地址沿用原隔离目录。未指定地址时留空，不会把旧默认服务凭据发送到新地址。首次在选完文件位置后填写「服务器地址」，日常在高级设置的「服务器与曲库」更改。切换前先用空请求检查登录接口，确认后重启。账号、令牌和缓存按协议、主机、端口及基础路径分开。请使用该自建服务提供的听众账号。
- **两款共用房间体验**。保留层叠动态窗景、移动与比例调整、减少动态效果、环境声独立混音、设备输出及本地资源设置。Solo 另有配方、模型位置、时长、生成队列、容量与风格配比。Window 仅提供听众设置、缓存、连接和诊断。

## 运行条件

Solo 支持 Windows x64，系统内存建议至少 16 GB，NVIDIA 显卡与兼容 CUDA 13.3 的驱动。只使用 [ACE Music](https://acemusic.ai) v1 Flash，权重需单独获取，遵守[模型许可](https://huggingface.co/ACE-Music/ACE-Music-V1-Flash/blob/main/LICENSE)。音频生成使用 audio.cpp，CLAP 用于本机 CPU 质检。初装需联网准备环境，已有模型可指定位置校验。

| 规格 | 权重文件约占 | 显存建议档位 |
| --- | --- | --- |
| Q4_0 | 4.89 GB | 8 GB |
| Q8_0 | 6.77 GB | 12 GB |
| F16 | 10.30 GB | 16 GB |

在 RTX 4060 Laptop 8 GB 上，Q4_0 已完成一次 30 秒原创短样生成、入库和回读。同一设备上，首次向导使用 Q4_0 生成了默认的 180 秒原创音乐。该次生成约用时 277 秒，从提交到质检入库约 350 秒。已验证静音播放进度和全曲解码。Q8_0、F16 尚未实机验证。

档位用于安装前筛选。实际可用显存、驱动、时长及其他程序会影响运行。不保证所有显卡都可生成。请为运行环境、质检权重、下载临时文件和曲库另留空间。

Window 默认使用 HTTPS，支持带端口及基础路径的地址，例如 https://music.example:8443/roost 。不要追加 /v2、查询参数、用户名或密码。可填 192.168.1.20:8080。仅在明确选择可信的私有 IPv4 网络或本机时可启用 HTTP，明文传输有账号与凭证泄露风险。证书错误不会自动降级。

## 授权与发布核对

Solo 继承 1.5.0 的 GNU AGPL v3，见 solo/LICENSE 和 solo/THIRD_PARTY_NOTICES.md。Window 按根 LICENSE 和 THIRD_PARTY_NOTICES.md 授权。Roost 遵循独立服务包所附许可证。各包的第三方组件、字体及环境声保留原许可和署名。发布时提供与 Solo 二进制对应的完整可构建源代码。

构建前用锁文件安装 npm 依赖。在空的 dist 目录依次执行 npm run build、npm run package、python scripts/freeze-windows.py。核对两个客户端和 Roost 的版本、许可证、校验值与部署实测，再从完整公开源码打一个统一标签。不要重打旧资产。

## 自建部署

从 Roost ZIP 解压后进入 amn-server，使用 Node 和 Python 3.12，依次执行 npm ci --offline --ignore-scripts、npm run setup、npm test、npm start。Windows 找不到 py 时可用 ROOST_PYTHON 指向 Python 可执行文件。管理员只在本机使用管理页，勿对外转发。应用和 SQLite 放在应用主机本地磁盘。DS218j 可以提供已挂载的 SMB 曲库存储。跨主机优先用反向代理提供受信 HTTPS，使用基础路径时须将前缀剥离后再转发至播放服务。容器部署尚未实测。细节见 roost/DEPLOY.md。
