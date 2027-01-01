# 古四音乐 Android 设计规范（v1.0.45）

全页面美化与皮肤配色替换的单一事实源。色值由 `tools/palette_gen.py` 以 OKLCh 派生并校验，
改色先改脚本基色重跑，再同步 `res/values/colors.xml`（深色）与 `res/values-notnight/colors.xml`（浅色）。

## 1. 皮肤配色（6 款，替换旧 5 款）

| 皮肤 | 模式 | 基色 | accent | accent2 | soft | row | hero | on-accent | liquid a/b/c | accent/bg | on/accent | text/soft |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 黑胶暖金 `vinyl` | 浅 | #8A5A00 | #FF8A5A00 | #FF905427 | #FFFBEAD4 | #FFF8E4CA | #FFFCDEB8 | #FFFFFFFF | #FFE8A683 / #FFB99B51 / #FFE9CCA2 | 5.31 | 5.93 | 14.44 |
| 黑胶暖金 `vinyl` | 深 | #8A5A00 | #FFC08D46 | #FFC8875A | #FF372101 | #FF3D2603 | #FF2A1901 | #FF14100A | #FFE8A683 / #FFB99B51 / #FFE9CCA2 | 6.38 | 6.44 | 13.81 |
| 克莱因蓝 `klein` | 浅 | #002FA7 | #FF002FA7 | #FF064B53 | #FFE4EDFF | #FFDCE8FE | #FFD5E4FE | #FFFFFFFF | #FF1ED1CE / #FF9B8BFA / #FF9BDBFE | 9.58 | 10.69 | 14.47 |
| 克莱因蓝 `klein` | 深 | #002FA7 | #FF6294FB | #FF03ACBE | #FF08215A | #FF0A2562 | #FF001352 | #FF14100A | #FF1ED1CE / #FF9B8BFA / #FF9BDBFE | 6.39 | 6.45 | 13.86 |
| 勃艮第 `burgundy` | 浅 | #6E1423 | #FF6E1423 | #FF671A3A | #FFFFE6E6 | #FFFFDEDE | #FFFFD8D8 | #FFFFFFFF | #FFF09BB0 / #FFDA8568 / #FFF8C5A4 | 10.53 | 11.75 | 14.35 |
| 勃艮第 `burgundy` | 深 | #6E1423 | #FFD9777C | #FFD07996 | #FF41161A | #FF481A1E | #FF3D020D | #FF14100A | #FFF09BB0 / #FFDA8568 / #FFF8C5A4 | 6.15 | 6.21 | 14.07 |
| 薄荷苏打 `mint` | 浅 | #00A88F | #FF157665 | #FF147188 | #FFD3F6EC | #FFC8F2E7 | #FFB4F2E2 | #FFFFFFFF | #FF5DC9DF / #FF6DB175 / #FF99E1D9 | 4.94 | 5.51 | 14.72 |
| 薄荷苏打 `mint` | 深 | #00A88F | #FF1CB097 | #FF2EA8C7 | #FF012E26 | #FF03342B | #FF01231D | #FF14100A | #FF5DC9DF / #FF6DB175 / #FF99E1D9 | 6.89 | 6.95 | 13.42 |
| 落日珊瑚 `coral` | 浅 | #E4572E | #FFB63506 | #FFB13060 | #FFFFE7E0 | #FFFFDFD6 | #FFFFD9CE | #FFFFFFFF | #FFFD93A7 / #FFDB8918 / #FFFFBFB5 | 5.38 | 6.0 | 14.39 |
| 落日珊瑚 `coral` | 深 | #E4572E | #FFF3653D | #FFE9648F | #FF481001 | #FF501302 | #FF390A01 | #FF14100A | #FFFD93A7 / #FFDB8918 / #FFFFBFB5 | 6.02 | 6.08 | 14.12 |
| 极光紫绿 `aurora` | 浅 | #6C3CE9 | #FF6B3AE7 | #FF0F790F | #FFEBEAFF | #FFE5E4FF | #FFE1DFFF | #FFFFFFFF | #FF59D754 / #FF08AEE0 / #FF35EFD9 | 5.56 | 6.21 | 14.38 |
| 极光紫绿 `aurora` | 深 | #6C3CE9 | #FF9582FD | #FF1BB81B | #FF280F61 | #FF2D126B | #FF1F0353 | #FF14100A | #FF59D754 / #FF08AEE0 / #FF35EFD9 | 6.16 | 6.22 | 14.32 |

- **黑胶暖金 vinyl（默认，经典）**：黑胶唱片 + 暖金唱针，音乐 App 的本命气质；旧「琥珀」迁移至此。
- **克莱因蓝 klein（大胆）**：Yves Klein 国际克莱因蓝 `#002FA7` 本色作浅色 accent，副色转青；旧「谷歌蓝」迁移至此。
- **勃艮第 burgundy（经典）**：酒红丝绒、爵士酒吧；旧「玫瑰」迁移至此。
- **薄荷苏打 mint（新意）**：薄荷汽水清爽汽泡，副色天蓝；旧「青绿」迁移至此。
- **落日珊瑚 coral（大胆）**：熔岩落日橙红，副色玫红，全新款。
- **极光紫绿 aurora（新意）**：极光紫主色 + 极光绿副色双色相（色相差约 145°）；旧「靛紫」迁移至此。

派生方法（Chroma.js 同族）：基色转 OKLCh，accent/accent2 按模式调明度至对背景/卡片
WCAG 对比度 ≥4.8（正文级），soft/row/hero 取高/低明度同色相底，liquid 三色为色相偏移的
氛围色，on-accent 取白/深墨中对比度高者。脚本对每款每模式校验 9 组配对
（accent/bg、accent/card、accent2/bg、on-accent/accent、text/soft、text/row、
accent/soft、accent/row、text/hero），全部 ≥4.5 才通过；不达标自动步进明度并记录调整量。
旧皮肤 id 迁移映射在 `ui/Skin.kt` 的 `LEGACY`，已选旧皮肤不被重置。
设置页色卡为 liquid 三色渐变（`SkinOption.swatch/swatch2/swatch3`），3 列 × 2 行。

## 2. 设计令牌

- 间距：8dp 基线阶梯 `space_025…space_1000`（2/4/6/8/12/16/20/24/32/40/48/64/80）。
- 圆角：`radius_xs 8 / radius_s 10 / radius_m 14 / radius_l 18 / radius_xl 20 / radius_2xl 24`，
  drawable `bg_*` 统一引用令牌，不再散写 dp。
- 描边：`stroke_hairline 1dp / stroke_strong 1.5dp`；卡片以 separator_soft 细描边分层。
- 字号阶梯：`text_sub 11 / text_caption 12 / text_row 13 / text_body 14 / text_section 15 /
  text_title 17 / text_page 20 / text_headline 22 / text_display 24`（sp），
  样式 `TextAppearance.Gusi.Page/Section/Row/Body/Caption/Sub`；layout 与代码硬编码字号已归一。
- 表面层级：bg → bg_elevated → card → card2 中性炭灰/浅灰不变，皮肤只换强调色系
  （`?attr/gusiAccent/gusiAccent2/gusiAccentSoft/gusiRowSelected/gusiHeroStart/gusiFx*/gusiLiquid*`）。
- 触控：`touch_min 48dp`，皮肤色卡 `skin_swatch 34dp`。

## 3. 动效规范（ui/Motion.kt）

- 时长分档：按压 120ms / 小浮层 180ms / 转场 240ms / 弹层 280ms，UI 动效上限 300ms。
- 曲线：进出 `easeOut = cubic-bezier(0.23,1,0.32,1)`，屏内移动
  `easeInOut = cubic-bezier(0.77,0,0.175,1)`，颜色/alpha `easeDefault = cubic-bezier(0.25,0.1,0.35,1)`；
  永不用 ease-in。XML 弹层动画用 `@interpolator/gusi_ease_out` 同曲线。
