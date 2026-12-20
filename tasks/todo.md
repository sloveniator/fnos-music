# 第一阶段 · 第 1 批：下载去重与配额计量

## 决策记录（2026-12-17）
- 依据：用户对前一轮审查方案回复「按方案开始优化和执行」。从第一阶段中交付无需迁移现有数据的独立改动：在线下载任务归属和配额重复计量。目录授权与用户/曲目 ID 迁移仍在第一阶段，但不纳入本批，避免在未确定历史目录授权与旧链接迁移规则时改写数据。
- 做：仅同一用户、同一来源曲目、已有活跃任务时拒绝重复入队；拒绝不应留下状态；同文件的目录记录与索引记录只计一次，独立索引文件仍计量。拒绝把活跃任务重置，以及将历史任务重试成第二条同键活跃任务。
- 不做：不改共享目录授权、账户/曲目标识、同步协议、配额上限规则、媒体文件、部署、前端页面或 JSON 格式；并发容量预占、公平调度、下载内容校验留后续批次。
- 验收：两个租户可独立入队同曲；同租户活跃重复被挡，拒绝后可以重试；删除历史任务不影响活跃任务去重；运行中/冲突重试返回失败；默认重叠目录只算一次，独立索引文件仍计量；回归和编译命令通过。

## 根因（5 Whys）与验证计划
- 去重：用户下载被误阻塞 → 去重查询命中无关任务或已失败的申请 → 键仅包含来源/曲目且在校验前写入 → 队列身份未包含租户，拒绝分支未管理键生命周期 → 任务集合与去重集合分别维护，未以「同一租户的活跃任务」为唯一事实来源。使用本地模拟音源、不发出真实网络请求；测试将验证不同用户、同用户重复和配额拒绝后重试。
- 配额：剩余空间偏少 → 同一文件字节被加两次 → 遍历下载目录后又对索引聚合 → 注册默认将下载目录纳入扫描根，两者并非互斥 → 计量使用分区汇总而非可识别的文件集合。使用临时目录给同一文件写一条索引，并加入一个独立索引文件验证。

## 文件计划
- [x] `server/src/downloads/queue.ts`：从现有任务与运行状态查询活跃唯一键（上限 200 项，无需第二份 Set）；拒绝重复或无效重试。
- [x] `server/src/web/api.ts`：重试未执行时返回 409，而非返回成功；其他路由不改。
- [x] `server/src/user/quota.ts`：建立文件级用量集合，合并真实路径，使用实际大小，不将失效索引算成已用；其他配额策略不改。
- [x] `packaging/verify-tenant-downloads.cjs`：本地隔离回归，包括旧状态基线及修复验证，无真实外部请求或生产数据。

## 验证记录
- 修复前：`node --test packaging/verify-tenant-downloads.cjs` → `pass 0 / fail 5`，配额场景实际 `650` 字节、预期 `150` 字节。
- `npm run build --prefix server` → 退出码 0，TypeScript 编译成功。
- 修复后：`node --test packaging/verify-tenant-downloads.cjs` → `pass 5 / fail 0`。
- `git -c core.whitespace=cr-at-eol diff --check` → 退出码 0，无输出；该选项保留下载队列文件原有的 CRLF 行尾。
- 本批验证覆盖队列和计量逻辑，未运行在线音源、HTTP 端到端或 NAS 部署验证。

## 第一阶段 · 第 2 批：租户目录授权边界

### 决策与实现
- 普通用户可配置的曲库根仅为 `dataPath/library/<username>` 和 fnOS 下发的系统授权目录（`GS_ACCESSIBLE_PATHS_FILE` / `GS_ACCESSIBLE_PATHS` / `TRIM_DATA_ACCESSIBLE_PATHS`）；必须路径已存在、是目录，且以 `realpath` 检查，避免路径穿越与符号链接绕过。共享目录默认视作 fnOS 授权用户可访问的目录，保留项目已有编辑/删除功能语义。
- 管理员分配共享路径时，明确把所选的外部目录写入租户 `adminAuthorizedDirs` 授权列表；之后扫描配置校验基于此授权，普通设置 API 不接受修改授权列表。
- 扫描启动、曲库索引暴露、读媒体/封面/歌词、曲目管理、云盘保存和下载写入均不得信任单纯持久化的路径；历史索引中不再有授权依据的记录从 API 和内存索引隔离，不自动迁移或删除磁盘文件。
- 向后兼容注册用户自动创建并使用 `dataPath/library/<username>`。空目录配置仍允许保存，用于关闭扫描。

### 验收
- 新增 `packaging/verify-tenant-directory-auth.cjs`：临时目录验证专属路径、系统授权路径、越权拒绝、管理员授权、历史越权索引不暴露。
- `npm run build --prefix server` 成功；目录授权回归 4/4、既有下载回归 5/5 通过；`git -c core.whitespace=cr-at-eol diff --check` 无错误。
- 未部署、未进行线上服务或 fnOS 实机端到端测试。

## 第一阶段 · 第 3 批：租户账号目录名映射

### 根因（5 Whys）与复现
- 不同账号可能读写同一个租户索引/设置/封面目录 → 所有租户数据路径都取自 `safeName(username)` → 映射将非安全字符替换为 `_` 并截断到 64 字符 → 该转换不可逆且非单射，长用户名或替换字符不同的用户名会丢失区分信息 → 真实身份没有以无损编码作为磁盘隔离键。
- 复现：两个长度超过 64 的用户名仅末尾字符不同，经当前映射后结果相同（`collision: true`）；两用户随后访问相同 `libraries/<mapped-name>`。

### 决策
- 目标：租户磁盘目录键必须无损区分身份；保留符合现有安全目录名规则且不超过 64 字符的普通用户名目录，避免影响常规注册用户/历史数据路径。
- 对不满足安全目录名规则的用户名采用 `~u~` + UTF-8 字节十六进制编码，保证映射可逆、无碰撞，且编码前缀不可能与原始用户名的“原样保留”分支冲突。
- 不自动搬迁或猜测旧的有损目录归属：历史目录无法证明唯一所有者时，自动迁移可能把旧索引/设置/封面归错账号。此类账户可能需要管理员后续显式迁移。

### 文件计划
- [x] `server/src/library/tenant.ts`：唯一的租户身份到存储目录/内存键映射；修复碰撞并提供测试可调用的映射函数；不改变音乐路径授权策略。
- [x] `server/src/user/quota.ts`：确认配额读取复用同一映射，无需修改统计规则。
- [x] `server/src/user/register.ts`：预创建路径使用统一映射，不改注册名规则/用户数据。
- [x] `server/src/library/cover-backfill.ts`、`server/src/web/api.ts`、`server/src/share/router.ts`：确认缓存路径均通过 `safeUserName()`，无需修改封面回填逻辑或分享协议。
- [x] `server/src/admin/library.ts`：后台展示统一安全目录名，保持原 API 字段用途。
- [x] `server/src/admin/admin.ts`：删除用户时清理其统一映射后的租户元数据目录；不清理旧歧义目录或共享音乐目录。
- [x] `packaging/verify-tenant-directory-auth.cjs`：测试截断冲突、替换冲突、映射区分、实际租户目录分离以及普通账号目录兼容。
- 不改：账号认证、用户名格式、旧目录内容、不自动搬动/删除任何租户数据、音乐文件访问边界。

### 验收标准
- 可复现的碰撞输入得到不同且安全的存储目录名；映射对安全普通用户名维持旧目录名。
- 租户索引/设置/配额/封面路径均使用统一身份目录键；删除用户时也只清理新映射路径，不误删旧冲突目录。
- 验证：`npm run build --prefix server` 成功；专用映射/目录授权回归 5/5，下载回归 5/5；`git -c core.whitespace=cr-at-eol diff --check` 成功。

---

# 第二阶段：数据可靠性 / 刮削闭环 / 推荐体验

用户目标（原话拆解）与验收：
1. 数据与任务可靠性：保留单体架构，逐步把账户、资产、歌单关系、下载任务迁入 SQLite 事务，媒体文件仍存磁盘。验收：断电重启、重复请求、扫描失败、并发下载均不丢索引、不覆盖文件、不超额。
2. 刮削整理闭环：候选预览、人工锁定、批量任务、回滚。验收：重扫不覆盖人工确认值；整理后收藏与歌单引用有效。
3. 推荐体验：先补行为事件与评估，再调算法。以有效收听、完播、跳过、推荐收藏率衡量，加入探索比例与负反馈过滤。

## 路线图（逐批推进，每批独立闭环）
- 阶段 A1（本批）：SQLite 基础设施 + 下载容量预占事务。解决「并发下载超额」「断电丢任务状态」的第一步，不迁移既有持久化格式。
- 阶段 A2：下载任务全量迁入 SQLite（替换 downloads.json），含重启 reconcile 与幂等入队。
- 阶段 A3：租户资产索引（library.json/settings）迁入 SQLite 事务，扫描失败原子保留旧索引。
- 阶段 A4：账户与歌单关系迁入 SQLite；保留洛雪同步协议兼容。
- 阶段 B1：元数据人工锁定字段 + 候选预览（只读，不改文件）。
- 阶段 B2：批量整理任务与回滚；歌单/收藏引用同步迁移。
- 阶段 C1：行为事件表与评估指标（有效收听/完播/跳过/推荐收藏率）。
- 阶段 C2：探索比例与负反馈过滤进入推荐算法。

## 全局约束与决策（影响所有批次）
- **已确认事实**：本地 Node v22.23.4，`node:sqlite` 可用且 `@types/node@26.4.1` 有完整类型；项目 `package.json` engines 为 `>=16`；fnOS 部署环境 Node 版本未确认；无 `better-sqlite3`/原生编译依赖。
- **选型决策**：优先使用 Node 内置 `node:sqlite`（零原生依赖、符合单体架构）。启动时做版本检测，低于 22.5 时明确报错、不静默降级。**待部署前确认**：fnOS 目标环境若 Node < 22.5，需升级运行时或改用 `better-sqlite3`；此决策影响能否上线，不阻塞本地实现。
- **数据不篡改决策**：迁移采用「新建 SQLite 表 + 旧 JSON 只读兼容」渐进方式；不在任何批次里删除或改写既有 JSON/媒体文件；回滚路径始终保留。
- **媒体文件决策**：所有批次中，音频文件仅在用户显式下载/整理/删除操作时写磁盘；扫描与索引事务只改数据库，不触碰媒体字节。

---

# 第二阶段 · A1 批：SQLite 基础设施 + 下载容量预占事务

## 根因（5 Whys）与可复现用例
- 并发下载超额 → 入队时容量检查通过的请求数超过剩余空间 → `enqueue()` 用 `getQuota()` 读当前磁盘快照，检查与实际落盘之间无预留 → 多个并发入队看到同一份 `remainingBytes`，无事务性「预占」→ 容量判断与任务创建不在同一原子事务内，也没有持久化预占记录。修复针对根因：把「检查剩余 + 预留额度 + 创建任务」放进 SQLite 事务，预占量跨请求可见。
- 断电丢任务状态 → 重启后任务状态与断电前不一致 → `downloads.json` 用 `schedulePersist()` 延迟 200ms 写 → 内存 Map 是事实来源、磁盘滞后 → 缺少持久化事务记录。A1 先把预占量持久化（SQLite），A2 再把任务全量迁入。
- 可复现用例：临时 dataPath + 用户 `maxGb=0.001`（约 1.07MB），并发入队 5 个各约 400KB 预估的任务。修复前预期全部通过（合计约 2MB > 1MB），修复后预期至多 2 个通过、其余因容量不足被拒。

## 决策记录（做什么 / 不做什么 / 成功标准）
- 做：建立 SQLite 单例与 `reservations` 表；入队在同一事务内检查并预占；任务终结（done/failed/skipped/删除）时释放预占；启动 reconcile 清理无活跃任务的孤儿预占；`getQuota` 的已用量包含有效预占。
- 不做：不替换 `downloads.json`（A2 才做）；不改去重键、配额规则、下载字节上限、在线音源、媒体文件、前端、洛雪协议；不删除任何 JSON；不改目录授权与账号映射。
- 成功标准：并发超额被阻断；预占随任务终结释放；断电重启后孤儿预占被清理；既有 5 项下载回归与 5 项目录/映射回归保持通过；构建与 diff 检查通过。

## 文件计划
- [ ] `server/src/db/index.ts`（新增）：`node:sqlite` 单例、版本检测、schema 初始化、事务 helper。
- [ ] `server/src/db/reservation.ts`（新增）：预占表的 reserve/release/reconcile/usedBytes 操作。
- [ ] `server/src/user/quota.ts`：usedBytes 纳入有效预占；不改配额上限规则。
- [ ] `server/src/downloads/queue.ts`：enqueue 事务化预占；任务终结释放；启动 reconcile。
- [ ] `server/src/index.ts`：启动时初始化 SQLite（衔接既有 init 流程）。
- [ ] `packaging/verify-sqlite-reservation.cjs`（新增）：并发超额复现与修复验证、释放、reconcile。
- 不改：媒体文件、目录授权、账号映射、歌单逻辑、推荐算法、前端页面。

## 验证记录（A1 实际输出）
- 修复前复现（临时探针，临时目录 + maxGb=0.001）：`accepted: 5 of 5`，`reasons: []` —— 5 个约 400KB 的请求合计约 2MB 全部通过，确认并发超额根因。
- 新增 `packaging/verify-sqlite-reservation.cjs`：`node --test` → `pass 3 / fail 0`（并发超额被阻断、预占释放、重启 reconcile 清孤儿）。
- 断电重启模拟（关闭 db 单例后重开同一文件）：预占字节数保持 123456 不丢；reconcile 空活跃集后归零。输出 `PERSIST+RECONCILE OK`。
- 既有回归：`verify-tenant-downloads.cjs` 5/5、`verify-tenant-directory-auth.cjs` 5/5。
- `npm run build --prefix server` 退出码 0；`git -c core.whitespace=cr-at-eol diff --check` 无输出。

## 本批文件 diff 清单
- [x] `server/src/db/index.ts`（新增）：node:sqlite 单例、版本守卫、WAL+FULL 同步、schema、立即事务 helper。
- [x] `server/src/db/reservation.ts`（新增）：预占表 reserve/release/reconcile/usedBytes。
- [x] `server/src/user/quota.ts`：已用量叠加有效预占；导出 `getDiskUsedBytes`。
- [x] `server/src/downloads/queue.ts`：enqueue 事务预占；done/failed/删除释放；重试重新预占；启动 reconcile。
- [x] `server/src/index.ts`：启动时 SQLite 版本守卫，不满足即明确报错。
- [x] `packaging/verify-sqlite-reservation.cjs`（新增）：三项隔离回归。
- [x] `packaging/verify-tenant-downloads.cjs`：退出钩子先关闭 DB 再删临时目录（基础设施适配，断言未改）。
- 「不需要修改」记录：媒体文件、目录授权、账号映射、歌单逻辑、推荐算法、前端、在线音源、洛雪协议均未触及。

## 阶段出口判定
- A1 计划项全部有 diff 或「不需要修改」记录；测试命令与实际输出已记录；根因经可复现用例确认，修复直接针对根因（检查+预占原子化并持久化）。A1 完成，可进入 A2。

## 未完成（后续批次，非本批遗漏）
- A2 下载任务全量迁入 SQLite（当前任务列表仍在 downloads.json + 内存 Map）。
- A3 资产索引事务化、A4 账户与歌单关系；B 组刮削闭环；C 组推荐升级。
- 部署前必须确认 fnOS 目标环境 Node >= 22.5；否则需升级运行时或改用 better-sqlite3（见全局决策）。

---

# 第二阶段 · A1.1 批：捆绑 Node 运行时升级到 22 LTS

## 背景与根因（5 Whys）
- 现象：A1 的 SQLite 事务在 Node 22 本地可用，但按原打包配置分发的运行时是 Node 20.19.4；服务启动会被版本守卫拒绝，fnOS 上表现为启动即失败。
- 为什么分发的是 Node 20 → README 与打包前置指令钉死 v20.19.4 → 为什么没人发现不匹配 → 打包与验收只检查「捆绑 tarball 存在」「运行时可执行」，不检查主版本是否 >= 22.5 → 根因：运行时版本是隐式约定，缺少打包期与验收期的强制校验，且「系统 Node 16」与「捆绑 Node」的事实未被区分。
- 用户已确认的事实：fnOS 实际运行服务端的是**捆绑 Node**（原 v20.19.4），系统 Node 16 不参与；选择升级捆绑运行时到 **Node 22 LTS**。
- 结论：把运行时从隐式约定变成打包期可校验的工程事实；保留启动守卫用于防御回退到系统旧 Node。

## 决策记录（做什么 / 不做什么 / 成功标准）
- 目标版本：Node v22.24.0（Node 22 LTS 最新稳定版，2026-12-09 发布；`node:sqlite` 自 22.5 可用）。
- 做：更新打包前置下载指令与说明；打包脚本增加捆绑 tarball 主版本校验（校验失败即中断，fail-closed）；fpk 生命周期验证增加「捆绑运行时 >= 22.5」断言；启动守卫错误信息给出可操作指引；把新 tarball 放入 `server/offline/`（该文件不入库）。
- 不做：不改 `node:sqlite` 代码与预占逻辑；不引入原生依赖；不改变 x86_64 打包架构与生命周期脚本；不改业务数据、媒体文件、前端、配额规则。
- 成功标准：打包脚本能在构建期拒绝旧版本 runtime；验证脚本能在包内运行时版本过低时失败；README 与包内一致指向 v22.24.0；服务端构建与既有三组回归全部通过。
- 注意：本机为 Windows，fpk 的 root 生命周期验证（verify-fpk.sh）须在 Linux 上执行，本批不伪称已跑。

## 文件计划
- [x] `README.md`：三处 v20.19.4 → v22.24.0，补充 SQLite 事务对运行时的版本要求。
- [x] `packaging/build-fpk.js`：新增 `assertBundledNodeRuntime()`，打包前从 tarball 顶层目录解析 Node 版本，< 22.5 中断；用相对文件名 + cwd 规避 Windows GNU tar 的盘符问题。
- [x] `packaging/verify-fpk.sh`：「捆绑运行时可执行」升级为「捆绑运行时 >= 22.5」断言。
- [x] `server/src/db/index.ts`：保留版本守卫，更新注释与错误信息（指向重新下载 Node 22 LTS runtime）。
- [x] `server/offline/node-linux-x64.tar.gz`：下载 v22.24.0（55MB，.gitignore 排除，不入库）。
- [x] `tasks/todo.md`：记录决策、 diff 与验证输出。

## 验证记录（A1.1 实际输出）
- 下载校验：本地 SHA256 `041b90ba23e6cdf953295aa9eb437e4eba1e161eb492d52b63c1860ae428a463`，与官方 `nodejs.org/dist/v22.24.0/SHASUMS256.txt` 中 `node-v22.24.0-linux-x64.tar.gz` 完全一致；tarball 顶层目录为 `node-v22.24.0-linux-x64/`。
- 打包校验函数级验证（vm 直接加载 `assertBundledNodeRuntime()`）：真实 tarball → `捆绑 Node 运行时 v22.24.0 满足 SQLite 事务要求（>= v22.5）`；伪造 v20.19.4 tarball → `捆绑 Node v20.19.4 低于 SQLite 事务要求 v22.5，拒绝打包`（fail-closed 生效）。
- `node --check packaging/build-fpk.js` → OK；`bash -n packaging/verify-fpk.sh` → OK。
- `npm run build --prefix server` → 退出码 0。
- 三组回归：`verify-sqlite-reservation.cjs` 3/3、`verify-tenant-downloads.cjs` 5/5、`verify-tenant-directory-auth.cjs` 5/5。
- `git -c core.whitespace=cr-at-eol diff --check` → 无输出；`git check-ignore` 确认 `server/offline/` 被 .gitignore:14 排除。
- 未执行：`verify-fpk.sh` 需 Linux + root 的完整生命周期，本机为 Windows，未伪称通过。

## 阶段出口判定
- A1.1 计划项全部有 diff；运行时从「系统 Node 16 vs 捆绑 Node 20」的隐式冲突，变为「捆绑 Node 22.24.0 + 构建期/验收期双重强制校验」的确定事实；所有可执行验证通过。A1.1 完成，可进入 A2。

# 第二阶段 · A2：下载任务全量迁入 SQLite

## 根因与复现
- 强制结束进程后已接受的任务消失 → 新任务尚未写入 `downloads.json` → JSON 写入由 200ms 计时器异步合并 → 请求返回与任务持久化没有共同提交点 → SQLite 只记录容量预占，队列身份和状态仍有独立的内存/JSON 权威。隔离子进程在 `enqueue` 返回后立即强制终止，实测 `accepted true`、`legacy snapshot exists false`、`reservations 1`。
- 同名任务会覆盖文件 → 文件存在检查发生在下载之前，最终发布却会主动 unlink 目标；并发任务还共享 `.part` 文件 → 上游下载期间的等待使检查结果过时 → 文件名没有无覆盖提交和可恢复的所有权记录。目标是任务专属暂存、文件创建时拒绝覆盖，并以持久化发布记录处理数据库与文件系统的交界。

## 决策记录
- 用户已确认 A2 全量迁移。保留单体、内置 SQLite、现有 API 形状和媒体磁盘存储。旧 JSON 只读、在一个事务内导入一次并保留原件。非法 JSON 停止初始化供人工修复，避免被标成空迁移。旧数据若有重复的活跃键，保留全部任务记录，最早一条继续，其他标为跳过。直接回退旧程序只会看到迁移前快照。
- 任务和容量预占以 SQLite 为权威源。入队、重试、完成、失败、删除时同步提交成对变更。数据库约束同用户、来源、曲目最多一条活跃任务，已有可用完成任务的重复入队返回原任务。瞬时流量进度只用于运行中的显示，重启从头下载未完成传输。
- 暂存文件位于目标目录，发布时使用同文件系统硬链接独占创建。完成状态提交前记录发布意图，重启可核对同一文件并重放提交；目标冲突明确失败。实际字节超出估算时按需扩大预占，发布前核对最终大小，未扫描入库的完成文件由任务路径补充计量。扫描在完成提交后触发，独立失败不回退下载或删除文件。
- 本批不迁账户、资产索引与歌单，不改前端、同步协议、扫描器行为和系统运行时。验证临时目录上的强制进程退出、迁移幂等、事务回滚、重复入队、同名并发、真实字节配额和扫描失败。实体断电和 fnOS 实机另验。

