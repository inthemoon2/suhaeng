'use strict';
const S = require('./store');
const C = require('./crypto');
const AI = require('./ai');

const now = () => Date.now();
const err = (code, msg) => Object.assign(new Error(msg), { code });
const str = (v, max) => String(v == null ? '' : v).slice(0, max);
// 저장할 자유 입력 글: 길이 제한 + 학교명·연락처 자동 지우기
const text = (v, max) => AI.redact(str(v, max));

function normSid(v) {
  const s = String(v == null ? '' : v).trim();
  if (!/^\d{4}$/.test(s)) throw err('BAD_SID', '학번은 4자리 숫자입니다. (예: 1107 = 1학년 1반 7번)');
  return s;
}
const clsOfSid = sid => sid.slice(0, 2);   // 앞 2자리 = 학년+반
const clsLabel = c => (c.length === 2 ? c[0] + '학년 ' + c[1] + '반' : c + '반');
const bi = sid => C.blind(sid);

// 시도 횟수 제한 (Apps Script 캐시를 쓰므로 서버가 여러 개여도 공유됨)
async function tooMany(key, limit, windowSec) {
  const n = (await S.eget('rl:' + key)) || 0;
  return n >= limit;
}
async function bump(key, windowSec) {
  const n = (await S.eget('rl:' + key)) || 0;
  await S.eput('rl:' + key, n + 1, windowSec);
}
async function limit(key, max, windowSec, msg) {
  const n = (await S.eget('rl:' + key)) || 0;
  if (n >= max) throw err('RATE', msg || '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.');
  await S.eput('rl:' + key, n + 1, windowSec);
}

async function audit(who, action, detail) {
  try {
    await S.putDoc('audit', now() + '-' + C.rand(4), { t: now(), who: who && who.role === 't' ? '교사' : (who && who.sid) || '-', action, detail: str(detail, 300) });
  } catch (e) { /* 감사 기록 실패가 본 기능을 막지 않도록 */ }
}

// ─ 활동 기록(세특 재료) 자동 누적 ─
async function record(sid, aid, title, line) {
  await S.updateDoc('actlog', bi(sid), d => {
    d.entries = (d.entries || []).filter(e => !(e.aid === aid && e.key === line.key));
    d.entries.push(Object.assign({ aid, title, t: now() }, line));
    d.entries = d.entries.slice(-200);
  }, () => ({ sid, entries: [] }));
}

const getAssess = async aid => {
  const a = await S.getDoc('assess', String(aid));
  if (!a) throw err('NOT_FOUND', '수행평가를 찾을 수 없습니다.');
  return a;
};
const effStages = (assess, att) => att && att.stageIds ? att.stageIds.map(id => assess.stages.find(s => s.id === id)).filter(Boolean) : assess.stages;

// 학생이 속한 팀 찾기
async function teamOf(aid, sid) {
  const ts = await S.listDocs('team', aid + ':');
  return ts.find(t => t.members.includes(sid)) || null;
}

const isHttpUrl = u => { try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:'; } catch (e) { return false; } };
const round1 = v => Math.round((v + 1e-9) * 10) / 10;

module.exports = { now, err, str, text, normSid, clsOfSid, clsLabel, bi, tooMany, bump, limit, audit, record, getAssess, effStages, teamOf, isHttpUrl, round1 };
