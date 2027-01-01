# 古四音乐（原生 Android APP，v1.0.50）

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
| 三项底部导航（v1.0.13） | `activity_main.xml` + `MainActivity.selectNav()`：原生等宽 3 项导航（首页/歌单/在线FM）；「全部歌曲 / 在线音乐 / 设置」迁入首页快捷入口与设置页，不作为底栏按钮 | 原生 View |
| 首页 / 歌曲 / 专辑 / 歌手 / 文件夹 / 搜索 / 歌单 / 我喜欢 / 回收站 | `HomeFragment`、`SongsFragment`、`PlaylistsFragment`、`DetailActivity`、`SearchActivity` | 本地 SQLite |
| 导入指定文件夹 | `OpenDocumentTree` 系统文件夹选择器 → `Importer.importFolder()` 仅递归扫描所选目录音频与同名 `.lrc`，不做全机扫描 | SAF 持久授权 |
| **在线音乐（v1.0.13 五平台协议对齐）** | `OnlineFragment`：平台标签、四类搜索（单曲/专辑/歌单/歌手）、榜单、按平台纵向堆叠的封面歌单广场（多标签交错、各平台真实歌单，不跨源伪造）、歌单/专辑详情展开与真实错误提示、分享链接导入、LRC+翻译歌词、在线播放与加入队列；酷我/咪咕/汽水广场多标签交错与 `_500`/最大图封面，咪咕歌单 50 条页长翻页与专辑详情，酷狗 KG-RC 歌词与同曲跨源播放，汽水 LRC 转换、discover/mix 广场与 sug 多通道免费整曲补全（track→专辑分享页→歌手联想→歌单多页，仅免费整曲），网易云加密通道 | 手机端内置 5 源 + 第三方 JS 音源 |
| **在线解析防卡顿（v1.0.3）** | `PlayUrlCache` 180s 直链缓存 + 内置/第三方并发竞速 + 10s 总预算/2s 单次探活 + `EndpointHealth` 坏脚本/坏 Host 熔断；`pending://` 惰性解析与起播后预热下一首 2 首；播放失败清缓存并直接跳歌 | 原生线程 + OkHttp |
| **FM 与离线电台（v1.0.13 汽水可用/可选音源）** | `FmFragment`：熟悉模式/新鲜模式/推荐频道固定置顶 + 45+ 在线场景频道（汽水目录 + 静态兜底）；FM 音源可选「自动（汽水优先）/ 汽水音乐 / 酷我音乐」并显示当前曲池源；本地离线电台显示曲目数，歌手/专辑列出真实分组供点选开台，0.8x 速率频道、打开 APP 自动续播 | `FmEngine` + 在线曲池 + 本地 SQLite |
| **第三方数据源 + 启动自动更新（v1.0.13 全量对齐网页端）** | `App.onCreate()` 后台优先拉取 GitHub 权威 tree（jsDelivr 兜底），按目录择最新版本脚本导入全部当前可用源（与网页端 `source-registry.ts` 对齐）；`SourceManagerActivity` 展示远端可用清单与已装源，支持一键导入全部 / 单个导入 / 更新 / 启停 / 删除；`JsSourceRuntime` 隐藏 WebView 沙箱执行 JS 源，失败保留现有源 | 公开源仓库 + 本地缓存 |
| **WebDAV** | `WebDavActivity` + `WebDavClient`：账号管理、PROPFIND 目录逐级浏览与递归刮削、SQLite 索引、同名 `.lrc` 关联、Basic 鉴权 + 流式远程播放 | 远程 WebDAV / AList / 网盘 |
| 播放 / 通知栏 / 锁屏 / 线控 / 续播 | `PlaybackService`：MediaPlayer + MediaSessionCompat + 音频焦点；HTTP/WebDAV 自定义请求头（Basic 鉴权/Referer）、0.8x 播放速率、在线歌词与封面、失败自动跳歌 | 原生媒体栈 |