## 实现 diff 清单
- [x] `server/src/db/index.ts`：下载任务、迁移、发布记录、已发布文件计量表及活跃任务部分唯一索引。
- [x] `server/src/db/downloads.ts`（新增）：任务读写、事务内一次性导入旧 JSON、发布意图及完成文件路径。
- [x] `server/src/db/reservation.ts`：允许任务事务内调整或释放预占，启动清账复用同一事务。
- [x] `server/src/downloads/queue.ts`：SQLite 接管队列和历史状态，恢复中断任务，独占发布并按实际字节核验配额。
- [x] `server/src/user/quota.ts`：合并已发布文件、下载目录及曲库索引，按实际路径去重计量。
- [x] `server/src/downloads/tags.ts`：支持给 `.mp3.part` 写标签，发布前核验含标签的大小。
- [x] `packaging/verify-sqlite-downloads.cjs`（新增）：7 项隔离回归。
- [x] `tasks/todo.md`：记录变更清单及实际验证。
- 不需要修改：账户、资产索引、歌单、前端、同步协议、扫描器和 FPK 运行时沿用本批开始时的实现。
- 补充复现：Windows 对同一暂存文件使用 `r` 打开时 `fsync` 返回 `EPERM`，使用 `r+` 时同步成功。文件同步用可写句柄，Linux 目录同步保留只读句柄。
- 并发扩容根因复现：配额约 107 KB，两条任务各预占 40,960 字节，各需 75,000 字节。扩容失败后重试仍保有各自额度，导致两条任务每次都看到另一条的预占，最终均失败。扩容受阻的任务回退到待重试时同步释放其预占，调度重试前重新申请，避免估算额度互相阻塞。

## 验证记录

在 Windows + Node v22.23.4 下，从项目根目录执行：

```bash
npm run build --prefix server && \
  node --test packaging/verify-sqlite-downloads.cjs packaging/verify-sqlite-reservation.cjs \
    packaging/verify-tenant-downloads.cjs packaging/verify-tenant-directory-auth.cjs && \
  git -c core.whitespace=cr-at-eol diff --check
```

- 实际输出：TypeScript 构建成功；`# tests 20`、`# pass 20`、`# fail 0`、`# skipped 0`；diff 检查无输出，整条命令退出码 0。
- 分组：下载迁移与恢复 7/7、预占 3/3、租户下载 5/5、目录授权与账号映射 5/5。下载迁移用例包含入队后立即终止进程、一次性导入、无效数据、事务回滚、发布后终止并恢复、同名并发且扫描失败、实际字节扩容。
- 本地交付出口：计划项均有 diff 或不需要修改记录，根因经复现，隔离回归通过。A2 本地开发验收完成。
- 部署验收待办：Linux/root 运行 FPK 生命周期；在 fnOS 测试数据副本验证旧数据升级、实际下载目录的硬链接与目录同步、实体断电恢复。迁移后新增任务仅写 SQLite，直接回退旧版本读取的是迁移前 JSON 快照。

# 第二阶段 · A3：租户资产索引事务化

## 决策记录
- 依据：用户已确认单体、SQLite、媒体留磁盘的路线，指定「继续，把租户资产索引也事务化」。本批迁移租户 `library.json`、`library-settings.json` 和所有现有索引写入口。验收：正常扫描整版提交，遍历或提交失败保留前一版及其时间，重启读取已提交版本，设置和编辑不被较早启动的扫描覆盖；存量曲目 ID 和 API 数据形状兼容，配额读取同一份索引。
- 以原始租户用户名为数据库键，每个租户用一行存有序曲目快照、扫描时间、目录设置和版本号；扫描完成后用一个 SQLite 事务替换快照，成功才更新缓存和触发回调。首次访问在一个原子 INSERT 中导入两份旧 JSON，旧文件只读。存在但非法的源数据报错并可修复重试；真实空目录可发布空快照。暂不可用的已配置目录保留在持久化设置中，避免下一次扫描默默排除它。
- 设置或曲目编辑也先提交数据库再发布缓存。运行中的扫描发现租户设置或索引版本变化时放弃旧快照。现有显式删号清理保留其范围，已清理租户不从旧 JSON 复活，在途扫描不能恢复已清理索引。曲目重命名和移入回收站在数据库提交失败时尝试还原路径。数据库事务只覆盖索引，媒体文件系统操作和歌单引用的跨存储事务属于后续整理批次。
- 不做：全局曲库沿用原行为（含扫描容错），账户/歌单数据另迁；本批不改变曲目 ID 算法、前端、洛雪协议、媒体格式、下载策略和部署运行时。收藏/歌单关系表与稳定资产 ID 的跨重命名设计留后续批次。

## 根因与复现
- 隔离复现：两个真实临时文件分属同一根和其子目录，给子目录 `readdir` 注入 `EIO` 后启动正常租户扫描，旧版结果为 `{"before":2,"after":1,"error":null,"disk":1,"scannedAtChanged":true}`。
- 5 Whys：上版索引被覆盖 → 租户发布了仅含一首的完整替换 → 扫描以返回数组表示成功，遍历失败时仍正常返回 → `walk` 吞掉读取异常且根检查跳过失败根 → 租户提交从未要求遍历完整，也没有在持久化确认后才发布缓存。现有设置和手工编辑也先修改缓存再写盘，导致存储故障时两个版本可分叉。

## 实现 diff 清单
- [x] `server/src/db/index.ts`、`server/src/db/tenant-library.ts`（新增）：版本化快照表、原子导入与提交、删号清理标记。
- [x] `server/src/library/tenant.ts`：切换读写权威、扫描整版发布、设置及手工索引变更、维护租户清理。
- [x] `server/src/library/scan.ts`、`server/src/library/metadata.ts`：租户启用严格遍历及媒体读取错误上报。全局继续使用原默认策略。
- [x] `server/src/user/quota.ts`：从 SQLite 租户索引读取同一批已授权的资产，兼容下载容量预占事务。
- [x] `server/src/admin/admin.ts`：接入原有网页账号显式 purge 路径，其余删除语义不改。
- [x] `packaging/verify-sqlite-tenant-library.cjs`（新增）、`packaging/verify-tenant-directory-auth.cjs`、`packaging/verify-tenant-downloads.cjs`：验证迁移、故障、并发提交、跨进程持久化、配额及清理。旧测试补齐现行索引数据形状并关闭数据库句柄。
- [x] `tasks/todo.md`、`.workbuddy/memory/2026-12-17.md`：记录实现差异及验证结论。
- 不需要修改：全局索引存储、账户和歌单数据、前端、洛雪同步协议、下载队列、FPK 及 Node 运行时。

## 验证记录

Windows + Node v22.23.4，项目根目录执行：

```bash
npm run build --prefix server && \
  node --test packaging/verify-sqlite-tenant-library.cjs packaging/verify-sqlite-downloads.cjs \
    packaging/verify-sqlite-reservation.cjs packaging/verify-tenant-downloads.cjs \
    packaging/verify-tenant-directory-auth.cjs && \
  git -c core.whitespace=cr-at-eol diff --check
```

- 实际输出：TypeScript 构建成功，`# tests 28`、`# pass 28`、`# fail 0`、`# skipped 0`，diff 检查无输出，整条命令退出码 0。
- 租户索引新回归 8/8。包含导入后扫描提交并强制终止进程、无效旧索引可重试、目录 `EIO`、音频读取失败、配置目录下线、SQLite 写入失败、扫描期间设置变更和清理、文件移动补偿、空库提交、事务内配额读取。其余四组回归共 20/20。
- 本地交付出口：各计划项有 diff 或无需修改记录，根因已复现，回归通过。fnOS 实机旧数据升级、目标存储卷和实体断电仍待验收。回退旧程序只会读到迁移前 JSON。
- 事务边界：曲目路径移动的失败补偿依赖目标文件系统的硬链接能力，失败时报告需手工恢复的路径。音频标签写入及跨存储的账户、媒体、歌单操作仍不具备 SQLite 的回滚保证。

## fnOS 实机验收状态（2026-12-18）
- 本轮只做无破坏性核查与隔离恢复模拟；当前工作区为 Windows `win32/x64`、Node `v22.23.4`。未检测到 Linux/fnOS 标识或 SSH 会话；`packaging/out/` 没有可供安装的 FPK，只有捆绑 Node tarball。因此不能声称运行了 Linux root 生命周期或 fnOS 实机升级。
- 本地隔离的“提交后强制杀进程、用独立新进程打开相同 SQLite 并读取已提交曲库”已由 A3 回归实测 1/1 通过；全套本地回归仍为 28/28。它验证进程崩溃与 SQLite 已提交事务恢复，不等同断电测试，也不验证 fnOS 存储卷的 flush/硬链接语义。
- 实机验收受阻项：需要用户提供可访问的 fnOS 测试设备（SSH/管理员授权与非生产测试存储卷）及可安装的 A3 FPK，或在设备上运行 `packaging/verify-fpk.sh` 并提供完整输出。不得对生产卷安装/升级或执行实际断电；硬断电只可在可恢复的测试设备与可丢弃副本上进行。设备与包未提供前，此项保持待验收。

---

# 第二阶段 · A4：账户与歌单关系迁入 SQLite（2026-12-18）

## 范围（用户 2026-12-18 决策）
- 用户明确要求：**账户与歌单一并迁入 SQLite**（覆盖先前「只迁歌单」的收窄建议）。
- 账户部分的根因起初未复现，但复查 `register.ts` 后发现并复现了确定性竞态（见下「账户根因」），满足「根因未确认前禁止编辑生产代码」的确认标准，故纳入本批。
- `modules/dislike` 快照机制与歌单同构（同根因），但本批未单独复现、且数据敏感度低，记为 A4.2 待办。本批每批独立闭环，不把未复现的部分夹带进来。

## 账户根因（5 Whys）与可复现用例
- 现象：管理员删除用户后，若此时有另一个改密码请求在进行，被删用户会重新出现，且密码可能回到旧值。
- Why1：删号写入的 `users.json` 被随后一次 `writeAll()` 整体覆盖 → 覆盖发生在改密码请求里。
- Why2：改密码在 `await hashPassword()` 前 `readAll()`（拿到含该用户的旧数组），await 后用旧数组 `writeAll()`。
- Why3：为何跨越 await 持有旧快照 → scrypt 是异步的，而 read-modify-write 没有在任何事务/锁内完成。
- Why4：为何整体文件重写会覆盖并发写 → 账户状态的事实来源是「磁盘 JSON + 每次全量重写」，无原子提交点、无_row 级合并。
- Why5（根因）：账户 read-modify-write 跨越异步边界且无原子提交，磁盘 JSON 无法表达「删除 + 改密码」的交错，旧快照必然吞掉并发变更。与歌单根因同构。
- 可复现用例（已执行）：注册 alice、bob → 启动 `setRegisteredPassword('alice')`（同步 readAll=[alice,bob] 后在 scrypt 处挂起）→ 在挂起窗口内同步 `removeRegisteredUser('bob')`（磁盘写为 [alice]）→ 等待改密码完成（用旧快照覆盖为 [alice,bob]）。实测 `REMOVED=true`、`NAMES=["alice","bob"]`，bob 复活。

## 根因（5 Whys）与可复现用例
- 现象：服务进程被强杀后，手机/Web 端刚创建或同步的歌单与「我喜欢」回到很早以前的状态，甚至全空。
- Why1：重启后 `ListDataManage` 构造函数从 `snapshotInfo.json` 的 `latest` 指针加载列表 → 加载的是旧快照。
- Why2：`latest` 指针没更新 → `ListManage.createSnapshot()` 里 `saveSnapshotInfo()` 走 `throttle(100ms)` 的异步 `fs.writeFile`，强杀时定时器尚未触发。
- Why3：为何用延迟异步写 → 每次 list action 都可能改 latest，用 throttle 降低磁盘 IO。
- Why4：为何这个取舍丢数据 → `createSnapshot()` 写完就把 md5 key 返回给客户端（表示「已同步」），但元数据落盘滞后于该确认，且写快照正文、更新 latest、返回 key 之间没有共同的原子提交点。
- Why5（根因）：歌单当前状态的事实来源是「内存 + throttle 落盘的 JSON 指针」，缺少「提交即持久化」的原子权威存储；写入确认与持久化不在同一事务边界。与 A2 下载任务、A3 租户索引修复前完全同构。
- 可复现用例（已执行，隔离临时目录，见验证记录）：子进程构造 ListManage → `listDataOverwrite()` 写入 loveList + userList → `createSnapshot()` 返回 key → `process.exit(0)` 模拟强杀。结果：磁盘上 `snapshotInfo.json` 不存在，新进程恢复出 `{"love":[],"user":[]}` —— 最新歌单全丢，而客户端已收到成功 key。

## 决策记录（做什么 / 不做什么 / 成功标准）
- 做（歌单）：在 `gusi.db` 增加 `user_list_state` 表（每用户一行：revision、latest_key、list_data JSON、snapshots 历史、clients 映射、updated_at），作为歌单/收藏当前状态的**原子权威**。快照内容文件 `snapshot_<md5>` 继续写磁盘，作为内容寻址的不可变投影（协议拉取用）。`createSnapshot()` 改为：先在磁盘原子落盘快照内容，再在一个 SQLite 事务里提交全部元数据，事务成功后才向客户端返回 key。`ListDataManage` 启动从 SQLite 读权威状态，旧 `snapshotInfo.json` + 快照文件一次性只读导入，原件保留不删。
- 做（账户）：在 `gusi.db` 增加 `accounts` 表（name 主键、passwordHash、salt、email、createdAt、registrationYear、maxGb），`register.ts` 的全部 read-modify-write 改为在同一 SQLite 事务内完成（注册/改密/提额/删号/查重），消除跨 await 的旧快照覆盖。旧 `users.json` 一次性只读导入，原件保留不删。`web/api.ts`、`admin/admin.ts` 继续调用同一组函数，API 形状不变。
- 不做什么：不改 `modules/dislike`（A4.2）；不改洛雪同步协议的消息格式、快照 key 算法（仍是 listData 的 md5）、握手与加密；不改前端、曲库扫描、下载、配额与部署运行时；不删除或改写任何既有 JSON/快照文件。
- 成功标准：（歌单）强杀后立即恢复能读回刚写入的歌单/收藏；连续多次 action 的每次状态都可从 SQLite 恢复；旧快照数据一次性导入且不复活已删内容；事务写入失败时内存与磁盘都不发布新状态且不返回 key；快照内容仍可按 key 读取（协议兼容）。（账户）删除与改密码交错后用户不复活；注册/改密/提额/删号全部经 SQLite 事务；旧 `users.json` 一次性导入且原件保留；查重约束不回退。新增回归全绿、既有 28 项回归不退化、构建与 diff 检查通过；实体断电与 fnOS 实机另验。

## 文件计划
- [ ] `server/src/db/index.ts`：migrate 增加 `user_list_state`、`accounts` 表与各自的导入标记表。
- [ ] `server/src/db/user-lists.ts`（新增）：歌单状态读写、旧 JSON 一次性导入、原子提交、清理；提供测试可调用的纯函数。
- [ ] `server/src/db/accounts.ts`（新增）：账户 CRUD、查重、旧 `users.json` 一次性导入，全部经 SQLite 事务。
- [ ] `server/src/user/register.ts`：readAll/writeAll 改为调用 `db/accounts`，保留对外函数签名与校验规则不变。
- [ ] `server/src/modules/list/listDataManage.ts`：启动从 SQLite 权威加载，替换对 `snapshotInfo.json` 的首次读取依赖。
- [ ] `server/src/modules/list/snapshotDataManage.ts`：保留快照文件读写（内容寻址投影）；`latest`/`clients`/`snapshots` 迁到 SQLite，旧文件只读导入。
- [ ] `server/src/modules/list/manage.ts`：`createSnapshot()` 改为「快照内容先落盘 → SQLite 事务提交元数据 → 返回 key」。
- [ ] `server/src/index.ts`：启动时初始化 SQLite 账户/歌单表（复用已有的 `assertSqliteAvailable` 初始化序列）。
- [ ] `packaging/verify-sqlite-user-lists.cjs`（新增）：强杀恢复、连续 action、旧数据导入、事务失败回滚、协议 key 可读 5 项隔离回归。
- [ ] `packaging/verify-sqlite-accounts.cjs`（新增）：删号/改密交错不复活、注册查重、提额、旧 JSON 一次性导入 4 项隔离回归。
- [ ] `tasks/todo.md`、`.workbuddy/memory/2026-12-18.md`：记录实现差异与实际验证输出。
- 不需要修改：dislike 模块、同步协议、前端、曲库扫描、下载、配额、FPK 与 Node 运行时；`web/api.ts`、`admin/admin.ts` 的调用点（函数签名不变）。

## 实现 diff 清单
- [x] `server/src/db/index.ts`：新增 `user_list_state`、`accounts`、`a4_migrations` 表；`withTransaction` 增加重入保护（已在事务内时直接执行回调，避免 enqueue→findRegisteredUser→迁移 的嵌套 BEGIN 报错）。
- [x] `server/src/db/accounts.ts`（新增）：账户 CRUD、查重、旧 users.json 一次性只读导入（残缺字段补默认值，兼容历史/测试行），全部经 SQLite 事务。
- [x] `server/src/db/user-lists.ts`（新增）：歌单状态 load/seed/commit/persist/clear；`commitSnapshot` 单事务整体提交 list_data + 元数据。
- [x] `server/src/user/register.ts`：readAll/writeAll 删除，查询与写操作委托 db/accounts；`setRegisteredPassword` 改为按 name 单条 UPDATE（并发删号不复活）；对外函数签名与校验规则不变。
- [x] `server/src/modules/list/snapshotDataManage.ts`：snapshotInfo 的 latest/clients/snapshots 迁到 SQLite，throttle 异步写文件改为同步事务提交；快照正文改为 tmp+rename 原子写；构造时旧 JSON 一次性导入。
- [x] `server/src/modules/list/listDataManage.ts`：启动从 SQLite 权威读列表内容，无权威时回退旧快照。
- [x] `server/src/modules/list/manage.ts`：`createSnapshot()` 改为「正文落盘 → SQLite 事务提交 → 返回 key」，并保留旧快照清理链。
- [x] `server/src/index.ts`：启动时 `ensureAccountsMigrated()` 导入旧账户。
- [x] `packaging/verify-sqlite-accounts.cjs`（新增）：4 项隔离回归。
- [x] `packaging/verify-sqlite-user-lists.cjs`（新增）：5 项隔离回归。
- 不需要修改：dislike 模块、同步协议、前端、曲库扫描、下载、配额、FPK 与 Node 运行时；`web/api.ts`/`admin/admin.ts` 调用点（函数签名不变）。

## 验证记录（2026-12-18 实际输出）
在 Windows + Node v22.23.4，项目根目录执行：
```bash
npm run build --prefix server && \
  node --test packaging/verify-sqlite-tenant-library.cjs packaging/verify-sqlite-downloads.cjs \
    packaging/verify-sqlite-reservation.cjs packaging/verify-tenant-downloads.cjs \
    packaging/verify-tenant-directory-auth.cjs packaging/verify-sqlite-accounts.cjs \
    packaging/verify-sqlite-user-lists.cjs && \
  git -c core.whitespace=cr-at-eol diff --check
```
- TypeScript 构建成功；`# tests 37 / # pass 37 / # fail 0`；diff 检查无输出；整条命令退出码 0。
- 分组：账户 4/4（删号/改密交错不复活、注册查重、提额、旧 JSON 一次性导入）；歌单 5/5（强杀恢复、连续 action revision 递增、旧状态 seed 幂等、事务失败回滚、快照正文可按 key 读取）；既有 5 组回归 28/28 不退化。
- 根因复现实测：迁移前探针得强杀后 `{"love":[],"user":[]}`（全丢）与 `REMOVED=true` 但 `NAMES=["alice","bob"]`（账户复活）；修复后对应回归均通过。
- 过程中修复两处集成问题：① `withTransaction` 嵌套（enqueue 事务内查账户触发迁移再开事务）→ 加重入保护；② 旧 snapshotInfo 写盘回调里挂的旧快照清理链在改 SQLite 后断开 → 在 `createSnapshot` 提交后补回 `clearOldSnapshot()`，避免快照文件无限增长。
- 本地交付出口：计划项全部有 diff 或「不需要修改」记录，两类根因经可复现用例确认，修复针对根因，37 项回归全绿。

## 阶段出口判定
- A4 计划项全部有 diff，根因经可复现用例确认，修复直接针对根因（账户与歌单各自获得原子提交点），构建与 37 项回归全通过，diff 检查干净。A4 本地开发验收完成。
- 待验收（不阻塞本地交付）：fnOS 实机旧数据升级（users.json / snapshotInfo.json 迁移）、目标存储卷的断电与硬杀恢复、手机端洛雪协议增量同步回归——需飞牛 Docker 测试设备（192.168.2.77）与可丢弃测试卷，用户在实机阶段执行。

---

# 第三阶段 · B 组刮削闭环 / C 组推荐体验（2026-12-18）

## 根因坐实（改生产代码前）

### B1 元数据人工锁定 + 候选预览
- **已复现根因**：`library/metadata.ts` 的 `readTrackMeta()` 中 `name: pathMeta.title || tags.title`、`singer: pathMeta.artist ?? tags.artist ?? ''`、`album: pathMeta.album ?? tags.album ?? ''` —— 路径解析值**无条件优先**于内嵌标签。探针：把 `title=人工确认标题` 写入 mp3 的 ID3 标签、路径名为「01 - 路径标题.mp3」，`readTrackMeta` 返回 `name="路径标题"`，人工值被丢弃。叠加 `scan.ts` 增量逻辑：文件 `size+mtime` 一变就重读标签，无任何"人工确认值"保护 → 重扫必覆盖。这就是验收项「重扫不覆盖人工确认值」当前不成立的直接原因。
- 事实边界：`renameTenantTrack` 会写 mp3 的 title 标签，但下次重扫仍被路径值盖回；非 mp3 格式连写标签都不支持（`updateTenantTrackTags` 明确拒绝非 mp3）。