- 弹簧：位移 stiffness 500/damping 25（ζ≈0.56 轻过冲），缩放 stiffness 550 临界阻尼不弹；
  无 dynamicanimation 依赖，以解析阻尼振荡 `SpringInterpolator` 等价实现。
- 按压：ACTION_DOWN 立即 scale 0.97（120ms），UP/CANCEL 弹簧回弹（`Motion.pressable`，
  不消费事件）；入场 scale 0.95–0.98 + alpha，永不 scale 0；一切可打断、从当前呈现值起步。
- 编排：列表/卡片 stagger 只前 8 项、延迟递减非均匀（45ms 起步进递减）、总时长 <300ms，
  滚动复用不重播；Fragment 切页 240ms 淡入上移；播放页 disc/标题/副标题/进度/播放键 stagger；
  退出不 stagger、略快于进入。高频操作（切歌、列表滚动）只用按压反馈，不弹跳不拖沓。
- 系统关闭动画（animator duration scale=0）时全部静止呈现；**省电模式不禁用动效**。
- 滚动：液态氛围背景 24fps 上限、离屏停帧；不做重型视差，避免滚动卡顿。

## 4. 参考项目与原生落点

| 参考 | 借鉴原则 | Android 原生落点 |
|---|---|---|
| gka/chroma.js | Lab/LCh/OKLab 感知均匀插值、scale 色阶、WCAG luminance/contrast、correctLightness | `tools/palette_gen.py` OKLCh 派生+对比度自动达标；`SkinPalette.rotateHue/ensureContrast/mixOklab`；不用 RGB 直线插值 |
| emilkowalski/skills | ease-out 曲线 token、UI <300ms、按压即时反馈、可打断、transform-origin、高频不用弹跳/stagger | `Motion.easeOut/easeInOut`、时长分档、`pressable`、`sheetEnter` scale 0.98 起、stagger 上限 |
| motiondivision/motion | spring stiffness/damping/mass、位移欠阻尼/缩放临界、stagger from/ease | `SpringInterpolator(stiffness,damping,mass)` 解析等价；`springMove/springScale` |
| greensock/gsap-skills | stagger、timeline 位置参数、ScrollTrigger scrub、overwrite 打断、只动 transform/opacity | `staggerEnter/itemEnter` 绝对延迟编排（不用 postDelayed 链）；滚动仅液态背景低频漂移 |

JS 库本身不进原生包：无 WebView、无 JS 依赖，全部翻译为 Kotlin/View 实现。

## 5. 网页端皮肤同步（v1.0.55）

网页三入口与 Android 共用同一套 6 款皮肤与精确色值（`palette.json` 为单一事实源，
`tools/palette_gen.py` 派生）：消费者端 `ui/app`、管理端 `ui/dist`、分享页 `ui/share`，
共享 `localStorage` 键 `gusi_skin`，浅/深色仍由 `prefers-color-scheme` 决定。

- **默认款**：黑胶暖金 `vinyl`，三入口统一为**无 `data-skin` 属性**（CSS `:root` 即
  vinyl 浅/深令牌），其余 5 款显式 `:root[data-skin="klein|burgundy|mint|coral|aurora"]`。
  这样默认款在 JS 执行前即生效、无闪烁；CSP 为 `script-src 'self'`，不使用内联初始化脚本。
  `theme-color` meta 为表面色（浅 `#F2F2F7`/深 `#101214`），与皮肤无关，保持不变。
- **令牌映射**（每款浅/深双套，值与 Android 完全一致）：`--md-primary`=accent、
  `--md-on-primary`=on_accent、`--md-primary-container`=soft、
  `--md-secondary-container`=row、on-container 取 ring；`--tone-*` 色阶与
  `--tone-liquid-a/b/c` 取 palette 精确值，`--tone-primary-hover`=accent2；
  消费者端 `--accent`=accent、`--accent2`=accent2、`--skin-aux`=liquid_b、
  `--skin-amb`=hero、`--skin-amb-glow`=accent 半透明。glass.js 只从 `--accent`
  派生极光/玻璃令牌，不再内联覆盖 `--skin-aux/--skin-amb` 静态令牌。
- **迁移**：旧 id 按 Android `Skin.kt` 同一映射转换并写回 `gusi_skin`
  （teal→mint、blue→klein、indigo→aurora、rose→burgundy、amber→vinyl），
  已选旧皮肤不被重置；从未跑过 `gusi_skin_default_v2` 一次性迁移且存有旧默认
  teal 的用户按旧逻辑落到谷歌蓝的继任款 klein，保持观感连续；全新用户默认 vinyl。
- **色卡**：设置页与全屏播放页胶囊均为 liquid_a→accent→liquid_c 三色渐变，
  与 Android 设置页色卡呼应。Service Worker 缓存版本递增至 `gusi-v32`。
- **生成器**：`tools/oklab-palette.mjs` 的 `SKIN_BASES` 已同步 6 款基色与 vinyl 默认，
  但其色阶为近似派生；精确色值改色先改 `palette_gen.py` 重跑，再同步三入口 CSS。

## 6. 全屏播放统一控制面板（网页 v1.0.56 / Android v1.0.46）

用户反馈两端全屏播放控件割裂（网页进度卡+传输胶囊两件分离、Android 标题/偏好/
进度/传输散落背景），合并为经典全屏播放器范式（Apple Music / Spotify）的
**单一控制面板**，两端同一结构语言：

- **结构（三段）**：① 曲目行：标题·歌手左对齐 + EQ（网页）/ 收藏·不喜欢（Android）
  右侧；② 进度行：当前时间 + 进度（网页保留波形柱状特色，Android SeekBar）+ 总时长；
  ③ 传输行：左播放模式、居中上一首/播放（大号实心圆，视觉中心）/下一首、
  右音效+音量（网页）/ 单曲下载（Android 五槽等权）。一个容器、一个圆角（28px/24dp）、
  一条描边、一层阴影；桌面面板居中限宽 820px，手机全宽贴底安全区、拇指可达。
- **材质**：网页全屏页为永远深色舞台，面板浅/深系统模式统一深色玻璃
  （`rgba(30,38,58,.78)→rgba(12,17,30,.88)` + blur 26），修复浅色模式下
  乳白玻璃底 + 近白文字发白不可读；Android 面板用 `@drawable/bg_player_panel`
  （`@color/card` 表面 + `@color/line` 描边 + `radius_2xl`），浅/深随 colors 切换，
  皮肤只换强调色（播放键/进度 `?attr/gusiAccent`）。
- **动效**：面板入场三段 stagger 上滑淡入（45/38ms 递减间隔、总时长 <300ms）；
  按压即时缩放回弹（网页 CSS ease-out 曲线、Android `Motion.pressable` 全控件）；
  进度拖动时播放头/SeekBar 纵向放大高亮；EQ 随播放/暂停；系统关闭动画时静止，
  省电模式动效照常。高频切歌只用按压反馈。
- **兼容**：全部既有 id 与 JS/Kotlin 绑定保留（网页 `lf-*`、Android `player_*`，
  新增面板/行容器 id 仅供入场编排）；封套黑胶、歌词区、皮肤胶囊不动。
  网页 SW 缓存 `gusi-v33`；Android 1.0.46（code 47）。

## 7. 全屏播放第二轮：独立偏好钮 + 面板瘦身（网页 v1.0.57 / Android v1.0.47）

按 Apple HIG Layout 理念（重要性排序、对齐传达层级、相关项分组、渐进披露、
控件与内容材质区分、安全区、一致间距、控件间距可辨识、尺寸类适配）优化：

