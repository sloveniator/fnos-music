# Design System — fnos-music（古四音乐）

## Direction
Personality: Boldness & Clarity + Warmth（深夜唱片店的编辑感）
Foundation: 冷科技基调（第八轮起）。浅色=冷雾蓝灰 #EEF3F8，深色=深空蓝黑 #070B14；
  配色轴为 8 款霓虹系皮肤（neon 默认/绿/红/蓝/粉/暗黑/紫外/冰银，OKLCh 派生，
  见 android-native/DESIGN.md 第13章）；排版/材质/节奏轴延续深夜唱片店编辑排版。
Depth: 表面明度阶梯 + 半透明描边（rgba 白/黑 .06–.14）+ 大半径柔影；控件玻璃材质与内容层区分。
Reference: Spotify（深色封面驱动、内容即界面）+ Apple Music（留白层级、控件克制）
  + Suno（近黑聆听室）；借 token 纪律与层级，不冒用品牌标识/字体。
首句（Taste）：「这是一间深夜唱片店——封面是货架，波形是唱针，排版像唱片内页。」

## Tokens
### Spacing
Base: 8px；Scale: 2/4/6/8/12/16/20/24/32/40/48/64/80（Atlassian 阶梯，阶梯外数值须说明光学微调）
### Colors
皮肤语义令牌见 DESIGN.md 第1/5章；表面向暖偏移（纸/炭），正文对比度 ≥4.5。
### Typography
标题：衬线中文（'Songti SC','Noto Serif SC',serif）编辑式大标题；正文：系统无衬线。
字阶：display 34-40 / headline 22 / title 16 / body 14 / label 12 / caption 11；数字 tabular-nums。
### Motion
--motion-fast 120ms / --motion-base 180ms / --motion-slow 240ms / --motion-sheet 280ms；
ease-out cubic-bezier(.23,1,.32,1)；只动 transform/opacity；省电模式动画常开（用户偏好最高）。
### Patterns
- 底部传输行：7 槽等宽镜像网格（模式/歌词/上一首/播放/下一首/下载/音量|队列），播放正中。
- 喜欢左/不喜欢右双独立圆钮，贴专辑下方 20px；三形态显隐规则见 DESIGN.md 第10章。
- 唱片沟槽分隔线：细线 + 中心点（母题）；波形进度为记忆点，保留强化。
- 触控 ≥44px（网页）/48dp（Android）；focus-visible 全覆盖。

## Decisions Log
- 2027-01-01 皮肤 6 款替换旧 5 款（vinyl 默认，旧 id 迁移）；理由：经典大胆+新意；
  依据源：Chroma OKLCh 派生；偏离既有：推翻旧皮肤，用户确认。
- 2027-01-01 全屏单一面板+瘦身+双圆钮+三形态规则（DESIGN.md 第6-11章）；
  依据源：HIG Layout、Atlassian 间距、M3 supporting pane；偏离：无。
- 2027-01-01 第七轮：底部 7 槽等宽镜像（音量滑杆改浮层、下载入槽）；
  理由：组中心镜像≠视觉对称，用户实测反馈不对称；依据源：HIG 对齐分组、Atlassian 节奏。
- 2027-01-01 第七轮：曲名/歌手/专辑移全屏左上角，底部面板只留控件；
  理由：触控区只放控件更简洁，信息按阅读顺序放左上（HIG 重要性排序）。
- 2027-01-01 第七轮基调定版：黑胶唱片店/夜曲编辑排版；
  依据源：Awesome Design MD（Spotify/Suno/Apple Music 对比）、Hallmark 去 AI 味、
  Taste 首句、interface-design 决定记录；偏离：Hallmark reduced-motion Floor 让位于
  用户「省电动画常开」（权重规则：用户偏好最高），无障碍显式请求除外。
- 2027-01-01 第八轮：用户否决默认金色，皮肤体系换 8 款霓虹系（neon 默认，绿/红/蓝/粉
  必备 + 暗黑/紫外/冰银各有辉光与辅色特色），旧 6 款 id 迁移映射，金色 hex 清零；
  迷你与全屏波形进度统一为同源柱状波形+霓虹双色渐变辉光+呼吸（Android WaveSeekBar）；
  补齐启动图标五密度。理由：用户原话「不要这个金色，以现代科技的霓虹色为主要色调」；
  依据源：Chroma 配色、Hallmark 自审、用户偏好最高；偏离既有：推翻第七轮皮肤与暖纸表面决定。
- 2027-01-01 第九轮：用户指定吸收 openspot-music-app（MIT）功能/设置并按其按钮
  摆放重构框架、全屏无边界。决定：五钮控制行（随机↔循环镜像）+底部图标标签行
  取代 7 槽面板；主题三模式/旋转封面/趋势+地区/默认音源/语言设置落地；
  Spotify 导入独立实现不用第三方 fetcher。依据源：openspot 解剖（结构）、
  HIG 分组、用户指令最高；偏离既有：推翻第七轮 7 槽面板决定（用户本轮指令）。
  结构 diff：构图（面板→无框悬浮双行）、层级（播放 68 主钮）、组件形态
  （玻璃圆钮+无框标签行）、导航（首页快捷/继续收听/趋势、队列管理）、
  密度（底部控件区 201px 三行）、字体保留衬线编辑排版。冷评审：构图8/层级9/
  字体8/配色8/动效8/原创性7，总分 48。