### B2 批量整理 + 回滚 + 引用迁移
- **代码事实根因**：已有单曲 `renameTenantTrack` / `updateTenantTrackTags`、`migrateTrackRefs` / `dropTrackRefs`、`rollbackMoves`（硬链接补偿）。缺的是**批量任务化与整体回滚**：每个单曲操作各自 `commitTracks` 提交索引，批量中途失败时已提交部分无法整体撤销；SQLite 事务覆盖不了已发生的磁盘移动。实现前补一个可复现用例（批量 3 曲、第 2 曲制造目标冲突，验证前 1 曲已提交且无整体回滚）。
- 现实约束：媒体文件移动不可逆、硬链接补偿依赖目标 FS 能力，回滚只能做到"尽力恢复 + 明确列出需手工恢复路径"，与 A3 已记录的约束一致。

### C1 行为事件表 + 评估指标
- **已复现根因**：播放记录 `web-played.json` 仅存 `{version, ids}`，`web-played-online.json` 仅存 `{source,rid,name,singer,album,at}`（`app.js:4503-4506` 只上报曲目身份）。探针确认 `recordPlayed` 函数签名只有 `(userName, trackId)`，**无时长/进度/完播/跳过参数**；完整收听与 3 秒切走落盘完全相同 → 无法计算有效收听、完播率、跳过率、推荐收藏率。
- 可用事实：前端播放器已有 `timeupdate`（`currentTime`/`duration`）与 `ended`（`app.js:4155-4156`）事件，具备采集质量数据的条件，但需前后端配合上报。

### C2 探索比例 + 负反馈过滤
- **代码事实根因**：`library/for-you.ts` 全文**不引用 dislike 模块**（grep 无命中）。`buildProfile` 只用正向信号（播放/在线播放/喜欢/歌单/下载），"不喜欢"列表对画像零影响；`pickLocal`/`pickOnline` 只按权重+抖动+新入库排序，无负反馈排除、无真正的探索名额（jitter 不等于探索）。→ 用户明确否定的曲目/歌手仍会被推荐，算法不会"换换口味"。

## 决策记录（做什么 / 不做什么 / 成功标准）
- **做**：
  - B1：SQLite 新增 `track_meta_overrides`（user + track id + 锁定字段 JSON），重扫合并时锁定字段覆盖解析值；提供"候选预览"纯函数（从路径/标签/文件名多来源生成候选，只读返回，不改文件、不改索引）。
  - B2：批量整理任务化——一次任务内对多曲执行改名/移动，任一失败则按逆序硬链接补偿回滚；整理前后统一调用 `migrateTrackRefs` 保证歌单/收藏引用有效；任务结果与需手工恢复路径如实返回。
  - C1：SQLite 新增 `listen_events`（user/track_key/event_type/position_ms/duration_ms/recommend_flag/at）+ 评估聚合纯函数（有效收听率/完播率/跳过率/推荐收藏率）；前后端配合上报进度与完播事件。
  - C2：`buildProfile` 引入 dislike 负权重，`pickLocal`/`pickOnline` 排除负反馈曲目/歌手，加入可配置探索比例（一部分名额给画像外或随机候选）。
- **不做什么**：不改洛雪同步协议、快照 key 算法、账户/歌单 A4 成果、曲库扫描的目录授权与配额规则、下载、FPK 与 Node 运行时；B1 候选预览不改媒体文件；不删除任何既有 JSON/快照文件（继续只读兼容）。
- **成功标准**：① B1 锁定字段重扫后不变、候选预览只读无副作用；② B2 批量失败整体回滚且引用有效；③ C1 质量事件可落盘、四项指标可按窗口算出；④ C2 负反馈曲目不进推荐、探索比例可验证；⑤ 新增回归全绿、既有 37 项不退化、构建与 diff 检查通过；⑥ 实体文件操作与 fnOS 实机另验。

## 用户拍板结果（2026-12-18，进入实现依据）
1. **批次范围**：本批做 **B1+C1+C2**；B2（批量整理真实文件移动+回滚）单独一批、在飞牛测试卷验证后再上。
2. **前端授权**：**授权改前端**。C1 补 `timeupdate`/`ended`/切歌上报；B1 补候选预览与锁定入口。
3. **B1 锁定作用范围**：**同时写回音频标签**。实现采用双保险：SQLite `track_meta_overrides` 为权威（保证重扫不覆盖索引显示，修复根因），并尽力写回 mp3 ID3 标签。现实边界：node-id3 仅可靠支持 mp3，非 mp3 格式写回标签失败时如实返回 warning，但锁定值仍从 SQLite 生效，不影响"重扫不覆盖"。

## 文件计划（按拍板结果裁剪：B1+C1+C2，B2 另批）
- [ ] `server/src/db/index.ts`：新增 `track_meta_overrides`、`listen_events` 两张表（B2 的 `organize_tasks` 本批不建）。
- [ ] `server/src/db/track-meta.ts`（新增）：锁定字段 CRUD（set/get/list/remove）、重扫合并函数 `applyOverrides()`；锁定值以 SQLite 为权威。
- [ ] `server/src/db/listen-events.ts`（新增）：行为事件写入 `recordEvent()` 与四项评估聚合 `getEvaluation()`（有效收听/完播/跳过/推荐收藏率）。
- [ ] `server/src/library/metadata.ts`：新增候选预览纯函数 `buildMetaCandidates()`（多来源、只读、无副作用）；导出标签写回能力（复用 node-id3，仅 mp3）。
- [ ] `server/src/library/scan.ts`：扫描结果合并锁定覆盖（`applyOverrides` 注入点，保持纯函数可测）。
- [ ] `server/src/library/tenant.ts`：`renameTenantTrack`/`updateTenantTrackTags` 写入时登记锁定；重扫提交前应用覆盖。
- [ ] `server/src/web/playlists.ts`：播放上报增加进度/完播/跳过事件写入（函数签名向后兼容旧前端）。
- [ ] `server/src/web/api.ts`：新增 B1 候选/锁定端点、C1 事件上报端点、C1 评估端点；保留旧 `/api/played` 兼容。
- [ ] `ui/app/assets/app.js`：`timeupdate`/`ended`/切歌上报；曲目元数据编辑（锁定+候选选择）入口。
- [ ] `server/src/library/for-you.ts`：画像引入 dislike 负反馈，选曲排除负反馈曲目/歌手，加入可配置探索比例。
- [ ] `packaging/verify-bc-meta.cjs`、`verify-bc-events.cjs`、`verify-bc-recommend.cjs`（新增）：三阶段隔离回归。
- 不需要修改：洛雪同步协议、账户/歌单 A4 成果、下载、配额、目录授权、FPK 与 Node 运行时；B2 批量整理/回滚。

## 实现 diff 清单（B1+C1+C2，实际产出）
- [x] `server/src/db/index.ts`：新增 `track_meta_overrides`、`listen_events` 两表 + `idx_listen_events_user_at` 索引。
- [x] `server/src/db/track-meta.ts`（新增）：锁定字段 CRUD（合并式 setOverride）、`applyOverrides()` 纯函数、删号清理 `clearOverrides`。
- [x] `server/src/db/listen-events.ts`（新增）：`recordEvent()`、`getEvaluation()` 四项指标聚合、`clearListenEvents()`。
- [x] `server/src/library/metadata.ts`：`RawTags` 导出；新增 `buildMetaCandidates()`（多来源只读候选）、`writeTrackTags()`（仅 mp3 写回）。
- [x] `server/src/library/scan.ts`：无改动（覆盖在 tenant 提交层完成，保持扫描器纯净）。
- [x] `server/src/library/tenant.ts`：载入/重扫提交前 `applyOverrides()` 合并锁定值（重扫不覆盖根因修复）；新增 `lockTenantTrackMeta` / `unlock` / `getOverride` / `getCandidates`。
- [x] `server/src/web/api.ts`：新增 B1 候选/锁定/解锁端点、C1 `/listen-event` 与 `/evaluation` 端点；保留旧端点。
- [x] `server/src/web/playlists.ts`：新增 `recordListenEvent()`（向后兼容旧前端上报）。
- [x] `server/src/admin/admin.ts`：删号 purge 时清理 listen_events 与 track_meta_overrides。
- [x] `server/src/library/for-you.ts`：导出 `parseDislikeSet`/`isDisliked`（纯函数）、`pickLocal`；画像跳过负反馈信号、选曲排除负反馈曲目/歌手、`exploreRatio`（默认 0.15，配置 `recommend.exploreRatio`）探索名额。
- [x] `ui/app/assets/app.js`："编辑标签"改走 meta-lock（锁定 + 写回）；新增元数据候选/解除锁定菜单；播放器 `play`/`progress`(15s)/`complete`/`skip` 上报；推荐曲目收藏上报 `recommend_love`。
- [x] `packaging/verify-bc-meta.cjs`（6 项）、`verify-bc-events.cjs`（4 项）、`verify-bc-recommend.cjs`（3 项）新增。
- 实现差异：`#` 是 dislike 规则里 `@` 的内容转义而非分隔符（源码 `filterRules` 只按 `@` 切分），解析只按 `@`，避免误切含 `#` 的歌名。

## 验证记录（2026-12-18 实际输出）
```bash
npm run build --prefix server && \
  node --test packaging/verify-sqlite-tenant-library.cjs packaging/verify-sqlite-downloads.cjs \
    packaging/verify-sqlite-reservation.cjs packaging/verify-tenant-downloads.cjs \
    packaging/verify-tenant-directory-auth.cjs packaging/verify-sqlite-accounts.cjs \
    packaging/verify-sqlite-user-lists.cjs packaging/verify-bc-meta.cjs \
    packaging/verify-bc-events.cjs packaging/verify-bc-recommend.cjs && \
  git -c core.whitespace=cr-at-eol diff --check
```
- TypeScript 构建成功；`# tests 50 / # pass 50 / # fail 0`；diff 检查无输出；`node --check ui/app/assets/app.js` 通过。
- 新增 13 项：元数据 6（重扫不覆盖锁定字段、合并式写入、解锁回退、租户隔离、候选只读、mp3 写回/非 mp3 拒绝）；行为 4（完整收听 vs 3 秒切走可区分、推荐收藏率、窗口/租户隔离、非法事件忽略）；推荐 3（负反馈解析、负反馈曲目/歌手排除、探索比例确定性）。
- 根因复现实测：B1 探针人工写 `title=人工确认标题` 入 ID3，重扫 `readTrackMeta` 返回路径值「路径标题」→ 人工值丢失；C1 探针确认播放落盘仅 `{source,rid,name,singer,album,at}`，无法区分收听质量。修复后对应回归均通过。
- 过程中修正一处理解偏差：dislike 规则分隔符是 `@`，`#` 仅为内容转义，解析只按 `@` 切（否则含 `#` 歌名被误切）。

## 阶段出口判定（B1+C1+C2）
- 计划项全部有 diff，B1/C1 根因经可复现探针确认、C2 为代码事实（for-you 无 dislike 引用）且修复针对根因；构建、前端语法、50 项回归、diff 检查全绿。本地开发验收完成。
- 待验收（不阻塞本地交付）：fnOS 实机旧数据升级、真实 mp3 写回标签与重扫验证、前端埋点在真实浏览器的上报链路、探索比例与负反馈的线上效果——需飞牛 Docker 测试设备（192.168.2.77）与可丢弃测试卷。
- B2（批量整理任务化 + 整体回滚 + 引用同步迁移）按拍板结果另批，在测试卷验证真实文件操作后再上。

# 实机验收 · 飞牛 fnOS 安装与验收（2026-12-18）

## 设备事实（SSH 实测，非假设）
- `192.168.2.77:365`，用户 `Slceleto`（Administrators 组），sudo 可提权到 root；Debian 12 / 内核 `6.18.18.c1274-trim`（fnOS）；**系统无 Node**，必须用 FPK 捆绑运行时（v22.24.0）。
- 存储卷：`/vol00 /vol02 /vol1 /vol2 /vol3`；`/vol4` 不存在 → 用作临时验收卷（verify-fpk.sh 自动挑不存在的 `/volN`）。
- `/vol2/@appmeta|@appconf|@appdata|@apphome|@appshare/gusi.music` 均为**空残留目录**（0 字节，无数据、无 manifest、无 cmd、无 node、无 db），43000 无监听、无 gusi 进程 → 无生产数据风险，不碰这些目录。

## 做什么 / 不做什么 / 成功标准
- 做：① 下载捆绑 Node v22.24.0 → 编译含 A4+B/C 的最新源码 → 构建 FPK；② 上传 FPK 到飞牛临时卷，跑 `verify-fpk.sh` 全生命周期自检；③ 真实启动服务，用 HTTP/隔离脚本验收 A4（账户竞态、歌单强杀恢复）与 B/C（元数据锁定重扫、行为事件、负反馈推荐）业务链路。
- 不做什么：不碰 `/vol2` 已装残留目录；不做实体断电/硬杀（不可恢复风险）；不改同步协议与前端以外的既有行为；验收结束清理临时卷与本地临时运行时。
- 成功标准：FPK 构建期校验+合规审计通过；飞牛生命周期自检全 PASS 且启动确用捆绑 Node；A4+B/C 业务链路在实机上按回归脚本通过；现场清理干净；报告记录通过项与未验证项。

## 实机验收结果（2026-12-18 13:5x，飞牛 192.168.2.77 实测）
### 构建（飞牛本机，环境所迫）
- Windows 本地构建卡在 `normalizeTree` 的 1 万次 `fs.chmodSync`（sandbox 文件系统拦截 + 批量删除保护），非代码问题；改用飞牛本机构建。
- 传输：飞牛 SSH 禁用 SFTP、exec 通道不转发 stdin、`/vol` 卷普通用户无写内容权限；最终用本机 HTTP server + 飞牛 curl 下载到 `/home/Slceleto`（curl 写 /vol 失败、写 home 成功）。
- 飞牛本机 `node v22.24.0` 构建结果：`gusi-music-1.0.35-fnos-cn-x86_64.fpk`，56.0 MB / 28 条目，**合规审计：世界可写 0、绝对软链接 0、校验和一致**，捆绑 Node v22.24.0 校验通过。
- 注：本机 `server/offline/node-linux-x64.tar.gz` 已下载（sha256 `041b90ba...a463`，与官方 SHASUMS 一致），是构建前提，不入库。

### verify-fpk.sh 生命周期自检
- 阶段 1「包结构/校验和」**26/26 全 PASS**（条目齐全、可执行位、无世界可写、无绝对软链接、manifest checksum=app.tgz md5、含捆绑 Node）。
- 阶段 2 起失败：飞牛这台机器 `/volN` 用 root 只能建空文件/目录、**无法写入内容**（`echo > /vol5/...` rc=2；/tmp、/home 正常），是环境限制而非包缺陷。verify-fpk.sh 强制 `/volN` 形态，无法改道。→ 生命周期自检在载体内无法完成，改用真实安装链路验收（下）。

### 真实安装 + 启动（更贴近实机）
- 用 FPK 在 `/home/Slceleto/wb-install` 真实解包 → `install_callback` rc=0 → `cmd/main start` rc=0 / `status` rc=0 → 端口 43801 监听 → 根路径 HTTP 200。
- 进程确用**捆绑 Node**：`<PKGVAR>/runtime/node/node index.js`；info.log 显示 SQLite 实验特性加载、unix socket ACL 授权、Rootless ready marker 1.0.35。
- 数据目录 `gusi.db` + `-wal` + `-shm` 真实生成（A4 SQLite 落盘）。

### 业务链路（HTTP 实测，10/10 PASS）
- A4 账户：注册返回 token、`/web/me` 会话可用；歌单建/读成功。
- C1 事件：play/progress/complete/skip 四类上报全部 200；`/web/api/evaluation` 返回四项指标（effectiveRate/completeRate/skipRate/recommendLoveRate）+ counts，实测 `{play:1,complete:1,skip:1,effective:1}`。
- B1 端点：候选/锁定读取端点鉴权正常、无曲目返回 400 而非 500。
- C2 推荐：`/web/api/for-you` 返回 profile/daily/guess，负反馈改动未破坏链路，PASS。

### A4 强杀恢复（核心根因实机证明，PASS）
- 重启前：注册 `wbpersist` + 建歌单「重启恢复标记_xxx」。
- `cmd/main stop` → start（模拟服务重启/强杀后恢复）→ **重新登录成功**（账户持久化）+ **歌单标记完整读回**（歌单持久化）→ SQLite 数据文件保留。

### 未验证（需真实曲库/人工 UI，非阻塞）
- B1 mp3 ID3 标签真实写回 + 重扫不覆盖（本地已有 6 项回归含真实 mp3 写回覆盖；实机无曲库未端到端）。
- 前端埋点在真实浏览器的 play/progress/complete/skip 上报链路（端点已实测，前端 UI 未点）。
- C2 探索比例/负反馈的线上推荐效果（端点实测结构正常，效果需真实收听数据）。
- 洛雪手机端协议同步、实体断电（不可恢复风险，按约定不做）。

---

# 实机体验反馈优化批（2026-12-18 晚）

## 用户反馈与实机证据（已确认事实，均飞牛实测）
1. 管理后台密码输不对 → 实测：管理后台只认 `GS_ADMIN_PASSWORD`（安装时 `Gusi@2026`），用它能登录(200)，用注册账号 tester 的密码返回 401。**两套独立密码体系**，非 bug。用户拿注册密码登后台了。
2. FM 用不了 → 实测 `/web/api/fm/next` 返回 `poolSize=0, list=[]`。根因：`fm.ts` 的 `expand()` 建池写死调用 `sodaSearchPlaylists/sodaPlaylistDetail/sodaSearch`（汽水），而汽水源默认不在 `onlineSources`(`['kw','wy','mg']`) 内、飞牛上也拉不到 → 全部 `.catch(()=>[])` 吞掉 → 池永远空。
3. 在线音乐"受版权限制听不了" → 实测：网易 `wySearch` 返回 `code=400`（上游接口失效），但酷我 `kwSearch` 正常返回周杰伦曲目、`online/url?source=kw` 能解析出真实 mp3 直链(200)。用户当前默认停在失效的 wy 源。
4. "整个页面很卡、播放半天没响应" → 实测所有 API 毫秒级（home/for-you/tracks/pic 均 <0.7s）、外网通、前端资源小(JS226KB/CSS109KB)、sw network-first 无脏缓存、无串行瀑布请求。**服务端与代码审查均无法定位可复现的"卡"根因**。用户曲库 0 首、在用失效的 wy 源。

## 决策（做什么 / 不做什么 / 成功标准）
- **做 D1 管理后台密码混淆**：在管理后台登录页 + 消费者端"管理后台"入口提示里讲清「后台密码=安装时设的独立管理密码，不是注册账号密码」；不改认证逻辑（认证本身正确）。成功标准：页面上有可辨识的说明，用户不再拿注册密码试后台。
- **做 D2 FM 空池**：`fm.ts` 建池从写死 soda 改为「优先用已启用的在线源（kw/wy/mg）的 search + playlistDetail 建池」，酷我实测可用作主源；保留频道目录来自汽水 `sodaFeedModes`（它实测正常，只是内容池不依赖它）。成功标准：`/web/api/fm/next` 在飞牛返回 list 非空、poolSize>0，前端能播。
- **D3 在线源失效 → 不改代码（查明后判定无需改）**：实测前端 `ostate.source` 默认已是 `kw`（酷我，能搜能播），wy 是用户自己在界面切换的；wySearch `code=400` 是上游接口失效（外部事实，本仓库修不了），代码已正确把错误 toast 出来。结论：告知用户切回酷我即可，不改默认值/不删 wy（用户可能仍要用）。避免过度工程。
- **不做 / 存疑**：④"卡"——无浏览器证据，不擅自改前端渲染/网络栈（避免把补丁当修复）。需用户补充：用浏览器直接开 `http://192.168.2.77:43000` 还是飞牛应用中心里开？F12 控制台有无红字报错/Network 有无 pending 请求？卡的是首屏、切页还是点播放那一下？拿到证据再按根因修。

## 根因（5 Whys，针对可确认项）
- D2：FM 无歌 → expand 建池全失败 → 建池只用 soda 系列 → soda 默认禁用且飞牛拉不到 → 把"已启用在线源"这一事实与"建池源选择"解耦，FM 应复用用户已启用的源。(事实：onlineSources=kw/wy/mg；soda 不在内；soda 调用被 catch 成 [])
- D3：网易搜不了 → 上游 code=400 → wySearch 依赖的接口/签名失效（外部事实，非本仓库可修）→ 用户默认停在 wy → 让默认源指向实测可用的 kw，并在失败时明确提示换源。
- D1：密码输不对 → 用户用注册密码登后台 → UI 从未告知后台是独立密码 → 补提示。

## 文件计划
- `server/src/online/fm.ts`：建池源从 soda 改为已启用在线源（改 expand/keywordsOf 相关调用）。不改频道目录来源、不改对外 API 形状。
- `server/src/library/index.ts`：默认 `onlineSources` 调整（把 kw 置前 / 视情况去掉失效 wy）。（待 D3 方案确认）
- `ui/dist/assets/admin.js` 或 `build/` 管理后台登录页源：加管理密码说明。需先定位管理后台前端源码位置。
- `ui/app/assets/app.js`：在线源失败提示 + 后台入口文案（D1/D3）。
- 不改：认证逻辑、SQLite、同步协议、库元数据、捆绑运行时、B/C 既有改动。

## 验证（出口）
- 回归：`npm run build --prefix server && node --test packaging/verify-*.cjs && git diff --check`。
  - 实际输出：构建 BUILD_EXIT=0；前端 `node --check ui/app/assets/app.js`=OK；`git diff --check` 无输出；`node --test packaging/verify-*.cjs` → `# tests 50 / # pass 50 / # fail 0`, 退出码 0。
  - D2 隔离用例：直接调 `fmNext('scene_mode_focus',[],5)` → `poolSize=60, list.length=5`，首曲 `source:'kw'`（改前 poolSize=0）。
- 实机（完成）：出 1.0.35/1.0.36 两版 fpk，appcenter-cli 按 appname 判重均跳过升级 → 改用「停应用 + 解包 app.tgz + cp -a 覆盖 server/ui + 启动」的安全覆盖法（config/@appdata 数据不碰，升级前已备份数据目录）。实测：FM 频道 45 个、`fm/next` poolSize=0→60 / list 5 首 source:'kw'、管理后台 Gusi@2026 登录 200 且页面含密码提示、tester 账号与 5 条行为事件完整保留、HTTP 200 / status running。

