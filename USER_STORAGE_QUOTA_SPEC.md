# 网页版用户存储容量：按需占用与展示规则（功能需求与计算口径）

## 1. 结论与根因

**结论**：用户容量是**逻辑名义配额**，不是物理磁盘预留。注册只给 1GB 名义上限与一个空的用户目录，不预分配、不锁定任何磁盘块；只有真实下载并成功落盘的文件字节才计入该用户的实际占用。10 名用户名义总额 10GB，在未下载任何文件时硬盘实际占用仍为 0（仅 KB 级目录/数据库元数据）。

**当前代码的口径冲突（需修正的根因）**：
- `server/src/user/quota.ts:103`：`usedBytes = getDiskUsedBytes(userName) + usedReserved(userName)`，把「事务性预占」计入了对外暴露的「已用」。因此任务已入队但尚未落盘时，用户端就会看到非零「已用」，与「未落盘 = 0 占用」的口径矛盾。
- `server/src/library/usage.ts` 探测的是下载目标（本地 `statfs` / WebDAV `PROPFIND`），属于**硬盘池**维度，与用户名义配额维度混用会造成误读。
- 三个不同维度共用「容量」一词，导致「10 人 × 1GB = 已占 10GB」「预占 = 已用」「系统数据被当成用户文件」三类错误认知。

**修正方向**：拆分为三个独立口径；预占仅用于并发准入控制，不计入「用户实际占用」；用户端恒以名义配额为分母展示，硬盘池只对管理员可见。

---

## 2. 三个统计口径与计算公式

约定 `GB = 1024³ = 1,073,741,824` 字节，全系统统一使用二进制字节，前端格式化保留两位小数。

| 口径 | 符号 | 定义 | 数据来源 | 是否对普通用户展示 |
| --- | --- | --- | --- | --- |
| 名义配额 | `nominalQuota(u)` | 用户可使用的逻辑上限，默认每人 **1GB**；按现行成长规则可随注册年限 +2GB/年、上限 10GB，管理员 `maxGb` 可覆盖 | `users.json` 注册年 / `maxGb`，不查磁盘 | **是**（用户端以此为满容量分母） |
| 用户实际占用 | `actualUsed(u)` | 该用户已成功落盘、授权目录内、按真实文件路径去重后的文件字节总和 | 实时扫描 `dataPath/library/<u>/**` + SQLite 租户索引 + `download_files`，取 `fs.realpathSync.native` 去重后 `stat.size` | **是**（作为「已用」） |
| 硬盘池真实使用 | `poolUsed` | 承载用户文件的物理硬盘/挂载点/共享存储池真实已用，`= (blocks - bavail) × bsize`，含所有用户文件 + 程序、日志、缓存、数据库、名言数据、Docker 镜像/卷等系统数据 | `statfs` 或目标存储 `PROPFIND` | **否**（仅管理员端） |

### 派生量

```
名义配额总量     = Σ nominalQuota(u)          // 10 用户 = 10GB，纯逻辑汇总，≠ 磁盘占用
有效预占         = reserved(u)                // 仅 active 下载任务的预估字节，非实际占用
展示剩余         = max(0, nominalQuota(u) - actualUsed(u))
可提交余额       = max(0, nominalQuota(u) - actualUsed(u) - reserved(u))
准入判定         = actualUsed(u) + reserved(u) + incomingEstimate <= nominalQuota(u)
硬盘池剩余       = bavail × bsize             // 与名义配额独立，单独判定
```

### 计量排除规则（保证「未落盘 = 0」）

1. `.part` 临时文件、点号隐藏文件不计入；仅原子发布成功（`link` 到目标路径、任务 `done` 且 `recordDownloadFile` 已写）的最终文件计入。
2. 同一 `realpath`（硬链、软链、目录与索引双重登记、多用户指向同一文件）只计一次。
3. 文件已被外部删除或不可读时 `stat` 失败即跳过，不残留幽灵占用。
4. 系统与其他用户数据**绝不**计入某个用户的 `actualUsed`。
5. 不创建占位文件、不预建稀疏文件、不做块级预留；注册仅建空目录与数据库记录。

