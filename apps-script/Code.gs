/**
 * 수행평가 플랫폼 — 저장소 서버 (Google Apps Script)
 *
 * 역할: Vercel 서버가 보내는 "암호화된 문서"를 구글 시트에, "암호화된 파일(PDF·이미지)"을 구글 드라이브에 기록합니다.
 *  - 이 스크립트는 암호를 풀 수 없습니다(DATA_KEY는 Vercel에만 있음). 시트에는 알아볼 수 없는 글자만 쌓입니다.
 *  - 모든 요청은 HMAC 서명(SHARED_SECRET)을 확인합니다. 서명이 없거나 5분이 지난 요청은 거부합니다.
 *
 * 설치: apps-script/README.md 참고 (스프레드시트 → 확장 프로그램 → Apps Script 에 이 파일 붙여넣기)
 */
var CHUNK = 45000;      // 셀 한 칸 글자 수 한도(50,000) 아래로 나눠 저장
var MAX_CHUNKS = 10;
var SHEET = 'docs';

function doPost(e) {
  try {
    var env = JSON.parse(e.postData.contents);
    var secret = PropertiesService.getScriptProperties().getProperty('SHARED_SECRET');
    if (!secret) return out_({ error: 'SHARED_SECRET 미설정' });
    var ts = Number(env.ts);
    if (!ts || Math.abs(Date.now() - ts) > 5 * 60 * 1000) return out_({ error: '요청 시간 초과' });
    var expect = hex_(Utilities.computeHmacSha256Signature(env.ts + '.' + env.body, secret));
    if (!safeEq_(expect, String(env.sig))) return out_({ error: '서명 불일치' });
    var r = JSON.parse(env.body), op = r.op;
    var fn = OPS[op];
    if (!fn) return out_({ error: '알 수 없는 동작' });
    return out_(fn(r));
  } catch (err) {
    return out_({ error: String(err && err.message || err).slice(0, 200) });
  }
}
function doGet() { return ContentService.createTextOutput('OK'); }

var OPS = {
  get: function (r) {
    var row = find_(key_(r.c, r.i));
    if (!row) return { found: false };
    var sh = sheet_(), v = sh.getRange(row, 1, 1, 3 + MAX_CHUNKS).getValues()[0];
    return { found: true, ver: Number(v[1]), data: join_(v) };
  },
  put: function (r) {
    return locked_(function () {
      var sh = sheet_(), k = key_(r.c, r.i), row = find_(k);
      var cur = row ? Number(sh.getRange(row, 2).getValue()) : 0;
      if (r.expect !== null && r.expect !== undefined && Number(r.expect) !== cur) return { conflict: true };
      var ver = cur + 1;
      var chunks = split_(String(r.data));
      if (chunks.length > MAX_CHUNKS) throw new Error('문서가 너무 큽니다');
      var vals = [k, ver, new Date()].concat(chunks);
      while (vals.length < 3 + MAX_CHUNKS) vals.push('');
      if (!row) row = Math.max(2, sh.getLastRow() + 1);
      sh.getRange(row, 1, 1, vals.length).setValues([vals]);
      return { ok: true, ver: ver };
    });
  },
  list: function (r) {
    var sh = sheet_(), last = sh.getLastRow();
    if (last < 2) return { rows: [] };
    var prefix = r.c + '/' + (r.prefix || ''), c0 = r.c + '/';
    var vals = sh.getRange(2, 1, last - 1, 3 + MAX_CHUNKS).getValues(), rows = [];
    for (var n = 0; n < vals.length; n++) {
      var k = String(vals[n][0]);
      if (k.indexOf(prefix) === 0) rows.push({ id: k.slice(c0.length), ver: Number(vals[n][1]), data: join_(vals[n]) });
    }
    return { rows: rows };
  },
  del: function (r) {
    return locked_(function () {
      var row = find_(key_(r.c, r.i));
      if (row) sheet_().deleteRow(row);
      return { ok: true };
    });
  },
  blobPut: function (r) {
    var folder = folder_(), name = safeName_(r.id), it = folder.getFilesByName(name);
    while (it.hasNext()) it.next().setTrashed(true);
    folder.createFile(name, String(r.b64), 'text/plain');
    return { ok: true };
  },
  blobGet: function (r) {
    var it = folder_().getFilesByName(safeName_(r.id));
    if (!it.hasNext()) return { found: false };
    return { found: true, b64: it.next().getBlob().getDataAsString() };
  },
  eput: function (r) { CacheService.getScriptCache().put('e:' + r.key, JSON.stringify(r.val), Math.min(21600, Math.max(1, r.ttl | 0))); return { ok: true }; },
  eget: function (r) {
    var v = CacheService.getScriptCache().get('e:' + r.key);
    return v === null ? { found: false } : { found: true, val: JSON.parse(v) };
  },
  edel: function (r) { CacheService.getScriptCache().remove('e:' + r.key); return { ok: true }; },
  emerge: function (r) {
    return locked_(function () {
      var cache = CacheService.getScriptCache(), v = cache.get('e:' + r.key);
      var obj = v === null ? {} : JSON.parse(v);
      if (r.val === null) delete obj[r.field]; else obj[r.field] = r.val;
      cache.put('e:' + r.key, JSON.stringify(obj), Math.min(21600, Math.max(1, r.ttl | 0)));
      return { ok: true };
    });
  }
};

// ───── 도우미 ─────
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function locked_(fn) { var l = LockService.getScriptLock(); l.waitLock(20000); try { return fn(); } finally { l.releaseLock(); } }
function key_(c, i) { return String(c) + '/' + String(i); }
function safeName_(id) { return String(id).replace(/[^A-Za-z0-9_\-:.]/g, '_') + '.bin'; }
function hex_(bytes) { return bytes.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join(''); }
function safeEq_(a, b) { if (a.length !== b.length) return false; var d = 0; for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
function split_(s) { var a = []; for (var i = 0; i < s.length; i += CHUNK) a.push(s.slice(i, i + CHUNK)); return a.length ? a : ['']; }
function join_(v) { var s = ''; for (var i = 3; i < v.length; i++) { if (v[i] === '') break; s += v[i]; } return s; }
function sheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss.getSheetByName(SHEET);
  if (!sh) {
    sh = ss.insertSheet(SHEET);
    sh.appendRow(['key', 'ver', 'updated'].concat(Array.apply(null, Array(MAX_CHUNKS)).map(function (_, i) { return 'd' + i; })));
    sh.getRange('A:M').setNumberFormat('@');   // 모든 칸을 '텍스트'로: 수식 주입 방지
    sh.setFrozenRows(1);
  }
  return sh;
}
function find_(k) {
  var sh = sheet_(), last = sh.getLastRow();
  if (last < 2) return 0;
  var f = sh.getRange(2, 1, last - 1, 1).createTextFinder(k).matchEntireCell(true).matchCase(true).findNext();
  return f ? f.getRow() : 0;
}
function folder_() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* 새로 만들기 */ } }
  var f = DriveApp.createFolder('수행평가_암호화파일(열어도 내용을 알 수 없음)');
  props.setProperty('FOLDER_ID', f.getId());
  return f;
}

/** 처음 한 번 실행해 권한을 허용하고 시트·폴더를 만들어 두는 함수 */
function setup() {
  sheet_(); folder_();
  Logger.log('준비 완료. 이제 [배포 > 새 배포 > 웹 앱]을 진행하세요.');
}
