// Run after npm run build --prefix server. Verifies fnOS 0000 volume root does not break download publication.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { test } = require('node:test')

const queuePath = require.resolve('../server/server/downloads/queue')
const dbPath = require.resolve('../server/server/db')
const reservationPath = require.resolve('../server/server/db/reservation')
const quotaPath = require.resolve('../server/server/user/quota')
const onlinePath = require.resolve('../server/server/online')
const tenantPath = require.resolve('../server/server/library/tenant')
const userName = 'listener'
const item = (id, name = id) => ({ source: 'soda', id, name, singer: 'Artist', intervalMs: 1_000, pic: '' })

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-sync-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

function child(dir, body) {
  const script = `
    Object.defineProperty(process, 'platform', { value: 'linux' });
    const assert = require('node:assert/strict');
    const fs = require('node:fs');
    const path = require('node:path');
    global.lx = { dataPath: process.argv[1] };
    const root = global.lx.dataPath;
    const userName = ${JSON.stringify(userName)};
    const item = ${item.toString()};
    const onlinePath = ${JSON.stringify(onlinePath)};
    const sources = {
      onlineAudioExt: () => 'm4a',
      onlineResolvePlayUrl: async () => 'https://example.invalid/mock',
      onlineDownloadReferer: () => '',
      onlineUrlNeedsDecrypt: () => false,
      onlineDecryptStream: (buf) => buf,
    };
    require.cache[onlinePath] = { exports: sources };
    const tenant = require(${JSON.stringify(tenantPath)});
    tenant.startTenantScan = () => ({ accepted: false });
    const queue = require(${JSON.stringify(queuePath)});
    const { getDb, closeDb } = require(${JSON.stringify(dbPath)});
    const reservation = require(${JSON.stringify(reservationPath)});
    const { getQuota } = require(${JSON.stringify(quotaPath)});
    const waitFor = async (fn) => {
      for (let i = 0; i < 500; i++) {
        const result = fn();
        if (result) return result;
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      throw new Error('condition not reached: ' + JSON.stringify(queue.listTasks()));
    };
    (async () => { ${body}\n closeDb(); })().catch(err => { console.error(err); process.exit(1); });
  `
  const result = spawnSync(process.execPath, ['-e', script, dir], { encoding: 'utf8', timeout: 12_000 })
  assert.ifError(result.error)
  assert.equal(result.status, 0, result.stdout + result.stderr)
}

test('an inaccessible volume root is a permission boundary, not a download failure', t => {
  const dir = fixture(t)
  child(dir, `
    const volumeRoot = path.join(root, 'vol2');
    const authorized = path.join(volumeRoot, 'authorized');
    fs.mkdirSync(authorized, { recursive: true });
    tenant.saveAdminTenantDirs(userName, [authorized]);

    global.fetch = async () => new Response('synced-audio');
    const synced = [];
    const realOpen = fs.openSync;
    fs.openSync = (p, ...args) => {
      if (p === volumeRoot) {
        const err = new Error('EACCES: permission denied, open ' + p);
        err.code = 'EACCES';
        throw err;
      }
      return realOpen(p, ...args);
    };
    const realFsync = fs.fsyncSync;
    fs.fsyncSync = (fd) => {
      synced.push(fd);
      try { return realFsync(fd); }
      catch (err) { if (err.code === 'EPERM' || err.code === 'EINVAL') return; throw err; }
    };

    await queue.enqueue(userName, item('boundary'));
    const result = await waitFor(() => {
      const all = queue.listTasks(userName);
      return all.every(x => ['done', 'failed'].includes(x.status)) && all;
    });
    assert.equal(result[0].status, 'done', JSON.stringify(result[0]));
    assert.equal(fs.readFileSync(result[0].filePath, 'utf8'), 'synced-audio');
    assert.ok(synced.length >= 2, 'download directory and accessible ancestors must still be fsynced');
    assert.equal(reservation.usedReserved(userName), 0);
    assert.equal(getQuota(userName).usedBytes, 12);
  `)
})

test('non-permission fsync errors on ancestors still surface as failures', t => {
  const dir = fixture(t)
  child(dir, `
    const volumeRoot = path.join(root, 'vol2');
    const authorized = path.join(volumeRoot, 'authorized');
    fs.mkdirSync(authorized, { recursive: true });
    tenant.saveAdminTenantDirs(userName, [authorized]);

    global.fetch = async () => new Response('audio-data');
    const realOpen = fs.openSync;
    fs.openSync = (p, ...args) => {
      if (p === volumeRoot) {
        const err = new Error('simulated EIO on ' + p);
        err.code = 'EIO';
        throw err;
      }
      return realOpen(p, ...args);
    };
    const realFsync = fs.fsyncSync;
    fs.fsyncSync = (fd) => {
      try { return realFsync(fd); }
      catch (err) { if (err.code === 'EPERM' || err.code === 'EINVAL') return; throw err; }
    };

    await queue.enqueue(userName, item('real-error'));
    const result = await waitFor(() => {
      const [task] = queue.listTasks(userName);
      return task && task.error ? [task] : null;
    });
    assert.match(result[0].error, /simulated EIO/);
    assert.notEqual(result[0].status, 'done', 'non-permission errors must not be swallowed');
  `)
})