| **在线直链与身份分离（v1.0.8 崩溃根因修复）** | `tracks.uri` 保持稳定唯一身份（`pending://source:id`），新增 `play_url` 列承载易变 CDN 直链；`updateOnlinePlayUrl` 不再覆写 `uri`，消除 `UNIQUE constraint failed: tracks.uri` 崩溃；DB v2→v3 自动迁移旧直链并保留播放历史 | SQLite v3 + `Track.effectiveUri` |
| **界面成熟化（v1.0.13）** | 首页按成熟音乐 App 信息层级重构（品牌栏/搜索/设置、渐变精选 Hero + 一键随机播放、圆形封面快捷入口、最近播放 / 为你推荐 / 在线精选歌单分区）；全站封面统一圆形裁剪，`CoverLoader.bind` 后台短超时异步拉取并为每个歌曲条目显示封面；按钮卡片化/箭头/按压态的归纳设置页与独立「在线数据源管理」界面 | 原生 View / Drawable / Material 3 |
| **在线歌单播放修复（v1.0.13）** | `PlaybackService.shouldResolvePending` 要求 `pending://` 且 `playUrl` 为空才惰性解析，消除 DB v3 回填后 `playById` 反复重入 `resolvePending` 导致点击播放无反应的死循环；`playerReady` 仅在 `onPrepared` 置位，`snapshot()/pause()/seekTo()/resume()` 在 PREPARING/IDLE 状态不读取 `duration/currentPosition`，消除自触发 `error(-38,0)` 导致刚起播即切歌；播放失败清坏直链以便重播重新解析 | SQLite v3 + MediaPlayer |

| **顶部信息折叠与排版统一（v1.0.13）** | `ui/Collapsible.kt` 统一折叠面板交互；首页「曲库概览」统计、FM 页「音源设置」（说明/当前曲池/音源切换）默认折叠，保留核心信息与常用操作一行直达，折叠态显示生效徽标；5 套尺寸限定符共享 `page_title_size/section_title_size/section_gap/card_gap/sub_text_size` 排版令牌 | 原生 View + 尺寸限定符 |
| **在线音乐页面归类重排（v1.0.13）** | 常驻仅「标题 + 数据源管理入口 / 唯一搜索栏 / 歌单广场·排行榜·更多 三段分类」，同一时刻只呈现一类内容；歌单广场默认网易云音乐，平台芯片仅列可用单平台供直接切换（无「全部平台」聚合视图），`OnlineRepository.recPlaylists` 只请求所选平台；榜单为独立行卡片，导入分享链接/数据源状态/管理入口归入「更多」；搜索（全平台）、榜单曲目、歌单详情、导入结果进入独立结果态，类型筛选仅在搜索结果出现 | 原生 View + 视图状态机 |
| **黑胶旋转闪烁修复（v1.0.13）** | `CoverLoader.bind/bindUrl` 按封面身份键去重且命中缓存直接显示，消除 500ms 播放快照反复重置占位图造成的闪烁；播放页沿用 XML `bg_cover_circle` + `outlineProvider="background"` 并启用硬件图层，避免缩放/旋转时自定义 outline 逐帧重算 | `CoverLoader` + `PlayerActivity` |
| **设置页与数据源管理重构（v1.0.13）** | 设置页重排为「快捷入口三格卡 + 在线数据源状态卡 + 分组卡片」，每项配独立图标徽标、圆形箭头/着色开关/无箭头信息块三类明确样式；数据源管理新增搜索过滤、批量启停、内置平台单源可用性检测、远端版本差异、已装 JS 单源更新、配置 JSON 导出、熔断与缓存重置、恢复默认内置源 | 原生 View + `SourceUpdater` |
| **切歌与在线歌单体验修复（v1.0.13）** | `PlaybackService` 用 `requestSeq` 请求序号与 `activePlayerTrackId` 隔离切歌：惰性解析前立即停掉旧播放器、过期解析结果丢弃、解析失败只提示不沿旧歌单继续；在线曲目与 FM 入库改为按 `uri` 幂等 `upsertTracks`，不再删除稳定曲目 id，队列与收藏关联保持有效；在线歌单详情新增「一键播放全部」「收藏歌单」与「我的歌单收藏」（DB v4 `online_collection_favorites`），进入结果态后隐藏搜索栏与数据源管理入口，单曲菜单「立即播放」保留当前列表上下文 | SQLite v4 + MediaPlayer + 原生 View |
| **收藏映射、极简首页与广场全量分页（v1.0.13）** | 底栏「歌单」页新增「在线收藏歌单」分区，按 `favoriteKey` 单一事实源映射 `online_collection_favorites`，点击直达在线歌单真实详情、长按可取消收藏，与在线页收藏状态双向同步；首页删除 Hero 文案与随机播放全部、快捷入口标题及全部文字，顶部品牌栏下直接一行 4 个圆形图标入口；广场改为两列分页网格（首批 24 个），`BuiltinSources.recPlaylists` 按 `batch` 递增页码/轮换关键词，`OnlineRepository.recPlaylistsBatch` 按批次缓存，支持「加载更多」持续拉取、滚动到底自动追加与「刷新」清缓存重拉；`MainActivity` 注册 `OnBackPressedCallback`，在线结果态系统返回手势退回原分类而不是退出应用 | SQLite v4 + `OnBackPressedDispatcher` + 原生 View |
| **音源去重、在线页减重与 UI 简化（v1.0.15）** | `SourceManagerActivity` 将远端清单与已装 JS 音源按目录取并集，第三方音源只呈现一次，顶部并列「一键更新」「一键导入」并支持单源导入/更新/启停/删除与手动添加 URL；在线音乐常驻仅搜索框 + 歌单广场/排行榜，移除「更多」重复入口与数据源管理图标，搜索框粘贴分享链接即直接导入详情；「退出前需连续两次返回」开关（默认开）要求一级页 2 秒内二次返回才退出并提示；首页去品牌文字、右上精简圆形图标按钮、4 个无外框 48dp 圆形入口；歌单页圆形容器改 `wrap_content` 完整显示，回收站收为右上角小按钮，新建仅保留加号并收紧间距 | 原生 View + `OnBackPressedDispatcher` + SQLite 设置 |