| HIG 原则 | 落点 |
|---|---|
| 重要性排序 / 内容优先 | 唱片与歌词为内容主体；底部面板瘦身让空间（见下表），控件退为材质层 |
| 相关项分组 | 喜欢/不喜欢是「对这首歌的评价」，从传输面板移出，成唱片周边一组；传输/进度/音量留在面板 |
| 对齐传达层级 | 面板三段左对齐基线；不喜欢左下、喜欢右下与唱片左右呼应；播放键居中为视觉中心 |
| 渐进披露 | 窄屏隐藏模式/音效/音量微标签与音量滑杆（title/aria 保留），桌面端可见微标签 |
| 控件与内容材质区分 | 悬浮钮与面板同为深色玻璃（网页）/卡片表面（Android），与唱片/歌词内容层分开 |
| 安全区 / 尺寸类 | 面板贴底安全区；桌面限宽居中、手机全宽；横屏偏好钮 overlay 唱片下角不遮歌词 |
| 间距可辨识 | 次级键命中 44px/48dp、视觉圆收小，键间负空间拉开；选中态底色+描边+实心三重区分 |

- **喜欢/不喜欢独立钮**：两端均从面板曲目行移出，改为唱片左下（不喜欢）/
  右下（喜欢）两个独立悬浮玻璃胶囊，各自独立容器、微标签「不喜欢/喜欢」、
  aria/contentDescription 与 aria-pressed；未选描边弱化，喜欢选中=粉红实心+底色描边，
  不喜欢选中=橙色实心+底色描边；点击弹簧 pop。语义各自可开关、底层单值互斥
  （Android `Database` preference 不变；网页喜欢走 `/api/love/toggle`、
  不喜欢新增服务端 `/web/api/dislike/toggle` + `GET /web/api/dislike-rules`，
  规则逐行「歌名@歌手」落 dislike 快照，推荐负反馈由 for-you 既有
  `parseDislikeSet/isDisliked` 消费；点喜欢清同曲 dislike、点不喜欢移出「我喜欢」）。
  状态同步底栏 np-love 与列表心形（loveIds/dislikeRules 集合）。
- **面板瘦身量化（网页 Playwright 实测）**：桌面 820×184px（占高 20.4%）→
  720×124px（13.8%）；手机 370×166px（19.7%）→ 370×118px（14.0%）。
  波形高 36→28px、播放键 64→52px（手机 58→50）、次级键视觉 46→40px（命中 44px）、
  标题 15→14px、内边距与行距收紧。Android 竖屏传输行 56→48dp、面板内边距收一档、
  曲目行去掉偏好钮后只剩标题/歌手（面板高推算约 176→140dp，待真机验证）。
- **图标可辨识**：播放模式顺序态改三行右向箭头（与单曲循环闭环+「1」、随机交叉
  路径形态拉开，Android 四态图标本已区分）；模式/音效/音量（网页）与模式/下载
  （Android）加可见微标签；音效=滑杆组、音量=喇叭+波纹、下载=下箭头+托盘、
  队列=列表，各用常识图形；选中态不只靠颜色（底色/描边/实心形态）。
- 网页 SW 缓存 `gusi-v34`；Android 1.0.47（code 48）。

## 8. 全屏播放第三轮精修（网页 v1.0.58 / Android 1.0.48）

用户逐条反馈落地，两端一致：

1. **去文字标签**：模式/音效/音量（网页）与模式/下载（Android）只留图标，
   名称保留在 title/aria-label/contentDescription；图标形态辨识沿用第 7 章成果
   （顺序三行右箭头 / 单曲闭环+1 / 随机交叉，音效滑杆、音量喇叭）。
2. **喜欢/不喜欢成对**：不再左右分散，收进封面组合右下一个玻璃胶囊，
   爱心 / 爱心加斜杠两个图标钮、中间细分隔、无文字；命中 44px/48dp，
   选中实心+底色+描边、弹簧 pop、底层单值互斥与真功能接线不变。
   Android 新增 `ic_heart_slash_on/off`（evenOdd 斜带镂空，实心态斜杠仍可辨）。
3. **双封面**：方形封套完整露出（约占组合 55% 宽、微倾斜、圆角投影），
   黑胶错落压住封套右缘，唱片中心封面标放大到直径约 48%，两处同一封面图；
   无封面回退占位图不破版。Android 新增 `player_sleeve` + `CoverLoader.bindSquare`
   （圆角方形掩膜、缓存键与圆形分离），尺寸令牌 `player_sleeve/player_disc_label/
   player_combo` 按各限定符 player_cover/player_disc 比例派生。
4. **进度时长按需显示**：平时波形/SeekBar 全宽、无数字不占位；拖动（或网页键盘
   方向键）时浮现「当前 / 全曲」——网页为进度行上方居中气泡，Android 为 SeekBar
   两端淡入；松手淡出。网页进度轴补 `role=slider` + aria-valuetext 同步读数。
5. **底部平衡布局**：网页传输行左[模式,音效]、居中[上一首,播放,下一首]、
   右[音量+滑杆]，左右组各自居中于等宽列（1fr auto 1fr）镜像对称，
   不再一边空一边挤；窄屏左[模式,音效]右[音量图标]对称、滑杆收纳。
   Android 五槽等权本已平衡，曲目行/面板内边距对称微调，面板尺寸不回涨
   （网页 ≤720×124 / 手机 118 高）。

- **随机切歌 bug 修复**：`ui/app/assets/app.js` `_nextShuffle` 中 `const step`
  后 `step--` 必抛 `Assignment to constant variable`（队列 ≥3、随机模式约 75%），
  改 `let step`。Android `PlaybackQueue` 为加权抽选无 visited/const 同类问题。
- 网页 SW 缓存 `gusi-v35`，预缓存补齐 `gushi-motion.js` 与 paper-shaders
  五个 JS（仓库树中存在、此前未入清单，离线壳补全）；Android 1.0.48（code 49）。

## 9. 全屏播放第四轮改造（网页 v1.0.59 / Android 1.0.49）

用户逐条反馈落地，两端一致：

1. **音效进设置**：迷你/全屏播放界面移除音效钮（网页 `#btn-sfx`/`#lf-sfx`、
   Android 顶栏 `player_eq`）；入口移入设置页播放区块（网页「播放偏好 → 音效」
   行带当前状态原声/预设名，Android「播放与交互 → 音效」行），打开既有
   均衡器面板/EQ 界面，实时生效不变。
2. **歌词切换 + 双圆钮**：喜欢/不喜欢拆开胶囊，两个独立圆形玻璃钮
   （网页 60px/手机 56px，Android 56dp），无文字，不喜欢左、喜欢右。
   全屏新增歌词切换钮（网页底部面板左组顶替原音效位保持左右平衡，
   Android 顶栏原音效位）：显示歌词时双钮隐藏（不占位不拦截），
   不显示时歌词区隐藏、封面组合居中放大、双钮在组合下方正中对称出现，
   好点击、美观大方。状态持久化（网页 `gusi_lf_lyrics`、Android
   `player_show_lyrics`），默认显示歌词；交叉淡入 <300ms，
   系统关动画静止、省电模式照常。无歌词歌曲歌词模式显示既有空状态。
3. **唱片封面加大**：中心封面直径 48%→65%（Android 各限定符
   `player_disc_label` 按 `player_cover` 65% 派生），黑胶沟槽外圈、
   高光与中心轴孔保留，方形封套不变。

- 网页 SW 缓存 `gusi-v36`；Android 1.0.49（code 50）。

## 10. 全屏播放第五轮：喜欢/不喜欢按设备形态分规则摆放（网页 v1.0.60 / Android 1.0.50）

用户设计取代第四轮显隐规则：双钮太贴底部控件，改为紧贴专辑组合下方
20px/20dp 与专辑成组（亲密性分组，Atlassian 8px 间距阶梯），距底部面板拉开。

