'use strict';
// 로그인·명단·파일·학기 설정
const S = require('./store');
const C = require('./crypto');
const U = require('./util');

const STUDENT_TTL = 12 * 3600, TEACHER_TTL = 8 * 3600;
const IMG = { 'image/png': [0x89, 0x50, 0x4e, 0x47], 'image/jpeg': [0xff, 0xd8, 0xff], 'image/webp': [0x52, 0x49, 0x46, 0x46], 'image/gif': [0x47, 0x49, 0x46] };
const PDF = [0x25, 0x50, 0x44, 0x46];
const startsWith = (buf, sig) => sig.every((b, i) => buf[i] === b);

// ⚠ 테스트 기간: 첫 로그인 비밀번호 변경 강제는 기본으로 꺼 둠(여러 사람이 test로 들어올 수 있게).
// 실제 평가 전에는 환경변수 FORCE_PIN_CHANGE=1 을 넣고 다시 배포해 켤 것.
const forcePin = () => process.env.FORCE_PIN_CHANGE === '1';

function teacherPassword() {
  return process.env.TEACHER_PASSWORD || (C.DEMO ? 'demo-teacher' : '');
}

module.exports = function (A) {
  // ───── 로그인 ─────
  A.login = { auth: 'pub', fn: async (p, u, ctx) => {
    if (p.role === 't') {
      const pw = teacherPassword();
      if (!pw) throw U.err('NO_PW', '서버에 교사 비밀번호(TEACHER_PASSWORD)가 설정되지 않았어요.');
      await U.limit('t:' + ctx.ip, 8, 600, '로그인 시도가 너무 많아요. 10분 뒤에 다시 시도해 주세요.');
      if (!C.safeEq(String(p.password || ''), pw)) { await U.audit({ role: 't' }, 'login-fail', ctx.ip); throw U.err('AUTH', '비밀번호가 올바르지 않습니다.'); }
      await S.edel('rl:t:' + ctx.ip);
      return { role: 't', _token: C.signToken({ role: 't' }, TEACHER_TTL) };
    }
    const sid = U.normSid(p.sid);
    const b = U.bi(sid);
    await U.limit('s:' + b, 6, 600, '로그인에 5번 이상 실패했어요. 10분 뒤에 다시 시도해 주세요.');
    const st = await S.getDoc('student', b);
    // 학번이 없을 때도 같은 시간·같은 메시지로 응답(학번 존재 여부 노출 방지)
    const ok = C.checkPw(String(p.pin || ''), st ? st.pinHash : 's1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
    if (!st || !ok) throw U.err('AUTH', '학번 또는 비밀번호가 올바르지 않습니다.');
    await S.edel('rl:s:' + b);
    return { role: 's', sid, cls: st.cls, mustChange: forcePin() && !!st.mustChange, _token: C.signToken({ role: 's', sid, bi: b }, STUDENT_TTL) };
  } };

  A.demoLogin = { auth: 'pub', fn: async (p) => {   // 체험 모드에서만 존재
    if (!C.DEMO) throw U.err('NO', '체험 모드가 아닙니다.');
    if (p.role === 't') return { role: 't', _token: C.signToken({ role: 't' }, TEACHER_TTL) };
    const sid = U.normSid(p.sid), st = await S.getDoc('student', U.bi(sid));
    if (!st) throw U.err('NO', '없는 학번입니다.');
    return { role: 's', sid, cls: st.cls, _token: C.signToken({ role: 's', sid, bi: U.bi(sid) }, STUDENT_TTL) };
  } };
  A.demoInfo = { auth: 'pub', fn: async () => {
    if (!C.DEMO) return { demo: false };
    const list = await S.listDocs('student');
    return { demo: true, sids: list.map(s => s.sid).sort() };
  } };

  A.logout = { auth: 'any', fn: async () => ({ ok: true, _token: '' }) };
  // 교사가 입력한 Claude API 키 확인(키는 요청 헤더로만 오고 저장하지 않음)
  A.aiKeyCheck = { auth: 't', fn: async (p, u, ctx) => {
    await U.limit('aikey:' + ctx.ip, 10, 600, '키 확인을 너무 자주 했어요. 10분 뒤에 다시 시도해 주세요.');
    const AI = require('./ai');
    if (!AI.KEY_RE.test(String(p.key || ''))) throw U.err('BAD', 'Claude API 키 형식이 아니에요. sk-ant- 로 시작하는 키를 넣어 주세요.');
    let status;
    try { status = await AI.withKey(p.key, AI.checkKey); } catch (e) { throw U.err('NET', 'Claude 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.'); }
    if (status === 401 || status === 403) throw U.err('BAD', 'Claude가 이 키를 받아 주지 않았어요. 키를 다시 확인해 주세요.');
    if (status >= 400) throw U.err('NET', 'Claude 확인 요청이 실패했어요(' + status + ').');
    return { ok: true };
  } };

  A.me = { auth: 'any', fn: async (p, u) => {
    if (u.role === 't') return { role: 't', demo: C.DEMO, ai: require('./ai').hasKey(), storage: S.backend().name };
    const st = await S.getDoc('student', u.bi);
    return { role: 's', sid: u.sid, cls: st ? st.cls : '', clsLabel: st ? U.clsLabel(st.cls) : '', mustChange: forcePin() && !!(st && st.mustChange) };
  } };

  A.pinChange = { auth: 's', fn: async (p, u) => {
    const np = String(p.newPin || '');
    if (np.length < 6 || np.length > 40 || !/[A-Za-z]/.test(np) || !/\d/.test(np)) throw U.err('WEAK', '새 비밀번호는 6자 이상, 영문과 숫자를 함께 써 주세요.');
    await U.limit('pc:' + u.bi, 6, 600);
    await S.updateDoc('student', u.bi, st => {
      if (!C.checkPw(String(p.oldPin || ''), st.pinHash)) throw U.err('AUTH', '현재 비밀번호가 틀렸어요.');
      st.pinHash = C.hashPw(np); st.mustChange = false;
    });
    return { ok: true };
  } };

  // ───── 학기 설정 ─────
  A.cfgGet = { auth: 't', fn: async () => ({ cfg: (await S.getDoc('meta', 'cfg')) || { term: '', createdAt: 0 } }) };
  A.cfgSave = { auth: 't', fn: async (p, u) => {
    const term = U.text(p.term, 40);
    const d = await S.updateDoc('meta', 'cfg', c => { c.term = term; c.updated = U.now(); }, () => ({ term: '', createdAt: U.now() }));
    await U.audit(u, 'cfgSave', term);
    return { cfg: d };
  } };

  // ───── 학생 명단(엑셀 → 학번만) ─────
  // 명단 등록. 학생 한 명마다 저장소(Apps Script)를 왕복하면 느려서, 한 번에 많이 보내면 서버 제한 시간(60초) 안에 끝나지 않는다.
  // → 화면이 6명씩 나눠 보내고, 서버는 기존 학번을 한 번에 조회한 뒤 새 학번만 동시에 저장한다. 시간이 모자라면 남은 학번(pending)을 돌려준다.
  A.rosterUpload = { auth: 't', fn: async (p, u) => {
    const rows = Array.isArray(p.rows) ? p.rows.slice(0, 600) : [];
    if (!rows.length) throw U.err('EMPTY', '올릴 학번이 없습니다.');
    const deadline = Date.now() + 40000;
    const issued = [], skipped = [], pending = [], seen = new Set(), todo = [];
    for (const r of rows) {
      let sid;
      try { sid = U.normSid(r.sid != null ? r.sid : r); } catch (e) { skipped.push({ sid: U.str(r.sid != null ? r.sid : r, 12), why: '학번 형식' }); continue; }
      if (seen.has(sid)) continue; seen.add(sid); todo.push(sid);
    }
    const have = new Set((await S.listDocs('student')).map(s => s.sid));   // 저장소를 한 번만 조회
    const fresh = [];
    for (const sid of todo) { if (have.has(sid)) skipped.push({ sid, why: '이미 등록됨' }); else fresh.push(sid); }
    let next = 0;
    async function worker() {
      while (next < fresh.length) {
        const sid = fresh[next++];
        if (Date.now() > deadline) { pending.push(sid); continue; }
        const pin = C.initialPin();
        const r = await S.putDoc('student', U.bi(sid), { sid, cls: U.clsOfSid(sid), pinHash: C.hashPw(pin), mustChange: true, created: U.now() }, 0);   // 0 = 새로 만들기만(이미 있으면 충돌)
        if (r && r.conflict) skipped.push({ sid, why: '이미 등록됨' }); else issued.push({ sid, pin });
      }
    }
    await Promise.all([worker(), worker(), worker()]);
    issued.sort((x, y) => x.sid.localeCompare(y.sid));
    await U.audit(u, 'rosterUpload', issued.length + '명 등록');
    return { issued, skipped, pending: pending.sort() }; // 초기 비밀번호는 이 응답에서 한 번만 보여 줍니다
  } };
  A.rosterList = { auth: 't', fn: async () => {
    const list = (await S.listDocs('student')).map(s => ({ sid: s.sid, cls: s.cls, label: U.clsLabel(s.cls), mustChange: !!s.mustChange }));
    list.sort((a, b) => a.sid.localeCompare(b.sid));
    const v = String(process.env.INITIAL_PIN || '').trim();
    return { students: list, pinMode: C.DEMO ? 'demo' : (v.length >= 4 && v.length <= 32 ? 'fixed' : (v ? 'badlen' : 'random')) };   // 비밀번호 값은 알려 주지 않고 방식만 알려 준다
  } };
  A.pinReset = { auth: 't', fn: async (p, u) => {
    const sid = U.normSid(p.sid), pin = C.initialPin();
    const r = await S.updateDoc('student', U.bi(sid), st => { st.pinHash = C.hashPw(pin); st.mustChange = true; });
    if (!r) throw U.err('NOT_FOUND', '없는 학번입니다.');
    await S.edel('rl:s:' + U.bi(sid));
    await U.audit(u, 'pinReset', sid);
    return { sid, pin };
  } };
  // 여러 학생(한 반 등)의 비밀번호를 한꺼번에 초기값으로 되돌린다. 한 번에 40명까지(화면이 나눠서 보냄).
  A.pinResetMany = { auth: 't', fn: async (p, u) => {
    const sids = [...new Set((Array.isArray(p.sids) ? p.sids : []).slice(0, 40).map(x => U.normSid(x)))];
    if (!sids.length) throw U.err('EMPTY', '비밀번호를 다시 만들 학생이 없어요.');
    const fixed = (() => { const v = String(process.env.INITIAL_PIN || '').trim(); return C.DEMO || (v.length >= 4 && v.length <= 32); })();
    const shared = fixed ? C.hashPw(C.initialPin()) : null;   // 모두 같은 초기 비밀번호면 계산을 한 번만 한다
    const issued = [];
    for (const sid of sids) {
      const pin = C.initialPin(), hash = shared || C.hashPw(pin);
      const r = await S.updateDoc('student', U.bi(sid), st => { st.pinHash = hash; st.mustChange = true; });
      if (!r) continue;
      await S.edel('rl:s:' + U.bi(sid));
      issued.push({ sid, pin });
    }
    await U.audit(u, 'pinResetMany', issued.length + '명');
    return { issued };
  } };
  A.rosterRemove = { auth: 't', fn: async (p, u) => {
    const sid = U.normSid(p.sid);
    await S.delDoc('student', U.bi(sid));
    await U.audit(u, 'rosterRemove', sid);
    return { ok: true };
  } };

  // ───── 파일(이미지·PDF·계획안) ─────
  A.fileUpload = { auth: 'any', fn: async (p, u) => {
    const buf = Buffer.from(String(p.b64 || ''), 'base64');
    if (!buf.length || buf.length > 3 * 1024 * 1024) throw U.err('SIZE', '파일은 3MB 이하만 올릴 수 있어요.');
    // 브라우저가 파일 형식(mime)을 비워 보내는 경우(Windows의 xlsx·docx·hwp 등)가 많아서, 교사 업로드는 확장자와 파일 머리글(매직바이트)로 판단한다
    const ext = (String(p.name || '').toLowerCase().match(/\.([a-z0-9]{2,5})$/) || [])[1] || '';
    let mime = String(p.mime || '');
    const isPdf = (mime === 'application/pdf' || ext === 'pdf' || !mime) && startsWith(buf, PDF);
    if (isPdf) mime = 'application/pdf';
    const isImg = !isPdf && mime && IMG[mime] && startsWith(buf, IMG[mime]);
    const T_EXT = { txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xls: 'application/vnd.ms-excel', hwp: 'application/x-hwp', hwpx: 'application/x-hwp' };
    const zipOk = ['docx', 'xlsx', 'hwpx'].includes(ext) ? startsWith(buf, [0x50, 0x4b]) : true;   // docx·xlsx는 zip(PK)
    const teacherOnlyOk = u.role === 't' && !isPdf && !isImg && !!T_EXT[ext] && zipOk;
    if (teacherOnlyOk) mime = T_EXT[ext];
    // 📎 문항의 데이터 파일 칸: 학생도 CSV·엑셀을 올릴 수 있음(매크로 형식은 제외)
    const DATA_HEAD = { csv: !buf.includes(0), xlsx: startsWith(buf, [0x50, 0x4b]), xls: startsWith(buf, [0xd0, 0xcf, 0x11, 0xe0]) };
    const dataOk = p.kind === 'qdata' && DATA_HEAD[ext] === true;
    if (dataOk) mime = T_EXT[ext];
    if (p.kind === 'qdata' && !dataOk) throw U.err('TYPE', 'CSV나 엑셀(xlsx·xls) 파일만 올릴 수 있어요.');
    if (!isImg && !isPdf && !teacherOnlyOk && !dataOk) throw U.err('TYPE', u.role === 't' ? '지원하지 않는 파일 형식입니다.' : '이미지(png·jpg·webp·gif)나 PDF만 올릴 수 있어요.');
    if (u.role === 's') {
      await U.limit('up:' + u.bi, 40, 3600, '업로드를 너무 많이 했어요.');
      // 학생 파일은 시험 중에만 의미가 있으므로 한 사람이 올릴 수 있는 양을 제한
    }
    const id = 'f' + C.rand(14);
    await S.putFile(id, buf, {
      name: U.str(p.name, 80).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_'), mime, kind: U.str(p.kind, 20) || 'file',
      owner: u.role === 's' ? u.bi : 'teacher', aid: U.str(p.aid, 20), team: U.str(p.team, 30)
    });
    return { id, mime, size: buf.length };
  } };
  A.fileGet = { auth: 'any', fn: async (p, u) => {
    const f = await S.getFile(U.str(p.id, 30));
    if (!f) throw U.err('NOT_FOUND', '파일을 찾을 수 없습니다.');
    if (u.role === 's') {
      let ok = f.meta.owner === u.bi;
      if (!ok && f.meta.team && f.meta.aid) { const t = await U.teamOf(f.meta.aid, u.sid); ok = !!(t && t.id === f.meta.team); }
      if (!ok) throw U.err('FORBIDDEN', '볼 수 없는 파일입니다.');
    }
    return { name: f.meta.name, mime: f.meta.mime, b64: f.buf.toString('base64') };
  } };

  A.auditList = { auth: 't', fn: async () => {
    const l = await S.listDocs('audit');
    l.sort((a, b) => b.t - a.t);
    return { rows: l.slice(0, 200) };
  } };
};
module.exports.IMG = IMG;
