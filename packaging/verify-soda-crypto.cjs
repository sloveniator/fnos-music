// 汽水加密流解密回归（第十二阶段）。构建后运行，纯夹具 + 合成 m4a，不访问真实网络。
//
// 验证三层：
//   1) decodeSpade 构造-回读往返：encodeSpade(playAuth) 还原出 16 字节 AES 密钥。
//   2) decryptAudio 还原已知明文：合成加密 m4a（senc/stsz/stsc/stco/tenc + AES-CTR 密文），
//      解密后逐字节等于原始明文，且 enca 被还原成 frma 原始格式。
//   3) hasSencBox 区分加密流 / 明文流。
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const { test } = require('node:test')

const { playAuthToKey, decryptAudio, decryptAudioWithKey, hasSencBox, SodaCryptoError } =
  require('../server/server/online/soda-crypto')

// ------------------------------ 夹具工具 ------------------------------

const box = (type, ...parts) => {
  const body = Buffer.concat(parts.map((p) => (Buffer.isBuffer(p) ? p : Buffer.from(p))))
  const head = Buffer.alloc(8)
  head.writeUInt32BE(body.length + 8, 0)
  head.write(type, 4, 4, 'ascii')
  return Buffer.concat([head, body])
}
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0, 0); return b }
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n, 0); return b }

// ------------------------------ 1) decodeSpade 往返 ------------------------------

const popcount = (n) => { let c = 0; while (n) { c += n & 1; n >>>= 1 } return c }

/**
 * encodeSpade：extractKey 的逆。构造一个 playAuth，使 decryptSpadeInner 还原出 hexKey。
 *
 * extractKey 语义（D=data.length, P=paddingLen, S=skipBytes, L=innerInput.length=D-1-P）：
 *   tmp = decryptSpadeInner(innerInput)，长度 L；
 *   skip = decodeBase36(tmp[0])；hexKey = tmp[1 .. L-S]。
 * 取 S=0（tmp[0]='0'=0x30）、P=0，则 hexKey 长度 = L-1，需 L = hexKey.length + 1。
 * 正推 tmp[i] = inner[i] ^ buff[i] - popcount(i) - 21（buff=[0xfa,0x55]+inner，mod 255）；
 * 其逆为 inner[i] = ((tmp[i] + popcount(i) + 21) mod 255) ^ buff[i]。
 * data[0]=b 满足 (b ^ tmp[0] ^ tmp[1]) - 48 = P = 0，即 b = 48 ^ inner[0] ^ inner[1]。
 */
const encodeSpade = (hexKey) => {
  const L = hexKey.length + 1
  const tmp = Buffer.alloc(L)
  tmp[0] = 0x30 // '0' → skip = 0
  Buffer.from(hexKey, 'ascii').copy(tmp, 1)
  const inner = Buffer.alloc(L)
  for (let i = 0; i < L; i++) {
    const buff = i === 0 ? 0xfa : i === 1 ? 0x55 : inner[i - 2]
    inner[i] = ((tmp[i] + popcount(i) + 21) % 255) ^ buff
  }
  const b = 48 ^ inner[0] ^ inner[1]
  const data = Buffer.alloc(L + 1)
  data[0] = b
  inner.copy(data, 1)
  return data.toString('base64')
}

test('decodeSpade round-trip: encodeSpade → playAuthToKey recovers the 16-byte key', () => {
  const hexKey = '00112233445566778899aabbccddeeff'
  const playAuth = encodeSpade(hexKey)
  const key = playAuthToKey(playAuth)
  assert.equal(key.length, 16)
  assert.equal(key.toString('hex'), hexKey)
})

test('playAuthToKey rejects a malformed auth', () => {
  assert.throws(() => playAuthToKey(''), SodaCryptoError)
  assert.throws(() => playAuthToKey('!!!not-base64!!!'), SodaCryptoError)
})

// ------------------------------ 2) decryptAudio 还原已知明文 ------------------------------

const KEY = crypto.randomBytes(16)
const AES = (iv, buf) => {
  const c = crypto.createCipheriv('aes-128-ctr', KEY, iv)
  return Buffer.concat([c.update(buf), c.final()])
}

/**
 * 构造一个合成加密 m4a：
 *   moov > trak > mdia > minf > stbl > { stsd(enca>frma>mp4a), stsz, stsc, stco, senc, tenc }
 *   mdat = 密文样本
 * 返回 { file, plain, cipher }，plain 为明文样本字节。
 */