| 形态 | 判定阈值 | 默认 | 显示歌词时 | 不显示歌词时 |
|---|---|---|---|---|
| 网页宽屏（桌面/平板/车机横屏） | 视口 ≥901px（既有舞台双栏断点） | 专辑+双钮+歌词列 | 专辑+双钮常显，歌词右栏 | 专辑居中+双钮其下，歌词列隐藏 |
| 网页窄屏（竖屏手机浏览器） | 视口 ≤900px | 专辑+双钮 | 专辑+双钮消失，全屏歌词 | 专辑+双钮同步 |
| Android 竖屏 | orientation=portrait | 专辑+双钮 | 专辑组消失，全屏歌词 | 专辑+双钮同步 |
| Android 横屏（平板/车机 sw≥600dp、手机小横屏） | orientation=landscape | 专辑+双钮+歌词列 | 专辑+双钮常显左栏，歌词右栏 | 专辑+双钮常显，歌词列 INVISIBLE 保布局 |

- 手机小横屏归横屏规则：横屏宽度足够双栏（M3 supporting pane），歌词不挤占
  专辑；sw600dp 仅由既有 values 限定符放大尺寸（player_cover 240dp 等），
  车机宽幅屏 smallestWidth 可能 <600dp，按方向判定可覆盖。
- 状态持久化沿用（网页 `gusi_lf_lyrics`、Android `player_show_lyrics`）；
  未手动切换时默认值按形态（宽屏/横屏显示歌词，窄屏/竖屏显示专辑），
  resize/旋转跨形态即时重算显隐与文案，已手动选择的状态保留。
- 歌词钮文案语义：竖屏/窄屏是「专辑/歌词」二选一切换（显示专辑/显示歌词），
  大屏是歌词列显隐（隐藏歌词/显示歌词），aria/contentDescription 同步。
- 窄屏封面组合整体内缩，方形封套完整进视口（修第四轮左缘出血）。
- 切换交叉淡入 <300ms，系统关动画静止、省电模式照常；面板尺寸/平衡不回涨。
- 网页 SW 缓存 `gusi-v37`；Android 1.0.50（code 51）。

## 11. 全屏播放第六轮：喜欢左/不喜欢右 + 底部间距拉开（网页 v1.0.61 / Android 1.0.51）

- 所有成对喜欢/不喜欢统一**左喜欢（爱心）、右不喜欢（爱心斜杠）**：全屏双圆钮网页与 Android 竖/横屏对调；核查列表行、菜单、迷你播放只有单个喜欢钮，不动。
- 底部面板按钮间距按 Atlassian 8px 阶梯拉开：网页左组（模式+歌词）gap 8→24px、居中三键 10→20px、音量组 8→12px，窄屏左组 6→16px、三键 8→16px；左右镜像平衡与面板尺寸（720×124/手机 118）不变。Android 传输行五槽各加 4dp 水平边距（槽间 8dp）、顶栏下载/队列间隔 8dp、迷你播放三钮间隔 4dp。
- 网页 SW 缓存 `gusi-v38`；Android 1.0.51（code 52）。

## 12. 第七轮：底部真对称 + 曲名左上角 + 设计管理库全面升级（网页 v1.0.62 / Android v1.0.52）

首句基调：**深夜唱片店——封面是货架，波形是唱针，排版像唱片内页**。

### 阶段 A（用户合同）
- **底部真对称 7 槽**：传输行 `[模式][歌词][上一首][播放][下一首][下载][队列]`，
  每槽 `layout_weight=1` 等宽、槽高 56dp 为触控区（点击转发槽内圆钮，无障碍聚焦圆钮），
  次级圆钮同径 44dp（`player_slot_btn` + `bg_slot_circle`）、播放大一档 52dp 居中，
  左右逐槽镜像（1↔7 模式↔队列、2↔6 歌词↔下载、3↔5 上一首↔下一首，内边距成对相等）。
  队列钮（`player_queue`）与歌词钮（`player_lyric_toggle`）从顶栏移入第 7/2 槽，id 与绑定不变。
  竖屏内容横向内边距收至 8dp、面板内边距 4dp，360dp 屏宽单槽恰 48dp 宽。
- **顶栏去重后真平衡**：左返回（新增 `player_back`/`ic_player_back`，此前无返回钮）/
  中「正在播放」眉题（字距拉开）/ 右下载管理，两端同径 48dp。
- **曲名移左上角**：面板只剩进度 + 传输；顶栏下方左对齐三行——曲名衬线大字
  （`player_title`）/ 歌手次级（`player_sub`，只歌手）/ 专辑小字（新增 `player_album`，
  专辑·来源·倍速，空行 GONE 不占位），下方唱片沟槽分隔线。竖屏在屏幕左上角；
  横屏左栏为专辑组，曲名置右栏顶栏下方左对齐（同一三行层级），避免矮屏把面板挤出视口。
  迷你播放曲名保留。`player_track_row` id 保留为左上角曲名容器（入场编排不变）。
- 既有决定不变：6 皮肤、喜欢左/不喜欢右双圆钮贴专辑下 20dp、三形态、音效只在设置、
  图标无标签、进度时长拖动才显（读数改等宽）、唱片封面 65%、省电动画常开。

### 阶段 B（设计管理库升级，逐页）
- **令牌**：新增 `radius_card` 18 / `radius_card_inner` 14 / `groove_height` 7 /
  `text_eyebrow` / `player_slot_btn(_big)` / `player_transport_height` / `song_index_width`；
  间距 8dp 阶梯校准（`section_gap` 18→24、`card_gap`/`home_entry_gap` 10→8、
  `home_quote_card_pad` 14→16，设置卡内边距 12→16、行距修正 8px 误写为 8dp）；
  页面标题字号 20→24sp（`text_page`/`page_title_size`/`player_title_size`，限定符档位不变）。
- **排版**：页面/分区/卡片标题衬线（`fontFamily=serif`，含 `TextAppearance.Gusi.Page/Section`
  与设置页代码构建标题），正文默认字体；眉题字距 0.18（`TextAppearance.Gusi.Eyebrow`）；
  列表序号/时长/统计数字等宽（`TextAppearance.Gusi.Index`，曲目行新增 `song_index` 01 起编号）。
- **材质**：唱片沟槽分隔线 `bg_groove_divider`（三条细线）用于首页/音乐库/歌曲/详情/账户/播放/队列；
  卡片圆角/描边令牌统一（`bg_card` 18+发丝描边、内层行/瓷砖 14+弱描边、芯片/图标徽标补描边、
  面板/迷你顶角/hero 同步令牌）。去 AI 味：账户分区标题去强调色改墨色衬线，无彩色词标题、无通用灰卡堆叠。
- **表面暖偏移（皮肤配色轴不动）**：中性表面由冷灰转暖炭/暖纸（深 `bg #121110/card #1E1C1A`、
  浅 `bg #F6F1E9/card #FFFEFA`，文字/分隔线同步暖化），6 皮肤强调色阶一字未改；
  正文/辅助文字对背景与卡片对比度均 ≥4.5（验证脚本逐项断言）。
- **逐页**：首页（名言衬线斜体+沟槽+入口/分区衬线标题）；歌单/列表（音乐库衬线标题+眉题字距+
  计数等宽、歌曲/详情沟槽、曲目等宽序号、卡片/收藏卡衬线标题）；设置（衬线页/分区标题、
  等宽统计、16dp 卡内边距、行距 8dp 修正）；账户（衬线标题、去彩色分区名、48dp 触控、沟槽）；
  播放（见阶段 A，歌词衬线、队列衬线+等宽序号）；迷你（衬线曲名、48dp 控件、顶角圆角令牌）。

