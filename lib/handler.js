'use strict';
// Vercel 함수와 로컬 개발 서버가 함께 쓰는 요청 처리기
const C = require('./crypto');
const S = require('./store');
const U = require('./util');
const AI = require('./ai');

const A = {};
require('./actions_core')(A);
require('./actions_assess')(A);
require('./actions_team')(A);
require('./actions_final')(A);

const COOKIE = 'sh_s';
let seeded = false;

function parseCookies(h) {
  const out = {};
  String(h || '').split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); });
  return out;
}
function cookieHeader(tok, secure, maxAge) {
  return `${COOKIE}=${tok}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${tok ? maxAge : 0}${secure ? '; Secure' : ''}`;
}

async function handle({ method, headers, body, ip }) {
  const H = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  const reply = (status, obj, extra) => ({ status, headers: Object.assign(H, extra || {}), body: JSON.stringify(obj) });
  if (method !== 'POST') return reply(405, { error: '허용되지 않는 요청입니다.' });
  // CSRF 방어: 사용자 지정 헤더 + 같은 출처 확인
  if (headers['x-sh'] !== '1') return reply(403, { error: '잘못된 요청입니다.' });
  const origin = headers['origin'];
  const host = headers['x-forwarded-host'] || headers['host'];
  if (origin) { try { if (new URL(origin).host !== host) return reply(403, { error: '허용되지 않는 출처입니다.' }); } catch (e) { return reply(403, { error: '허용되지 않는 출처입니다.' }); } }
  if (!/application\/json/i.test(headers['content-type'] || '')) return reply(415, { error: 'JSON만 보낼 수 있어요.' });
  let req = body;
  if (typeof req === 'string') { try { req = JSON.parse(req); } catch (e) { return reply(400, { error: '요청을 읽을 수 없어요.' }); } }
  if (!req || typeof req.action !== 'string') return reply(400, { error: '요청 형식 오류' });
  const act = Object.prototype.hasOwnProperty.call(A, req.action) ? A[req.action] : null;
  if (!act) return reply(404, { error: '없는 기능입니다.' });

  const secure = (headers['x-forwarded-proto'] || '').includes('https');
  try {
    if (C.DEMO && !seeded) { seeded = true; try { await require('./seed').seed(); } catch (e) { console.error('[seed]', e && e.stack); } }
    const tok = parseCookies(headers['cookie'])[COOKIE];
    const user = C.verifyToken(tok);
    if (act.auth !== 'pub') {
      if (!user) return reply(401, { error: '로그인이 필요해요.', code: 'LOGIN' });
      if (act.auth === 's' && user.role !== 's') return reply(403, { error: '학생만 쓸 수 있는 기능입니다.' });
      if (act.auth === 't' && user.role !== 't') return reply(403, { error: '교사만 쓸 수 있는 기능입니다.' });
    }
    const run = () => act.fn(req.payload || {}, user || {}, { ip: ip || 'x' });
    const own = String(headers['x-ai-key'] || '');   // 교사 본인 키(교사 요청에서만 인정)
    const out = await (user && user.role === 't' && AI.KEY_RE.test(own) ? AI.withKey(own, run) : run());
    let extra;
    if (out && Object.prototype.hasOwnProperty.call(out, '_token')) {
      const t = out._token; delete out._token;
      extra = { 'Set-Cookie': cookieHeader(t, secure, 12 * 3600) };
    }
    return reply(200, out === undefined ? { ok: true } : out, extra);
  } catch (e) {
    if (e && e.code && typeof e.code === 'string' && e.code !== 'ERR_') {
      const status = e.code === 'AUTH' ? 401 : e.code === 'FORBIDDEN' ? 403 : e.code === 'RATE' ? 429 : e.code === 'NOT_FOUND' ? 404 : 400;
      return reply(status, { error: e.message, code: e.code, need: e.need });
    }
    console.error('[rpc]', req.action, e && e.message);
    return reply(500, { error: '서버 처리 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.' });
  }
}
module.exports = { handle, A };
