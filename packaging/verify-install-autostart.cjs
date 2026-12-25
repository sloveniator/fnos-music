/**
 * 验证「安装后自动启动」根因修复。
 * 覆盖：
 *  1. 静态断言：打包源 install_callback 在配置保存后确实调用 main start，且失败不阻断安装。
 *  2. 可复现用例：真实执行 install_callback（用 mock 的 main + 受控环境），
 *     证明修复后 start 被调用；对比旧脚本（去掉启动段）则不被调用。
 *  3. 幂等语义：main 的 start_process 在 status 命中时返回 0，重复调用安全。
 */
'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '..')
const CB = path.join(ROOT, 'build', 'cmd', 'install_callback')
const MAIN = path.join(ROOT, 'build', 'cmd', 'main')

test('打包源存在且为 shell 脚本', () => {
  assert.ok(fs.existsSync(CB), 'install_callback 不存在')
  const src = fs.readFileSync(CB, 'utf8')
  assert.match(src, /^#!/, '缺少 shebang')
})

test('静态：install_callback 在配置保存后调用 main start', () => {
  const src = fs.readFileSync(CB, 'utf8')
  assert.match(src, /Install config saved/, '未找到配置保存日志锚点')
  const savedAt = src.indexOf('Install config saved')
  const startAt = src.indexOf('"${SCRIPT_DIR}/main" start')
  assert.ok(startAt > savedAt, 'main start 调用不在配置保存之后')
})

test('静态：启动失败不阻断安装（失败分支仍 exit 0）', () => {
  const src = fs.readFileSync(CB, 'utf8')
  assert.match(src, /start_rc=\$\?/, '未捕获 start 返回码')
  assert.match(src, /install kept, manual start available/, '缺少失败不阻断的日志语义')
  const failBranch = src.indexOf('install kept, manual start available')
  const exit0 = src.lastIndexOf('exit 0')
  assert.ok(exit0 > failBranch, 'exit 0 不在失败分支之后')
})

test('静态：用脚本自身目录定位 main（不依赖 TRIM_APPDEST）', () => {
  const src = fs.readFileSync(CB, 'utf8')
  assert.match(src, /SCRIPT_DIR="\$\(cd "\$\(dirname "\$0"\)" && pwd\)"/, '未用脚本自身目录定位')
  assert.match(src, /\$\{SCRIPT_DIR\}\/main/, 'main 定位未使用 SCRIPT_DIR')
})

test('静态：main start_process 幂等（status 命中直接返回）', () => {
  const src = fs.readFileSync(MAIN, 'utf8')
  const at = src.indexOf('start_process()')
  assert.ok(at >= 0, 'main 缺少 start_process')
  const body = src.slice(at, at + 400)
  assert.match(body, /if status; then\s*\n\s*return 0/, 'start_process 缺幂等保护')
})

// ---- 可复现用例：真实跑一遍 install_callback 的启动段 ----
function runCallbackWithMockMain ({ withStart }) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-autostart-'))
  // 取打包源；旧脚本对照 = 移除启动段（模拟修复前）
  let src = fs.readFileSync(CB, 'utf8')
  if (!withStart) {
    const marker = 'log_msg "Install config saved: app_port=${APP_PORT_EFFECTIVE}"'
    const idx = src.indexOf(marker)
    assert.ok(idx >= 0, '未找到配置保存锚点')
    // 修复前：配置保存后直接 exit 0，丢弃其后全部启动段
    src = src.slice(0, idx + marker.length) + '\nexit 0\n'
  }
  // 用真实目录副本：SCRIPT_DIR 自然指向 d，main 与 runtime shim 都在同目录
  const cb = path.join(d, 'install_callback')
  fs.writeFileSync(cb, src, { mode: 0o755 })

  // mock main：把调用记录到 marker 文件
  const marker = path.join(d, 'MAIN_CALLED')
  const mainShim = '#!/bin/bash\nprintf "%s %s\\n" "$1" "$$" >> "$MOCK_MARKER"\nexit ${MOCK_START_RC:-0}\n'
  fs.writeFileSync(path.join(d, 'main'), mainShim, { mode: 0o755 })

  // mock 运行时脚本：提供 install_callback 调用到的所有函数（空实现/返回确定值）
  // 否则 assert_package_identity / prepare_package_runtime 未定义会在到达启动段前 exit 1
  const mocks = {
    'runtime_bootstrap.sh': 'rotate_log_file() { :; }\n',
    'runtime_privilege.sh': 'assert_package_identity() { return 0; }\nensure_managed_file_writable() { return 0; }\n',
    'runtime_data.sh': 'prepare_package_runtime() { return 0; }\nresolve_app_share_dir() { echo "${MOCK_SHARE_DIR:-/tmp/gusi-share}"; }\n',
    'runtime_paths.sh': 'resolve_install_profile_file() { return 1; }\n',
  }
  for (const [f, body] of Object.entries(mocks)) {
    fs.writeFileSync(path.join(d, f), '#!/bin/bash\n' + body, { mode: 0o755 })
  }

  const env = {
    ...process.env,
    TRIM_PKGVAR: path.join(d, 'pkgvar'),
    MOCK_MARKER: marker,
    MOCK_START_RC: process.env.MOCK_START_RC || '0',
    wizard_app_port: '43999',
    wizard_admin_password: 'test-pass',
    GUSI_HANDOFF: '1',
  }
  fs.mkdirSync(env.TRIM_PKGVAR, { recursive: true })
  try {
    const out = execFileSync('bash', [cb], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15000 })
    return { called: fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8') : '', rc: 0, out, dir: d }
  } catch (e) {
    return { called: fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8') : '', rc: e.status, out: (e.stdout || '') + (e.stderr || ''), dir: d }
  }
}

test('可复现：修复后 install_callback 会调用 main start', () => {
  const r = runCallbackWithMockMain({ withStart: true })
  assert.equal(r.rc, 0, `install_callback 退出码应为 0，实得 ${r.rc}；输出：${r.out}`)
  assert.match(r.called, /^start /, `main 应以 start 参数被调用，实得：${JSON.stringify(r.called)}`)
})

test('可复现：修复前（无启动段）install_callback 不会调用 main', () => {
  const r = runCallbackWithMockMain({ withStart: false })
  assert.equal(r.rc, 0)
  assert.equal(r.called, '', `修复前不应调用 main，实得：${JSON.stringify(r.called)}`)
})

test('可复现：main start 失败时安装回调仍 exit 0（不阻断安装）', () => {
  const prev = process.env.MOCK_START_RC
  process.env.MOCK_START_RC = '7'
  try {
    const r = runCallbackWithMockMain({ withStart: true })
    assert.match(r.called, /^start /, '失败场景也应尝试调用 main start')
    assert.equal(r.rc, 0, `启动失败不应阻断安装，install_callback 仍应 exit 0，实得 ${r.rc}`)
  } finally {
    if (prev === undefined) delete process.env.MOCK_START_RC
    else process.env.MOCK_START_RC = prev
  }
})