### 网页端（同轮）
- **7 槽镜像**：`.lf-btns` 改 `repeat(7,1fr)` 等宽槽 [模式][歌词][上一首][播放][下一首][下载][音量]，
  下载从右上角入第 6 槽，音量滑杆改点击/hover 浮层（静音+滑杆+百分比，点外/Esc 关）。
  Playwright 实测槽中心等距、镜像偏差 ≤0.1px（桌面 99.1px 间距/手机 49.7px），面板 720×96/手机 370×92。
- **曲名左上角**：面板删曲目行只剩波形+传输；左上角返回+曲名衬线大字/歌手/专辑三行，EQ 随曲名。
- **全面升级**：暖纸 `#F6F1E7`/暖炭 `#14110D`+纸纹颗粒、衬线标题栈、页标题 38px、眉题仅首页两处、
  沟槽分隔线、推荐大卡编辑式横排、封面满幅卡、药丸按钮、编辑式列表等宽序号、侧栏胶囊选中态；
  覆盖 home/mix/tracks/albums/playlists/artists/album/artist/search/online/FM/downloads/trash/settings/login/
  迷你/队列/弹窗。管理后台与分享页同步暖纸+衬线 token 层。对比度全 ≥4.5。
- 决定记录：仓库根 `.interface-design/system.md`（Direction/Tokens/Patterns/Decisions Log）。
- 网页 SW 缓存 `gusi-v39`；Android 1.0.52（code 53）。

## 第13章 第八轮：霓虹皮肤体系 + 波形进度统一（v1.0.63 网页 / v1.0.53 Android）

用户否决默认金色（「默认颜色不好看，不要这个金色」），配色轴整体换为现代科技霓虹；
排版骨架（深夜唱片店编辑排版、7 槽镜像、曲名左上角、三形态）保留，表面由暖纸/暖炭
转冷科技底（浅 `#EEF3F8`、深 `#070B14`）。依据源：Chroma OKLCh 一色推整套、Hallmark
去 AI 味自审、用户偏好最高（推翻第七轮皮肤决定，已记录）。

### 8 款皮肤（palette_gen.py 派生，浅/深双套，9 项对比度配对全 ≥4.5）

| 皮肤 | 基色 | 浅 accent→accent2 | 深 accent→accent2 | 辉光 | 最小对比度 | 风格定位 |
|---|---|---|---|---|---|---|
| 霓虹电光 `neon` | #0090B8 | #116D8B→#A23D7E | #30A6CF→#D76EAF | 1.0 | 4.78 | 默认: 现代科技霓虹, 电光青->紫品红双色辉光, 深底发光/浅色收敛深青紫 |
| 霓虹绿 `green` | #00994D | #10733B→#636905 | #35B365→#98A20C | 0.9 | 4.89 | 终端矩阵绿: 荧光绿+青柠辅色, 冷底高辉光, 波形左亮右深 |
| 霓虹红 `red` | #D90429 | #C11829→#9B5408 | #FB5859→#DD7C19 | 1.0 | 4.68 | 警戒霓虹红: 红->橙品红, 暖黑底, 辉光最强 |
| 电光蓝 `blue` | #0057E7 | #0057E7→#0A7087 | #5B95FF→#0EA9CB | 0.75 | 4.83 | 深空电光蓝: 蓝->青, 冷静科技, 中辉光 |
| 霓虹粉 `pink` | #E6007E | #BB1367→#961EC8 | #FE4496→#CA5DFF | 0.95 | 4.60 | 赛博粉: 粉->紫, 甜酷夜店, 高辉光 |
| 暗黑曜石 `obsidian` | #454B57 | #454B57→#3F4D5A | #9298A6→#8B9AA9 | 0.25 | 4.90 | 黑暗专用: 近黑+银白微光, 低彩度零喧哗, 浅色系统强制深舞台 |
| 紫外线 `violet` | #7B2FF7 | #7625F0→#076F86 | #9D7EFE→#10A9CC | 0.85 | 4.92 | 紫外光谱: 紫->蓝绿异色辅, 神秘实验室, 中高辉光 |
| 极光冰银 `ice` | #4E7FA6 | #37688E→#047081 | #6C9EC7→#35A9BF | 0.45 | 4.83 | 冰银极光: 银蓝低饱和+冰青, 清冷克制弱辉光 |

- 默认 `neon` 无 data-skin（:root 即默认，三入口不闪烁）；其余 7 款显式 data-skin，
  设置选择器 8 卡网格、全屏色点胶囊 8 点同步。
- 每款特色不只换色相：辉光强度 token `--neon-glow`（暗黑 0.25 弱光 → 红/霓虹 1.0 强光）、
  辅色关系（霓虹青→品红 118°、紫外紫→蓝绿异色、冰银低饱和银蓝）、底色温度（冷科技底统一，
  暗黑强制深舞台）、波形渐变 accent→accent2 随皮肤。
- 暗黑曜石：黑暗模式专用近黑+银白微光；浅色系统下网页强制深色表面+color-scheme:dark，
  Android 主题覆写 windowBackground/surface/text 为深值，不出现浅底银字。
- 迁移：vinyl→neon、klein→blue、burgundy→red、mint→green、coral→pink、aurora→violet；
  更旧 teal→green、blue→blue、indigo→violet、rose→red、amber→neon。金色 hex 全站清零。
- 生成器防回退：tools/oklab-palette.mjs SKIN_BASES 与 android-native/tools/palette_gen.py 同步 8 基色。

### 波形进度统一（迷你+全屏同源）
- 网页：`--wave-mask` 确定性 27 柱伪波形（同曲一致），`#seek`（迷你 20px）与 `#lf-seek`
  （全屏 30px）共用 mask；已播霓虹双色渐变+drop-shadow 辉光（随 `--neon-glow`），
  未播低透明，播放头白色光线，拖动放大、时长气泡沿用拖动才显；呼吸动画只动辉光明暗，
  省电常开、减动效下放慢不关（用户偏好）。窄屏顶边 `.np-progress` 同波形压缩版。
- Android：新增 `WaveSeekBar`（继承 AppCompatSeekBar，拖动/无障碍语义不变），迷你与全屏
  共用：同 27 柱序列、accent→accent2 渐变、辉光 shadow、白色播放头、呼吸 alpha；
  系统动画缩放为 0 时静止。
- 附带补齐启动图标：`@mipmap/ic_launcher_background/foreground` 五密度 PNG（自 icon.png
  母版生成，adaptive icon 前景 66% 安全区+深科技底）及 legacy/round 图标，消除构建阻断。
- 网页 SW 缓存 `gusi-v40`；Android 1.0.53（code 54）；契约 V1064。

## 第14章 第九轮：openspot 功能吸收 + 无边界全屏（v1.0.64 网页 / v1.0.54 Android）

参考 BlackHatDevX/openspot-music-app（MIT，Copyright (c) 2025 Jash Gro）功能规格与
播放器布局解剖，独立实现（未复制其代码；其 Spotify 导入依赖第三方 transfer 服务与
硬编码 Cookie，本应用改为读 Spotify 官方 embed 公开清单 + 本应用音源匹配）。

- **无边界全屏**：删除底部面板方框（背景/描边/阴影），波形悬浮，控制行五钮
  [随机][上一首][播放 68][下一首][循环] 镜像对称（实测偏差 0px），底部行图标+标签
  无框均布 [歌词][加入歌单][下载][分享][队列][音量]（Android 无音量，五项）；
  可读性靠底部渐变暗角+辉光；全屏打开时隐藏迷你栏/移动顶栏。随机开关与循环
  三态（关/列表/单曲）拆分，旧 gusi-mode 迁移。
- **设置吸收**：主题浅/深/自动（网页 data-theme 强制方案、Android AppCompatDelegate）、
  语言（中/英界面标签）、默认音源、旋转封面开关、首页趋势开关+地区、检查更新、分享应用。
