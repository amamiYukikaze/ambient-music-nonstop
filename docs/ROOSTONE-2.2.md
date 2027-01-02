# 栖声 · Roostone 2.2.0 · Build 110

## 下载与升级

分翼版自建后端 **Wing Roost 2.2.0** 同步发行，协议 3 和运行代码保持不变。已部署 Roost 2.1.0 的用户无需升级后端，新装请使用 Roost 2.2.0。

- 独享版 [`Roostone-Solo-2.2.0-Build110-win32-x64.zip`](https://github.com/amamiYukikaze/ambient-music-nonstop/releases/download/v2.2.0/Roostone-Solo-2.2.0-Build110-win32-x64.zip) 在本机运行生成和播放。
- 分翼版窗景 [`Roostone-Wing-Window-2.2.0-Build110-win32-x64.zip`](https://github.com/amamiYukikaze/ambient-music-nonstop/releases/download/v2.2.0/Roostone-Wing-Window-2.2.0-Build110-win32-x64.zip) 连接自建栖所，无需在听众电脑上运行模型。
- 自建栖所 [`Roostone-Wing-Roost-2.2.0.zip`](https://github.com/amamiYukikaze/ambient-music-nonstop/releases/download/v2.2.0/Roostone-Wing-Roost-2.2.0.zip) 的部署步骤见包内的 `amn-server/DEPLOY.md`。

Solo 使用 [ACE Music](https://acemusic.ai) v1 Flash。下载或导入权重前，请在模型页阅读[社区许可与附录 A](https://huggingface.co/ACE-Music/ACE-Music-V1-Flash/blob/24af681c6be59f85cca8213a898de2e0b854ea04/LICENSE)，自行选择是否接受。未接受时暂停生成和补库，已有音乐可继续收听。权重不随应用分发。上游代码的 Apache-2.0 不适用于模型权重。[GGUF 转换方](https://huggingface.co/audio-cpp/ACE-Music-V1-Flash-GGUF/tree/992ec990d757354e82d0854ef2a00e7950a8c6c6) 的原始许可、修改声明及补充说明位于解压后的 Notices/ACE-Music。自备权重时请保留同一版本的 LICENSE、LICENSE-py3langid、README.md 和 NOTICE。

Solo 更新了「窗边咖啡」的默认配方。电钢琴主奏，保留轻鼓和柔和的底鼓。默认 180 秒的咖啡曲入库前，程序会对原始 48 kHz WAV 按 8 秒分段筛查持续密集的打击声。需要复核的曲目不会自动入库。短暂加花不会单独导致拒收。少于 21 个完整分段的短曲不适用这项筛查，其他质检仍保留。自动检测仍可能误判。升级只迁移未改动的旧默认配方，保留自定义配方、已有曲库和播放次数。

在新的可写文件夹完整解压，打开对应的 `Roostone-Solo.exe` 或 `Roostone-Wing-Window.exe`。Windows 程序未签名。核对来源与 SHA-256，遇系统拦截请停止，保留系统安全保护。升级前退出旧程序并备份数据目录。用户自己的曲库、模型与账号无需随安装包转移。

## 三种形态

贴片右上角的电源按钮可退出栖声，任务栏关闭窗口也会退出。想继续播放并返回完整窗口，可以双击贴片背景。

贴片最小尺寸为 360 × 280。展开环境声后，点击某一层可调节它的音量，也可以单独关闭该层。

完整播放器保留原有设置。悬浮播放器支持横向副屏和竖向小窗。完整窗和贴片交替显示，灵动岛可以和其中任一窗口并存，也可以单独使用。切换时共用同一播放会话。完整窗和贴片都可拖动曲风调整顺序，或使用 Alt 加方向键。

拖动头像可以沿任务栏横向定位灵动岛。右边缘固定，控件向左展开，收起时回到右侧。靠近屏幕左边缘时会为八个曲风按钮留出空间。点击头像展开或收起播放操作，悬停频谱可召回完整窗或贴片，再点当前形态可只留灵动岛。曲风按钮展开八种简写，选择当前曲风不打断播放。点击喇叭调节音乐音量，点击右侧头像返回。环境声在完整播放器或悬浮窗中调整。

媒体封面跟随当前曲风的角色头像。Windows 媒体会话支持播放、暂停和下一首。多个媒体应用同时运行时，系统决定将媒体键发给哪个会话。

双击贴片背景可返回完整窗，灵动岛保持开启。贴片和灵动岛的频谱沿底边向上生长。贴片宽度变化时调整柱子数量。

## 喜欢一首曲子

三个窗口共用红心状态。点击红心后，喜欢的曲目可播放次数上限变为基础值的两倍。取消喜欢恢复基础上限，已播放的次数照常保留，已经退场的曲目不会重新出现。Solo 保存在本机。Window 的收藏只保存在本机。已收藏曲目再次获准播放且命中本地缓存时，优先消耗本机加赠次数，最多加赠原额度一次。普通播放和离线授权仍按原规则上报。已下架、主动弃听或已退役的曲目不能借收藏恢复。

## 窗外的列车

八种列车窗景均使用远景轨道。放学、木色、庭院、咖啡、城市与冬湖更新了晨、昼、暮、夜背景，沿用原有角色、窗框和桌面。列车侧面取自原有画面，新增远景背景使用图像生成工具制作。

启用列车环境声后，每趟约 18 秒，发车间隔随机 3 至 5 分钟。列车经过时左右声像与距离随轨迹变化，间歇仅有轻风循环。录音许可和处理细节见 [环境声署名](https://github.com/amamiYukikaze/ambient-music-nonstop/blob/v2.2.0/AMBIENCE_ATTRIBUTION.md)。

[三份安装包的 SHA-256 校验表](https://github.com/amamiYukikaze/ambient-music-nonstop/releases/download/v2.2.0/SHA256SUMS-2.2.0.txt)

## 构建记录

| 版本 | 构建号 | Windows x64 组件 |
| --- | --- | --- |
| 2.2.0 | 101 | Solo、Wing Window（初次编入构建号） |
| 2.2.0 | 102 | Solo、Wing Window（贴片布局、灵动岛、红心和列车） |
| 2.2.0 | 103 | Solo、Wing Window（三窗收藏、贴片排序与宽频谱柱、浮层闲置 30 秒收起、同屏全屏时隐藏灵动岛） |
| 2.2.0 | 104 | Solo、Wing Window（贴片退出按钮及任务栏关闭修复） |
| 2.2.0 | 105 | Solo、Wing Window（贴片频谱留白与最小尺寸、逐层环境声音量、灵动岛频谱缩小退场） |
| 2.2.0 | 106 | Solo、Wing Window（鹤标、启动字标、列车双向通行与昼夜发车间隔） |
| 2.2.0 | 107 | Solo、Wing Window（贴片只绘制可见区域，合并雨滴绘制，隐藏窗释放动态背景，遮挡后暂停画面传输） |
| 2.2.0 | 108 | Solo（调整窗边咖啡配方与打击乐筛查） |
| 2.2.0 | 109 | Solo（在原始 WAV 上使用校准后的打击乐检测） |
| 2.2.0 | 110 | Solo、Wing Window（播放器显示 ACE Music 署名，Solo 增加模型许可与使用政策确认） |

窗口标题显示版本和构建号，Windows 的文件版本为 2.2.0.110。构建号独立递增，升级比较仍使用正式版本。制作下一组新成品前先将根目录 `BUILD` 加一，两端共用同一编号。用 `node scripts/audit-windows.cjs <目录>` 核对两端内容和编号后，再用 `python scripts/archive-windows.py <目录>` 归档并逐文件回读核对。已审核包沿用原字节及编号。