const buildEncryptedM4a = () => {
  // 两个样本，各 64 字节明文
  const plain0 = crypto.randomBytes(64)
  const plain1 = crypto.randomBytes(64)
  const plain = Buffer.concat([plain0, plain1])

  const iv0 = crypto.randomBytes(8)
  const iv1 = crypto.randomBytes(8)
  const ivBlock = (iv) => { const b = Buffer.alloc(16); iv.copy(b, 0, 0, 8); return b }
  const cipher0 = AES(ivBlock(iv0), plain0)
  const cipher1 = AES(ivBlock(iv1), plain1)
  const cipher = Buffer.concat([cipher0, cipher1])

  // senc：2 条记录，无 subsample，每条 8 字节 IV
  const sencBody = Buffer.concat([
    u32(0x00000000), // flags：无 subsample
    u32(2),          // sample_count
    iv0, iv1,
  ])
  const senc = box('senc', sencBody)

  // stsd：1 条描述，codec = enca，内层 frma = mp4a
  const frma = box('frma', Buffer.from('mp4a', 'ascii'))
  const encaBody = Buffer.concat([Buffer.alloc(6), Buffer.alloc(2), Buffer.alloc(16), frma])
  // enca 是 SampleEntry：6 字节保留 + 2 字节 data_ref_index + 16 字节 audio sample entry，再跟子 box
  const encaEntry = box('enca', encaBody)
  const stsd = box('stsd', Buffer.concat([Buffer.alloc(4), u32(1), encaEntry]))

  // stsz FullBox 载荷：version/flags(4) + sample_size(4, 0=变长) + sample_count(4) + entries(4×n)
  const stsz = box('stsz', Buffer.concat([u32(0), u32(0), u32(2), u32(64), u32(64)]))
  const stsc = box('stsc', Buffer.concat([u32(0), u32(1), u32(1), u32(2), u32(0)]))
  const stco = box('stco', Buffer.concat([u32(0), u32(1), u32(0)])) // 占位，组装后回填真实偏移
  const tenc = box('tenc', Buffer.concat([Buffer.alloc(6), Buffer.from([8])])) // default_is_encrypted=0, per_sample_iv_size=8

  const moov = box('moov', box('trak', box('mdia', box('minf', box('stbl', stsd, stsz, stsc, stco, senc, tenc)))))
  const mdat = box('mdat', cipher)
  const file = Buffer.from(Buffer.concat([moov, mdat]))

  // 回填 stco：样本 0 的绝对偏移 = moov 长度 + mdat 头 8 字节。
  // stco body 布局：version/flags(4) + entry_count(4) + entry(4)，entry 在 box 内偏移 16。
  // stco box 在文件里的起点：moov(8 头 + trak) → trak(8 + mdia) → mdia(8 + minf) → minf(8 + stbl) → stbl(8 + stsd + stsz + stsc)。
  const stblStart = moov.length - 0 // moov 总长即 stbl 之后还有 stco/senc/tenc；直接按 box 链算更稳：
  const stsdLen = stsd.length, stszLen = stsz.length, stscLen = stsc.length
  const trakBodyLen = 8 /*mdia头*/ + 8 /*minf头*/ + 8 /*stbl头*/ + stsdLen + stszLen + stscLen + stco.length + senc.length + tenc.length
  const moovBodyLen = 8 /*trak头*/ + trakBodyLen
  const stcoAbs = 8 /*moov头*/ + 8 /*trak头*/ + 8 /*mdia头*/ + 8 /*minf头*/ + 8 /*stbl头*/ + stsdLen + stszLen + stscLen
  const stcoEntryAbs = stcoAbs + 16
  file.writeUInt32BE(moov.length + 8, stcoEntryAbs)

  return { file, plain, cipher }
}

test('decryptAudio restores known plaintext from a synthetic encrypted m4a', () => {
  const { file, plain } = buildEncryptedM4a()
  assert.equal(hasSencBox(file), true)
  const playAuth = encodeSpade(KEY.toString('hex'))
  const out = decryptAudio(file, playAuth)
  assert.equal(out.length, file.length, '解密不改变文件长度')
  // mdat 载荷段应还原成明文
  const mdatStart = out.indexOf(Buffer.from('mdat', 'ascii'))
  const payload = out.subarray(mdatStart + 4, mdatStart + 4 + plain.length)
  assert.deepEqual(payload, plain, 'mdat 载荷应还原为原始明文')
})

test('decryptAudioWithKey uses a raw 16-byte key', () => {
  const { file, plain } = buildEncryptedM4a()
  const out = decryptAudioWithKey(file, KEY)
  const mdatStart = out.indexOf(Buffer.from('mdat', 'ascii'))
  const payload = out.subarray(mdatStart + 4, mdatStart + 4 + plain.length)
  assert.deepEqual(payload, plain)
})

test('decryptAudio restores enca back to its frma original format', () => {
  const { file } = buildEncryptedM4a()
  const playAuth = encodeSpade(KEY.toString('hex'))
  const out = decryptAudio(file, playAuth)
  // stsd 里的 enca 应被还原成 mp4a（frma 指向的格式）
  const stsdStart = out.indexOf(Buffer.from('stsd', 'ascii'))
  const stsdRegion = out.subarray(stsdStart, stsdStart + 64)
  assert.ok(stsdRegion.includes(Buffer.from('mp4a', 'ascii')), 'enca 应还原为 mp4a')
  assert.ok(!stsdRegion.includes(Buffer.from('enca', 'ascii')), '不应再残留 enca')
})

// ------------------------------ 3) hasSencBox 区分明文流 ------------------------------

test('hasSencBox is false for a plaintext m4a (no senc)', () => {
  const stbl = box('stbl', box('stsd', Buffer.concat([Buffer.alloc(4), u32(1), box('mp4a', Buffer.alloc(28))])),
    box('stsz', Buffer.concat([u32(0), u32(0), u32(0)])))
  const minf = box('minf', stbl)
  const moov = box('moov', box('trak', box('mdia', minf)))
  const file = Buffer.concat([moov, box('mdat', Buffer.alloc(32))])
  assert.equal(hasSencBox(file), false)
})

test('decryptAudio throws a clear error when moov is missing', () => {
  assert.throws(() => decryptAudioWithKey(Buffer.from('no boxes here'), KEY), /moov box not found/)
})