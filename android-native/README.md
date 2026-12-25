# 古四音乐（原生 Android APP，v1.0.6）

与仓库里既有的 `android/`（依赖 NAS 的 WebView 壳）完全独立的**原生安卓应用**，包名 `com.gusi.music.local`，可与 `com.gusi.music` / `com.gusi.music.debug` 共存。

主界面 100% 原生 View / Fragment / RecyclerView / Material 3；顶部系统状态栏隐藏、edge-to-edge 全屏渲染，底部手势区与刘海按 WindowInsets 让开。隐藏 WebView **仅作为第三方 JS 音源沙箱**（洛雪 userApi 协议），不加载任何网页界面。

兼容手机、7"/10" 平板、折叠屏、分屏/自由窗口与横屏刘海/挖孔屏：按窗口宽度居中约束内容上限、横屏播放页自动双栏、平板列表自动 2~3 列、配置变更时重建以刷新限定符资源。

---

## 1. 实现范围（对照网页端消费者功能）

| 功能 | 原生实现 | 数据来源 |
|---|---|---|
| 全屏沉浸 | `ui/Fullscreen.kt`：隐藏 statusBars + 透明系统栏 + `setDecorFitsSystemWindows(false)` + 安全区 padding；底部手势区交由底栏承载、背景连续到屏幕底边；顶部下滑可唤回系统栏 | 系统 WindowInsets |
| **多尺寸 / 异形屏适配（v1.0.4）** | 5 套尺寸限定符（`values` / `sw600dp` / `sw720dp` / `land` / `sw600dp-land`）+ `values-v27` `shortEdges`；宽屏内容居中限宽、横屏播放页左右双栏、FM/首页/歌单/在线列表 1~3 列自适应；移除 `configChanges` 并在 `MainActivity` 恢复当前 tab，折叠/旋转/分屏自动重排 | 原生资源限定符 + WindowInsets |
| **重建与主题稳定性修复（v1.0.5）** | 主题抽 `Theme.GusiMusicLocal.Base` 供 v27 继承，避免 API 27+ 整表覆盖丢失应用背景/透明状态栏；`Fullscreen.apply` 幂等标记 + 防重入 + padding 去重；`MainActivity` 重建时 FM 自动续播不重复 add 同 tag、不使用旧 Fragment 引用，导入/扫描/状态回调加销毁态保护 | 主题继承 + WindowInsets + Fragment 生命周期 |
| **JS 沙箱并发与崩溃证据（v1.0.6）** | `JsSourceRuntime` 跨线程容器改 `ConcurrentHashMap` + `generation` 代际校验，防止销毁后残留回调；`CrashRecorder` 记录未捕获异常完整堆栈到 `files/crash_last.log`，下次启动在首页弹出可复制的堆栈报告 | JavaBridge + OkHttp + 主线程 |
| 六项底部导航 | `activity_main.xml` + `MainActivity.selectNav()`：原生等宽 6 项导航（首页/曲库/歌单/在线/FM/设置），规避 Material `BottomNavigationView` 最多 5 项限制 | 原生 View |
| 首页 / 歌曲 / 专辑 / 歌手 / 文件夹 / 搜索 / 歌单 / 我喜欢 / 回收站 | `HomeFragment`、`SongsFragment`、`PlaylistsFragment`、`DetailActivity`、`SearchActivity` | 本地 SQLite |
| 导入指定文件夹 | `OpenDocumentTree` 系统文件夹选择器 → `Importer.importFolder()` 仅递归扫描所选目录音频与同名 `.lrc`，不做全机扫描 | SAF 持久授权 |
| **在线音乐** | `OnlineFragment`：源切换、四类搜索（单曲/专辑/歌单/歌手）、榜单、歌单广场、专辑/歌单详情、分享链接导入、LRC+翻译歌词、在线播放与加入队列；汽水搜索 sug 兜底已移植 | 手机端内置 5 源 + 第三方 JS 音源 |
| **在线解析防卡顿（v1.0.3）** | `PlayUrlCache` 180s 直链缓存 + 内置/第三方并发竞速 + 10s 总预算/2s 单次探活 + `EndpointHealth` 坏脚本/坏 Host 熔断；`pending://` 惰性解析与起播后预热下一首 2 首；播放失败清缓存并直接跳歌 | 原生线程 + OkHttp |
| **在线 FM** | `FmFragment`：45+ 场景频道（汽水目录 + 静态兜底，兜底态 10 分钟短 TTL）、汽水优先 + 酷我兜底（判活成功 30 分钟、失败 3 分钟 + 3 次重试，恢复即切回）、0.8x 速率频道、打开 APP 自动续播 | `FmEngine` + 在线曲池 |
| **第三方数据源 + 启动自动更新** | `App.onCreate()` 每次打开 APP 后台拉取 `pdone/lx-music-source` 清单与 `latest.js`，按 `@version` 升级本地脚本；`JsSourceRuntime` 隐藏 WebView 沙箱执行 JS 源，支持 URL 导入/启停/删除；失败保留现有源 | 公开源仓库 + 本地缓存 |
| **WebDAV** | `WebDavActivity` + `WebDavClient`：账号管理、PROPFIND 目录逐级浏览与递归刮削、SQLite 索引、同名 `.lrc` 关联、Basic 鉴权 + 流式远程播放 | 远程 WebDAV / AList / 网盘 |
| 播放 / 通知栏 / 锁屏 / 线控 / 续播 | `PlaybackService`：MediaPlayer + MediaSessionCompat + 音频焦点；HTTP/WebDAV 自定义请求头（Basic 鉴权/Referer）、0.8x 播放速率、在线歌词与封面、失败自动跳歌 | 原生媒体栈 |