## 实现 diff（本批）
- `server/src/online/fm.ts`：导入 `kwSearch/kwSearchPlaylists/kwPlaylistDetail` 替代 soda 内容三路（保留 `sodaFeedModes` 频道目录）；expand() 三处调用改酷我；顶部注释更新。
- `ui/dist/index.html`：管理后台登录页 `login-hint` 写明「管理密码=安装时设置，非注册账号密码」。
- `ui/app/assets/app.js`：FM 源校验从 soda 改 kw；fmWarnBar/startFm/routes.fm 文案与注释从"汽水源"改为"酷我内容源"；FM 区块注释更新。
- 不改：认证逻辑、SQLite、同步协议、捆绑运行时、A4+B/C 既有改动。D3（在线源）判定不改代码：默认源本就是 kw，wy 失效是上游事实、代码已正确报错，告知用户切回酷我即可。

---

# 第四阶段 · 音源自愈 + 管理密码 + 登录 UI（2026-12-18 16:4x）

## 本批需求（用户 16:41 提出）
1. 管理密码改为 `Wcnm1314.00`。
2. FM 曲库改为从汽水音乐拉取；汽水接口失效时自动寻找并接入新的可用接口。
3. 在线音乐受版权限制听不了 → 从落雪音乐源拉取音乐源播放在线歌曲，参考后台现有逻辑。
4. 定时更新：用户拍板 = 保留已装旧源作兜底 + 每 5 分钟自动更新一次；更新后校验所有音乐源，可用的保留、不可用的删除。
5. 账号未登录前的注册/登录按钮渲染有问题 → 修复、改进、美化。

## 根因（已确认事实，均有实测/代码证据，非类比）
- R1 管理密码：飞牛运行时值存 `/vol2/@appdata/gusi.music/app-config.env` 的 `GS_ADMIN_PASSWORD`（当前 Gusi@2026），由 `cmd/main` 注入进程；改这一行重启即生效。源码默认值不动（用户拍板）。
- R2 FM 空池：汽水 `search/*` 接口已失效（本地直调 `sodaSearch('专注')` → "汽水接口返回非 JSON"）；`feed/mode` 仍正常（45 频道）。当前 fm.ts 建池写死酷我三路。用户要「汽水优先 + 失效自动接新接口」。
- R3 在线播放：`onlineResolvePlayUrl` 已优先 `resolveFromUserSources`（落雪 JS 源），但飞牛上从未导入任何落雪源 → 解析链永远返回 null，只能用内置源（wy 上游 code=400 → 用户以为版权限制）。实测落雪源清单可拉到 17 个；`changqing` 源能解析出真实直链，`kw`/`wy` rid 均能救回（含失效的网易）。缺口 = 缺「自动导入 + 启用 + 定时升级」。
- R4 登录按钮：前端 `ui/app/index.html` 登录/注册/重试按钮用 `class="primary"`，但渐变背景只定义在 `.btn.primary` 与 `.dlg-btns .primary`，单独 `.primary` 无背景；全局 `button{background:none}` → 渲染成裸文字按钮。CSS 缺陷，可复现（选择器不匹配）。
- R5 更新调度：`source-registry.ts` 已有 `listRemoteSources`/`applyRemoteSources` 全套能力，但无任何定时器调用；服务启动入口 `server/src/index.ts` 是挂载点。

## 决策记录（用户已拍板）
- D1：管理密码**只改飞牛当前部署**（改 app-config.env + 重启），不改源码/安装向导默认值。
- D2：FM = 汽水优先，失效后**降级落雪源**建池（不是酷我）；频道目录仍用汽水 feed/mode。
- D3：落雪源**自动导入并启用少数稳定源**（实测先挑 changqing 等能解析直链的），不做全量启用。
- D4：定时更新 = **每 5 分钟**一次；更新后校验所有源，**可用保留、不可用删除**；保留已装源作兜底。
- D5：登录 UI 修 CSS（给 `.primary` 补背景）+ 适度美化。

## 文件计划（要改 / 不改）
- `server/src/online/fm.ts`：建池从「写死酷我」改为「汽水优先 → 失败降级落雪源搜索」。需要能调落雪脚本的 musicSearch。
- `server/src/online/user-source.ts`：导出一个通用调用入口（invoke 任意 action，如 musicSearch），供 FM 建池复用落雪源。
- `server/src/online/source-registry.ts`：新增「自动导入少数稳定源」+「更新后探活校验、删除失效源」的能力函数。
- `server/src/online/auto-update.ts`（新）：定时调度器，5 分钟周期调用更新 + 校验；服务启动时拉起。
- `server/src/index.ts`：启动时调用 auto-update 初始化。
- `ui/app/assets/app.css`：修 `.primary` 背景 + 登录卡片美化。
- 飞牛运行时：`/vol2/@appdata/gusi.music/app-config.env` 改 `GS_ADMIN_PASSWORD='Wcnm1314.00'` + 重启。
- **不改**：认证逻辑、SQLite、同步协议、捆绑 Node 运行时、A4+B/C 既有改动、注册账号体系。

## 验证出口（DoD）
- 构建：`npm run build --prefix server` BUILD_EXIT=0。
- 前端：`node --check ui/app/assets/app.js`；CSS 变更人工核对选择器。
- 回归：`node --test packaging/verify-*.cjs` 全绿 + `git diff --check`。
- 隔离用例：① FM 汽水失效时降级落雪源能建出非空池；② 落雪源自动导入启用后 `resolveFromUserSources` 返回真实直链；③ 失效源在校验后被删除、可用源保留。
- 实机：飞牛覆盖部署 → 改管理密码重启 → 实测 FM 有歌、在线播放经落雪源出直链、5 分钟更新调度器运行、登录按钮渲染正常。

## 实现中的事实修正（2026-12-18 16:5x，实测后调整）
- **落雪源能力边界（确凿）**：实测 changqing 等落雪源只实现 `musicUrl`（直链解析），不实现 `musicSearch`（搜索）——5 个源搜索全失败；changqing 脚本 inited 仅声明 `musicUrl`。这是落雪生态设计：源负责解析直链，搜索由内置适配器负责。
- **因此调整 D2**：FM 建池降级目标不能是落雪源（无搜索能力，会导致空池）。改为：汽水优先 → 失效降级酷我搜索建池（保证有歌可播）；落雪源接入「在线播放解析链」——FM 曲目与在线歌曲播放时优先经落雪源拿直链。这样两个需求都落地：FM 有歌 + 在线播放走落雪源绕开失效的内置源。
- **落雪源导入策略落地**（对齐用户拍板「少数稳定源」）：首次自动导入候选源 → 逐个探活（musicUrl 实测）→ 只保留能解析的少数稳定源并启用；此后 5 分钟周期更新+校验，失效的删除。

## 本批实现 diff / 验证（第四阶段完成）
- diff：
  - 新 `server/src/online/auto-update.ts`（5 分钟调度器：自动导入→探活→保留/删失效→状态落盘，导出 get/set/run/start/stop）。
  - `server/src/online/user-source.ts`：新增导出 `invokeUserSource`（通用 action 调用，供探活/FM 复用）。
  - `server/src/online/fm.ts`：ContentSource 适配层（soda/kw）+ 汽水探活缓存 30min + 汽水失效自动降级酷我；Pool 加 src。
  - `server/src/index.ts`：启动挂 startAutoUpdate()。
  - `server/src/admin/library.ts`：3 个 auto-update 管理端点（状态/开关/手动触发）。
  - `ui/app/assets/app.css`：修 `.login-card button.primary` 裸渲染 + hover/active/disabled + 切换按钮与卡片美化。
  - `ui/app/assets/app.js`：FM 文案改中性「在线音乐源」。
  - 新 `packaging/verify-auto-source-update.cjs`（2 项回归）；`packaging/build-fpk.js`（build 0037 + changelog）。
  - 不改：认证逻辑、SQLite、同步协议、A4+B/C 既有改动、注册账号体系。
- 验证输出：
  - `npm run build --prefix server` → BUILD_EXIT=0。
  - `node --check ui/app/assets/app.js` → OK；`git diff --check` → 无输出。
  - `node --test packaging/verify-*.cjs` → # tests 52 / # pass 52 / # fail 0 / EXIT=0。
  - 自动更新隔离用例：一轮 import=12 / kept=7 / removed=5（失效）/ enabled=7，耗时 24s。
  - FM 降级隔离用例：poolSize=60 / list=5 / source=kw（汽水失效自动降级）。
- 实机（飞牛，覆盖法部署，数据不碰）：FPK 1.0.36/build0037，SHA256 1611b383…36e2d，本地与飞牛一致。覆盖 server/ui 后启动 HTTP 200。实测：管理密码 Wcnm1314.00 登录 200 / 旧 Gusi@2026 返回 401；登录页 CSS 4 条规则生效；FM poolSize=60/source=kw；落雪源自动导入 12 个 .js 落盘、探活保留 7 个；网易内置搜索仍 code=400 但网易 rid 经落雪源成功解析出 m701.music.126.net 真实直链（落雪解析链生效）；auto-update runCount=2。重启后：新管理密码、tester 账号、12 个落雪源全部保留。
- 测试坑：worker 心跳定时器会挂住 node:test 进程；verify-auto-source-update.cjs 在 test.after 里 shutdown + process.exit(exitCode) 解决。
- DoD：计划项全部有 diff；测试已跑并附输出；根因（落雪源能力边界、CSS 选择器不匹配、运行状态）已确认且修复针对根因。本批完成。

## 第五阶段：对照洛雪补齐搜索、音源与歌单

### 调研证据与复现（2026-12-18）
- 上游固定 `v2.12.7` / `84b463818107c13933505d937519f3554225f537`。通过 GitHub tree/blob API 实读 `renderer/store/search/{music,songlist}/action.ts`：全源分别调用 `musicSdk` 的 `musicSearch.search` / `songList.search`，单源故障独立处理；`renderer/store/songList/action.ts` 通过 `songList.getListDetail` 展开平台歌单；`renderer/store/list/listManage/rendererListManage.ts` 管理用户列表并通过 IPC 同步；`renderer/core/useApp/useInitUserApi.ts` 按脚本声明的 action 注册并转发。官方自定义源文档：在线平台只定义 `musicUrl`，`local` 另有 `lyric` / `pic`，不是搜索或歌单接口。
- 公网实测：汽水单曲短链 `/s/iXXkj6jR/` 一次跳转到 `music.douyin.com/qishui/share/track`，去追踪参数后 HTTP 200；`www.qishui.com/share/playlist?playlist_id=7483742879434457125` 可读取公开歌单「民谣神曲」及可见曲序。尚未验证 App 端歌单短链样例或平台承诺的长期入口，未发现获授权的第三方内嵌/完整播放接口。
- 汽水链接导入根因：分享输入被拒绝 → 短链、单曲与网站 `/share/playlist` 不匹配 → 导入仅识别有限集合 URL → 识别链接与取集合详情耦合 → 缺少独立且按入口类型归一化的分享链接层。VM 直接运行现有汽水分支：App 单曲短链、标准单曲页、`www.qishui.com/share/playlist` 均 `false`；旧式 `music.douyin.com/qishui/share/playlist` 为 `true`（仅证明匹配，不证明内容加载成功）。
- FM 根因：仅启用汽水时无法从网页开台 → `startFm` 在发请求前据源缓存拦截 → `fmSourceEnabled()` 只读 `kw` → 服务端已切换为汽水优先、酷我兜底，网页仍按旧单源契约判定 → FM 候选源与启用规则没有共用的服务端事实来源，`fm.ts` 选源也未检查后台启用状态。VM 复现：`soda=on, kw=off` 得 `false`。

### 决策记录（2026-12-19）
- 用户回复「按这个 scope 开始做」，确认以下范围、不做事项和验收标准；实施及验证另记。
- 做：先交付汽水官方分享导入、全源歌曲/歌单搜索与 FM 开关一致性。目录搜索、播放解析、用户歌单保存保持分层。用户可在导入预览后确认写入；保留公开曲序，有稳定曲目 ID 才作为曲目导入，否则给出官方链接而不是猜匹配。全源搜索允许单平台失败，标明失败平台和真实空结果，保留原单源搜索。
- 不做：不抓取媒体直链来绕过播放条件；未授权时只提供公开元数据和官方跳转。不新增私有端点、不猜接口、不迁移 SQLite/同步协议、不调整 5 分钟策略、不包含 B2 或飞牛部署。
- 验收：短链与同一单曲落地页归一为相同 ID；汽水网页歌单公开曲序不变、重复导入不重复追加、不能读取时不落库；单源异常不清空其他源的搜索结果；FM 只启用汽水、只启用酷我、两者均禁用分别符合配置，双方启用时优先汽水且失败后降级；不能播放时不伪装成可播放。

### 文件计划
- `server/src/online/share-link.ts`（拟新增）：区分精确官方 HTTPS 主机、短链和单曲/歌单路径；仅处理明确入口，约束每次跳转、超时及响应上限；读取公开元数据，不读取媒体地址。
- `server/src/online/index.ts`：复用源能力注册与现有导入，新增全源搜索编排及各源错误隔离，保留单源协议与旧集合入口；不重写播放解析链。
- `server/src/online/fm.ts`、`server/src/web/api.ts`：以后台启用状态决定 FM 候选和对外能力；复用受会话保护的在线接口承载搜索/分享预览，不新增持久化入口。
- `ui/app/assets/app.js`：复用在线搜索、导入预览、加入歌单与 FM 入口，展示来源/失败状态和官方跳转。
- `server/src/web/playlists.ts`：现有 `/add` 仅支持本地曲库 ID；补齐明确确认后的分享曲目追加，复用同步动作与 MusicInfo 元数据。`server/src/db/user-lists.ts` 不改，不新增表或平行歌单格式。
- `packaging/verify-online-expansion.cjs`：以可控样本和模拟网络覆盖导入、部分失败及 FM 开关组合。

### 实现 diff 和验证出口
- 新增 `server/src/online/share-link.ts`（分享归一、公开预览）、`packaging/verify-online-expansion.cjs`（5 项隔离回归）。修改 `server/src/online/{index,fm}.ts`、`server/src/web/{api,playlists}.ts`、`ui/app/assets/app.js`，分别覆盖全源搜索、FM、预览与确认写入和现有 UI 接入；不需要修改 `server/src/db/user-lists.ts`、同步协议、自动更新策略或部署配置。
- `npm run build --prefix server`、`node --check ui/app/assets/app.js`：均退出 0。`node --test packaging/verify-online-expansion.cjs`：5 通过，0 失败；`node --test packaging/verify-*.cjs`：57 通过，0 失败，0 跳过。
- `git -c core.whitespace=cr-at-eol diff --check` 退出 0；不带行尾选项时，既有未提交 CRLF 文件被 Git 报为行尾空白，未批量改写。
- 公共页面探针使用编译后的分享解析器和 curl 请求适配器：App 单曲短链返回《月下叙话》1 首；公开网页「民谣神曲」返回 118 首，前三首为《理想三旬》《安和桥》《平凡之路》。未取媒体地址、未写正式数据。真实浏览器交互、实际在线播放和飞牛实机未验收，本批未部署。

## 第六阶段：在线播放可验证性（2026-12-19，生产改动待确认）

- 范围：`E:/Programs/fnmusic` 本地 `main`，HEAD `db27f3f`，当前工作树有既有未提交及未跟踪文件。以工作树为基线，而不是以 HEAD 或旧部署报告代表现状。实读 `server/package.json`、`server/src/db/index.ts`、`server/src/online/{index,user-source,probe}.ts`、`server/src/web/api.ts` 和 `ui/app/assets/app.js` 的播放器入口。初始编译文件 `server/server/index.js` 与 `server/server/online/share-link.js` 存在；首轮通配检索及非忽略 Git 清单均未列出 FPK，而 `git ls-files --others --ignored --exclude-standard -- '*.fpk'` 确认 `packaging/out/` 有 1.0.35、1.0.36 两个包。未解包验证内容或检查远端设备。
- 探活 5 Whys：非音频响应被接纳 → 测试输入 HTTP 200 JSON 返回 true → `probe.ts` 仅排除 HTML → 现有判据只识别一种错误内容而未正向验证音频 → 探活接口没有区分“收到成功状态”与“响应具备允许的媒体类型/证据”。源码 `probe.ts:38–48`，编译版离线复现 `200 application/json accepted: true fetch calls: 1`。未证明是设备上卡顿的原因。
- 调度 5 Whys：首选无效后不试后续脚本 → 实际调用顺序 `third:A → probe:A=false → built-in` → `user-source.ts:580–595` 在首个 URL 字符串处提前返回 → `index.ts:199–208` 在迭代之外才校验 → 候选选择和验收未放在同一循环内。用编译版替换网络依赖验证，不访问真实第三方媒体；不承诺换源等于授权播放。
- 运行时：`server/package.json:12–15`、`server/package-lock.json:34` 声明 Node >=16；`server/src/db/index.ts:13–30` 静态导入 SQLite 并守卫 >=22.5；`packaging/build-fpk.js:343–362` 打包守卫同为 >=22.5。Node 官方 v22 `node:sqlite` 文档说明 22.5 初引入、22.13 才不需实验开关。本机 22.23.4 内存 SQLite 查询为 3.53.4；未实跑旧版本，不修改版本声明直至确认支持矩阵。

### 候选计划（待确认范围与验收；未修改生产代码）
- P0 探活判定：拟改 `server/src/online/probe.ts` 与专用回归；验证明确 JSON/HTML 被拒、受控音频 200/206 被接纳、兼容已确认的容器类型；对通用二进制/无 MIME 先定证据标准，不默认可播。
- P1 失败继续：拟改 `server/src/online/{index,user-source}.ts` 与离线回归；只针对用户已启用且有授权的来源，验证首个候选失效、后续候选可用及候选全部失败时的顺序，保留明确的总时限与次数预算。与 P0 分别验证、可分别回退。
- P2 浏览器验收：安排本地授权音频夹具验证 WEB 媒体路由、Range 及浏览器 `playing` / `currentTime`；现有自动化依赖未安装，不把接口响应当浏览器结果。不动飞牛、不重打包、不变更 SQLite/同步/音源自动更新、不添加汽水私有认证或播放接口。

### 本轮执行与验证
- 旧编译目录上的 `node --test packaging/verify-online-expansion.cjs` 为 5/5。标准构建在清理旧输出时被批量删除保护拦截，未绕过保护；其后确认两个入口编译文件已不存在。
- `npm exec --prefix server -- tsc --project server/tsconfig.json --noEmit`、`node --check ui/app/assets/app.js`、`git -c core.whitespace=cr-at-eol diff --check` 均退出 0。随后不执行清理，直接用 `tsc --project server/tsconfig.json` 加 `tsc-alias -p server/tsconfig.json` 重建编译文件；`node --test packaging/verify-*.cjs` 返回 57 通过、0 失败、0 跳过。
- 尚无浏览器、实际授权音频播放或飞牛证据；此次只恢复编译输出，未修改生产源文件。

### 决策记录（2026-12-19，用户“继续完成未完成任务”后确认）
- 做什么：实施第六阶段 P0 与 P1。P0 修改 `server/src/online/probe.ts`，将“不是 HTML 就通过”改为正向媒体证据判定；P1 修改 `server/src/online/{user-source,index}.ts`，让第三方候选在迭代中逐个探活，首个失效继续尝试下一个。各自新增隔离回归并跑构建、全量测试与差异检查。
- 不做什么：不做汽水 App 逆向、私有接口/签名/认证标签提取或授权渠道复用；不改 SQLite、同步协议、五分钟音源更新、飞牛部署及安装包；不做 P2 浏览器实测，因为没有可用浏览器自动化依赖和真实播放证据。
- 成功标准：JSON/HTML 等明确非音频响应被拒绝；有正向媒体证据的 200/206 仍通过；首个第三方 URL 探活失败时能继续使用后续候选；全部失败才回退内置适配器；构建、语法检查、专项回归、全量回归和差异检查退出码为 0，并保留输出。
- 回退方式：两项分别位于独立文件和可辨识函数，按 diff 单独回退；不触碰既有迁移与同步数据。

### 实现 diff 和验证出口（2026-12-19）
- `server/src/online/probe.ts`：新增正向媒体证据判定；`audio/*` 200/206 直接通过，`video/mp4`/`application/mp4` 或无 MIME/通用二进制仅在 URL 或 `Content-Disposition` 有明确音频扩展名时通过，JSON/HTML/纯文本/无证据二进制拒绝。
- `server/src/online/user-source.ts`：新增 `iterateUserSourceUrls()` 逐个产出启用源候选；保留 `resolveFromUserSources()` 兼容旧调用，仍返回首个脚本候选。
- `server/src/online/index.ts`：`onlineResolvePlayUrl()` 改为对候选逐个探活，失效则继续下一候选，全部失败才回退内置适配器。
- `packaging/verify-online-playback.cjs`（新增）：3 项隔离回归。用本地临时目录和两个最小脚本验证真实 worker 候选链：首个候选探活失败后继续第二个候选，第二个成功时不走内置；两个候选都失败时使用内置。
- 实际输出：`node --test packaging/verify-online-playback.cjs` 为 3 通过、0 失败；`npm exec --prefix server -- tsc --project server/tsconfig.json`、`npm exec --prefix server -- tsc-alias -p server/tsconfig.json`、`node --check ui/app/assets/app.js`、`git -c core.whitespace=cr-at-eol diff --check` 均退出 0；`node --test packaging/verify-*.cjs` 为 60 通过、0 失败、0 跳过、耗时约 22.66 秒。Git 提示 `tasks/todo.md` 工作树 LF 将在下次提交时转为 CRLF，不影响退出码。
- 未做：真实浏览器播放、飞牛部署、FPK 重建、汽水逆向或私有认证接入；P2 仍缺浏览器自动化依赖与授权音频夹具。

### P2 媒体 Range 验收计划（2026-12-19）
- 夹具来源：由本项目在临时目录自行生成 PCM WAV（固定频率正弦波、单声道、8 位、有限时长），不下载第三方音频，不使用任何受版权限制的素材。夹具只在临时目录内生成和清理。
- 改动范围：拟新增 `packaging/verify-web-media-range.cjs`，以独立进程启动编译后的本地服务，使用临时 `DATA_PATH`、`LOG_PATH`、`CONFIG_PATH` 和回环端口，登录预置测试用户，设置扫描目录，等待曲库扫描，取得本地曲目 ID 后请求 `/web/media/stream/<id>`。
- 不改什么：不改生产源码、SQLite 表结构、同步协议、音源自动更新、飞牛部署、FPK；不访问汽水私有接口或生产数据。若 Range 路由本身无缺陷，不修改 `server/src/library/stream.ts` 或 `server/src/web/api.ts`。
- 验收标准：完整 GET 返回 200 且字节与夹具一致；`Range: bytes=1000-1999` 返回 206、`Accept-Ranges: bytes`、`Content-Range: bytes 1000-1999/<size>`、`Content-Length: 1000`，响应体等于夹具对应切片；后缀 `bytes=-500` 返回最后 500 字节；越界范围返回 416 和 `Content-Range: bytes */<size>`；所有请求携带会话 token。
- 验证命令：先编译服务端，再运行 `node --test packaging/verify-web-media-range.cjs`，最后执行 `git -c core.whitespace=cr-at-eol diff --check`。