- **功能吸收**：首页快捷操作/继续收听/趋势区块、队列清空/随机/移位/移除、
  全屏加入歌单多选（在线快照入歌单新接口）、分享当前曲、点歌手跳搜索、离线横幅、
  已保存专辑/歌手、首次运行引导、下载中心搜索/排序/全部与随机播放已完成、
  Spotify 公开歌单导入预览+匹配建单。修复假设置：点击即播放真生效（关=单击选中、
  双击播放）、清队列/清历史键名修正。
- 本应用原有且 openspot 无：歌词、分享链接、五音源、FM、不喜欢负反馈、均衡器、回收站。
- 未照搬：Saavn/YouTube 提供商（本应用五源替代）、kworb 地区榜（趋势地区改为
  本应用全源热搜关键词）、10 语言全量 i18n（先中/英标签）、社交外链。
- SW gusi-v41；Android 1.0.54（code 55）；契约 V1065。

## 第15章 第十轮：主流惯例重排 + 点封面看歌词（v1.0.65 网页 / v1.0.55 Android）

用户否决第九轮底部行顺序（openspot 原序 [歌词][加入歌单][下载][分享][队列][音量]），
定版绝大多数音乐播放器的位置惯例，交互代按钮：

- **底部行**：[音量][队列][加入歌单][下载][分享]——音量最左、下载/分享最右两个不可变，
  队列/加入歌单居中（队列靠左中与控制行随机/循环的播放控制语义相邻，加入歌单是
  内容操作居中，下载/分享是对外动作收尾在右，与 Spotify/Apple Music/网易云/QQ音乐
  「输出控制在左、内容动作在右」的共识一致）。网页音量浮层改左对齐展开防溢出；
  Android 新增音量钮（AudioManager 系统媒体音量面板）与网页同位。
- **歌词无按钮**：删除全屏与迷你歌词钮。点封面组合（封套+唱片）切换：宽屏/横屏
  歌词列显隐，竖屏全屏歌词、点歌词区空白（网页）/单 tap 歌词区（Android，不拦截
  滚动）返回封面；双钮三形态规则不变。单击判定（位移<8px、时长<500ms）与唱片
  旋转/拖动不冲突，按压辉光反馈，cursor pointer；首次进入一次性轻提示「点封面看
  歌词」3 秒淡出（gusi_cover_hint_done / cover_hint_done 记忆）；L 键（全屏内切歌词、
  全屏外开播放页）与唱片 Enter/aria-pressed 保留无障碍。
- **审计归位**：返回左上、曲名左上角、喜欢左/不喜欢右贴专辑下、随机/循环控制行
  两端镜像——符合惯例保留。迷你栏：喜欢贴曲名（心形在标题旁），传输行
  [随机][上一首][播放][下一首][循环][队列]（循环从上一首前移到下一首后，与全屏一致），
  右簇 [音量][下载][分享]，窄屏 np 内保留下载副本（右簇窄屏隐藏不丢功能）；
  Android 迷你 [喜欢][播放][下一首][队列]（队列从播放/下一首之间移到最右）。
- SW gusi-v42；Android 1.0.55（code 56）；契约 V1066（顺序+歌词钮不存在断言）。

## 第16章 第十一轮：LenoMusic 吸收批次一——逐字歌词 + 清单导入打分（v1.0.66 网页 / v1.0.56 Android）

参考 LenoMusic（Apache-2.0）逐字与导入打分口径独立实现，未复制其代码；
署名与口径出处记于本章与 `.interface-design/system.md` 决定日志。

- **逐字歌词**：酷我补歌词通道（服务端 `kwLyric` / Android `BuiltinSources.kwLyric`，
  m.kuwo.cn songinfoandlrc，lrcx 逐字标签原样保留）；服务端 `online/word-lyric.ts`
  解析 `[kuwo:N]` 标度（八进制）与 `<x,y>` 逐字标签，`<0,0>` 译文行并到上一句
  （译文并行保留），脏数据逐句校验（相对/绝对两路、先判绝对防翻倍、句长按下一个
  带逐字行算），不可信整句丢弃逐字退回逐行；歌词接口（在线+本地）统一补
  `lxlyric/wordLines/wordLineCount`。网页全屏当前行卡拉 OK 刷色：每字 `--wp`
  填充比例、霓虹双色渐变 `background-clip:text`、当前字辉光；Android
  `LyricParser` 同口径解析，当前行 Spannable 按字着色（已唱 accent、正在唱
  accent2、未唱 muted），同行推进只刷新当前行。无逐字数据自动退回逐行不报错。
- **清单导入打分确认**：歌单页「导入歌单」tab 新增「清单文件导入 · 打分确认」，
  与汽水/网易/Spotify 导入并列。CSV/M3U/M3U8/TXT 上传或粘贴 → 服务端
  `online/list-import.ts` 解析（表头别名/分隔符探测/#EXTINF/竖线 Tab、去重）→
  `POST /web/api/online/import-list` 逐行全源搜索（onlineSearchAll）→ 打分
  （歌名 60/歌手 30/专辑 10，版本标记不一致 -25 且上限 69，时长 ±）分档
  高置信 ≥85 自动勾选 / 建议核对 70-84 / 低分 50-69 / 未匹配 <50；无歌手或
  并列最佳最高 69 不自动勾。前端确认界面勾选+候选下拉改选，确认后建歌单
  （在线快照入单）或加入下载队列（本机/云盘二选一沿用 askDownload）。
- SW gusi-v43；Android 1.0.56（code 57）；契约 V1067。

## 第17章 第十二轮：LenoMusic 吸收批次二——查重升级 + 续传 + 模板（v1.0.67 网页 / v1.0.57 Android）

参考 LenoMusic（Apache-2.0）`lib/library/library.leno`、`lib/core/dl_engine.leno`、
`lib/core/name_template.leno`、`lib/core/dl_settings.leno` 口径独立实现，未复制其代码；
署名与口径出处记于本章与 `.interface-design/system.md` 决定日志。五项全吸收至此完成
（批次一逐字歌词+清单导入打分见第16章）。

- **曲库查重+音质升级**：服务端 `library/dedup.ts`（纯逻辑）+ `library/governance.ts`
  （IO）。音质 rank 0-5（未知/低码率/160K/320K/无损/Hi-Res；无损采样率≥88200 为
  Hi-Res，有损按大小/时长估码率，FLAC/WAV 采样率读文件头补）。重复组按
  歌名核心+版本标记+歌手 token 分组（Live 不与原版合并），保留建议 rank 最高→
  文件最大→路径最短。`GET /web/api/library/dedup-report` 只报告不动文件；
  清理 `POST dedup-clean` 须二次确认且服务端复核只移非保留项，全部进回收站
  `.gusi-trash` 可恢复。一键升级逐源全搜（不用跨源去重的 onlineSearchAll，防吞候选），
  候选打分≥70+同 core+版本一致+时长差≤15 秒，下载到临时文件实测 rank 严格更高才
  替换（旧文件进回收站、歌单引用迁移），实测不更高/已是无损/空间不足如实报告，
  原文件未动。入口：网页设置页「曲库治理」区；Android 设置同步入口说明。
- **下载续传补强**：现状核查——此前并行固定 3、无暂停、.part 随机名失败即删、
  整包流式无 Range、目标存在永久失败。本轮：确定性 `.gusi-<taskid>.<ext>.part` +
  1MB Range 分片（`downloads/resume.ts` 判定：206 校验起点防重复前缀、200 整包
  重写、416 判完成/残留、总长变化重启）；新增 `paused` 状态，暂停/继续接口与
  下载中心按钮，失败/重启保留断点重试续传；并行数按用户设置 1-8 真生效
  （全局上限 12）。例外：汽水加密流须整包解密不可续传，暂停后整包重下，界面明示。
  删除类（批量删文件/覆盖冲突）一律改走回收站，不再直接删物理文件。
