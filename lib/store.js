'use strict';
// 저장소: 메모리(데모·개발) 또는 Apps Script(운영). 어느 쪽이든 문서는 암호화된 상태로만 저장됩니다.
const C = require('./crypto');

// ───────────────── 메모리 백엔드 ─────────────────
function memoryBackend() {
  const docs = new Map(), blobs = new Map(), eph = new Map();
  const k = (c, i) => c + '/' + i;
  return {
    name: 'memory',
    async get(c, i) { const d = docs.get(k(c, i)); return d ? { ver: d.ver, data: d.data } : null; },
    async put(c, i, data, expect) {
      const cur = docs.get(k(c, i));
      if (expect != null && (cur ? cur.ver : 0) !== expect) return { conflict: true };
      const ver = (cur ? cur.ver : 0) + 1;
      docs.set(k(c, i), { ver, data });
      return { ok: true, ver };
    },
    async list(c, prefix) {
      const out = [];
      for (const [key, v] of docs) {
        if (!key.startsWith(c + '/')) continue;
        const id = key.slice(c.length + 1);
        if (!prefix || id.startsWith(prefix)) out.push({ id, ver: v.ver, data: v.data });
      }
      return out;
    },
    async del(c, i) { docs.delete(k(c, i)); return { ok: true }; },
    async blobPut(id, b64) { blobs.set(id, b64); return { ok: true }; },
    async blobGet(id) { return blobs.has(id) ? blobs.get(id) : null; },
    async eput(key, val, ttl) { eph.set(key, { val, exp: Date.now() + ttl * 1000 }); return { ok: true }; },
    async eget(key) { const e = eph.get(key); if (!e) return null; if (e.exp < Date.now()) { eph.delete(key); return null; } return e.val; },
    async edel(key) { eph.delete(key); return { ok: true }; },
    async emerge(key, field, val, ttl) {
      const e = eph.get(key); const obj = e && e.exp >= Date.now() ? e.val : {};
      if (val === null) delete obj[field]; else obj[field] = val;
      eph.set(key, { val: obj, exp: Date.now() + ttl * 1000 }); return { ok: true };
    },
    _reset() { docs.clear(); blobs.clear(); eph.clear(); }
  };
}

// ───────────────── Apps Script 백엔드 ─────────────────
function gasBackend() {
  const url = process.env.GAS_URL;
  async function call(op, args) {
    const body = JSON.stringify(Object.assign({ op }, args));
    const ts = String(Date.now());
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ts, sig: C.gasSign(ts, body), body }),
      redirect: 'follow'
    });
    const txt = await res.text();
    let j;
    try { j = JSON.parse(txt); } catch (e) { throw new Error('저장소 응답을 해석할 수 없습니다(Apps Script 배포 상태를 확인하세요).'); }
    if (j.error) throw new Error('저장소 오류: ' + j.error);
    return j;
  }
  return {
    name: 'appsscript',
    get: (c, i) => call('get', { c, i }).then(r => r.found ? { ver: r.ver, data: r.data } : null),
    put: (c, i, data, expect) => call('put', { c, i, data, expect: expect == null ? null : expect }),
    list: (c, prefix) => call('list', { c, prefix: prefix || '' }).then(r => r.rows),
    del: (c, i) => call('del', { c, i }),
    blobPut: (id, b64) => call('blobPut', { id, b64 }),
    blobGet: id => call('blobGet', { id }).then(r => r.found ? r.b64 : null),
    eput: (key, val, ttl) => call('eput', { key, val, ttl }),
    eget: key => call('eget', { key }).then(r => r.found ? r.val : null),
    edel: key => call('edel', { key }),
    emerge: (key, field, val, ttl) => call('emerge', { key, field, val, ttl })
  };
}

let _backend = null;
function backend() {
  if (_backend) return _backend;
  _backend = (process.env.GAS_URL && process.env.GAS_SHARED_SECRET) ? gasBackend() : memoryBackend();
  return _backend;
}
function setBackend(b) { _backend = b; }

// ───────────────── 암호화 문서 저장소 ─────────────────
const aadOf = (c, i) => c + '/' + i;

async function getDoc(c, i) {
  const r = await backend().get(c, i);
  if (!r) return null;
  const obj = C.decJSON(r.data, aadOf(c, i));
  Object.defineProperty(obj, '_ver', { value: r.ver, enumerable: false, writable: true });
  return obj;
}
async function putDoc(c, i, obj, expectVer) {
  const r = await backend().put(c, i, C.encJSON(obj, aadOf(c, i)), expectVer == null ? null : expectVer);
  return r;
}
// 읽기 → 고치기 → 쓰기(버전이 바뀌었으면 다시 시도). 동시 저장이 서로를 덮어쓰지 않게 합니다.
async function updateDoc(c, i, mutate, init) {
  for (let n = 0; n < 6; n++) {
    let cur = await getDoc(c, i);
    const ver = cur ? cur._ver : 0;
    if (!cur) { if (!init) return null; cur = typeof init === 'function' ? init() : JSON.parse(JSON.stringify(init)); }
    const out = await mutate(cur);
    const next = out === undefined ? cur : out;
    if (next === false) return null; // 변경 없음
    const r = await putDoc(c, i, next, ver);
    if (!r.conflict) { Object.defineProperty(next, '_ver', { value: r.ver, enumerable: false, writable: true }); return next; }
    await new Promise(res => setTimeout(res, 40 + Math.random() * 80));
  }
  throw new Error('동시에 저장하는 사람이 많아 잠시 후 다시 시도해 주세요.');
}
async function listDocs(c, prefix) {
  const rows = await backend().list(c, prefix || '');
  const out = [];
  for (const r of rows) {
    try {
      const o = C.decJSON(r.data, aadOf(c, r.id));
      Object.defineProperty(o, '_ver', { value: r.ver, enumerable: false, writable: true });
      Object.defineProperty(o, '_id', { value: r.id, enumerable: false, writable: true });
      out.push(o);
    } catch (e) { /* 복호화 실패(키 불일치 등) 행은 건너뜀 */ }
  }
  return out;
}
const delDoc = (c, i) => backend().del(c, i);

// 파일(이미지·PDF 등): 바이트 자체를 암호화해 저장하고, 메타 정보는 문서로 따로 둡니다.
async function putFile(id, buf, meta) {
  const enc = C.encrypt(buf, 'file/' + id);
  await backend().blobPut(id, enc);
  await putDoc('file', id, Object.assign({}, meta, { size: buf.length, t: Date.now() }));
}
async function getFile(id) {
  const meta = await getDoc('file', id);
  if (!meta) return null;
  const enc = await backend().blobGet(id);
  if (!enc) return null;
  return { meta, buf: C.decrypt(enc, 'file/' + id, true) };
}

const eput = (k, v, ttl) => backend().eput(k, v, ttl);
const eget = k => backend().eget(k);
const edel = k => backend().edel(k);
const emerge = (k, f, v, ttl) => backend().emerge(k, f, v, ttl);

module.exports = { backend, setBackend, memoryBackend, getDoc, putDoc, updateDoc, listDocs, delDoc, putFile, getFile, eput, eget, edel, emerge };