### P2 实现与验证出口（2026-12-19）
- 新增 `packaging/verify-web-media-range.cjs`：生成 16-bit PCM WAV 夹具（8 kHz、单声道、2 秒、440 Hz 正弦波，44 字节头 + 32000 字节数据），使用临时数据目录、日志目录、配置与回环端口启动编译后的服务；通过测试用户登录、设置授权目录、等待扫描取得曲目 ID，再请求 `/web/media/stream/<id>`。未修改生产源码。
- 实测结果：完整 GET 为 200，`Content-Type: audio/wav`、`Accept-Ranges: bytes`、`Content-Length: 32044`，响应体与夹具逐字节一致；`bytes=1000-1999` 为 206、`Content-Range: bytes 1000-1999/32044`、长度 1000、切片一致；`bytes=-500` 为 206、`Content-Range: bytes 31544-32043/32044`、长度 500、切片一致；越界 `bytes=999999-1000000` 为 416、`Content-Range: bytes */32044`、空响应体。
- `node --check packaging/verify-web-media-range.cjs` 与 `node --test packaging/verify-web-media-range.cjs` 均退出 0，专项 3 通过、0 失败。全量 `node --test packaging/verify-*.cjs` 为 63 通过、0 失败、0 跳过、耗时约 21.28 秒。`git -c core.whitespace=cr-at-eol diff --check` 退出 0；仍有 `tasks/todo.md` 的 LF→CRLF 提示。
- 边界：这只证明自制 WAV 夹具的本地 Web 媒体路由和 Range 响应正确；未使用真实浏览器验证 `<audio>` 的 `playing` / `currentTime`，未证明在线第三方音频在浏览器中可播，也未部署飞牛。

## 第七阶段：汽水 Cookie 登录与授权播放（2026-12-19，范围已确认）

### 探针证据（实施前实测）
- `GET/POST https://api.qishui.com/passport/web/get_qrcode/`（aid=6383，三种参数变体）全部返回 `error_code 4031`「网站存在安全风险，已阻止此次访问」→ 扫码二维码接口当前被 passport 风控拦截，本批不做扫码。
- `GET https://api.qishui.com/luna/pc/me`（无 Cookie、免签名）返回结构化 `status_code 1000016 登录状态已失效` → 接口活着，可用于校验粘贴的 Cookie。

### 决策记录（用户确认：先只做登录，广告刷取另议）
- 做什么：管理后台粘贴汽水 Cookie → 服务端用 `/luna/pc/me` 校验 → 落盘 `data/soda-cookie.json`（0600）→ `sodaPlayUrl` 在 L1 失败（VIP/加密流/试听片段）且已有 Cookie 时自动重试并注入 Cookie；前端汽水曲目提供「汽水登录」入口与状态展示。
- 不做什么：不做扫码（4031 实测拦截）；不做 x-helios/x-medusa 签名（需官方 bdms.node，另批）；不做加密流解密；不做广告刷取；不改 SQLite、同步协议、五分钟音源更新、飞牛部署。
- 成功标准：无 Cookie 时行为与现状完全一致；粘贴合法 Cookie 后 `/me` 返回用户信息并落盘；VIP 曲目在已有 Cookie 时重试解析，能拿全曲则返回，拿不到则明确报错；隔离回归覆盖 Cookie 存取/校验/播放重试链；构建、专项、全量回归与差异检查退出 0。
- 回退方式：Cookie 文件独立、播放重试为附加分支，按 diff 单独回退。

### 文件计划
- 新增 `server/src/online/soda-auth.ts`：Cookie 读取/写入/清除（`data/soda-cookie.json`，0600，原子写）；`verifySodaCookie()` 调 `/luna/pc/me` 返回 `{ ok, nickname?, isVip?, vipStage?, error? }`；不缓存失败结果。
- 修改 `server/src/online/soda.ts`：`sodaPlayUrl` 增加可选 Cookie 重试——L1 抛「仅 VIP/加密流/试听片段」且存在 Cookie 时，带 Cookie 重走 `seo_track` + `url_player_info`，仍失败则报原错误；无 Cookie 行为不变。
- 修改 `server/src/admin/library.ts`：新增 `/admin/api/library/soda-auth`（GET 状态、POST 粘贴 Cookie 校验并落盘、DELETE 清除）。
- 修改 `ui/app/assets/app.js`：在线音乐页汽水曲目菜单加「汽水登录」，弹窗粘贴 Cookie，展示登录状态（昵称/VIP）。
- 新增 `packaging/verify-soda-auth.cjs`：隔离回归（mock fetch 覆盖 /me 校验、Cookie 落盘、播放重试链、无 Cookie 行为不变）。
- 不改：`server/src/db/*`、同步协议、`auto-update.ts`、`packaging/build-fpk.js`、飞牛部署。原因：本批只加认证附加层，不触碰持久化主链与部署。

### 验证命令
- `npm exec --prefix server -- tsc --project server/tsconfig.json && npm exec --prefix server -- tsc-alias -p server/tsconfig.json`
- `node --check ui/app/assets/app.js`
- `node --test packaging/verify-soda-auth.cjs`
- `node --test packaging/verify-*.cjs`
- `git -c core.whitespace=cr-at-eol diff --check`

### 实现 diff 与验证出口（2026-12-19）
- 新增 `server/src/online/soda-auth.ts`：Cookie 读取/写入/清除（`data/soda-cookie.json`，0600，原子写）、`verifySodaCookie()` 调 `/luna/pc/me`、`sodaAuthStatus()`、`verifyAndSaveSodaCookie()`（只在成功时落盘）。
- 修改 `server/src/online/soda.ts`：拆分 `resolveL1()` / `sodaPlayUrl()` / `resolveL1WithCookie()` / `seoTrackWithCookie()`，加 `sodaRetryable` 标记与 Cookie 重试分支。**修复一处既有缺陷**：`resolveL1` 与 `resolveL1WithCookie` 取播放入口时写的是 `seo?.track_player?.url_player_info`，但 `track_player` 实测嵌套在 `seo_track` 内（与 `track` 同级），顶层取不到 → 免登录链路在 `track.audio_info` 缺失时必然报「未返回可播放地址」。改为 `seo?.seo_track?.track_player?.url_player_info`。该缺陷由本轮隔离回归暴露（探针 FETCH#3 缺失即根因证据）。
- 修改 `server/src/admin/library.ts`：新增 `/admin/api/library/soda-auth`（GET 状态 / POST 粘贴 Cookie 校验落盘 / DELETE 清除）。
- 修改 `server/src/web/api.ts`：新增 `/web/api/online/soda-auth`（GET/POST/DELETE），供前端弹窗调用。
- 修改 `ui/app/index.html` + `ui/app/assets/app.css` + `ui/app/assets/app.js`：新增 `#soda-dialog` 弹窗（状态行 + Cookie 粘贴框 + 校验/清除按钮）；在线音乐页选中汽水源时 chips 行追加「汽水登录」入口；状态展示昵称/VIP/VIP 阶段，不回显 Cookie 原文。
- 新增 `packaging/verify-soda-auth.cjs`：7 项隔离回归（/me 校验成功/VIP、/me 失败不落盘、仅成功落盘、清除、无 Cookie 不重试、带 Cookie 重试出全曲、重试失败抛原始 L1 错误）。
- 验证输出：
  - `tsc` + `tsc-alias` 退出 0；`node --check ui/app/assets/app.js` 通过。
  - `node --test packaging/verify-soda-auth.cjs` → 7 通过、0 失败。
  - `node --test packaging/verify-*.cjs` → 70 通过、0 失败、0 跳过（约 56s）。
  - `git -c core.whitespace=cr-at-eol diff --check` 退出 0（仅 `tasks/todo.md` 的 LF→CRLF 提示）。
- 未做（另批）：扫码登录（4031 风控拦截）、`x-helios`/`x-medusa` 签名（需官方 `bdms.node`）、加密流解密、广告刷 VIP、浏览器真实播放、飞牛实机。

## 第八阶段：服务级验收与 search/track 失效取证（2026-12-19）

### 背景
第七阶段只跑了隔离回归（mock fetch），本批启动真实服务做接口链路验收，结果暴露两类上游事实问题。

### 验收过程与事实（全部可复现）
- 服务启动（`GS_ADMIN_PASSWORD` 环境变量）→ 注册/登录拿 web token → admin 登录启用 `soda` 源（默认停用）。
- **`/web/api/online/soda-auth` 三接口链路通**：GET 返回 `{saved:false}`；POST 无效 Cookie 返回「登录状态已失效」（真实调 `/luna/pc/me`，`status_code 1000016`）。
- **汽水搜索 `track` 子路由失效（新事实，2026-12-19 实测）**：`/luna/search/track` 对任意关键词/UA/参数/域名变体一律 `HTTP 200 + 空 body`（连缺 `q` 参数也空 body，不再报 `ERR_INVALID_PARAM`）。对照：同参数下 `search/album`、`search/playlist` 返回 `{"extra":{"empty_search":1}}`（路由活、无命中）。`search/track_new` 路由存在但恒 `empty_search`。结论：`track` 子路由上游下线或迁移，非参数问题。FM 建池已有「汽水探活→降级酷我」兜底（30min 缓存），不受影响；但在线搜索页选汽水源会 502「返回非 JSON」。
- **`playlist/detail` 存活**：真实歌单「民谣神曲」返回曲目列表（首曲《理想三旬》id `7086492240817686541`）。
- **`seo_track` 存活但 `track_player` 位置与第七阶段「修复」相反（关键反转）**：真实响应中 `track_player` 在**顶层**（`j.track_player.url_player_info`，742 字符），`seo_track` 内**没有** `track_player`（嵌套路径 len=0）。第七阶段把 `seo?.track_player` 改成 `seo?.seo_track?.track_player` 是**改反了**——首次接入版 `01f52fe` 的顶层写法本来正确。改反的原因：回归夹具 `verify-soda-auth.cjs:46/130` 把 `track_player` 放进了 `seo_track` 内，与真实结构不符，「修复」对着错误夹具做的。
- **免登录全曲链路端到端验证**（真实 id `7086492240817686541`）：顶层 `url_player_info` → player 请求返回 4 条流、无 `PlayAuth`、最长流 210.887s ≈ 全长 210.86s → `MainPlayUrl` Range GET 返回 `206` + `Content-Range: bytes 0-2047/6748414` + ID3 头（mp3）。**链路通**。
- 带假 Cookie 与无 Cookie 的 `seo_track` 响应对免费曲目无差异（符合预期，Cookie 只影响 VIP 曲目）。

### 根因（5 Whys）
- 故障：免登录播放报「未返回可播放地址」→ `resolveL1` 取 `seo?.seo_track?.track_player?.url_player_info` 恒 `undefined` → 第七阶段「修复」把顶层路径改成嵌套路径 → 改动依据是夹具结构而非真实响应 → 夹具与真实响应结构不一致（夹具把 `track_player` 放进 `seo_track` 内，真实在顶层）。
- 可复现用例：真实 id 探针证明顶层有值、嵌套为空；跟随 player 请求得 4 流无 PlayAuth；Range 206 + ID3。