---

## 3. 功能需求

| 编号 | 需求 | 验收要点 |
| --- | --- | --- |
| FR-01 | 按需分配 | 注册分配 1GB 名义配额与空用户目录，磁盘增量仅 KB 级元数据；不锁定物理空间。 |
| FR-02 | 落盘计量 | `actualUsed` 只统计成功落盘文件，实时按 `realpath` 去重扫描；`.part`/隐藏/失败文件一律排除。 |
| FR-03 | 三口径隔离 | API 同时返回名义配额、实际占用、有效预占；硬盘池数据仅管理端可见，不参与用户容量百分比计算。 |
| FR-04 | 并发准入 | 入队与预占在同一 SQLite 事务内完成，用 `actualUsed + reserved + estimate <= nominalQuota` 防并发超额；预占不计入「已用」。 |
| FR-05 | 事务终结释放 | 任务进入 `done/failed/skipped`、被移除、重试或被删除时释放对应预占；服务重启清理孤儿预占与残留 `.part`。 |
| FR-06 | 展示一致性 | 用户端容量条恒显示「已用 X / 1 GB」，进度 `actualUsed / nominalQuota`；满容量是名义上限而非物理预分配。 |
| FR-07 | 双类错误 | 区分「用户配额不足」与「服务器硬盘池不足」，返回不同错误文案，禁止把系统盘耗尽误报为用户超额。 |
| FR-08 | 删除即时生效 | 物理文件 `unlink` 成功后实际占用即时下降；仅从队列移除而不删文件时占用不降。 |

---

## 4. 状态处理矩阵

| 场景 | 名义配额 | 有效预占 | 用户实际占用 | 硬盘池 | 任务/UI 状态 |
| --- | --- | --- | --- | --- | --- |
| 注册完成 / 10 名新用户 | 每人 1GB（合计 10GB） | 0 | 每人 0 | 仅 KB 级目录与 DB 元数据 | UI 显示 `0 / 1 GB` |
| 下载入队（预估 8MB） | 1GB | +8MB | **不变（0）** | 不变 | `pending`；UI 可另标「进行中预留 8MB」，不并入已用 |
| 下载中（`.part` 写入 5MB） | 1GB | 8MB | **不变（0）** | 临时占用 5MB | `downloading`；`.part` 排除统计 |
| 实际大小超过预占 | 1GB | 按真实大小扩容并再次事务判定 | 不变 | 临时文件增大 | 扩容失败 → `DownloadQuotaError`，立即终止并清理 |
| 下载成功落盘 8MB | 1GB | 释放归 0 | **+8MB** | +8MB | `done`；UI 显示 `0.01 / 1 GB` |
| 下载失败 / 超时 / 中止 / 目标未授权 | 1GB | 释放归 0 | **不变** | `.part` 删除后复原 | `failed` 并附原因；重试需重新走准入与预占 |
| 磁盘池空间不足 | 1GB | 释放归 0 | 不变 | 无可用块 | 独立报错「服务器存储空间不足」，不归责用户配额 |
| 删除已下载文件成功 | 1GB | 0 | **− 文件大小** | 释放对应块 | `unlink` 成功后即时更新；多引用按 `realpath` 唯一集合判定 |
| 删除失败（占用/权限/路径未授权） | 1GB | 0 | **不扣减** | 不变 | 返回失败原因，不产生虚假余量 |
| 仅从队列移除（不删文件） | 1GB | 释放归 0 | **不变** | 不变 | 任务记录删除，磁盘文件仍在，占用维持 |
| 超额入队：`actual + reserved + incoming > nominal` | 1GB | 拒绝新增 | 不变 | 不创建 `.part` | 拒绝受理，返回「网盘容量不足：已用 X / 配额 1GB（含进行中 Y）」 |
| 超额重试 / 恢复 | 1GB | 原预占释放后仍不足则拒绝 | 不变 | 不变 | `failed`，提示清理文件或等待进行中任务完成 |
| 服务重启 / 崩溃恢复 | 1GB | 清理孤儿预占（只保留活跃任务） | 以磁盘实时扫描为准 | 清理残留 `.part` | 统计自动收敛，无漂移 |