| **视觉层级统一与本地音乐入口收敛（v1.0.17）** | 配色改为中性炭灰层级（背景 `#101214`、卡片 `#1c1f24`、表面 `#23272d`）+ 单一低饱和青绿强调 `#6dc5b0`，移除蓝紫对冲与逐控件描边；`CoverLoader` 占位封面改中性石板渐变；搜索/设置/添加/返回按钮统一 36–44dp 触控尺寸并把图标缩至 12–20dp；设置页删除重复的三格快捷卡与「功能入口」，「本地曲库」重命名为「本地音乐管理」并置于「在线数据源」之后，仅承载浏览/导入/扫描/统计四项，删除低价值占位行；「在线数据源」模块保持原有体验 | 原生 View + 共享配色/形状令牌 |

| **首页顶栏图标与设置页排版收敛（v1.0.17）** | 首页搜索图标缩至 14dp（40dp 圆形按钮 13dp padding），设置图标改标准齿轮；设置页所有图标改由独立 `ImageView` + `fitCenter` 渲染（32dp 徽标 / 18dp 图案），消除复合 drawable 裁切；字号统一为 20/15/14/12 四级，行间距仅存在于相邻行之间；「备份与关于」收敛为单个「关于」入口，点击仅显示当前版本号 | 原生 View + `ImageView` 图标渲染 |

| **导航重排、控件微调与迷你进度条交互（v1.0.18）** | 底栏改为「首页 / 在线音乐 / 在线FM」，歌单移入首页快捷入口并按「我喜欢的音乐 / 我的歌单 / 历史播放 / 全部歌曲」排列；设置页图标徽标 34dp / 图案 22dp，歌单页新建加号缩至 32dp / 12dp 图案、区块间距收紧至 4–6dp；迷你播放器进度条由不可交互的 2dp `ProgressBar` 改为带滑块的 `SeekBar`，与放大版共用同一进度源并支持拖动跳转，保留收藏/播放/下一首按钮 | 原生 View + `SeekBar.OnSeekBarChangeListener` |

| **底栏文案收敛（v1.0.19）** | 底栏第三项文字由「在线FM」改为「FM」，底部三项为「首页 / 在线音乐 / FM」；仅改 `tab_fm` 文案，导航结构、图标与 FM 功能不变 | 字符串资源 |

