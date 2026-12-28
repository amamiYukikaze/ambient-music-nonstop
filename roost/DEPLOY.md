# 栖声 / Roostone · 分翼版 / Roostone Wing · 栖所 / Roost

无尽生长的背景音乐，Ambient Music Nonstop

## 新装

在本机专用账户下解压，使用 Node 18 以上和 Python 3.12（带 venv、pip、OpenSSL scrypt）。建议 Node 22。首次安装需从 Python 软件源获取固定版本依赖。程序不含音乐、模型、默认密码或公网配置。不要在下载目录或程序目录内存放状态或曲库。

```sh
npm ci --offline --ignore-scripts
npm run setup
npm test
npm start
```

默认在 macOS、Linux 调用 python3，在 Windows 调用 py -3.12。选择其他解释器时，先把环境变量 ROOST_PYTHON 设为其完整路径。无需 Node 时可直接执行下列命令，后文的 npm run roost -- 可替换为虚拟环境内的 python -m amn_server。

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install --only-binary=:all: -r requirements.txt
.venv/bin/python -m amn_server serve
```

1. 在服务器本机打开 http://127.0.0.1:17866/ 。从本机启动终端复制一次性设置密钥，设置唯一管理员和 12 至 128 字符的独立密码。未完成时重启会更换密钥。保护启动日志。远程管理可通过已授权 SSH 本地转发同端口，仅在本地浏览器访问。严禁代理设置端口。
2. 默认状态在用户主目录 .amn-server/state，媒体在 .amn-server/media。状态含 SQLite、所有者标记、roost.json，须留在本地可写持久盘。可在启动前指定 AMN_DATA 和 AMN_MEDIA，显式路径和端口优先于文件。新装仅选空目录。NAS 先挂载，再选挂载内的独立绝对目录，点击检测目录检查读写和空间。不要用链接、嵌套目录或现有音乐文件夹。网络盘需支持同目录原子改名和普通单链接文件。检测不验证断电一致性。
3. 保存后重新登录。听众通过管理员私发的一次性码在窗景注册，或由管理员手动创建。最多四名活跃听众，未用有效码占名额。仅私交 16 位代码和地址，勿分享管理员登录。邀请码有效期 1–30 天，可提前撤销。管理会话保存在页面内存中，15 分钟到期。无自动发码、公开申请或匿名收听。

## 监听和代理

设置页保存 HTTPS 根地址作为记录，端口变更在重启后生效。AMN_PORT 和 AMN_ADMIN_PORT 可覆盖端口。两个端口须不同。只向窗景提供播放地址。本机测试可用 http://127.0.0.1:17864 。异机建议使用专用域名和可信 HTTPS。填地址不会设置 DNS、证书、防火墙或更改回环监听。

同主机 Caddy 参考 Caddyfile.example。Nginx Proxy Manager 新建 Proxy Host，使用专用域名、http、127.0.0.1、17864，配置证书和 Force SSL，禁用缓存，保留 Authorization、Range、If-Range、X-AMN-Client-Protocol、X-AMN-Offline、ETag、Content-Range 与 206。代理必须能访问宿主机回环，例如直接部署于同机网络命名空间。独立桥接容器内 127.0.0.1 指向其自身，请改用宿主机代理。不要放开局域网或代理 17866。保留 /source.zip 供远程用户获取对应 AGPL 源码。

- GET /live 返回 200 表示进程在线。GET /health 是原 Service 存储检查。GET /ready 在有可读的当前曲目时返回 200，未配置、空库或故障时返回 503。状态按约 15 秒刷新，首次校验或慢盘扫描可更久。就绪不保证每个听众都有剩余额度。
- API 使用 /v2，窗景按协议 3 请求整批清单和下载。播放计数需有效播放回报。旧版账号密码与播放策略继续有效。

## 入库和审核

只使用已获授权且经质量检查的文件。导入会在媒体目录创建受管副本，按内容去重。支持 WAV、FLAC、Ogg Opus。管理者负责核实完整解码、版权、署名、质量和分发范围。若使用 ACE Music，请遵守所用模型条款和署名要求，见 https://acemusic.ai 。

```sh
npm run roost -- import "/absolute/path/example.flac" --style winterlake
npm run roost -- seal --style winterlake --pool main
npm run roost -- seal --style winterlake --pool main --approve REVIEWED_DIGEST
npm run roost -- doctor
```

导入输出对象 ID。先用不带 --approve 的命令核对 FIFO 清单中每个 ID 和 SHA-256，核准后将 REVIEWED_DIGEST 替换为首行最后的摘要。计划变化会拒绝提交。逐批操作，主池 main 每批 40 首，应急池 emergency 每批 8 首。每风格两池各三批后自动激活，合计需 144 个独立文件。封批本身是授权操作，未核准请勿提交。当前批共享同一份音频与编号，每个账号每首 5 次，独立退役。按需继续导入并封后续批次，曲库不会自动生成音乐。doctor 显示 staged、当前可播数量和已激活风格的批头及累计批数。

## Compose

使用近期 Linux Docker Engine 28+ 和 Compose v2。在解压目录先创建空 inbox，或用 AMN_INBOX 指向导入源目录。以专用项目名运行 docker compose up -d --build 和 docker compose logs amn，在宿主机回环打开设置。默认命名卷 library 持久化 /store，容器用户 10001。示例命令为 docker compose exec amn python -m amn_server doctor。导入源路径使用 /inbox 下的文件。需要挂载 NAS 时，先离线挂载，再用 Compose bind 将专属目录单独映射到 /store/media，设置 create_host_path 为 false，确保 10001 有读写权限，保留 /store/state 在本机卷。只在专用网络使用，端口通过 Compose 环境变量更改并重建，勿启用 host 网络模式运行 Roost。

## 恢复和升级

先停本实例，完整备份状态、媒体（含 .amn-owner）、环境变量、启动参数、Compose 项目名和卷。不要复制正在写入的 SQLite。新目录解压、安装依赖、保留相同账户和目录启动。原 Service 02 使用同名包 amn_server 和原路径及端口，保留原配额、历史及直接导入行为，旧 CLI init 仍创建兼容库。新装整批模式使用设置网页或 init --batch。不要对已有库重新 init。Compose 升级沿用原项目名和卷，切勿 down -v。先在隔离副本验证，禁止新旧进程共写。回退时停新实例，恢复整套备份并启动旧版本。

存储不可用先核对挂载与所有者标记，不要补造标记或清空目录。恢复同一路径后等待自动复检，运行 doctor。搬迁媒体须停机完整迁移并用 AMN_MEDIA 指向正确目录。遗忘管理员密码时，停本实例，在持有状态目录权限的交互终端运行 npm run roost -- recover-admin，按提示重设并启动。Compose 停机后可用 docker compose run --rm amn recover-admin。若怀疑泄露，请复查听众和未使用邀请。
