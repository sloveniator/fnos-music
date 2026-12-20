// A4 歌单/收藏关系回归（隔离 fixture，无真实网络/服务）。Run after npm run build --prefix server.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { test } = require('node:test')

const { closeDb, getDb } = require('../server/server/db')
const userLists = require('../server/server/db/user-lists')
const dataMod = require.resolve('../server/server/user/data.js')
const listMod = require.resolve('../server/server/modules/list/manage.js')
const constants = require('../server/server/constants')
const { LIST_IDS } = constants

const SONG = (id) => ({ id, name: id, singer: 'S', source: 'kw', interval: null, meta: {} })

// 每个测试用独立临时目录，避免 DB 单例与数据互相污染
const fresh = (t, user = 'listener') => {
  const dataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'gusi-a4-lists-'))
  fs.mkdirSync(path.join(dataPath, 'users'), { recursive: true })
  global.lx = {
    dataPath,
    userPath: path.join(dataPath, 'users'),
    config: { users: [], maxSnapshotNum: 10, 'list.addMusicLocationType': 'top' },
  }
  t.after(() => {
    closeDb()
    fs.rmSync(dataPath, { recursive: true, force: true })
  })
  const { UserDataManage } = require(dataMod)
  const { ListManage } = require(listMod)
  const manage = new ListManage(new UserDataManage(user))
  return { dataPath, user, manage }
}

const childRun = (script, dataPath, user = 'listener') => {
  const src = `
    const fs = require('node:fs');
    const path = require('node:path');
    const dataPath = process.argv[1];
    fs.mkdirSync(path.join(dataPath, 'users'), { recursive: true });
    global.lx = { dataPath, userPath: path.join(dataPath, 'users'),
      config: { users: [], maxSnapshotNum: 10, 'list.addMusicLocationType': 'top' } };
    const { UserDataManage } = require(${JSON.stringify(dataMod)});
    const { ListManage } = require(${JSON.stringify(listMod)});
    const lm = new ListManage(new UserDataManage(${JSON.stringify(user)}));
    (async () => { ${script}\n process.exit(0); })().catch(e => { console.error(e); process.exit(2); });
  `
  const r = spawnSync(process.execPath, ['-e', src, dataPath], { encoding: 'utf8', timeout: 10_000 })
  assert.ifError(r.error)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  return r.stdout
}

test('latest list survives an immediate process kill (metadata committed atomically)', async(t) => {
  const f = fresh(t)
  const out = childRun(`
    await lm.listDataManage.ready;
    await lm.listDataManage.listDataOverwrite({
      defaultList: [], loveList: [${JSON.stringify(SONG('kw_love'))}],
      userList: [{ name: 'MyList', id: 'ul_1', list: [${JSON.stringify(SONG('kw_song1'))}] }],
    });
    const key = await lm.createSnapshot();
    console.log('KEY=' + key);
    process.exit(0); // 模拟强杀：不等任何异步落盘
  `, f.dataPath)
  assert.match(out, /KEY=\w+/)
  // 新进程恢复：应读到刚写入的列表（旧实现会得到空列表）
  const back = childRun(`
    await lm.listDataManage.ready;
    const d = await lm.getListData();
    console.log('DATA=' + JSON.stringify({ love: d.loveList.map(m => m.id), user: d.userList.map(l => l.list.map(m => m.id)) }));
  `, f.dataPath)
  const data = JSON.parse((back.match(/DATA=(\{.*\})/) || [])[1])
  assert.deepEqual(data.love, ['kw_love'])
  assert.deepEqual(data.user, [['kw_song1']])
})