---

## 5. 展示规则

**用户端（下载中心 / 设置页）**
- 容量条：`已用 {formatBytes(actualUsed)} / {effectiveGb} GB`，默认每人 `0.00 / 1 GB`；进度条百分比 `actualUsed / (effectiveGb × GB)`，上限 100%。
- 有进行中任务时，可额外显示次级文案「进行中预留 {formatBytes(reserved)}」，用浅色段表示，**不并入「已用」数字**。
- 不显示硬盘池总量/已用/剩余，不显示「10 人共 10GB 已占」类逻辑汇总作为磁盘结论。
- 超额时禁用提交并在错误提示中说明真实原因（用户配额不足 vs 服务器空间不足）。

**管理端**
- 分三栏独立展示：① 名义配额总额 `Σ nominalQuota`；② 用户实际占用合计 `Σ actualUsed`；③ 硬盘池真实使用 `poolUsed / poolTotal`（含系统数据）与 `poolFree`。
- 明确标注：① 是权利上限之和，不是磁盘预留；② ≤ ③ 中用户文件部分；③ 包含②以及系统/缓存/其他数据，三者不可直接等价或相减。

---

## 6. 接口契约与现有代码差异

`GET /web/api/quota` 建议返回（向后兼容既有 `effectiveGb / limitGb / usedBytes / remainingBytes / note`）：

```json
{
  "nominalGb": 1,
  "effectiveGb": 1,
  "limitGb": 10,
  "usedBytes": 0,
  "actualUsedBytes": 0,
  "reservedBytes": 0,
  "remainingBytes": 1073741824,
  "commitAvailableBytes": 1073741824,
  "note": "名义配额 1GB / 实际占用 0.00GB / 进行中预留 0.00GB"
}
```

与现状的差异（后续实现清单，本次仅出规格不改代码）：
1. `quota.ts`：`usedBytes` 改为纯 `getDiskUsedBytes(userName)`；新增 `actualUsedBytes`、`reservedBytes`、`commitAvailableBytes`，`remainingBytes` 按 `nominal - actualUsed` 计算；准入用 `commitAvailableBytes`。
2. `downloads/queue.ts`：入队/扩容/重试沿用 `setReservationWithinTransaction`，仅把错误文案与 `getQuota` 字段对齐。
3. `web/api.ts`：云盘复制（约 658 行）的 `remaining` 改用 `commitAvailableBytes`，保证批量复制也受并发预占保护。
4. `ui/app/assets/app.js`（约 3080–3099 行）：容量条分母与已用数字取新口径，预留量单独展示。
5. `admin/admin.ts`（约 464–488 行）：管理端三口径分栏，可选附带 `getTargetUsage` 的硬盘池探测结果。

---

## 7. 可复现验收用例

1. **零占用验证**：新建 10 名用户 → `Σ nominalQuota = 10GB`，每人 `actualUsed = 0`；挂载点 `statfs` 使用量相对基线仅增 KB 级元数据。
2. **真实落盘验证**：用户 A 成功下载 8MB 文件 → `actualUsed(A) = 8MB`，其余 9 人 0，硬盘池 +8MB；UI 显示 `0.01 / 1 GB`。
3. **失败零占用验证**：用户 B 下载写入 6MB 到 `.part` 后中断/超限失败 → `.part` 已删除、`reserved = 0`、`actualUsed(B) = 0`。
4. **删除回收验证**：删除 A 的 8MB 文件 → `actualUsed(A) = 0`，硬盘池可用回增 8MB；仅移除队列记录则不下降。
5. **超额拒绝验证**：用户 C 已用满 1GB 后再提交 5MB → 拒绝受理，任务不入队、`actualUsed` 维持 1GB、无 `.part` 残留。
6. **并发防超额验证**：剩余 1GB 时同时提交两个 600MB 任务 → 仅一个通过预占，另一个被拒，`actualUsed + reserved <= 1GB`。