- **目录/文件名模板**：`downloads/template.ts` 纯逻辑，变量
  {title}{artist}{artists}{album}{year}{platform}{source}{quality}{playlist}
  {track:02}{ext}，Windows 口径消毒、空括号收掉、目录逐段渲染最多 6 级。
  预设平铺/歌手/歌手+专辑/平台/平台+歌手/歌单与五种文件名式；默认
  `{artist}/{album}` + `{title}`、冲突 skip、并行 3，与此前落盘行为一致不静默改结构。
  冲突策略 skip（任务标记已跳过）/rename（自动 (2)(3)）/overwrite（旧文件进回收站
  后发布）。设置经租户设置 SQLite 持久化，网页设置页「下载设置」实时预览
  （预览与落盘同一渲染口径，保存后服务端渲染回显）。
- SW gusi-v44；Android 1.0.57（code 58）；契约 V1068。既有决定全部保留：
  8 霓虹皮肤/波形进度/全屏无边界/底部行主流惯例/点封面切歌词/逐字歌词/清单导入。

## 第18章 第十三轮：界面简化（歌单页纯净 + 下载设置紧凑）

用户定版（2027-01-01）：歌单页感觉怪、不要堆乱七八糟的功能，自己设置歌单即可，
其余功能整合到别处/设置；下载设置十来行太铺开，要打勾式简约、一行五六个选项、
两行解决问题。简约优先、功能整合不堆页面。

- **歌单页纯净化**：原四 tab（我的歌单+已保存/歌手/专辑/导入歌单）拆解——
  歌单页只保留自己的歌单管理（新建/编辑/删除/播放）；三类导入（平台分享链接/
  Spotify 公开歌单/CSV·M3U·TXT 清单打分）整合到设置页「导入」一处
  （`paintImportSettings` 复用 `paintImportInto`，功能接口不变只换入口）；
  已保存专辑/歌手移到首页（有内容才显示）；歌手/专辑浏览改首页快捷入口独立页
  （`#/artists`、`#/albums-list`）。旧 `?tab=` 深链全部重定向到新位置。
  Android 歌单页本就只有自己的歌单，设置页同步「导入歌单」整合入口说明。
- **下载设置 chips 紧凑化**：8 行下拉/输入网格 → 打勾 chips 三行
  （目录预设一行、文件名预设一行、冲突+并行 1-8 一行），勾选态霓虹高亮带 ✓，
  点选即保存（250ms 防抖 POST 服务端）；自定义模板点「自定义」chip 才展开输入框，
  不常驻铺开；落盘预览保留一行小字。手机 chips 自然换行。
- **通用设置同法收敛**：语言/默认音源/趋势地区三个下拉改 segment chips 一行放下。
  皮肤选择器卡片网格保留。
- SW gusi-v45；Android 1.0.58（code 59）；契约 V1069（V1068 版本断言同步）。

## 19. 第十四轮：聚合中心思想（网页 v1.0.69 / Android v1.0.59）

最高原则：全平台流通通用的音乐管理播放器，核心是「聚合」——聚拢各平台后
不再按平台区分。喜欢歌单/推荐歌单/私人歌单本质相同：按用户喜好（喜欢的歌曲、
曲风偏好）在全平台综合推荐，歌单里各平台的歌都有，不只从单一平台走。

- 只允许云端下载（到 NAS 曲库）与下载到本地，不允许上传：网页清单文件选择、
  管理端上传音频/脚本文件入口删除，服务端上传接口 403 拒绝；清单导入改粘贴文本。
- 导入歌单只一个框兼容所有平台：自动识别汽水/网易/酷我/酷狗/咪咕/Spotify
  链接与分享文案、CSV/M3U/TXT 清单文本，统一打分确认后建歌单/云端下载。
- 下载设置只留最基础三项一行勾选：要不要封面、要不要歌词、歌手/歌曲名顺序；
  目录（歌手/专辑）、冲突（自动改名）、并行数后端默认，按平台分目录删除。
- 全项目聚合审查修正：搜索默认全源聚合去重（删平台切换与默认音源设置）、
  聚合歌单广场全源交错、首页推荐歌单全源、为你推荐在线补歌全源召回、
  单平台排行榜下线；Android 广场/集合搜索同步聚合。来源徽标与换源保留作溯源。

## 20. 第十五轮：音源分层——内置优先、洛雪外置兜底（网页 v1.0.70 / Android v1.0.60）

用户要求并入 LenoMusic 音源及加密插件包作内置源、落雪作外置。查证结论：
`plugins/sources.bin`（294KB）是 AES-128-CBC 轻加密的 LenoLang 动态模块包
（.lenm 字节码，头 MAGIC `LMSRC001`），运行期由 LenoLang 原生
`modules.load_bytes` 进程内加载（ABI=2，见其 `lib/core/plugin_provider.leno`），
音源实现本体在同级仓库 LenoMusicSources、主仓无源码。Node 服务端与 Android
均无 LenoLang 运行时，该二进制不可移植、并入也无法调用（不破解、不运行其程序）。
等价方案：其五源酷我/网易/酷狗/QQ/音乐库中，音乐库=本地曲库治理（已有），
唯一缺 QQ——按公开接口独立实现 QQ 内置源（musicu 搜索/vkey 直链/歌词，
免登录只给免费曲、VIP 抛错走外置），凑齐同覆盖的内置源组
（酷我/网易/咪咕/酷狗/QQ/汽水，默认全启用，存量设置一次性迁移补 QQ）。

- 解析链分层：内置源先行窗 1500ms，窗内整曲胜出不启动外置；内置失败/
  仅片段/超时才启动洛雪外置竞速+会员兜底，整曲永远优先于片段。
  此前内置与洛雪并行竞速，慢脚本也全程陪跑；分层后常规播放只走内置。
- 无缝衔接：网页预解析下两首（Android 已预热 2 首）、解析缓存 180s、
  已播 >5s 断流同曲重走解析链换直链并恢复进度（网页+Android，只试一次），
  起播即失败仍直接跳过。服务端统一解析，网页/Android 同一链。
- 设置页音源状态一行说明分层；聚合原则不变，不按平台选歌。
- 本地速度实测（搜索，本地出口）：酷狗 0.88s、酷我 1.58s、QQ 2.41s
  （smartbox 回落 1.10s）、咪咕 5.52s；网易/汽水本地出口异常（21.6s 报错/
  17.3s 空），待 NAS 实测。先行窗据此取 1500ms，NAS 上可再校准。

## 21. 第十六轮：播放去文字+拉间距、后台按钮（2027-01-01）

- 全屏底部行与 Android 底部行删文字标签，只留图形（aria/contentDescription
  保留）；控制行与行间间距拉大（数值见 system.md 第十六轮）。
- 后台管理入口改齿轮+文字胶囊，仅管理员可见，服务端口令锁不变。

## 第22章 第十七轮：设计管理库 v7 全站审查（v1.0.72 / Android 1.0.62）

按 v7 四步执行：决策门禁（记录见 .interface-design/system.md 第十七轮，含
创意方向「唱片舞台」与去 AI 味预排除）→规格内建实现→审查验收→沉淀回归表。
审查量测（1440/390/844×390/1024/1920）主要不符合项与修正：
唱片桌面封面态 400px、中心右偏 163px，手机 250px 右偏 56px，双钮与轴心
错位 → --disc 单一尺寸源（桌面 320/360、手机 232、矮横屏 200），封套
0.62×唱片退左后、组合包围盒真居中、双钮对齐唱片轴心；后台入口由文字胶囊
改控制台行（高44/圆角12/图标砖+滑杆图标/chevron，管理员可见不变）；
触控<44 全面扩命中区；高>40 胶囊圆角改 12/16；emoji 图标、纯黑白、
transition:all、功能字<11 清零；tabular-nums 全局。Android 唱片组合全档位
×0.88（手机 combo 310→273dp）。残留：历史 CSS 层间距阶梯外值与 Android
space_125/175/225 token 偏离，列回归表逐轮清。

