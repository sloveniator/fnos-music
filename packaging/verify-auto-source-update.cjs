// 回归：音乐源自动更新调度器 —— 首轮自动导入 + 探活保留稳定源 + 状态落盘
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')

const base = 'E:/Programs/fnmusic/server/server'
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-autoup-'))
global.lx = { dataPath: dataDir, userPath: path.join(dataDir, 'users') }
const auto = require(path.join(base, 'online/auto-update.js'))
const us = require(path.join(base, 'online/user-source.js'))

// worker 心跳定时器会阻止进程自然退出；跑完立即强制退出，避免拖住整套回归
test.after(() => {
  try { us.shutdownUserSources() } catch {}
  // 保留 node:test 已设置的退出码（失败时非 0），只解决"定时器挂住不退出"
  setTimeout(() => process.exit(process.exitCode || 0), 300).unref()
})

test('自动更新：跑一轮后至少有稳定源被导入并启用、状态落盘', { timeout: 180000 }, async () => {
  const r = await auto.runAutoUpdate()
  assert.equal(r.ok, true, '首轮更新应成功: ' + (r.error || ''))
  assert.ok(r.result, '应返回结果摘要')
  const enabled = us.listUserSources().filter((m) => m.enabled)
  assert.ok(enabled.length >= 1, '至少保留 1 个可用源')
  // 保留的源必须真能解析直链（kept 非空 => 探活通过）
  assert.ok(r.result.kept.length >= 1, 'kept 应非空')
  const st = auto.getAutoUpdateState()
  assert.ok(st.lastSuccessAt > 0, 'lastSuccessAt 应写入')
  assert.equal(typeof st.enabled, 'boolean')
  console.log('AUTO_UPDATE_RESULT', JSON.stringify(r.result), 'enabledSources=', enabled.length)
})

test('自动更新：可关停 / 状态可读', () => {
  const off = auto.setAutoUpdateEnabled(false)
  assert.equal(off.enabled, false)
  const on = auto.setAutoUpdateEnabled(true)
  assert.equal(on.enabled, true)
})