test('consecutive actions each commit a recoverable state with increasing revision', async(t) => {
  const f = fresh(t)
  await f.manage.listDataManage.ready
  await f.manage.listDataManage.listDataOverwrite({ defaultList: [], loveList: [], userList: [] })
  await f.manage.createSnapshot()
  const revs = []
  for (let i = 0; i < 3; i++) {
    await f.manage.listDataManage.listMusicAdd(LIST_IDS.DEFAULT, [SONG('kw_' + i)], 'bottom')
    const key = await f.manage.createSnapshot()
    assert.match(key, /^[a-f0-9]{32}$/, 'key 仍是 listData 的 md5（协议兼容）')
    const s = userLists.loadUserListState(f.user)
    revs.push(s.revision)
    assert.equal(s.listData.defaultList.length, i + 1)
  }
  assert.ok(revs[0] < revs[1] && revs[1] < revs[2], 'revision 严格递增: ' + JSON.stringify(revs))
  const final = userLists.loadUserListState(f.user)
  const out = childRun(`
    await lm.listDataManage.ready;
    const d = await lm.getListData();
    console.log('N=' + d.defaultList.length);
  `, f.dataPath)
  assert.equal((out.match(/N=(\d+)/) || [])[1], String(final.listData.defaultList.length))
})

test('legacy state seeds once and a later seed cannot overwrite committed state', (t) => {
  fresh(t) // 建立隔离 dataPath 与 DB 单例；不构造该用户的 ListManage
  const user = 'seeduser'
  const legacyList = { defaultList: [], loveList: [SONG('kw_legacy')], userList: [] }
  const key = require('node:crypto').createHash('md5').update(JSON.stringify(legacyList)).digest('hex')
  // 首次 seed 写入旧数据
  assert.equal(userLists.seedUserListState(user, legacyList, { latest: key, list: [key], clients: {}, time: 111 }), true)
  // 第二次 seed（例如旧 JSON 仍在）不得覆盖
  assert.equal(userLists.seedUserListState(user, { ...legacyList, loveList: [] },
    { latest: 'other', list: ['other'], clients: {}, time: 222 }), false)
  const loaded = userLists.loadUserListState(user)
  assert.equal(loaded.latestKey, key)
  assert.deepEqual(loaded.listData.loveList.map(m => m.id), ['kw_legacy'])
  // commit 可正常迭代该用户
  userLists.commitSnapshot(user, { ...legacyList, loveList: [SONG('kw_new')] },
    { latest: 'newkey', list: ['newkey', key], clients: {}, time: 333 })
  assert.equal(userLists.loadUserListState(user).listData.loveList[0].id, 'kw_new')
})

test('transaction failure is rolled back: committed state and key unchanged', async(t) => {
  const f = fresh(t, 'fault')
  await f.manage.listDataManage.ready
  await f.manage.listDataManage.listDataOverwrite({ defaultList: [SONG('kw_base')], loveList: [], userList: [] })
  const keyBefore = await f.manage.createSnapshot()
  const before = userLists.loadUserListState('fault')
  // 注入写失败：commitSnapshot 的写必失败，事务回滚
  getDb().exec(`CREATE TEMP TRIGGER reject_list_write BEFORE UPDATE ON user_list_state
    BEGIN SELECT RAISE(ABORT, 'fixture db failure'); END`)
  let threw = false
  try {
    await f.manage.listDataManage.listMusicAdd(LIST_IDS.DEFAULT, [SONG('kw_fail')], 'bottom')
    await f.manage.createSnapshot()
  } catch { threw = true }
  getDb().exec('DROP TRIGGER reject_list_write')
  assert.equal(threw, true, '写失败应向上抛出，调用方拿不到新 key')
  const after = userLists.loadUserListState('fault')
  assert.equal(after.revision, before.revision)
  assert.deepEqual(after.listData.defaultList.map(m => m.id), ['kw_base'])
  assert.equal(after.latestKey, before.latestKey)
  assert.equal(keyBefore, before.latestKey)
})

test('snapshot content file is readable by key (protocol-compatible projection)', async(t) => {
  const f = fresh(t, 'snap')
  await f.manage.listDataManage.ready
  await f.manage.listDataManage.listDataOverwrite({ defaultList: [SONG('kw_x')], loveList: [], userList: [] })
  const key = await f.manage.createSnapshot()
  const { UserDataManage, getUserDirname } = require(dataMod)
  const dir = path.join(global.lx.userPath, getUserDirname('snap'), 'list', 'snapshot')
  const file = path.join(dir, 'snapshot_' + key)
  assert.equal(fs.existsSync(file), true, '快照正文文件应存在且可按 key 定位')
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).defaultList.map(m => m.id), ['kw_x'])
})
