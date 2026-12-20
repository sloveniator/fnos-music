// Run after npm run build --prefix server. All media and databases are test fixtures.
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-sqlite-queue-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

function child(dir, body, expectedStatus = 0) {
  const script = `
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
      onlineResolvePlayUrl: async () => new Promise(() => {}),
      onlineDownloadReferer: () => '',
      // queue.ts 在整包解密分支会调用这两个（见 downloads/queue.ts downloadTransformFor）。
      // 夹具用 source:'soda' 但直链不带 #soda-auth=，返回 false 即走流式路径，与真实行为一致。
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
  if (expectedStatus === 'killed') {
    assert.ok(result.signal === 'SIGKILL' || result.status === 1, JSON.stringify(result))
    assert.match(result.stdout, /crash checkpoint/, result.stderr)
    assert.doesNotMatch(result.stderr, /AssertionError|TypeError|ReferenceError/)
  } else {
    assert.equal(result.status, expectedStatus, result.stdout + result.stderr)
  }
}

const crash = `fs.writeSync(1, 'crash checkpoint\\n'); process.kill(process.pid, 'SIGKILL');`

test('accepted task and its reservation survive an immediate process kill', t => {
  const dir = fixture(t)
  child(dir, `
    const result = await queue.enqueue(userName, item('durable'));
    assert.equal(result.accepted, true);
    assert.ok(reservation.hasReservation(result.task.id));
    ${crash}
  `, 'killed')
  child(dir, `
    assert.equal(fs.existsSync(path.join(root, 'downloads.json')), false);
    const [task] = queue.listTasks(userName);
    assert.equal(task.rid, 'durable');
    assert.equal(task.status, 'downloading');
    assert.ok(reservation.hasReservation(task.id));
    reservation.reserveBytes('orphan', userName, 64);
    queue.initDownloads();
    assert.equal(queue.getTask(task.id).status, 'pending');
    assert.equal(queue.getTask(task.id).attempts, 0);
    assert.equal(reservation.hasReservation('orphan'), false);
    assert.equal((await queue.enqueue(userName, item('durable'))).accepted, false);
  `)
})

test('legacy history migrates once and deletions never resurrect from the original JSON', t => {
  const dir = fixture(t)
  const legacyPath = path.join(dir, 'downloads.json')
  const legacy = (id, status, createdAt) => ({ userName, source: 'soda', rid: 'same', id, status, createdAt })
  const original = JSON.stringify([legacy('history', 'done', 1), legacy('newer', 'downloading', 3), legacy('older', 'pending', 2)])
  fs.writeFileSync(legacyPath, original)
  child(dir, `
    assert.equal(queue.listTasks(userName).length, 3);
    assert.equal(queue.getTask('older').status, 'pending');
    assert.equal(queue.getTask('newer').status, 'skipped');
    assert.equal(queue.removeTask('history'), true);
  `)
  child(dir, `
    assert.equal(queue.listTasks(userName).length, 2);
    assert.equal(queue.getTask('history'), undefined);
  `)
  assert.equal(fs.readFileSync(legacyPath, 'utf8'), original)
})

test('invalid legacy data does not create a migration marker', t => {
  const dir = fixture(t)
  const legacyPath = path.join(dir, 'downloads.json')
  fs.writeFileSync(legacyPath, '{')
  child(dir, `
    assert.throws(() => queue.initDownloads(), SyntaxError);
    assert.equal(getDb().prepare('SELECT count(*) AS n FROM download_migrations').get().n, 0);
    assert.equal(getDb().prepare('SELECT count(*) AS n FROM download_tasks').get().n, 0);
  `)
  assert.equal(fs.readFileSync(legacyPath, 'utf8'), '{')
})

test('an SQLite insert failure rolls back the reservation and sends no event', t => {
  child(fixture(t), `
    assert.deepEqual(queue.listTasks(), []);
    const events = [];
    queue.subscribe(task => events.push(task));
    getDb().exec("CREATE TRIGGER fail_insert BEFORE INSERT ON download_tasks BEGIN SELECT RAISE(ABORT, 'test insert failure'); END");
    await assert.rejects(queue.enqueue(userName, item('rollback')), /test insert failure/);
    assert.deepEqual(queue.listTasks(), []);
    assert.equal(reservation.usedReserved(userName), 0);
    assert.deepEqual(events, []);
  `)
})

test('a published file is finalized after process kill without downloading it again', t => {
  const dir = fixture(t)
  child(dir, `
    sources.onlineResolvePlayUrl = async () => 'https://example.invalid/mock';
    global.fetch = async () => new Response('recover-me');
    const link = fs.linkSync;
    fs.linkSync = (from, to) => { link(from, to); ${crash} };
    await queue.enqueue(userName, item('recover'));
    await waitFor(() => false);
  `, 'killed')
  child(dir, `
    const [task] = queue.listTasks(userName);
    assert.equal(task.status, 'downloading');
    assert.ok(reservation.hasReservation(task.id));
    sources.onlineResolvePlayUrl = () => assert.fail('published file must not be downloaded again');
    queue.initDownloads();
    const done = queue.getTask(task.id);
    assert.equal(done.status, 'done');
    assert.equal(fs.readFileSync(done.filePath, 'utf8'), 'recover-me');
    assert.equal(reservation.hasReservation(task.id), false);
    assert.equal(getDb().prepare('SELECT count(*) AS n FROM download_publications').get().n, 0);
    assert.deepEqual(fs.readdirSync(path.dirname(done.filePath)), ['recover.m4a']);
    assert.equal((await queue.enqueue(userName, item('recover'))).task.id, task.id);
  `)
})

test('same-name concurrent tasks never replace a file and scan failure keeps it chargeable', t => {
  child(fixture(t), `
    const shared = path.join(root, 'shared');
    fs.mkdirSync(shared);
    tenant.saveAdminTenantDirs(userName, [shared]);
    const scans = [];
    tenant.startTenantScan = () => {
      scans.push(queue.listTasks(userName).filter(task => task.status === 'done').length);
      throw new Error('simulated scanner failure');
    };
    let unlock;
    const gate = new Promise(resolve => { unlock = resolve; });
    sources.onlineResolvePlayUrl = async (_, id) => { await gate; return 'https://example.invalid/' + id; };
    global.fetch = async url => new Response(url.endsWith('first') ? '1111' : '2222');
    const [first, second] = await Promise.all([
      queue.enqueue(userName, item('first', 'Same name')),
      queue.enqueue(userName, item('second', 'Same name')),
    ]);
    assert.ok(first.accepted && second.accepted);
    unlock();
    const result = await waitFor(() => {
      const all = queue.listTasks(userName);
      return all.every(t => ['done', 'failed'].includes(t.status)) && all;
    });
    const [done] = result.filter(t => t.status === 'done');
    const [failed] = result.filter(t => t.status === 'failed');
    assert.equal(result.filter(t => t.status === 'done').length, 1);
    assert.match(failed.error, /未覆盖/);
    assert.equal(fs.readFileSync(done.filePath, 'utf8'), done.rid === 'first' ? '1111' : '2222');
    assert.deepEqual(scans, [1]);
    assert.equal(reservation.usedReserved(userName), 0);
    assert.equal(getQuota(userName).usedBytes, 4);
    assert.equal(queue.removeTask(done.id), true);
    assert.equal(getQuota(userName).usedBytes, 4);
  `)
})

test('concurrent response bodies larger than their estimates cannot exceed the quota', t => {
  child(fixture(t), `
    fs.writeFileSync(path.join(root, 'users.json'), JSON.stringify({ users: [{
      name: userName, registrationYear: new Date().getFullYear(), maxGb: 0.0001,
    }] }));
    sources.onlineResolvePlayUrl = async () => 'https://example.invalid/mock';
    global.fetch = async () => new Response(new Uint8Array(75_000));
    queue.initDownloads();
    const results = await Promise.all([queue.enqueue(userName, item('one')), queue.enqueue(userName, item('two'))]);
    assert.ok(results.every(r => r.accepted));
    const settled = await waitFor(() => {
      const all = queue.listTasks(userName);
      return all.every(t => ['done', 'failed'].includes(t.status)) && all;
    });
    assert.equal(settled.filter(t => t.status === 'done').length, 1, JSON.stringify(settled));
    assert.match(settled.find(t => t.status === 'failed').error, /容量不足/);
    assert.equal(getQuota(userName).usedBytes, 75_000);
    assert.equal(reservation.usedReserved(userName), 0);
  `)
})
