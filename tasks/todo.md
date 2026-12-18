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