| **设置图标放大、统计口径修正、迷你条间距与音效功能（v1.0.20）** | 设置页图标徽标 48dp / 图案 30dp；「曲库统计」改为仅计 `mediastore`/`imported` 且未删除的本地音频，排除在线 `pending://` 缓存、WebDAV 与回收站；迷你条改纵向布局，加宽进度条触控区（16dp/12dp 滑块）并增加与底栏的安全间距，同时收窄底栏；放大播放页左上角新增音效入口，提供 14 种常见预设 + 手动 5 段 EQ、低音增强、混响场景、环绕强度，绑定 `MediaPlayer.audioSessionId` 并持久化 | `android.media.audiofx` + 原生 View |

| **设置页图标 dp/px 换算修复（v1.0.21）** | 修复 `SettingsFragment` 将 dp 数值直接传给 `LinearLayout.LayoutParams`（单位 px）导致图标在高密度屏偏小的问题：统一经 `displayMetrics.density` 换算；左侧徽标 24dp、图案 14dp（与 14sp 行标题字号等大），箭头徽标 20dp / 图案 12dp，操作按钮图标 14dp | 原生 View + `displayMetrics.density` |

| **多屏幕形态全面适配（v1.0.22）** | 补齐 `w600dp` / `w600dp-land` / `w600dp-h480dp-land` / `h480dp-land` / `sw600dp-h480dp-land` / `sw720dp-land` 六套尺寸资源，限宽、触控、字号与封面按可用宽高分级；`Fullscreen` 水平安全区并入 `systemBars().left/right` 以避让横屏三键导航与车机侧边栏；横屏播放器加 `NestedScrollView` 滚动兜底，列表行改 `minHeight` 吸收系统大字缩放，首页入口、迷你条与底栏触控统一走尺寸资源 | 资源限定符 + `WindowInsets` + 弹性布局 |

| **返回栈层级修正、酷狗平台恢复与曲库隔离（v1.0.23）** | `MainActivity` 维护二级页返回栈，首页进入歌单 / 全部歌曲 / 设置后逐级返回首页，仅在一级页触发双击退出；在线音乐恢复 5 个内置平台，酷狗以真实公开热歌搜索结果呈现（不伪造歌单广场）；`Database.allTracks()` 排除在线 `pending://` 缓存，使在线歌单曲目不再混入「全部歌曲 / 文件夹 / 为你推荐 / 全库漫游」，播放与稳定身份缓存机制不变 | `OnBackPressedCallback` + SQL 来源过滤 + 酷狗公开搜索 |

| **播放页顶栏收敛、队列关闭触控修复、科技感音效与在线下载（v1.0.24）** | 删除播放页左上角冗余返回按钮，仅保留音效入口；播放队列改为固定高度窗口 + `weight=1` 列表 + 独立 48dp「关闭」按钮，消除 `AlertDialog.setItems()` 末项越界抢占点击的问题；音效设置升级为专属 `AudioFxActivity`（频谱/曲线可视化、DSP 状态徽标、预设矩阵、刻度化 EQ 与空间声场）；新增在线音乐下载，复用直链解析带请求头落盘至 `Music/古四音乐下载/`，写 `.lrc` 旁挂歌词并登记为本地曲目，离线可播 | 自定义 Dialog + Canvas 可视化 + OkHttp 流式下载 + SQLite |

| **在线歌单正方形封面、圆形专辑封面、在线批量操作与细三点图标（v1.0.26）** | 在线歌单广场封面改由 `SquareImageView` 保证 1:1 正方形并移除 150dp 硬编码高度；封面形状在 `CoverLoader` 中以抗锯齿 `drawCircle` + `SRC_IN` 预掩膜（圆）/圆角矩形（方形歌单），消除 `clipToOutline` 椭圆轮廓产生的八角形；在线歌单结果态补齐多选、全选/取消全选、一键下载全部、批量下载/喜欢/加入歌单/加入队列/更多管理与进度重试；所有歌曲列表长按歌曲栏、封面或歌名弹出单曲菜单（含「多选」入口）；行尾系统粗图标替换为自绘细小三点矢量 | `SquareImageView` + Bitmap 抗锯齿掩膜 + `SelectionManager`/`BatchOps` + 矢量图标 |
| **歌单/歌曲列表排版重构与批量操作（v1.0.25）** | 歌曲行收敛字号（13sp/11sp）并按尺寸档位分级，固定封面/复选框槽位、时长与更多列宽、文本列 `minWidth=0dp` + 单行省略；歌单详情与「全部歌曲」新增长按/按钮多选、全选/取消全选、批量下载已选、歌单内一键全部下载，扩展批量喜欢、加入歌单、加入播放队列、回收站/恢复/彻底删除；批量下载提供进度条、逐项状态、失败原因与「重试失败项」，并修复详情页副标题重复追加数量 | `SelectionManager` + `TrackAdapter.SelectionHost` + `BatchOps`/`BatchDownloader` + 自定义动作面板 |