主题沿用 Web 消费者端配色：背景 `#0a0c12`、卡片 `#141824`、主强调 `#4f8cff`、次强调 `#7c5cff`、金 `#d9b25f`。

---

## 2. 技术选型

- Kotlin 1.9.24 / AGP 8.7.2 / Gradle 8.11.1 / compileSdk 35 / minSdk 26 / targetSdk 35
- 原生 View + Material Components 3 + AndroidX Fragment / RecyclerView / MediaCompat / WebKit（仅 JS 沙箱）
- OkHttp 4.12.0（在线协议、第三方脚本出网、WebDAV PROPFIND/GET、音频探活）、org.json、javax.crypto（网易云 eapi/weapi、咪咕签名）
- SQLiteOpenHelper v2：曲目扩展 `pic/source_key/rate/lyric_text/headers`，新增 `online_sources`、`webdav_accounts`、`webdav_index`

---

## 3. 本地构建与安装

```bash
export JAVA_HOME=<JDK17>
export ANDROID_HOME=<Android SDK>
cd android-native
./gradlew testDebugUnitTest assembleDebug assembleRelease
adb install -r out/gusi-music-local-1.0.6-debug.apk
```
Windows 可直接运行 `tools\build-local.bat`。

| 文件 | 说明 |
|---|---|
| `out/gusi-music-local-1.0.6-debug.apk` | debug 签名，可直接覆盖安装 |
| `app/build/outputs/apk/release/app-release-unsigned.apk` | 未签名，需自签后安装 |

**联网说明**：在线音乐、在线 FM、第三方音源自动更新与 WebDAV 需要网络；本地曲库、文件夹导入、歌单、本地 FM 与歌词在飞行模式下完全可用。

---

## 4. 使用与验证

1. 启动后顶部状态栏隐藏、全屏渲染；手势返回/Home 正常，顶部下滑可临时唤出系统栏。手机满宽显示；平板内容居中限宽、列表双/三列；旋转、折叠展开、进出分屏自动重排并保留当前 tab；横屏播放页为封面 + 歌词控制双栏，刘海/挖孔与手势条不遮挡内容或按钮。
2. 「在线」页：点「全部/酷我/网易云/咪咕/酷狗/汽水」切源；搜索四类内容；点榜单/歌单广场/导入分享链接；点歌曲即入队并起播（惰性解析，起播后预热后续 2 首，切歌命中 180s 缓存），点右侧更多按钮「下一首播放」；个别曲目不可播时清缓存并自动跳下一首。
3. 「FM」页：点 45+ 在线场景频道即刻开台（不再串行预解析整队列），汽水优先、酷我兜底，汽水单次抖动只降级 3 分钟且自动重探切回；「沉浸0.8x」按 0.8 倍速播放，也可点本地离线频道；设置里可开「打开 APP 自动续播上次 FM 频道」。
4. 「设置 → 在线数据源」：查看每次启动自动更新的结果，手动「立即更新数据源」，按 URL 导入/启停/删除第三方 JS 音源。
5. 「设置 → WebDAV 远程文件夹」：添加账号（地址/用户名/密码）→ 打开 → 「选择远程文件夹」逐级浏览 → 「刮削并索引远程文件夹」→ 点曲目远程播放（含同名 `.lrc` 歌词）。
6. 飞行模式验证本地能力：导入指定文件夹 → 播放/歌词/歌单/本地 FM/通知栏控制全部正常。

---

## 5. 目录

```
android-native/
├── app/src/main/AndroidManifest.xml
├── app/src/main/java/com/gusi/music/local/
│   ├── App.kt                             # 全局 SQLite、播放绑定、启动自动更新数据源
│   ├── db/Database.kt                     # v2：曲目/歌单/收藏/回收站/在线源/WebDAV 账号与索引
│   ├── library/{Scanner,LyricParser,Importer}.kt
│   ├── online/{Http,Models,BuiltinSources,JsSourceRuntime,SourceUpdater,OnlineRepository,FmEngine,PlayUrlCache}.kt
│   ├── webdav/WebDavClient.kt
│   ├── playback/{PlaybackService,PlaybackManager,PlaybackQueue,PlaybackSnapshot}.kt
│   ├── ui/{MainActivity,HomeFragment,SongsFragment,PlaylistsFragment,OnlineFragment,FmFragment,
│   │       SettingsFragment,PlayerActivity,DetailActivity,SearchActivity,WebDavActivity,
│   │       Fullscreen,Responsive,TrackAdapter,Ui}.kt
│   └── util/CoverLoader.kt
├── app/src/test/java/com/gusi/music/local/
│   ├── LyricParserTest / PlaybackQueueTest / OfflineManifestTest（能力契约）
│   ├── FolderImportTest / CrashReproTest / CapabilityTest / ResolveHealthTest / ScreenAdaptationTest
└── tools/build-local.bat / build-local.sh
```
