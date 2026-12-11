'use strict';
// 암호화·해시·토큰 모음 (Node 내장 crypto만 사용 — 외부 패키지 없음)
const nodeCrypto = require('crypto');

const IS_PROD = process.env.VERCEL_ENV === 'production' || process.env.NODE_ENV === 'production';
const DEMO = process.env.DEMO_MODE === '1';

function masterKey() {
  const raw = process.env.DATA_KEY;
  if (raw) {
    const buf = Buffer.from(raw, 'base64');
    if (buf.length < 32) throw new Error('DATA_KEY는 base64로 인코딩한 32바이트 이상이어야 합니다.');
    return buf;
  }
  if (IS_PROD && !DEMO) throw new Error('DATA_KEY 환경변수가 없습니다.');
  // 개발·데모 전용 고정 키 (운영에서는 사용되지 않음)
  return Buffer.from('dev-only-key-do-not-use-in-production-0123456789', 'utf8');
}

let _keys = null;
function keys() {
  if (_keys) return _keys;
  const mk = masterKey();
  const d = label => Buffer.from(nodeCrypto.hkdfSync('sha256', mk, Buffer.from('suhaeng-v1'), Buffer.from(label), 32));
  _keys = { enc: d('enc'), idx: d('idx'), tok: d('tok'), gas: d('gas') };
  return _keys;
}

const b64u = buf => Buffer.from(buf).toString('base64url');

// ── 문서 암호화 (AES-256-GCM, 저장 위치를 AAD에 묶어 행 바꿔치기 방지) ──
function encrypt(plain, aad) {
  const iv = nodeCrypto.randomBytes(12);
  const c = nodeCrypto.createCipheriv('aes-256-gcm', keys().enc, iv);
  c.setAAD(Buffer.from(String(aad || '')));
  const ct = Buffer.concat([c.update(Buffer.isBuffer(plain) ? plain : Buffer.from(String(plain), 'utf8')), c.final()]);
  return 'v1.' + b64u(Buffer.concat([iv, c.getAuthTag(), ct]));
}
function decrypt(token, aad, asBuffer) {
  if (typeof token !== 'string' || !token.startsWith('v1.')) throw new Error('암호문 형식 오류');
  const raw = Buffer.from(token.slice(3), 'base64url');
  const iv = raw.subarray(0, 12), tag = raw.subarray(12, 28), ct = raw.subarray(28);
  const d = nodeCrypto.createDecipheriv('aes-256-gcm', keys().enc, iv);
  d.setAAD(Buffer.from(String(aad || '')));
  d.setAuthTag(tag);
  const out = Buffer.concat([d.update(ct), d.final()]);
  return asBuffer ? out : out.toString('utf8');
}
const encJSON = (obj, aad) => encrypt(JSON.stringify(obj), aad);
const decJSON = (tok, aad) => JSON.parse(decrypt(tok, aad));

// ── 블라인드 인덱스: 학번을 직접 저장하지 않고 키 해시로만 조회 ──
function blind(value) {
  return b64u(nodeCrypto.createHmac('sha256', keys().idx).update('id:' + String(value)).digest()).slice(0, 22);
}

// ── 비밀번호 해시 (scrypt) ──
function hashPw(pw) {
  const salt = nodeCrypto.randomBytes(16);
  const h = nodeCrypto.scryptSync(String(pw), salt, 32, { N: 16384, r: 8, p: 1 });
  return 's1$' + b64u(salt) + '$' + b64u(h);
}
function checkPw(pw, stored) {
  try {
    const [v, s, h] = String(stored).split('$');
    if (v !== 's1') return false;
    const calc = nodeCrypto.scryptSync(String(pw), Buffer.from(s, 'base64url'), 32, { N: 16384, r: 8, p: 1 });
    const want = Buffer.from(h, 'base64url');
    return calc.length === want.length && nodeCrypto.timingSafeEqual(calc, want);
  } catch (e) { return false; }
}
// 길이가 달라도 시간 차이가 새지 않는 문자열 비교
function safeEq(a, b) {
  const x = nodeCrypto.createHash('sha256').update(String(a)).digest();
  const y = nodeCrypto.createHash('sha256').update(String(b)).digest();
  return nodeCrypto.timingSafeEqual(x, y);
}

// ── 세션 토큰 (HMAC 서명, 쿠키로 전달) ──
function signToken(payload, ttlSec) {
  const body = Object.assign({}, payload, { exp: Math.floor(Date.now() / 1000) + ttlSec });
  const p = b64u(JSON.stringify(body));
  const sig = b64u(nodeCrypto.createHmac('sha256', keys().tok).update(p).digest());
  return p + '.' + sig;
}
function verifyToken(tok) {
  if (typeof tok !== 'string' || tok.length > 2000) return null;
  const [p, sig] = tok.split('.');
  if (!p || !sig) return null;
  const want = b64u(nodeCrypto.createHmac('sha256', keys().tok).update(p).digest());
  if (!safeEq(sig, want)) return null;
  try {
    const body = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'));
    if (!body.exp || body.exp < Date.now() / 1000) return null;
    return body;
  } catch (e) { return null; }
}

// Apps Script 서버간 요청 서명
function gasSign(ts, bodyStr) {
  const secret = process.env.GAS_SHARED_SECRET || '';
  return nodeCrypto.createHmac('sha256', secret).update(ts + '.' + bodyStr).digest('hex');
}

const rand = (n = 8) => nodeCrypto.randomBytes(n).toString('base64url').replace(/[-_]/g, 'x').slice(0, n);
const PIN_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function randPin(len = 6) {
  let s = '';
  const b = nodeCrypto.randomBytes(len);
  for (let i = 0; i < len; i++) s += PIN_CHARS[b[i] % PIN_CHARS.length];
  return s;
}

// 학생 초기 비밀번호: 환경변수 INITIAL_PIN(4~32자)이 있으면 모두 그 값, 체험 모드는 'test', 그 외에는 무작위 6자리.
// 초기 비밀번호는 첫 로그인 때 학생이 반드시 바꿉니다(mustChange).
function initialPin() {
  const v = String(process.env.INITIAL_PIN || '').trim();
  if (v.length >= 4 && v.length <= 32) return v;
  return DEMO ? 'test' : randPin(6);
}

module.exports = { encrypt, decrypt, encJSON, decJSON, blind, hashPw, checkPw, safeEq, signToken, verifyToken, gasSign, rand, randPin, initialPin, IS_PROD, DEMO };