主题采用中性炭灰层级（背景 `#101214`、卡片 `#1c1f24`、表面 `#23272d`）+ 6 款可换皮肤强调色系，以明度差异建立层级，仅选中态保留强调色描边。

| **全页面美化与 6 款新皮肤（v1.0.45）** | 皮肤替换为黑胶暖金（默认）/克莱因蓝/勃艮第/薄荷苏打/落日珊瑚/极光紫绿，OKLCh 派生浅/深双套色阶且 WCAG 对比度全部 ≥4.5（`tools/palette_gen.py` 可复现校验），旧皮肤自动迁移到最接近新款；设置页三色渐变色卡；统一设计令牌（8dp 间距、圆角/字号阶梯、描边）覆盖全部页面与 drawable；动效规范（Emil ease-out 与 <300ms 分档、Motion 弹簧参数原生插值、GSAP stagger 编排）落 `ui/Motion.kt`，省电模式动效照常、系统关闭动画时静止。详见 `DESIGN.md` | 原生 View + OKLCh + 主题属性 |

---

## 2. 技术选型

- Kotlin 1.9.24 / AGP 8.7.2 / Gradle 8.11.1 / compileSdk 35 / minSdk 26 / targetSdk 35
- 原生 View + Material Components 3 + AndroidX Fragment / RecyclerView / MediaCompat / WebKit（仅 JS 沙箱）
- OkHttp 4.12.0（在线协议、第三方脚本出网、WebDAV PROPFIND/GET、音频探活）、org.json、javax.crypto（网易云 eapi/weapi、咪咕签名）
- SQLiteOpenHelper v3：曲目扩展 `pic/source_key/rate/lyric_text/headers/play_url`（`uri` 稳定身份与直链分离），新增 `online_sources`、`webdav_accounts`、`webdav_index`

---

## 3. 本地构建与安装

```bash
export JAVA_HOME=<JDK17>
export ANDROID_HOME=<Android SDK>
cd android-native
./gradlew testDebugUnitTest assembleDebug assembleRelease
adb install -r app/build/outputs/apk/debug/app-debug.apk
```
Windows 可直接运行 `tools\build-local.bat`（debug 包）。

**发布签名包（v1.0.53）**：Windows 运行 `tools\build-release-signed.bat`，自动执行单测、release 构建、`zipalign`、apksigner v1/v2/v3 签名与 `apksigner verify` 校验，产出 `out/gusi-music-local-1.0.53-release.apk`。签名凭据位于 `keystore/gusi-release.jks` 与 `keystore/signing.properties`（已被 `.gitignore` 排除，需本地妥善保管；后续升级必须沿用同一 keystore，否则无法覆盖安装）。该包与旧版 debug 签名不同，真机首次升级需先卸载旧版。

手工校验命令：

```bash
"$ANDROID_HOME/build-tools/35.0.0/apksigner.bat" verify --verbose --print-certs out/gusi-music-local-1.0.53-release.apk
```

| 文件 | 说明 |
|---|---|
| `out/gusi-music-local-1.0.53-release.apk` | 发布签名包（v1/v2/v3，推荐分发） |
| `app/build/outputs/apk/debug/app-debug.apk` | debug 签名，可直接覆盖旧 debug 版 |
| `app/build/outputs/apk/release/app-release-unsigned.apk` | 未签名，需自签后安装 |

**联网说明**：在线音乐、在线 FM、第三方音源自动更新与 WebDAV 需要网络；本地曲库、文件夹导入、歌单、本地 FM 与歌词在飞行模式下完全可用。