## 第23章 第十八轮：分形态真适配+后台图标钮+动效成熟化（v1.0.73 / Android 1.0.63）

用户批评车机太扁、千篇一律套模板，后台不要「系统后台」四字。决策记录见
.interface-design/system.md 第十八轮（第一性原理：场景决定构图）。
- 车机/矮横屏（横屏高≤500）：专属 grid 构图——左列唱片按高度 62vh 大圆+喜欢/不喜欢
  56 大钮，右列曲名 26px 最大/歌词/传输（钮≥56、播放 72、底部行 56），专辑行与
  皮肤点隐藏，控件最少；车机按宽屏形态默认开歌词。Android 横屏分档同理
  （land cover 172dp、h480dp 车机 cover 156dp、slot 56/72、底部钮 56）。
- 平板大横屏 46/54 双列；桌面舞台封顶 1440 居中、歌词列限宽 680；
  竖屏单列控件沉拇指区（传输 52/68、底部 56）。
- 后台入口纯图形钮 44×44：盾牌（权限）+滑杆（控制台）复合图标 accent 砖，
  hover 滑杆点位移，tooltip/aria 保留，仅管理员可见不变。
- 动效表（PHILOSOPHY §6 + Emil 频率门禁，只动 transform/opacity，<300ms）：
  页面切换 220ms 淡入+8px；列表 stagger 40ms×≤6；卡片 hover 抬升 2px；
  按下 scale(.97) 120ms；封面↔歌词 240ms；队列/弹窗 sheet 260ms 抽屉缓动；
  迷你→全屏 280ms 展开；切歌封面交叉淡化 160ms；高频播放/进度不动画；
  省电常开，reduced-motion 降速降幅（×1.5/位移减半）不关。

## 第24章 第十九轮：迷你栏三段式+自有图标语言（v1.0.74 / Android 1.0.64）

用户提供网易云迷你栏截图：排版框架仿造，图标不要仿造，要有自己的特色
（像动态波形进度一样）。决策记录见 .interface-design/system.md 第十九轮。
- 三段式：左封面48+曲名/歌手+喜欢，中[循环][上一首][大播放52][下一首][队列]
  居中，右[音质徽标][加入歌单][音量][更多]；顶边全宽动态波形进度（与全屏
  同源，不学细线），时长拖动才显。手机单行三段压缩，触控≥44。
- 图标语言「波形即签名」：线性1.5圆角端点+accent2双色点缀，队列=波形柱+横线，
  更多=竖三点中点放大，加入=圆角方框加号；播放钮霓虹双色渐变辉光（不学红圆）；
  全屏底部行图标同步（顺序定版不变：音量最左、下载/分享最右二）。
- 更多菜单向上 sheet：云端下载/下载到本地分行、分享、歌手页、专辑页、音效
  （均衡器，设置入口保留）、减少推荐（不喜欢真功能）；一起听无功能不做假项。
  玻璃拟态+霓虹描边，240ms 抽屉缓动。音质徽标只显真实字段，无数据隐藏。
- Android 迷你加更多钮，菜单含下载到本地/分享/音效/减少推荐真入口。

## 第25章 第二十轮：迷你波形零重叠（v1.0.75 / Android 1.0.65）

r19 顶边全宽波形与居中控件重叠（播放钮上沿 10px < 波形带 18px）。
改两行结构：上行波形专属带（桌面 20px/手机 18px，独立背景+分隔描边，
左右与内容对齐），下行三段式控件，留白≥6px，拖动放大只在带内；
手机废弃贴顶压缩进度线。全屏四形态几何量测零重叠。
Android 迷你波形移至控件行上方成带+分隔线。几何断言交叠面积=0。

## 第26章 第二十一轮：车机正常尺寸（v1.0.76 / Android 1.0.66）

车机≠老年大字版：构图适配、尺寸正常。网页车机播放 72→64、传输/双钮/底部
56→48、曲名 26→22，唱片 62→66vh 吃掉省出空间。Android h480 三档 dimens
slot/big/transport/bottom/pref 同步 48/64/64/48/48。其余形态不动。

## 第27章 第二十二轮：···折叠原则（v1.0.77 / Android 1.0.67）
次要功能全折叠进「···」更多菜单（推翻第十轮底部五钮全展开，用户定版）：
全屏底部只留左音量+右···，队列/加入歌单/云端下载/下载到本地/分享/歌手/专辑/
音效/减少推荐入菜单；迷你加入歌单、Android 全屏五钮/顶栏下载管理/迷你队列同法。
车机再收一档：播放56/传输44/双钮44/曲名20，留白优先。

## 第28章 第二十三轮：单模式钮四态循环（v1.0.78 / Android 1.0.68）
推翻第九轮随机开关+循环两钮拆分（用户定版）：一个模式钮点击循环
列表循环→随机播放→单曲循环→顺序播放（播完停），图标随态变+toast。
网页 playMode 单状态源（旧存储迁移）；Android PlayMode.next() 四态映射。
全屏传输行右槽等宽占位保播放真居中，队列面板模式钮同步显示。

## 第29章 第二十四轮：单行核心五槽+··· + 模式图标重设计（v1.0.79 / Android 1.0.69）
全屏控件合并单行：核心五槽 [模式][上一首][播放][下一首][音量] 对称，
···额外钮挂音量右侧不参与对称，删除原底部行，留白增加；队列折叠菜单。模式四态图标重绘：
双弧闭环/双曲线交叉/单弧+1/三横线波形点，双色点缀与波形同源。

## 第30章 第二十五轮：···去圆圈靠最右留白（v1.0.80 / Android 1.0.70）
抽屉三点单独成钮不做圆，与圆按钮区分；不参与对称，贴最右留空白
（网页右缘 20px/竖屏 16px，Android 竖屏 20dp/横屏约 18-20dp/迷你 16dp），
透明热区 44，hover/按下仅三点变色微缩放。核心五槽对称不变。

## 第31章 第二十六轮：间距分形态校准+波形总时长（v1.0.81 / Android 1.0.71）
网页太松散收紧成组（桌面五槽固定列宽 74/74/84/74/74）、移动太拥挤放宽
（竖屏播放微缩+槽距放宽+左移避让···，触控≥44）；波形左右常显当前/总
时长、迷你带右侧常显总时长，波形缩短避让，拖动气泡保留。Android 竖屏
槽距 12dp/横屏 4dp+槽钮收档，时长常显去淡入淡出。

## 第32章 第二十七轮：删返回钮+触控居中修复（v1.0.82 / Android 1.0.72）
全屏左上返回钮删除（占地方），退出走系统/浏览器返回与 Esc，曲名上移；
二级页返回保留。居中偏歪根源为竖屏核心组左移避让···（网页 -8/-24px、
Android -20dp），改为核心组真居中、···右缘绝对定位、窄屏收窄列宽
避让，修复后各形态播放偏移 0。

## 第33章 第二十八轮：按钮间距舒适档（v1.0.83 / Android 1.0.73）
太紧凑到舒适中间档：桌面槽距 40/32、车机 26/22、竖屏 15.5/12
（居中+···贴右双约束、圆钮保 44 的几何上限附近）、320 尽力 8.5/7；
双钮间距 36、波形-按钮行距 24、迷你 gap 放大。Android 竖屏槽距
14dp/横屏 16dp/迷你 12dp。真居中镜像不变。