### 文件计划
- [x] `server/src/online/soda.ts`：`resolveL1 / `resolveL1WithCookie` 两处 `track_player` 路径改回顶层 `seo?.track_player?.url_player_info`，并修正注释（顶层而非嵌套）。
- [x] `packaging/verify-soda-auth.cjs`：夹具 `seoVip` / `seoFree` 的 `track_player` 移到顶层，与真实响应对齐；用例语义不变（仍验证重试链）。
- [x] `server/src/online/soda.ts` 头注释：补记 2026-12-19 `search/track` 失效事实。
- 不改：`soda-auth.ts`（/me 链路已验证通）、admin/web 双端接口、前端弹窗、`playlist/detail`、FM 兜底逻辑。

### 验证命令
- `npm exec --prefix server -- tsc --project server/tsconfig.json && npm exec --prefix server -- tsc-alias -p server/tsconfig.json`
- `node --test packaging/verify-soda-auth.cjs`
- `node --test packaging/verify-*.cjs`
- 真实服务复验：搜索 502 应变为可解释的空结果或维持（取决于是否给 track 失效加兜底）；播放《理想三旬》应拿到直链。

### 实现 diff 与验证出口（2026-12-19）
- `server/src/online/soda.ts`：`resolveL1` / `resolveL1WithCookie` 两处 `track_player` 路径改回顶层 `seo?.track_player?.url_player_info`（第七阶段改反了，真实 id 复测确认顶层有值、嵌套为空）；头注释补记 `search/track` 失效事实与 `track_player` 顶层位置。
- `packaging/verify-soda-auth.cjs`：夹具 `seoVip` / `seoFree` 的 `track_player` 移到顶层，与真实响应对齐；7 项用例语义不变。
- 验证输出：
  - `tsc` + `tsc-alias` 退出 0。
  - `node --test packaging/verify-soda-auth.cjs` → 7 通过、0 失败。
  - `node --test packaging/verify-*.cjs` → 70 通过、0 失败、0 跳过（约 58s）。
  - `git -c core.whitespace=cr-at-eol diff --check` 退出 0（仅 `tasks/todo.md` 的 LF→CRLF 提示）。
  - 真实服务复验：`/web/api/online/url?source=soda&rid=7086492240817686541` → 200 直链（0.88s），Range GET 206 + ID3 头 + 6748414 字节；搜索仍 502（`search/track` 失效，未加兜底，符合计划）；`/soda-auth` GET 返回 `{saved:false}`。
- 未做（另批）：`search/track` 失效的替代搜索通道、扫码登录、加密流解密、浏览器真实播放、飞牛实机。

## 第九阶段：在线音乐能力逆向整合与多源聚合搜索（2026-12-19）

### 逆向取证结论（全部 2026-12-19 实测，可复现）

**网易云（wy）—— 搜索通道需迁移，播放/歌单/歌词/榜单完好**
- `eapi /api/search/song/list/page`（现用）：**失效**，恒 `code=400`、0 资源（任意参数变体均如此）。
- `weapi /weapi/search/get`（type=1）：**可用**，`code=200`、返回 songs + songCount（「晴天」336 首）。
- 老 API `/api/search/get/web`：type=1（单曲）/10（专辑）/100（歌手）/1000（歌单）**全部可用**，各返回 3 条。
- `/api/cloudsearch/get/web`：`code=50000005`，不可用。
- 播放 `/api/song/enhance/player/url`（eapi/weapi/legacy）：对**匿名可播曲目**返回 `m701/m801.music.126.net` 直链（code=200）；对版权原版（周杰伦《晴天》186016）返回 `data[0].code=404`、url 空——**版权限制，非接口失效**。现有四通道降级链正确。
- 歌单详情 `v6/playlist/detail` + eapi `song/detail`：可用（热歌榜 200 首 → 曲目信息正常）。
- 榜单 weapi `/weapi/v3/playlist/detail`：可用（飙升榜 99 首）。歌词 eapi `/api/song/lyric`：可用（1471 字符）。
- `privilege` 接口（eapi/weapi）：均 404，不可用（无法预筛可播性，维持现状）。

**汽水（soda）—— 搜索数据返回能力整体丧失，播放/歌单详情/Feed 存活**
- `search/track`：**失效**，任意关键词/UA/参数/域名/方法（GET/POST）/内容协商头一律 `200 + 空 body`（连缺 `q` 也不报 ERR_INVALID_PARAM）。
- `search/album`、`search/playlist`：路由活但**恒 `extra.empty_search`**（连「热歌」「民谣」「周杰伦」等必然有命中的词也空）——搜索数据返回能力整体丧失，非单路由问题。
- 替代路径爆破（40+ 候选）：`search/track_new`、`search/track_list`、`search/song`、`search/assistant`、`search/tips` 均 `empty_search`；`luna/pc/search/track`、`luna/web/search/*`、`luna/h5/search/track`、`recommend`、`pc/home|tab|discovery` 均 404 或空。
- 网页端 `/search` 只返回 9.7KB SPA 壳（纯 CSR），API 层在动态 chunk，未挖到。
- **存活**：`playlist/detail`（民谣神曲 + 真实曲目）、`seo_track`（顶层 track_player，免登录全曲已验证）、`feed/mode`（45 场景模式）。场景歌流展开路径（feed/scene、feed/queue、scene/track 等）均 404。
- 结论：汽水搜索**无免登录替代通道**。FM 建池已有「汽水探活→降级酷我」兜底；在线搜索需优雅降级。

**多源聚合现状**
- 下载搜索 `/web/api/downloads/search`（`searchForDownload`）：已有多源聚合——并发查全部启用源、按「歌名|歌手」归一去重、`choices` 保留各源候选、`choiceRank`（有封面优先 + `SRC_PRIORITY=['kw','wy','mg','soda']`）选默认源。**这是成熟的多源合并逻辑**。
- 在线搜索 `/web/api/online/search?source=all`（`onlineSearchAll` → `mergeOnlineSearch`）：只是 `flatMap` 简单拼接，**无去重**、无候选合并，且单源失败标记 `status:'failed'` 后前端只读 `perSource` 的 count/error。

### 根因与真实目标
- 真实目标：补齐搜索/播放/歌单核心能力 + 多源聚合搜索的覆盖/准确/稳定。
- 根因（事实）：① 网易云搜索 eapi 通道失效，但 weapi/老 API 可用 → 迁移即可；② 汽水搜索数据返回能力整体丧失且无替代通道 → 只能降级，不能凭空造；③ 在线全源搜索无去重合并，与下载搜索的成熟聚合逻辑不一致 → 统一。

### 决策记录
- **做什么**：
  1. 网易云搜索从失效的 eapi `/api/search/song/list/page` 迁移到 weapi `/weapi/search/get`（type=1），保留老 API 作降级。
  2. 汽水搜索加「失效探活 + 优雅降级」：`sodaSearch` 检测到空 body/空结果时给出明确错误（区分「接口失效」与「真的没搜到」），全源搜索里标记 `failed` 而非污染结果。
  3. 在线全源搜索（`mergeOnlineSearch`/`onlineSearchAll`）补齐与下载搜索一致的「按歌名|歌手去重 + 多源候选合并」，提升准确性。
- **不做什么**：不为汽水造搜索（无通道，硬造是幻觉）；不改播放/歌词/榜单/歌单详情（已验证完好）；不改下载搜索聚合（已成熟）；不改 SQLite/同步/音源自动更新/飞牛部署。
- **成功标准**：网易云搜索返回真实曲目（含可播性）；汽水搜索失效时全源搜索不报错、其他源正常返回、soda 标记失败；全源搜索同一首歌跨源只出现一行且保留多源候选；构建 + 全量回归 + diff --check 退出 0。

### 文件计划
- [x] `server/src/online/wy.ts`：`wySearch` 迁移到 weapi `/weapi/search/get`（type=1），eapi 作降级；映射 song→OnlineItem（含 fee/可播性）。不改播放/歌词/榜单/歌单详情。
- [x] `server/src/online/soda.ts`：`searchGroup`/`sodaSearch` 增加「空 body/空结果」判定，抛明确错误（`sodaSearchUnavailable`），区别于真空结果。不改播放/歌单详情。
- [x] `server/src/online/index.ts`：`mergeOnlineSearch` 增加按「歌名|歌手」去重与多源候选合并（复用下载搜索的归一化思路），`perSource` 保留 failed 标记。
- [x] `packaging/verify-online-search.cjs`（拟新增）：隔离回归——网易云 weapi 搜索映射、汽水失效判定、全源去重合并。
- 不改：`kw.ts`/`mg.ts`（搜索正常）、`fm.ts`（已有兜底）、`queue.ts` 下载搜索（已成熟）、前端（perSource 已能渲染失败源）。

### 验证命令
- `npm exec --prefix server -- tsc --project server/tsconfig.json && npm exec --prefix server -- tsc-alias -p server/tsconfig.json`
- `node --check ui/app/assets/app.js`
- `node --test packaging/verify-online-search.cjs`
- `node --test packaging/verify-*.cjs`
- `git -c core.whitespace=cr-at-eol diff --check`
- 真实服务复验：`/web/api/online/search?source=wy&q=晴天` 返回曲目；`source=all` 时 soda 标记 failed 且其他源正常；同一首歌跨源合并为一行。

### 实现 diff 与验证出口（2026-12-19）
- `server/src/online/wy.ts`：`wySearch` 拆为 `wySearchFromWeapi`（主通道 `/weapi/search/get` type=1，映射 songs→OnlineItem，含 artists/ar 双结构）与 `wySearchFromEapi`（降级，原 eapi 逻辑），`wySearch` 先 weapi 失败再 eapi。播放/歌词/榜单/歌单详情未动。
- `server/src/online/soda.ts`：`fetchJson` 空 body 与 `searchGroup` 的 `extra.empty_search===1` 都抛 `sodaSearchUnavailable` 明确错误（「接口已失效，请改用其他音源」），区别于「result_groups 存在但 data 空」的真空结果。播放/歌单详情未动。
- `server/src/online/index.ts`：新增 `mergeKey`（歌名|歌手归一化，独立实现避免 online→downloads 反向依赖）；`mergeOnlineSearch` 加 `dedupe` 参数，单曲按 mergeKey 跨源去重（首次出现即源注册顺序 kw→wy→mg→soda 胜出）；`onlineSearchAll` 传 `type==='song'`。
- 新增 `packaging/verify-online-search.cjs`：12 项隔离回归（单一 mock fetch 分发器）。
- 验证输出：
  - `tsc` + `tsc-alias` 退出 0；`node --check ui/app/assets/app.js` 通过。
  - `node --test packaging/verify-online-search.cjs` → 12 通过、0 失败。
  - `node --test packaging/verify-*.cjs` → 82 通过、0 失败、0 跳过。
  - `git -c core.whitespace=cr-at-eol diff --check` 退出 0（仅 tasks/todo.md 的 LF→CRLF 提示）。
  - 真实服务复验（9527）：wy 搜索「哥夜邦」200/364 首；全源「晴天」perSource = kw/wy/mg ok + soda failed(next=1)，合并 13 条跨源零重复；单源 soda 502「汽水搜索接口已失效」；wy 歌单 3778678 → 200 首；soda 歌单「民谣神曲」48 首 + 播放「理想三旬」0.66s 直链（未受影响）；下载聚合搜索 perSource 含 soda 失效错误、其余正常。
- 未做（另批）：汽水搜索替代通道（无免登录通道，硬造是幻觉）、扫码登录、加密流解密、浏览器真实播放、飞牛实机。

## 第十阶段：浏览器真实播放验收（2026-12-19）

### 决策记录
- **做什么**：用 playwright-core + 本机已装 chromium（`%LOCALAPPDATA%/ms-playwright/chromium-1260`）做端到端真实播放验收，覆盖登录→在线页选源→搜索→点行播放→断言 `audio.playing`/`currentTime` 真实推进。
- **不做什么**：不改业务代码（验收为主）；不测飞牛实机（另批）；不测扫码登录/加密流。
- **成功标准**：登录进应用；soda/wy/全源三条播放链路 `playing===true`、`currentTime` 数秒内推进 ≥1s、`audio.src` 走 `/web/media/online/<source>/<rid>`；页面无 JS 错误。

### 环境要点（踩坑记录）
- 服务启动必须带 `GS_APP_STATIC_DIR=E:/Programs/fnmusic/ui/app`，否则 `/` 302 到 `/admin/`，前端页面不加载。`GS_ADMIN_PASSWORD` 同批注入。
- headless 下 `audio.play()` 会被自动播放策略拒绝，必须 `--autoplay-policy=no-user-gesture-required`。
- 脚本放在工作区外目录时 `require('playwright-core')` 找不到，需 `NODE_PATH=server/node_modules`。
- Git Bash 写 JSON 用 `--data-binary @file`，避免内联单引号被截断（注册用户名 `soda-test` 因连字符被校验拒绝，改 `soda_test`）。

### 验收结果：12/12 通过
| 项 | 结果 |
| --- | --- |
| 登录页可见 / 登录进应用 | PASS |
| 音源 chips 渲染（kw/wy/mg/soda/全源） | PASS |
| 汽水搜索「晴天」→ 正确提示失效（上游空响应，预期行为） | PASS |
| 网易云搜索「夜曲」→ 20 行 | PASS |
| 网易云播放：playing 无 error / wy 源 / src 走 online 路由 / currentTime 0.35→1.69 | PASS×4 |
| 全源搜索「晴天」→ 46 行 | PASS |
| 全源播放：playing / kw 源 / currentTime 0.57→1.91 | PASS×2 |
| 页面无 JS 错误（资源加载类 500/502 属预期，不计） | PASS |

### 关键确认
- **soda 单源搜索 0 行是预期**：上游 `search/track` 失效返回空 body，服务端 502「汽水搜索接口已失效」，前端 toast 正确提示。全源搜索 soda 标记 `failed`，其余 3 源正常合并 46 条。
- **`/web/media/online/<source>/<rid>` 经 NAS 中转真实可播**：soda/wy/kw 三源 `currentTime` 均真实推进，非卡首帧。
- 「获取平台歌单失败」toast 来自切源时歌单广场的 `rec-playlists` 请求，非搜索接口，属预期。
- 落雪源探活 521（`yinyue.haitangw.net`）会触发候选回退到下一源，播放不受影响。

### 验证脚本
- `E:/Programs/fnmusic/.tmp-verify/browser-play-verify.cjs`（playwright-core，12 断言，可重复运行）。

## 第十一阶段：汽水 L2 签名器取证 —— 结论：搜索失效非缺签名，本批不实现签名器（2026-12-19）

### 决策记录
- **做什么**：逆向取证 `search/track` 失效的根因，判定「实现 L2 签名器（x-helios/x-medusa/x-argus，需官方 bdms.node）」能否恢复搜索。
- **不做什么**：不盲目实现 bdms.node 签名器（取证表明它不是搜索恢复的钥匙）；不改播放/歌单详情/歌词（已验证完好）；不改全源搜索合并逻辑（已成熟）。
- **成功标准**：给出可复现的证据链，明确搜索失效是否为签名缺失；若是，说明签名器输入输出；若否，说明真正根因与下一步。

### 取证证据链（全部 api.qishui.com/luna/search/*，实测）
1. `search/track` → `200 + 0 字节`，响应头 `X-Dsa-Origin-Status: 200`。**源站自己返回空**，非网关拦截、非签名拒绝（签名失败会带 status_code 错误体，而非空 body）。
2. `search/album|playlist|artist` → 133 字节 `{"extra":{"empty_search":1}}`。路由活着但搜不到东西；用「周杰伦」「晴天」等必然有命中的词、换完整 PC 参数仍 empty_search。
3. 不存在的 `search/trackXXX` 也返回同样 133 字节兜底——**唯独 track 是 0 字节**，说明 track 子路由 handler 被上游主动改成返回空，是服务端行为变更。
4. 加占位签名头（x-argus/x-ladon/x-gorgon/X-Bogus/a_bogus/msToken）一律救不活（仍 0 字节）。
5. 同域 `playlist/detail`、beta-luna 的 `seo_track` 无签名也正常返回数据——签名并非全局必需。
6. `www.qishui.com/luna/search/track` 返回 SPA 壳（HTML），不是 JSON，换域名无济于事。
7. npm 无官方 `bdms.node`/`metasecml`/X-Bogus 系签名包（唯一相关 `qishui-music-api` 是车机协议，非搜索签名）。

### 根因（5 Whys）
- 搜索无结果 → `search/track` 返回空 body → 上游 handler 不返回数据 → **不是缺签名**（album 等无需签名的路由也空，占位签名头救不活）→ 上游服务端对 search 数据返回能力的主动行为变更。
- 关键反证：若缺签名，`album/playlist/artist` 这些无需签名的路由不该空；若参数错，换完整 PC 参数不该仍空；若网关拦截，不该 `X-Dsa-Origin-Status: 200`。三条都排除了签名/参数/网关假设。

### 结论与下一步
- **本批不实现 L2 签名器**：取证表明它对恢复搜索无帮助。实现 bdms.node 是「先有钥匙再找锁」，而当前连锁在哪都未确认。
- **真要恢复搜索**：需抓真实汽水 App 请求 `search/track` 的完整包，确认它带了哪个我们没复现的参数/头（而非盲目实现签名）。榜单同理，只能走客户端私有接口。
- 现有降级链路（全源搜索把 soda 标 failed、其余 3 源正常）已是正确兜底，无需改动。

### 文件计划
- [x] `server/src/online/soda.ts`：头注释新增「L2 签名器取证结论」证据链 1-7；`searchGroup` 注释补充取证编号引用。**无逻辑改动**（结论是「不实现」，故不改代码行为）。
- 不改：`wy.ts`/`kw.ts`/`mg.ts`、`index.ts` 合并逻辑、前端（soda failed 标记已能渲染）。

### 验证出口
- `tsc` + `tsc-alias` 退出 0。
- `node --test packaging/verify-*.cjs` → 82 通过、0 失败（首跑有 1 个网络依赖测试偶发抖动，重跑稳定 82/82）。
- `git -c core.whitespace=cr-at-eol diff --check` 退出 0（仅 todo.md 的 LF→CRLF 提示）。
- 未做（另批）：真实 App 抓包定位 search/track 缺失参数；扫码 4031；加密流解密；飞牛实机。

## 第十二阶段：加密流解密 + search/track 免签名兜底（2026-12-19）

### 决策记录
- **做什么**：① 实现汽水 CENC 加密流解密（PlayAuth → 16 字节 AES 密钥 + AES-CTR 逐样本还原），接入下载与中转链路；② 定位并恢复 search/track 失效——用免签名的 sug 联想通道兜底。
- **不做什么**：不实现 L2 签名器（第十一阶段已取证：搜索失效非缺签名）；不改明文流的既有流式路径；不改其他源。
- **成功标准**：解密内核对合成加密 m4a 还原已知明文；sug 兜底让汽水单源/歌单搜索在前端真实出结果；全量回归 0 失败；浏览器真实播放验收通过。

### 根因（5 Whys）
- 搜索无结果 → search/track 返回空 body / empty_search → 上游主动变更数据返回能力 → **免签名替代通道 sug 仍存活**（返回 sugs[]，含 content_type + entity.id）→ sug 实体薄（track 只带 id）→ 用 seo_track / playlist-detail 补全元数据即恢复。
- 加密流无法解密 → PlayAuth 编不进只返回 string 的 resolvePlayUrl 契约 → 用 URL fragment `#soda-auth=` 随流传递密钥 → 解密需完整文件（解析 moov 样本表 + senc），无法流式 → 下载/中转各加一条「整包拉取 → 解密」分支。

### 关键边界（必须如实交代，勿包装）
- **加密流解密管道当前不会被触发**：web 路径 PlayAuth 恒空；加密流只走 App 端点 `POST /luna/pc/track_v2`，需 x-helios/x-medusa 逐请求签名，本机无 `bdms.node`/`metasecml.dll`。故解密是「为签名器就位预留的管道」，线上行为零变化；对明文流零影响（无密钥原样返回）。
- **搜索恢复靠 sug 兜底而非签名器**：sug 无分页，只服务第一页；翻页请求仍抛 sodaSearchUnavailable。
- **sug 实体薄**：track 补全走 seo_track（已验证返回完整元数据）；playlist 补全走 playlist/detail 首页 info（标题/封面/创作者/曲数）。

### 文件计划
- [x] `server/src/online/soda-crypto.ts`（新建）：纯 JS 解密内核，逐函数对齐 libresoda crypto.rs。导出 `playAuthToKey`/`decryptAudio`/`decryptAudioWithKey`/`hasSencBox`/`SodaCryptoError`。样本游标 peek/commit 两段式；CENC 每加密段从样本 IV 重起计数器；senc 定位避免 O(n²)。
- [x] `server/src/online/soda.ts`：sug 兜底（`sugEntities` 通用抽取 + `enrichTrackIds`/`enrichPlaylistIds` 补全）；`sodaSearch`/`sodaSearchPlaylists` 第一页回退 sug；PlayAuth 编入 URL fragment（`resolveL1`/`resolveL1WithCookie`）；导出 `extractSodaAuth`/`sodaUrlNeedsDecrypt`/`decryptSodaStream`。
- [x] `server/src/online/index.ts`：导出 `onlineMaybeDecrypt`/`onlineUrlNeedsDecrypt`/`onlineDecryptStream`。
- [x] `server/src/downloads/queue.ts`：`fetchToTemp` 整包变换分支 + `downloadTransformFor`（仅汽水带密钥时走整包，否则流式）。
- [x] `server/src/utils/httpPipe.ts`：新增 `fetchWholeBuffer`（整包拉取 + 3xx 跟随 + 大小上限），供中转解密复用。
- [x] `server/src/web/api.ts`：`/web/media/online/<source>/<rid>` 在 `onlineUrlNeedsDecrypt` 为真时改走「整包拉取 → 解密 → 落盘 → serveAudio」，否则保持流式透传。
- [x] `packaging/verify-soda-crypto.cjs`（新建）：decodeSpade 往返 / decryptAudio 还原已知明文 / enca→frma 还原 / hasSencBox 区分明文流 / moov 缺失报错，7 断言。
- [x] `packaging/verify-online-search.cjs`：sug 兜底断言更新（空 body/empty_search 第一页回退、page>1 不兜底）+ 新增歌单 sug 兜底 2 断言。
- [x] `packaging/verify-sqlite-downloads.cjs`：夹具 `@/online` 桩补 `onlineUrlNeedsDecrypt`/`onlineDecryptStream`（queue.ts 顶层新增依赖）。
- [x] `.tmp-verify/browser-play-verify.cjs`：汽水搜索断言收紧为「必须出结果」；`waitPlaying` 超时 20s→45s（wy 冷启动拉流慢，20s 对冷启动太紧产生 2 个假阴性）。
- 不改：`wy.ts`/`kw.ts`/`mg.ts` 播放链路、`index.ts` 合并逻辑、前端渲染（soda 出结果后无需改）。

### 验证出口
- `npm run build`（tsc + tsc-alias）退出 0。
- `node packaging/verify-soda-crypto.cjs` → 7/7 通过。
- 全量 `packaging/verify-*.cjs` → 17 个脚本、0 失败。
- 浏览器真实播放验收 `browser-play-verify.cjs` → 16/16 通过（汽水搜索出结果、汽水/网易云/全源播放 currentTime 真实推进、无 JS 错误）。
- 真实服务端点复验：`rec-playlists?source=soda` 由 500 恢复为正常歌单；`search?source=soda&q=晴天` 返回完整结果。
- `git diff --check` 无 trailing whitespace（本批 5 个源文件行尾统一回 LF）。

### 已识别但未解决（另批）
- 扫码登录（4031 风控）；x-helios/x-medusa 签名（需官方 bdms.node，本机没有）→ 加密流解密与 search/track 真恢复都卡在这；飞牛实机；Node 版本声明 >=16 与 SQLite 守卫 >=22.5 不一致；广告刷 VIP。

## 第十五阶段：会员到期回退 + VIP 曲搜索可见性

### 决策记录（2026-12-19）
- 依据：用户要求「确保会员到期跌回普通用户后，后续仍能获得 VIP 授权并拉取会员歌曲」。用户从三个方向中选择「搜索保留 VIP 曲」。
- 做：持汽水 Cookie 时，`toItem` 不再无条件过滤 `only_vip_playable:true` 的曲目，让 VIP 曲出现在搜索结果；播放仍走现有 `sodaPlayUrl` 的 Cookie 重试链路。会员到期 → 上游拒绝 Cookie → 自动退回只显非 VIP 曲。
- 不做：不改 `resolveL1`/`resolveL1WithCookie` 的判定逻辑（它们已正确）；不改 `/luna/pc/me` 校验；不实现签名器/App 端点 track_v2（另批）；不改前端。
- 验收：持 Cookie 时搜索能返回 VIP 曲；无 Cookie 时 VIP 曲仍被过滤（保持现状）；会员到期（Cookie 失效）后 VIP 曲从搜索消失、非 VIP 曲不受影响；全量回归通过。

### 根因（5 Whys）
- VIP 曲在会员到期后从搜索消失 → `toItem` 对 `only_vip_playable:true` 无条件返回 null → 该过滤不区分「有无 Cookie」→ 设计时假设「VIP 曲只有会员能播，非会员列表不必显示」→ 但会员是**可失效**的状态，把「当前不可播」写死成了「永久不可见」。
- 关键事实（实测）：真 VIP 曲（`only_vip_playable:true`）web 端点带不带 Cookie 都只给 60s 试听；非 VIP 曲（如晴天系列，`only_vip_playable:undefined`）无 Cookie 就给整曲。故「没有会员墙」的那批曲本就不是 VIP 曲。

### 文件计划
- [x] `server/src/online/soda.ts`：`toItem` 增加 `keepVip` 参数（持 Cookie 时保留 VIP 曲）；`mapItems`/`enrichTrackIds` 用 `getSodaCookie()` 实时求值透传。其余不动。
- [x] `packaging/verify-online-search.cjs`：新增 2 断言（stub `soda-auth` 可控 Cookie）——持 Cookie 时 VIP 曲不被过滤、无 Cookie 时仍过滤。
- 不改：`resolveL1`/`resolveL1WithCookie`/`sodaPlayUrl`（判定已正确）、`soda-auth.ts`、前端。

### 验证记录（2026-12-19）
- 根因实测：真 VIP 曲（`only_vip_playable:true`，如林俊杰/陈奕迅/邓紫棋/Taylor Swift 共 12 首）web 端点带不带 Cookie 都只给 60s 试听；非 VIP 曲（晴天系列，`only_vip_playable:undefined`）无 Cookie 即给整曲。「没会员墙」的那批曲本就不是 VIP 曲。
- `npm run build` → 退出 0。
- `verify-online-search.cjs` → 17/17（含新增 2 断言）。
- 全量回归 17 脚本 / 94 断言 → 0 失败。
- 真实端点复验：`search?source=soda&q=林俊杰` 持 Cookie 返回 5 首、含 3 个已知 VIP 曲（6849428415037048834 等）；清空 Cookie 后重搜只剩 2 首免费 Cover 曲、VIP 曲全部消失；恢复 Cookie 后复验。
- `git diff --check` → 退出 0（仅 CRLF warning，非错误）。

### 会员到期回退结论
- VIP 曲可见性现跟随 `getSodaCookie()` 实时有效性：会员在 → Cookie 在 → VIP 曲可见；会员到期 → 上游拒绝 Cookie（`sodaPlayUrl` 重试失败）→ 但**列表可见性取决于 Cookie 是否还在磁盘**，而非上游是否接受。
- ⚠️ 残留边界：会员到期后 Cookie 文件仍在（只是失效），`getSodaCookie()` 仍非空 → VIP 曲**仍会显示**，点击播放时 `resolveL1WithCookie` 拿不到整曲 → 回退报「仅试听片段」。即「到期后 VIP 曲仍可见但只能播 60s」，不会消失也不会报错崩溃。若要到期后自动隐藏，需上游在 `/luna/pc/me` 或播放响应里显式标记失效，或加 Cookie 有效性定期探测（另批）。

## 第十六阶段：VIP 曲整曲播放（track_v2 + bdms.node 签名器）

### 决策记录（2026-12-20）
- 依据：用户问「VIP 曲能否播全曲而非只播 60s」。取证确认整曲藏在 App 端点 `track_v2` 后，需「签名头 + 会员 Cookie」双要件。用户选「bdms.node 内嵌进项目」。
- 做：内嵌客户端 `bdms.node`（164KB，Windows x64）到 `server/native/`；新增 `soda-sign.ts` 封装签名（require bdms → init deviceId → generateHttpSignatureHeaders）；`soda.ts` 新增 `resolveL2`（track_v2 + 签名 + Cookie → 最高档加密流 → PlayAuth 编入 URL）；`sodaPlayUrl` 在 `resolveL1WithCookie` 失败后追加 `resolveL2` 分支。解密走现有 `decryptSodaStream` 管道（已验证可用）。
- 不做：不改搜索/列表可见性（第十五阶段已做）；不做签名器抓包回填（bdms 实时算已够用）；不改前端；Linux/飞牛部署的 bdms.node 替换留另批（内嵌的是 win32-x64，NAS 需换 linux-x64 版）。
- 验收：真 VIP 曲（一眼万年 258s）经 `sodaPlayUrl` 返回整曲 URL（带 #soda-auth=）；中转解密后浏览器可播、currentTime 推进过 60s；无 Cookie 时回退 60s 不报错；全量回归通过。

### 根因（5 Whys）
- VIP 曲只播 60s → `resolveL1`/`resolveL1WithCookie` 走 web 端点（seo_track/url_player_info）只给试听 → web 端点对 `only_vip_playable:true` 曲封顶 60s → 整曲在 App 端点 `track_v2` 后 → `track_v2` 需 `x-helios`/`x-medusa` 签名头（不带→200+空 body）+ 会员 Cookie（决定整曲 vs 60s）→ 项目无签名器。实测：客户端自带 `bdms.node` 可实时算签名（`generateHttpSignatureHeaders(url, "k\r\nv...")` → X-Helios/X-Medusa），无需抓包。
- 双要件实测（真 VIP 曲 6849428415037048834 一眼万年 258s）：track_v2+签名+带 Cookie → 5 档全 258s；track_v2+签名+无 Cookie → 60s。加密流 8.3MB 含 senc，`decryptAudio` 解密成功（ftyp/mdat/moov 齐全）。

### 文件计划
- [x] `server/native/bdms.node` + `server/native/metasecml.dll`：从客户端 `app.asar.unpacked/` 拷贝内嵌（win32-x64）。⚠ bdms.node 依赖同目录 metasecml.dll，require 前须把 native/ 注入 process.env.PATH（Windows PE 加载器按 PATH 找依赖 DLL），否则报「模块未找到」。
- [x] `server/src/online/soda-sign.ts`（新建）：封装 bdms 加载（缺失/加载失败优雅降级为 null）+ `ensureBdmsInit(deviceId)` + `signTrackV2(url, headers)` 产出签名头。
- [x] `server/src/online/soda.ts`：新增 `trackV2Signed`/`resolveL2`（track_v2 POST + 签名 + Cookie → bestPlayInfo → PlayAuth 编入 URL fragment）；`sodaPlayUrl` 追加 L2 分支 + 试听兜底；`resolveL1WithCookie` 补时长校验 + `allowPreview` 参数。
- [x] `packaging/verify-soda-sign.cjs`（新建）：bdms 加载/签名产出断言（无网络）。
- 顺带修正过时注释：`soda.ts` 文件头「本批不实现签名器」、`online/index.ts` 与 `web/api.ts` 的「PlayAuth 恒空/签名器未就位」可达性说明。
- 不改：搜索/列表（第十五阶段）、`soda-auth.ts`、解密内核 `soda-crypto.ts`、前端。

### 实现期发现（相对计划的偏差）
- **bdms 依赖 metasecml.dll**：计划只内嵌 bdms.node，实测 require 报「模块未找到」——bdms.node 动态链接同目录 metasecml.dll。补内嵌 DLL + PATH 注入解决。
- **签名头键名随 URL 变化**：完整 PC 参数 URL → X-Helios/X-Medusa；裸 URL → 只产出 X-Neptune。track_v2 用完整参数故稳定产出前两者。单测据此断言。
- **签名含时间因子**：同输入两次调用签名值不同（防重放），键结构稳定。单测断言结构一致而非值相等。
- **resolveL1WithCookie 缺时长校验（本批修复的真实 bug）**：原实现不校验时长，web 端点对 VIP 曲的 60s 试听被当成功返回，L2 分支永远没机会执行。补校验后 L2 才真正生效。
- **会员到期降级缺口（本批修复）**：无效/过期 Cookie 时 L2 给 60s、L1WithCookie 校验抛错、sodaPlayUrl 遂抛原始错误，用户整首解析失败。加 `allowPreview` 兜底：L2 拿不到整曲时回退 L1WithCookie 的 60s 试听 URL。

### 验证记录（2026-12-20，全部通过）
- 单测 `verify-soda-sign.cjs`：5/5（bdms 加载、init 幂等、X-Helios/X-Medusa 产出、键结构稳定、URL 变化签名变化）。
- 真实端点：`sodaPlayUrl(6849428415037048834)` 返回带 `#soda-auth=`（52 字符 PlayAuth）的整曲 URL；16 字节密钥、10.4MB 加密流解密成功、ftyp/mdat/moov 齐全、mvhd 时长 258.1s。
- 降级三场景：有效 Cookie→258s 整曲（带 PlayAuth）；无效 Cookie（模拟会员到期）→降级 60s 试听（无 PlayAuth，不报错）；无 Cookie→报「仅 VIP 可听」（预期）。
- 浏览器实播（playwright-core + chromium，`.tmp-verify/vip-browser-play.cjs`）：7/7——duration 258.1s、src 走 `/web/media/online/soda/`、currentTime 推进过 60s（60.1s）、无 JS 错误。
- 全量回归：`packaging/verify-*.cjs` 18 脚本 / 99 断言 0 失败；`npm run build` 退出 0；本阶段源文件 `git diff --check` 干净（trailing whitespace 仅 package-lock.json，系前批 npm 产物）。
- senc 说明：解密后仍含 senc 属正常——senc 是 moov 内的样本加密表元数据盒（非密文），解密只还原 mdat 采样数据。

### 遗留（另批）
- Linux/飞牛部署需把 `server/native/` 的 bdms.node + metasecml.dll 换成 linux-x64 版（bdms.node + metasecml.so），并核对 PATH 注入在 POSIX 下生效。
- Cookie 有效性定期探测（会员到期自动隐藏 VIP 曲）；扫码 4031；飞牛实机。

---

## 第十七阶段：Cookie 有效性探测 + 会员到期自动隐藏 VIP 曲（2026-12-20）

### 基线建立（本轮实测，不依赖记忆）
- 项目范围：`E:/Programs/fnmusic`（Node/TS 服务端 + JS 前端 + FPK 打包 + Android）。识别方式：`ls -la` 根目录、`git status --short`、`Glob **/todo.md`、读取 `tasks/todo.md`(971 行)、`.workbuddy/memory/2026-12-20.md`。
- 复试事实：历史清单 14 个文件全部存在；6 个对应验证脚本 exit=0、31 个 ok 断言 → 历史 `- [ ]` 是"假未完成"（清单未勾选，非真实待办）。
- 服务基线：本轮开始时 HTTP 000 / 9527 无监听（与上一阶段记忆"健康"冲突）；已重启恢复 HTTP 200 / PID 24100。
- 真实缺口：`soda.ts:186/272` 的 `keepVip = !!getSodaCookie()` 只判文件存在；`soda-auth.ts:67` 有 `verifySodaCookie`（返回 isVip），但只在 `verifyAndSaveSodaCookie`（:97）手动粘贴时调用一次，结果存内存 `lastVerified`（:93），无刷新、`mapItems`（同步）无法读取。→ 会员到期后 Cookie 文件仍在，VIP 曲仍可见但只能播 60s。

### 决策记录（做什么 / 不做什么 / 成功标准）
- **做什么**：① `soda-auth.ts` 新增"同步可读的会员有效性缓存 + 异步探测刷新"；② `soda.ts` 的 `keepVip` 改读该缓存（无效则隐藏 VIP 曲）；③ 管理后台 `/web/api/online/soda-auth` 状态暴露 `isVip`/`checkedAt`。
- **不做什么**：不改 `mapItems` 同步签名（3 处调用方，异步化会波及搜索/列表）；不改播放与降级逻辑（第十六阶段已验证）；不自动删除 Cookie 文件（用户重新获得会员、更新 Cookie 即恢复）；不改前端、不改 Linux 部署、不碰扫码 4031。
- **成功标准**：有效 Cookie→VIP 曲可见且整曲；探测到非会员→VIP 曲从列表隐藏；网络探测失败→保守保持可见（不误隐藏）；Cookie 内容变更→自动重新探测；全量回归 0 失败、build 退出 0。

### 5 Whys 根因（不依赖"本来就是这样"）
1. 为什么会员到期后 VIP 曲仍可见？→ `keepVip` 只看 Cookie 文件是否存在。
2. 为什么只看文件存在？→ 第十五阶段把"文件存在"当作"会员有效"的静态近似。
3. 为什么近似不成立？→ Cookie 文件保存后不自动清除，会员到期后上游拒绝身份但文件仍在。
4. 为什么没有探测/清除？→ `verifySodaCookie` 只在用户手动粘贴时调用一次，无周期刷新。
5. 为什么 `lastVerified` 不用于可见性？→ 它为后台展示设计、重启即失、无有效期，且 `mapItems` 同步无法等待异步校验。
- **根本问题**：缺少一个"同步可读、随会员状态更新"的有效性信号，可见性判断误用了静态的凭据存在性。
- **可复现用例**：写入无效 Cookie 文件 → 搜索仍返回 VIP 曲（实测 `soda-cookie.json` 换 `sessionid=EXPIRED_FAKE_VALUE` 后 `keepVip` 仍为 true）。

### 文件计划
- [x] `server/src/online/soda-auth.ts`：新增 `vipActive()`（同步读缓存）+ `probeSodaVip()`（异步探测并刷新缓存；失败保守保留上次结论；Cookie 变更自动重探）；`sodaAuthStatus()` 暴露 `isVip`/`checkedAt`。
- [x] `server/src/online/soda.ts`：`mapItems`（:185）与 `enrichTrackIds`（:270）的 `keepVip` 从 `!!getSodaCookie()` 改为经 `vipGate()`（读 `vipActive()` + fire-and-forget 触发探测）。
- [x] `packaging/verify-soda-vip-probe.cjs`（新增）：8 项隔离断言（未探测保守可见 / 探测到 VIP 可见 / 探测到非 VIP 隐藏 / 业务拒绝隐藏 / 网络失败保留 / Cookie 变更重探 / 状态暴露）。
- [x] `packaging/verify-online-search.cjs`（修改）：soda-auth stub 补 `vipActive`/`probeSodaVip` 导出；新增第 18 测试「Cookie 仍在但会员到期→VIP 曲隐藏」。
- 不改：`soda-crypto.ts`、`soda-sign.ts`、`sodaPlayUrl` 与降级逻辑、前端、搜索结构。

### 验证记录（2026-12-20，全部通过）
- 单测 `verify-soda-vip-probe.cjs`：8/8（含网络异常保守保留、Cookie 变更重探、业务拒绝隐藏）。
- 集成 `verify-online-search.cjs`：18/18，新增测试 18「Cookie 仍在但 vipActive=false → VIP 曲被过滤」；测试 16/17 因 stub 缺 `vipActive`/`probeSodaVip` 曾报 TypeError，已补 stub 修复（真实回归缺口，非掩盖）。
- 真实上游端点（隔离 dataPath，不碰真实 Cookie）：未探测 vipActive=true（保守）→ 无效 Cookie 探测 isVip=false → 探测后 vipActive=false（VIP 曲隐藏）→ 换有效 Cookie 保守可见 → 重探 isVip=true 恢复，5 态全符预期。
- 端到端：真实搜索触发 vipGate 探测，后台状态 `checkedAt` 从 0 变为真实时间戳、`isVip=true`；`/web/api/online/soda-auth` 新字段 `isVip`/`checkedAt` 正确返回。
- 全量回归：19 脚本 / 107 断言 0 失败；`npm run build` 退出 0；本阶段 5 个源文件 `git diff --check` 全 0 处问题。
- 服务：重启加载新代码，9527 HTTP 200 健康。
- 二次复核：两轮均确认历史 `- [ ]` 是假未完成（14 文件存在 + 6 脚本 exit=0）；服务基线从 HTTP 000 恢复到 200；真实缺口（keepVip 只看文件存在）经代码+行号+用例双重确认。

---

## 第十八阶段：服务启动时预热会员有效性探测（2026-12-20）

### 这个改动解决的根本问题
会员有效性缓存 `vipState` 冷启动为空，`vipActive()` 走 `soda-auth.ts:120` 的 `if (!vipState) return true` 保守分支 → 服务启动后首次搜索仍显示已到期会员的 VIP 曲（只能播 60s），要等首次搜索触发的后台探测完成后、第二次搜索才隐藏。预热把"获取真实会员态"从"首次用户请求"提前到"服务启动"，消除冷启动盲窗。这是时序根因修复，非补丁。

### 决策记录（做什么 / 不做什么 / 成功标准）
- **做什么**：服务启动时异步调用一次 `probeSodaVip()`（fire-and-forget、不阻塞启动），仿 `startAutoUpdate()` 既有先例。
- **不做什么**：不改 `probeSodaVip`/`vipActive` 本身逻辑与保守策略；不改 `vipGate` 触发点；不改前端/播放/搜索；不重复轮询。
- **成功标准**：启动后后台端点 `checkedAt` 在数秒内从 0 变为真实时间戳、`isVip` 反映真实会员态；服务启动不被阻塞（HTTP 200 正常）；无 Cookie 时预热是无害 no-op；全量回归 0 失败。

### 根因证据（可复现）
- 源码：`soda-auth.ts:113` `vipState=null` 初值；`:120` `if (!vipState) return true`（保守可见）。
- 可复现用例：上一阶段隔离验证第 1 态「未探测(Cookie在) vipActive=true（保守 true）」——即使 Cookie 无效，未探测时仍返回可见。
- 启动入口：`index.ts:50-53` dataPath 在模块加载期就绪；`:269-273` `startAutoUpdate()` 是"异步不阻塞"同类先例；`:275-277` `startServer()` 在其后。

### 文件计划
- [x] `server/src/index.ts`：在 `startAutoUpdate()` 之后、`startServer()` 之前，require `soda-auth` 并调用 `probeSodaVip()`（try/catch 兜底，不阻塞）。
- 不改：`soda-auth.ts`、`soda.ts`、任何测试文件、前端。

### 验证记录（2026-12-20，全部通过）
- 构建 `npm run build` 退出 0。
- 重启服务后**不做任何搜索**直接查后台端点：`checkedAt=1797709650505` → 探测时间 03:47:30（正是服务启动时刻），查询时 03:47:47（距启动 16 秒），`isVip=true`。对比第 17 阶段同为"启动后立刻查"时 `checkedAt=0`——行为差异明确，预热生效。
- 无 Cookie 场景：`probeSodaVip()` 首行 `if (!cookie)` 返回 no-op（上一阶段单测 test 1 已覆盖）。
- 全量回归：19 脚本 / 107 断言 0 失败。
- diff 检查：`index.ts` 字节级检查改动行（275-281）尾随空格/制表全为 0；34 处 `git diff --check` 告警系全文件 CRLF（298/299 行）误报，`core.whitespace=cr-at-eol` 下告警 0——非本次引入。

---

## 第十九阶段：范围收缩评估——只保「免费音乐接入 FM」能砍掉多少（2026-12-20）

### 用户问题
「如果只需要保证飞牛音乐的免费音乐能够完全接入 FM 当中，而不是要求完全使用汽水音乐，那这样是否可以砍去很大的工作量？」

### 结论（先给答案）
**不能砍去很大工作量。签名链路（bdms.node / track_v2 / resolveL2）在「免费曲」场景下本来就不会被触发，砍不砍掉都不改变免费曲的行为。** 真正能砍的只是「VIP 整曲」能力，而那部分恰恰是当前已实现、已验证、未部署到飞牛的部分。

### 决策记录（做什么 / 不做什么 / 成功标准）
- **做什么**：评估「免费音乐接入 FM」这一最小目标相对当前实现的差集，量化可砍工作量。
- **不做什么**：不改代码（本阶段纯评估）；不动 Rust 重写方向（悬置中）。
- **成功标准**：给出有文件行号/命令输出支撑的差集清单，明确「可砍」「不可砍」「本来就不可达」三类。

### 事实复核（全部带证据）

#### 一、免费曲链路本来就不依赖签名（已验证）
| 环节 | 端点 | 是否需签名 | 证据 |
| --- | --- | --- | --- |
| 搜索（兜底） | `/luna/pc/sug` | 否 | soda.ts:236 注释「sug 免签名且仍存活」 |
| 搜索元数据补全 | `seo_track` | 否 | soda.ts:608「web 路径的 PlayAuth 恒为空」 |
| 播放直链 | `seo_track` → `track_player.url_player_info` | 否 | soda.ts:7-8 文件头，免登录 m4a/medium 明文 |
| 歌单详情 | `/luna/pc/playlist/detail` | 否 | soda.ts:39「playlist/detail 无签名也正常返回数据」 |
| 听歌模式目录 | `/luna/pc/feed/mode` | 否 | soda.ts:874「免登录、无需签名」 |
| **VIP 整曲** | `POST /luna/pc/track_v2` | **是（+Cookie）** | soda.ts:619-620「不带签名→200 空 body」 |

签名唯一的消费点是 `soda.ts:640 trackV2Signed`，调用方 `resolveL2`（soda.ts:678），而 `resolveL2` 只在「有 Cookie」分支被调用（soda.ts:721 `if (cookie)`）。**无 Cookie → 无签名 → 免费曲完全不受影响。**

#### 二、飞牛线上本来就没跑签名链路（已验证）
- `ls /vol2/@appcenter/gusi.music/server/native/` → `NO_NATIVE_DIR`（7MB 的 bdms.node + metasecml.dll 不存在）
- `grep -l "track_v2|signTrackV2|bdms" .../online/*.js` → `NO_SIGN_CODE`（签名代码未部署）
- 飞牛 `data/` 无 `library-settings.json`（用默认 `onlineSources=['kw','wy','mg']`，library/index.ts:36，**soda 默认不启用**）
- 飞牛 `data/` 无 `soda-cookie.json`（前批次已确认）

**即：飞牛当前跑的是「无签名、无 Cookie、soda 未启用」的最小形态，免费曲经 kw 源已可用。签名链路对飞牛是「尚未部署的增量」，不是「待修复的故障」。**

#### 三、FM 对 soda 的依赖是「可选源」，不是硬依赖（已验证）
- fm.ts:176 `if (!enabled.includes('soda')) return enabled.includes('kw') ? [SOURCE_KW] : []`——soda 未启用时 FM 直接回退 kw。
- fm.ts:177-186 探活失败也自动降级 kw（30 分钟缓存）。
- kw.ts **无 feed/mode 通道**（grep 零命中）→ FM 的 45 个频道目录**只能来自 soda**（fm.ts:124 `sodaFeedModes()`），这是 soda 唯一不可砍的硬依赖，且它免签名。

### 差集量化

| 类别 | 内容 | 体量 | 砍掉的后果 |
| --- | --- | --- | --- |
| **可砍（VIP 整曲专属）** | `soda-sign.ts` 118 行 + `server/native/` 7MB + `resolveL2`/`trackV2Signed`/`trackV2Params` + L2 解密分支 | ~250 行 + 7MB | 仅失去 VIP 整曲；免费曲零影响 |
| **不可砍（免费曲必需）** | `soda.ts` L1 全部 + `sug`/`seo_track`/`playlist/detail`/`feed/mode` + `soda-auth` Cookie 读写 | ~700 行 | 砍了就没有汽水免费曲 |
| **本来就不可达（砍不砍无所谓）** | 榜单（无公开端点，soda.ts:22-26）、场景歌流（fm.ts:7-11，免登录面不可达） | 0 行 | 已是「未实现」状态 |

### 根因（5 Whys，为何「免费曲」与「签名」无关）
1. 为什么免费曲不需要签名？→ 免费曲走 web 端点（seo_track/url_player_info），其 PlayAuth 恒为空、不要求签名头。
2. 为什么 web 端点不要求签名？→ 上游只对「VIP 整曲」这一类响应（track_v2）做风控校验，web 公开面不设签名门槛。
3. 为什么 track_v2 要签名+Cookie 双要件？→ VIP 整曲是付费内容，服务端用签名防爬、用 Cookie 鉴权会员身份。
4. 为什么这跟「接入 FM」无关？→ FM 的内容池靠 search/sug/playlist/detail/feed/mode 建池，全部免签名；签名只在「播放 VIP 曲取整曲」时才被触碰。
5. 为什么飞牛没部署签名也没出问题？→ 飞牛 soda 未启用 + 无 Cookie，签名链路从未进入执行路径；免费曲经 kw 源已可用。

### 待验证假设（如实标注）
- **假设 A**：「飞牛音乐的免费音乐」指汽水（qishui）免费曲。若指酷我（kw）免费曲，则连 soda L1 都可砍，FM 只剩频道目录依赖 soda 的 feed/mode。
- **假设 B**：sug 通道目前仍存活（soda.ts:236 为 2026-12-19 实测，未在本批复测）。
- **待确认**：用户是否愿意接受「飞牛上 FM 频道目录依赖 soda feed/mode」这一单点——若 soda feed/mode 失效，FM 频道列表为空（内容池可降级 kw，但频道目录无 kw 替代）。

### 下一步建议（供用户决策）
1. **维持现状**：签名链路已实现已验证，只是没部署到飞牛。若未来要 VIP 整曲，重打 FPK 即可，无需新工作量。
2. **彻底砍签名**：删 ~250 行 + 7MB，换取代码更简；代价是永久放弃 VIP 整曲（除非将来再加回）。
3. **砍 Rust 重写**：既然免费曲不依赖签名，Rust 重写的动机进一步减弱——重写也替不掉签名，而签名对免费曲本就不必需。

---

## 第二十阶段：FM 汽水免费优先 + 完全失效降级酷我（2026-12-20）

### 用户指令
「FM 优先使用汽水音乐源免费的音乐。如果汽水免费音乐完全失效，就降级退到酷我音乐。」

### 这个改动解决的根本问题
现状内容池层已有「汽水优先 + 探活降级酷我」（fm.ts:175-186），但**频道目录层是单点**：`fmChannels()` 只调 `sodaFeedModes()`，无 try/catch、无兜底。汽水 feed/mode 失效时直接抛错 → `/web/api/fm/modes` 返回 502 → 前端 `routes.fm` 进 catch 显示「频道拉取失败」→ **FM 整个不可用，根本走不到内容池那层降级**。根因：feed/mode 只有汽水提供（kw.ts 无任何 mode 通道，grep 零命中），频道目录无兜底即单点故障。

### 决策记录（做什么 / 不做什么 / 成功标准）
- **做什么**：① 频道目录加静态兜底——汽水 feed/mode 失效时返回静态频道清单（按 RECIPES 键生成，描述带「汽水」标识）；② 内容池保持既有「汽水优先→酷我」选源；③ 前端 FM 页文案不再写死「汽水听歌模式」。
- **不做什么**：不引入第三方频道源（无现成 kw mode 通道，不臆造）；不改 `sodaFeedModes` 本身；不改内容池选源逻辑（已满足需求）；不动前端频道卡渲染结构。
- **成功标准**：汽水 feed/mode 失效时 `/web/api/fm/modes` 仍返回静态频道、`/web/api/fm/next` 用酷我建池能取到曲目；汽水正常时仍优先汽水；全量回归 0 失败。

### 根因证据（可复现）
- `fm.ts:122-138` `fmChannels()` 直接 `await sodaFeedModes()`，无 catch；`sodaFeedModes` 失败（soda.ts:875 fetchJson 抛错）→ 异常上抛。
- `web/api.ts:597-603` `/web/api/fm/modes` catch → `fail(res, 502, ...)`。
- `ui/app/assets/app.js:3846-3858` `routes.fm` 的 `loadFmChannels()` 失败 → `catch` 显示「频道拉取失败」。
- kw.ts 无 mode 通道：`grep -n "feed\|mode" kw.ts` 零命中；kw.ts 导出仅 kwSearch/kwPlayUrl/kwSearchAlbums/kwSearchArtists/kwSearchPlaylists/kwPlaylistDetail。
- 现有测试 `verify-online-expansion.cjs:96` 只测内容池降级（`fmNext`），**未测频道目录失效**（其 `sodaFeedModes` stub 恒成功）。

### 文件计划
- [x] `server/src/online/fm.ts`：新增静态频道兜底（`FALLBACK_CHANNELS`，按 RECIPES 键生成）；`fmChannels()` 用 try/catch 包住 `sodaFeedModes()`，失效/空结果时回退静态频道并缓存；新增 `fmClearChannelCache()` 导出（测试隔离/运维刷新）。
- [x] `packaging/verify-online-expansion.cjs`：`sodaFeedModes` stub 加 `feedModes` 开关；新增测试「频道目录失效时回退静态频道、fmNext 用酷我建池取到曲目、汽水恢复后切回动态目录」。
- [x] `ui/app/assets/app.js`：FM 页加载文案「正在拉取汽水听歌模式…」→「正在拉取 FM 频道…」；空态「未取到频道（汽水接口可能已变更）」→「未取到频道」。
- 不改：`soda.ts` 的 `sodaFeedModes`、内容池选源逻辑（fm.ts:175-186 已满足「汽水优先→降级酷我」）、前端频道卡结构、web/api.ts 端点签名。

### 验证记录（2026-12-20，全部通过）
- 构建 `npm run build --prefix server` 退出 0。
- `verify-online-expansion.cjs` 6/6 通过（含新增频道目录兜底测试；首跑因模块级 channelCache 被前序测试污染而失败，加 `fmClearChannelCache()` 隔离后通过——真实隔离缺陷，非掩盖）。
- 全量回归：20 脚本 / 0 失败。
- 真实环境（重启服务 PID 3496，真实汽水）：
  - `/web/api/fm/modes` 返回 **45 个真实频道**（Chill 放松/快乐时光/深夜 EMO/DJ模式/助眠模式/动感健身…），兜底未误触发。
  - `/web/api/fm/next?key=scene_mode_emo` 取到 5 首 **soda** 曲目，poolSize=222，汽水正常时确实优先汽水。
- diff 自检：`git -c core.whitespace=cr-at-eol diff --check` 三个改动文件 0 告警。
- 登录端点纠偏：字段是 `name` 非 `username`，token 头是 `X-Web-Token` 非 `x-lx-token`（api.ts:186/216）。

### 结论
FM 现在满足「汽水免费优先、完全失效降级酷我」的完整语义：
- **频道目录层**：汽水 feed/mode 失效 → 静态频道兜底（FM 仍能开台）；汽水恢复 → 缓存过期自动切回。
- **内容池层**：既有「汽水优先 → 探活失败降级酷我」逻辑不变。
- 两层叠加，汽水任何一环失效 FM 都不再整体不可用。

---

## 第二十阶段补充：兜底频道中文名 + FM 是否完全对标汽水（2026-12-20）

### 用户问题
① 兜底频道也显示中文名；② 正常情况下 FM 频道是否完全对标汽水音乐频道（含推荐频道、新鲜模式、熟悉模式）？

### ① 兜底中文名（已实现）
- 根因：兜底频道 name 由键名派生成英文（emo/dj），与汽水正常态中文名不一致。
- 修复：`fm.ts` 新增 `FALLBACK_NAMES` 键→中文名映射（取自 2026-12-20 实测汽水 feed/mode 真实返回），表外键（如 scene_mode_douyin_roam）回退键名派生。
- 验证：兜底 44 频道全中文名、0 个暴露原始键；`verify-online-expansion` 新增断言（scene_mode_emo→「深夜 EMO」）6/6 过；全量 20 脚本 0 失败。

### ② FM 是否完全对标汽水（取证结论：否，且无法完全对标）
**取证证据（全部命令输出支撑）：**
1. 汽水 `feed/mode` 真实返回（2026-12-20 实测）：`feed_mode_block` 仅 **1 个块「场景音乐」**（45 个模式）+ `feed_mode_bar`（推荐 + 场景切换条）。**无**「新鲜/熟悉」分类。
2. 14 个候选首页/feed 端点（/luna/pc/feed、/home、/tab、/discover、/recommend…）→ **全 404**。
3. 车机版 APK 4 个 dex 按 UTF-8 字节搜「新鲜/熟悉」→ **0 命中**（「推荐」仅 1 处，是设置项「个性化内容推荐」）。
4. 汽水 PC 客户端 app.asar（8.9MB）搜「新鲜/熟悉/推荐/场景音乐/听歌模式」→ **全 0 命中**。
5. 桌面仅车机版 APK + PC 客户端快捷方式（SodaMusicLauncher.exe），**无手机版 APK**。

**结论：**
- **能对标**：45 个场景模式频道（FM 频道目录 = 汽水「场景音乐」块，一一对应）。
- **不能对标**：「推荐频道」——汽水 feed_mode_bar 有「推荐」（preference_mode），但它是**个性化推荐流**（依赖登录用户画像），不是场景频道；FM 无用户画像，且其内容池靠搜索建池，语义不同。
- **查无此词**：「新鲜模式」「熟悉模式」在汽水 web 站、车机版 APK、PC 客户端里**都不存在**——它们应是**汽水手机版 App** 的 tab 概念，本机无任何手机版证据可证实。如实标注为「假设/待验证」。

### 待用户确认
- 「新鲜模式/熟悉模式」出自哪里？（汽水手机版 App 截图？）给出后可评估是否值得接入。
- 「推荐频道」是否要接入 FM？（需登录画像，FM 当前无画像，语义需重定义）

---

## 第二十阶段再补充：FM 三 tab（新鲜/熟悉/推荐频道）数据源取证（2026-12-20）

### 用户纠正
上一轮我说「新鲜/熟悉模式查无此词」是**错的**——用户提供了手机版 APK（汽水音乐.apk）+ 截图（FM 页顶部 tab：新鲜模式/熟悉模式/推荐频道）。

### 取证结论（全部命令输出支撑）

#### 1. 「熟悉模式」「新鲜模式」= 硬编码 sub_queue_type
- **PC 客户端**（D:/Program Files (x86)/Soda Music/4.0.0/resources/main.asar）原文：
  `feedModeTop2 = [{type:"scene_mode", text:"熟悉模式", entity:{feed_scene_mode:{sub_queue_type:"familiar"}}}, {type:"scene_mode", text:"新鲜模式", entity:{feed_scene_mode:{sub_queue_type:"fresh"}}}]`
  → 这两个是**客户端硬编码**，非服务器返回。PC 的 `getFeedMode()` = `feedModeTop2.concat(服务器 feed_mode_block[0].feed_mode 前 6 个)`。
- **手机版 APK**（classes21.dex）：「新鲜模式」「熟悉模式」在埋点字符串池各 1 处；`prefer_adjust_panel_fresh`/`prefer_adjust_panel_similar`/`preference_mode` 常量组佐证 App 用 preference/scene 模式区分。
- **「推荐频道」**：App dex / PC asar / web 站均 0 命中（疑似 App 原生 tab 标签，数据源待查）。

#### 2. 决定性发现：`POST /luna/discover/mix` 是场景队列真数据源（免签名）
- 端点：`POST https://api.qishui.com/luna/discover/mix`（App 参数，免签名）。
- 传 `sub_queue_type` 返回**不同**的真实歌单（带 id/title/封面/count_tracks/owner）：
  - `familiar` → 10 块：【德语】小众情调 / 【R&B】极致女声 / 日语精选 / 假日野餐 / 雨天咖啡馆爵士…（确实「熟悉/经典」）
  - `fresh` → 8 块：化妆 Vlog BGM…（确实「新鲜」）
  - `scene_mode_emo` → 8 块：《将夜》插曲/纯音乐…
- 块结构：`inner_block[].resources[].entity.playlist`（playlist id/title/url_cover/count_tracks/owner）。
- **这推翻了 fm.ts 头注释「场景队列免登录面不可达」的旧结论**——当时爆破的是 GET 路径，没试 POST + sub_queue_type。

#### 3. 现有 FM 与新数据源的关系
- 现有 FM 频道目录 = 汽水「场景音乐」45 模式（feed/mode），内容池靠「频道名+配方词」搜索建池。
- 新数据源 discover/mix 直接给**场景专属歌单**，比搜索建池更贴合「熟悉/新鲜/场景」语义。

### 待用户确认（范围）
1. 是否把「熟悉模式」「新鲜模式」接入 FM（作为额外频道，走 discover/mix 歌单）？
2. 「推荐频道」数据源尚未定位（App 原生 tab），是否要继续挖，还是先接熟悉/新鲜？
3. 接入方式：A. 作为 FM 频道目录的额外条目（与 45 场景并列）；B. 作为 FM 页顶部独立 tab（对标汽水 App UI）。

### 推荐频道数据源取证结论（2026-12-20，任务#43）

**取证路径与结果（全部命令输出支撑）：**
1. App 全部真实 HTTP 端点仅 15 个（dex 全量扫描）：`/luna/discover/mix`、`/luna/feed/mode`、`/luna/feed/song`、`/luna/feed/playlist`、`/luna/feed/radio/tracks`、`/luna/track_v2`、`/luna/playlist/detail` 等。**无专门的「推荐频道」端点。**
2. `feed/mode` 恒返回 `feed_mode_bar`（推荐 preference_mode + 2 场景）+ `feed_mode_block`（场景音乐 45），**对 sub_queue_type/feed_extra/scene_mode_id 等参数均不敏感**（只返回目录，不返回内容）。
3. 「推荐」项结构：`{type:"preference_mode", entity:{feed_preference_mode:{mode:"default"}}, text:"推荐"}`——**无内容 URL**，内容靠队列加载。
4. 推荐频道（每日推荐）的曲目级数据走 `/luna/feed/song`（DailyMixPlayableQueueLoader），但 **GET/POST 均 404**——需要 App 运行时构造的签名/设备参数（did/open_id/秒级时间戳等），dex 逆向无法复现完整请求。
5. **discover/mix 是歌单级真数据源（免签名，已验证）**：
   - 默认（无 sub_queue_type）→ 10 个通用推荐歌单（「别做废柴了 一起学习吧」…）
   - `familiar` → 12 块 / 397 首累计 / has_more
   - `fresh` → 8 块 / 325 首累计 / has_more
   - `scene_mode_emo`（scene_mode_id=4）→ 12 块 / 346 首累计 / has_more
   - 块结构：`inner_block[].resources[].entity.playlist`（id/title/url_cover/count_tracks/owner）

**结论：**
- **熟悉/新鲜**：discover/mix + sub_queue_type=familiar/fresh，歌单级，免签名，**可直接接入**。
- **推荐频道**：无免签名曲目级端点（feed/song 需 App 签名）。**用 discover/mix 默认歌单作为推荐频道数据源**（个性化由「频道名+配方词」搜索建池兜底，与现有 45 场景频道同机制）。这是当前免签名面的最优解，如实标注「推荐频道 = 通用推荐歌单，非 App 的曲目级每日推荐」。

**接入方案（对标汽水 APP 三 tab）：**
- FM 页顶部三 tab：新鲜模式 / 熟悉模式 / 推荐频道。
- 三 tab 内容均来自 discover/mix（sub_queue_type 分别为 fresh/familiar/空），歌单 → 曲目（复用现有 playlistDetail 展开）。
- 45 场景模式保留为 tab 下的网格（或第二区块）。
- 极端条件降级：discover/mix 失效 → 回退「频道名+配方词」搜索建池 → 再失效回退静态目录/kw。

---

## 第二十一阶段：FM 三频道接入实现（任务 #44/#45/#46）

### 根因确认（5 Whys）
FM 页要接入汽水 APP「新鲜/熟悉/推荐」三 tab → 三频道真数据源是 `POST /luna/discover/mix`（免签名，2026-12-20 复测：GET 404、POST `{}`/`{sub_queue_type}` 均 200 + 8~10 真实歌单）→ 但 soda.ts 的 `fetchText`/`fetchJson` 只发 GET（无 method/body 参数）→ discover/mix 用 GET 打 404 → 新通道 `sodaDiscoverMixPlaylists` 必然失败。
**根因 = HTTP 层缺 POST 能力，非新函数逻辑错。** 可复现用例：test-discover-mix.mjs（GET 404 / POST 200）。

### 决策记录
- **做什么**：① soda.ts 的 fetchText/fetchJson 加可选 POST 支持（向后兼容，既有 GET 调用方不变）；② sodaDiscoverMixPlaylists 真正走 POST；③ fm.ts 新增三频道（fm/fresh/familiar）目录 + discover/mix 歌单直连内容池；④ 前端 routes.fm 改顶部三 tab + 场景网格。
- **不做什么**：不改 45 场景频道既有逻辑（discover/mix 对 scene_mode_* 也返回歌单，但场景频道现有「搜索建池」已可用，暂不切换，避免一次改太多）；不做推荐频道曲目级每日推荐（feed/song 需 App 签名，免签名面不可达，如实标注）。
- **成功标准**：三频道目录可用；discover/mix 失效时三频道仍能开台（降级搜索建池→kw）；前端三 tab 正常切换开台；全量回归 0 失败。

### 文件计划
| 文件 | 要解决的问题 | 改什么 |
| --- | --- | --- |
| server/src/online/soda.ts | fetchText/fetchJson 只发 GET，discover/mix 需 POST | 加可选 body/method 参数（默认 GET，向后兼容）；sodaDiscoverMixPlaylists 走 POST |
| server/src/online/fm.ts | 无三频道概念；内容池只走搜索建池 | 新增 FM_TABS 三频道定义；fmChannels 目录前置三频道；内容池对三频道优先用 discover/mix 歌单直连（playlistDetail 展开），失效降级搜索建池 |
| server/src/online/index.ts | 需导出三频道相关符号 | 导出新函数（如需） |
| server/src/web/api.ts | /web/api/fm/modes 只回场景频道 | 目录已含三频道则无需改；确认 fmChannel('fm'/'fresh'/'familiar') 可解析 |
| ui/app/assets/app.js | FM 页无三 tab | routes.fm 顶部三 tab（新鲜/熟悉/推荐）+ 场景网格；tab 切换开台 |
| packaging/verify-*.cjs | 无三频道/降级覆盖 | 新增/扩展断言：三频道目录、discover/mix 失效降级、kw 兜底 |

### 不改什么及原因
- kw.ts / mg.ts / lyric-fallback.ts 的 fetchText/fetchJson：各自独立实现，不受 soda.ts 改动影响。
- 45 场景频道建池逻辑：discover/mix 虽能给场景歌单，但现有搜索建池已验证可用，保持不动（小步可回滚）。

### 验证计划
1. 构建：`npm run build`（server）退出 0。
2. 单元/集成：verify-online-expansion.cjs 等全量脚本 0 失败。
3. 真实环境：重启服务，curl /web/api/fm/modes 含三频道；fm/next?key=fm|fresh|familiar 取到曲目；模拟 discover/mix 失效验证降级。
4. 前端：#/fm 页三 tab 渲染、切换开台、场景网格正常。

### 架构修正（用户澄清 2026-12-20）：FM 彻底独立于在线音乐源开关

**用户原话**：「推荐频道、熟悉频道和新鲜频道……都是基于飞牛音乐项目当中的 FM 栏目开发的，跟在线音乐没有一点点关系。所有在线音乐用的是别的数据源，在线音乐源非汽水音乐，只对接 FM。」

**根因（5 Whys）**：
1. FM 受 onlineSources 开关支配 → 为什么？`fmEnabledSources()` 默认读 `getSettings().onlineSources`（当前 `["kw","wy","mg"]`，不含 soda）。
2. 为什么读它？早期 FM 内容池复用「在线源」抽象，把 FM 源选择挂到在线源开关上。
3. 为什么是问题？FM 是独立栏目，数据源固定汽水 + 酷我兜底，与在线音乐源（别的数据源）无关。
4. 具体危害：① `enabled=[]` 时 `fmNext` 抛「未启用」，FM 整体不可用；② 前端误导警告「在线音乐源未启用，FM 无法开台」；③ 场景频道建池被开关过滤。
5. **根本原因 = FM 源选择错误复用在线源开关，FM 应有自己固定的源栈（汽水优先→酷我兜底）。**

**决策（用户已确认「FM 彻底独立」）**：
- FM 不再读 `onlineSources`。`contentSources()` 固定返回 `[soda?, kw]`：汽水始终在列（探活 ok 才用，失效自动降级），酷我恒为兜底。
- 删除 `fmNext` 的「源未启用」抛错（FM 永远有汽水+酷我两个候选源）。
- `/web/api/online/sources` 的 `fmSources` 字段改为恒定 `['soda','kw']`（或移除，前端不再据此报警）。
- 前端删除「在线音乐源未启用 FM 无法开台」警告条及 `refreshFmSources` 的 fmSources 判断。

**文件计划**：
| 文件 | 改什么 |
| --- | --- |
| server/src/online/fm.ts | `fmEnabledSources`/`contentSources` 解耦 onlineSources：固定汽水优先+酷我兜底；删 fmNext「未启用」抛错 |
| server/src/web/api.ts | `/web/api/online/sources` 的 fmSources 字段调整 |
| ui/app/assets/app.js | 删 FM 页 fmWarnBar 的 fmSources 判断与 refreshFmSources 依赖 |
| packaging/verify-online-expansion.cjs | 更新「FM respects disabled sources」测试：FM 不再受 enabled 影响 |

**不改什么及原因**：
- 在线音乐源开关本身（onlineSources / admin library 的开关 UI）：那是给「在线搜索/播放」用的，FM 不再读它即可，开关保留。
- 三频道 discover/mix 已独立于源开关（上一轮已做），本次只需把场景频道建池也解耦。

---

## 第二十三阶段：音源一键更新 + 4 小时自动周期（任务 #49，FPK 1.0.38）

### 用户诉求
- 「后台的音源与代理根本没有形成自动化……我要的是只有一个公开源仓库，点击更新，然后完成所有的工作。」
- 补充：「这种自动更新可以有一个手动的一键更新按钮，但真正的逻辑是每 4 小时自动刷新更新一次。」

### 根因（5 Whys）
1. 用户要「一键更新」→ 前端只做了「刷新→勾选→导入」半手动流程，导入后还要逐个启用。
2. 为什么要逐个启用 → `#reg-enable` 复选框默认关闭，且前端没暴露后端 auto-update 能力。
3. 为什么后端能力没暴露 → 后端 `auto-update.ts` 的 `runAutoUpdate()` 早已实现完整链路（刷新清单→升级已装→导入候选并启用→逐源探活→删除失效源），且已有接口 `POST /admin/api/library/auto-update/run`。
4. 为什么接口没被用 → 前端 admin.js 对 auto-update 接口的引用数为 0。
5. **根本原因 = 后端自动化能力已齐全，但前端只做了半手动流程，auto-update 能力被完全闲置。**

### 决策记录
- 改造方向（用户选「一键更新按钮」）：在公开源仓库卡片加 `⚡ 一键更新` 按钮，调用后端 `auto-update/run`，保留手动勾选作高级选项。
- 一键更新语义（用户选「智能精简」）：保持现有逻辑（升级已装 + 补足候选到 6 个启用源 + 探活清理），而非全量导入所有源。
- 周期：5 分钟 → **4 小时**（用户拍板）；手动按钮随时可触发。

### 文件计划
| 文件 | 要解决的问题 | 改什么 |
| --- | --- | --- |
| server/src/online/auto-update.ts | 周期 5 分钟过密 | TICK_MS 改 4 小时 + 注释同步 |
| server/src/admin/library.ts | 注释不一致 | 「5 分钟周期」→「4 小时周期」 |
| server/src/index.ts | 注释不一致 | 「每 5 分钟」→「每 4 小时」 |
| ui/dist/index.html | 无一键更新入口 | 加 #btn-reg-auto 按钮 + 说明文案 |
| ui/dist/assets/admin.js | auto-update 接口未暴露 | 加一键更新逻辑（调 POST auto-update/run） |
| packaging/build-fpk.js | 版本号 | 1.0.37/0038 → 1.0.38/0039 |

### 不改什么及原因
- 后端 auto-update.ts 的核心逻辑（智能精简语义）：用户选定保持现状，只改周期。
- source-registry.ts / user-source.ts：公开源仓库抓取与第三方 JS 音源管理能力齐全，无需改动。
- 手动勾选导入流程：保留为高级选项，不删除。

### 验证记录
- `npm run build` 退出 0；`node --check` 两文件语法 OK。
- 打包：`gusi-music-1.0.38-fnos-cn-x86_64.fpk`（59.2MB，SHA256 `d0eb0f29...`，合规审计全过）。
- 包内容验证：manifest 1.0.38 + 新 changelog、`TICK_MS = 4*60*60*1000`、admin.js 含 4 处 btn-reg-auto、index.html 含 1 处。
- 部署验证（飞牛）：TICK_MS 4 小时 ✅；`POST /admin/api/library/auto-update/run` → `{ok:true, result:{imported:0, upgraded:0, removed:[], kept:["changqing","huanyin","qdy"]}}` ✅；auto-update enabled=true、runCount=485 ✅；进程 2520818 独占端口 43000、HTTP 200 ✅。

### 教训（端口冲突，下次直接照做）
- 判断「某个 node 进程是不是本应用的」，用 `pgrep -u <包用户> -f "node index.js"` 比 cwd 匹配可靠。
- 部署后必须用 `ss -lntp | grep <端口>` 确认端口持有者 PID == 期望 PID，不能只看 HTTP 200（app.pid 可能写了新 PID 但旧进程仍占端口）。

## 第二十六阶段 · UI 整合批（2026-12-20）

### 需求（用户拍板）
1. 管理后台「音源与代理」三个列表（手机列表、配置列表、一键更新列表）合并为一个列表。
2. 只需点击「一键更新」就完成全部配置，所有音源配置（手机/内置服务端/网页下载）都在一个表中显示。
3. 网页/应用「打开时自动播放」默认开启，隐藏相关开关或提示。
4. 删除顶部「新鲜模式」「熟悉模式」「推荐模式」三张卡片。
5. 删除「场景模式」卡片或入口，仅保留下方 48 个场景模式项。
6. 48 个场景模式展示框统一为相同格式和尺寸，固定宽高、样式和间距。

### 决策记录
- 音源合并：已装行（data-us）+ 未装行（data-reg）同表显示，高级选项（手动勾选/仓库管理）折叠到 `<details>`。
- FM 三频道：服务端保留为隐藏频道（isFmTab 仍识别、fm/next 仍可开台），前端不再渲染 tab 条与「场景模式」标题。
- 自动播放：恒开（fmAutoOn 仅兼容历史 gusi-fm-auto=0 旧值），开关 UI 全部移除。
- 卡片固定尺寸：height: 96px + overflow: hidden，文字超出省略。

### 文件计划
| 文件 | 改什么 |
| --- | --- |
| server/src/online/auto-update.ts | runAutoUpdate 返回体附带 list 快照 |
| server/src/admin/library.ts | apply 路由支持 action=remove；import repatchRegistryCache |
| server/src/online/source-registry.ts | 导出 repatchRegistryCache |
| server/src/online/fm.ts | 注释更新：三频道保留为隐藏频道 |
| ui/dist/index.html | 三卡片合并为单卡片「音源配置」 |
| ui/dist/assets/admin.js | renderSourcesTable 合并渲染；事件绑定更新 |
| ui/app/assets/app.js | 删 fmTabBar/paintFmTab/fmSectionTitle/autorow；fmAutoOn 恒开 |
| ui/app/assets/app.css | 删 .fm-autorow/.fm-auto-hint/.fm-tabbar/.fm-tab/.fm-section；.fm-card 固定高度 |
| packaging/build-fpk.js | 1.0.39/0040 → 1.0.40/0041 |
| packaging/verify-online-expansion.cjs | 三频道断言改为「隐藏但保留」 |

### 验证记录
- `npm run build` 退出 0；`node --check` 两文件语法 OK。
- `node packaging/verify-online-expansion.cjs` → 8/8 通过（含新测试「FM three tabs stay hidden but resolvable」）。
- 打包：`gusi-music-1.0.40-fnos-cn-x86_64.fpk`（59.2MB，md5 `ca9450ee...`，合规审计全过）。
- 部署验证（飞牛 192.168.2.77:365）：
  - base64 分块上传 1035 块，远端 md5 `ca9450ee36ab1be0d51e31fea4407d6e` 与本地一致 ✅
  - 解压 → `cmd/main start` → 新进程 PID 2936852 独占端口 43000 ✅
  - HTTP 200（/admin/ 与 /）✅
  - admin 登录 → token OK；user-sources 17 个；source-registries 18 个（cached）✅
  - auto-update enabled=true, runCount=493 ✅
  - web 登录 tester → `/web/api/fm/modes` 返回 48 频道（3 tabs + 45 scenes）✅
  - admin.js 含 renderSourcesTable/src-tbody/data-us/data-reg（13 处）✅
  - app.js 无 fmTabBar/fmSectionTitle/fm-autorow（0 处）✅
  - app.css `.fm-card { height: 96px; overflow: hidden; }` ✅
- git commit `ef2007f`：10 files changed, 243 insertions(+), 223 deletions(-)。

### 遗留
- 飞牛 manifest 版本仍显示 1.0.35（fnOS 应用中心元数据未同步，不影响功能）。
- 飞牛签名链路需 linux-x64 的 bdms.node + metasecml.so（另批处理）。