---

## 4. 使用与验证

1. 启动后顶部状态栏隐藏、全屏渲染；手势返回/Home 正常，顶部下滑可临时唤出系统栏。手机满宽显示；平板内容居中限宽、列表双/三列；旋转、折叠展开、进出分屏自动重排并保留当前 tab；横屏播放页为封面 + 歌词控制双栏，刘海/挖孔与手势条不遮挡内容或按钮。
2. 「在线」页：一级页默认展示网易云音乐歌单广场（可按平台芯片切换酷我/网易云/咪咕/汽水），两列网格首批加载 24 个歌单，可点「加载更多歌单」或滚动到底持续拉取，点「↻ 刷新」清缓存重新拉取；另有排行榜与「更多」（导入分享链接、我的歌单收藏、数据源状态与管理）。搜索栏仅在一级页显示，进入歌单详情/榜单/搜索结果后自动隐藏，系统返回手势（含右滑）退回原分类。歌单详情提供「▶ 一键播放全部」「☆ 收藏歌单」和单曲菜单（立即播放/加入我喜欢/加入歌单/加入播放队列）；收藏的歌单同步展示在底栏「歌单 → 在线收藏歌单」，点击可再次打开；点歌曲即入队并起播（惰性解析，起播后预热后续 2 首，切歌命中 180s 缓存）。
3. 「FM」页：顶端固定「熟悉模式 / 新鲜模式 / 推荐频道」，下方为 45+ 在线场景频道；本地离线电台显示曲目数，可按歌手/专辑点选连续收听，不再随机抽空；「沉浸0.8x」按 0.8 倍速播放，设置里可开「打开 APP 自动续播上次 FM 频道」。
4. 「设置 → 在线数据源」：进入「管理在线数据源」独立界面，逐源启停酷我/网易云/咪咕/酷狗/汽水内置平台，查看更新状态，按 URL 导入/启停/删除第三方 JS 音源，或「立即更新数据源」。
5. 「设置 → WebDAV 远程文件夹」：添加账号（地址/用户名/密码）→ 打开 → 「选择远程文件夹」逐级浏览 → 「刮削并索引远程文件夹」→ 点曲目远程播放（含同名 `.lrc` 歌词）。
6. 飞行模式验证本地能力：导入指定文件夹 → 播放/歌词/歌单/本地 FM/通知栏控制全部正常。

---

## 5. 目录

```
android-native/
├── app/src/main/AndroidManifest.xml
├── app/src/main/java/com/gusi/music/local/
│   ├── App.kt                             # 全局 SQLite、播放绑定、启动自动更新数据源
│   ├── db/Database.kt                     # v4：曲目（uri 稳定身份 + play_url 直链）/歌单/收藏/在线歌单收藏/回收站/在线源/WebDAV 账号与索引
│   ├── library/{Scanner,LyricParser,Importer}.kt
│   ├── online/{Http,Models,BuiltinSources,JsSourceRuntime,SourceUpdater,OnlineRepository,FmEngine,PlayUrlCache}.kt
│   ├── webdav/WebDavClient.kt
│   ├── playback/{PlaybackService,PlaybackManager,PlaybackQueue,PlaybackSnapshot}.kt
│   ├── ui/{MainActivity,HomeFragment,SongsFragment,PlaylistsFragment,OnlineFragment,FmFragment,
│   │       SettingsFragment,PlayerActivity,DetailActivity,SearchActivity,WebDavActivity,
│   │       Fullscreen,Responsive,TrackAdapter,CollectionCardAdapter,Ui}.kt
│   └── util/CoverLoader.kt
├── app/src/test/java/com/gusi/music/local/
│   ├── LyricParserTest / PlaybackQueueTest / OfflineManifestTest（能力契约）
│   ├── FolderImportTest / CrashReproTest / CapabilityTest / ResolveHealthTest / ScreenAdaptationTest
│   ├── OnlinePlayUrlTest（SQLite UNIQUE 崩溃复现与 v2→v3 迁移回归）/ FmOrderTest（核心模式置顶）
└── tools/build-local.bat / build-local.sh / build-release-signed.bat
```
