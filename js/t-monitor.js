import { h, mount, toast, modal, promptBox, badge, loadingEl, fmtDur, fmtTime, fmtDate, safeLink, clear, classBar, curCls, inCls } from './ui.js';
import { fileButtons } from './files.js';
import { rpc, fileDataUrl } from './api.js';
import { timeAdjustDialog } from './t-timeadj.js';

// 📷 문항에 올린 사진 보여 주기(사진은 비동기로 채워요)
function photoThumbs(ids) {
  if (!ids || !ids.length) return null;
  const box = h('div', { class: 'thumbs' });
  ids.forEach(async id => { box.append(h('img', { class: 'report-img', alt: '문항에 올린 사진', src: await fileDataUrl(id).catch(() => '') })); });
  return box;
}

const EVT = { hidden: '탭/창 이동', blur: '창 포커스 이탈', fullscreen_exit: '전체화면 해제', paste: '붙여넣기 시도', copy: '복사 시도', cut: '잘라내기 시도', contextmenu: '우클릭', shortcut: '단축키', drop: '끌어다 놓기', offline: '연결 끊김' };

// 실시간 모니터: 6초마다 갱신. 반환값은 정리 함수.
export function monitorView(root, aid) {
  let timer = null, dead = false, openSid = null, last = null, skew = 0, bar = null;
  const box = h('div', null, loadingEl());
  mount(root, box);
  async function load() {
    try { last = await rpc('monitorGet', { aid }); skew = last.now - Date.now(); draw(); } catch (e) { if (!dead) mount(box, h('p', { class: 'bad' }, e.message)); }
  }
  function draw() {
    if (!bar) bar = classBar(last.rows.map(r => r.sid), () => draw()); else bar.redraw();
    const rows = last.rows.filter(r => inCls(r.sid, curCls(last.rows.map(x => x.sid))));
    const n = k => rows.filter(r => r.status === k).length;
    const awayN = rows.filter(r => r.status === 'working' && r.away).length;
    const tbl = h('div', { class: 'tbl-wrap' }, h('table', null,
      h('thead', null, h('tr', null, ['학번', '상태', '진행 시간', '현재 단계', '진행률', '이탈(대기/차감/면제/참고)', '차감 점수', '차감 조정', '시간'].map(x => h('th', null, x)))),
      h('tbody', null, rows.map(r => {
        const dot = r.status === 'none' ? '' : r.status === 'submitted' ? 'submitted' : r.away ? 'away' : 'working';
        const label = r.status === 'none' ? '미시작' : r.status === 'submitted' ? (r.late ? '제출(지연)' : '제출 완료') : r.away ? '이탈 중!' : '작성 중';
        const el = r.status === 'working' ? (Date.now() + skew - r.startedAt) / 1000 : r.elapsedSec;
        return h('tr', null,
          h('td', null, r.status === 'none' ? r.sid : h('button', { class: 'sid-link', onclick: () => viewStudent(r.sid), title: '클릭하면 학생이 작성 중인 화면을 볼 수 있어요' }, r.sid)),
          h('td', null, h('span', { class: 'state-dot ' + dot }), label),
          h('td', { class: 'num' }, r.status === 'none' ? '-' : fmtDur(el)),
          h('td', null, r.status === 'none' ? '-' : [r.stageTitle || '', ' ', r.mode === 'ai' ? badge('🤖 AI 허용', 'ai') : badge('🔒 감지')]),
          h('td', null, r.status === 'none' ? '-' : h('div', { class: 'bar', style: { width: '90px' } }, h('i', { style: { width: Math.round(r.progress * 100) + '%' } }))),
          h('td', null, r.status === 'none' ? '-' : [r.ev.pending ? badge(r.ev.pending + ' 대기', 'warn') : '', r.ev.counted ? badge(r.ev.counted + ' 차감', 'bad') : '', r.ev.waived ? badge(r.ev.waived + ' 면제') : '', r.ev.info ? badge(r.ev.info + ' 참고') : '', (r.ev.pending + r.ev.counted + r.ev.waived + r.ev.info) ? '' : '없음'].flat()),
          h('td', { class: 'num' }, r.status === 'none' ? '-' : (r.deduct ? '−' + r.deduct : '0')),
          h('td', null, r.status === 'none' ? '' : [h('button', { class: 'btn sm danger', title: last.unit ? '수동 차감 −' + last.unit : '차감 단위 미설정: 점수를 입력해요', onclick: () => manualAsk(r.sid, 1) }, last.unit ? '−' + last.unit : '−'), ' ', h('button', { class: 'btn sm', title: '차감 되돌리기', onclick: () => manualAsk(r.sid, -1) }, last.unit ? '+' + last.unit : '+')]),
          h('td', null, h('button', { class: 'btn sm', title: '이 학생의 시험 시간을 조정해요', onclick: () => timeAdjustDialog(aid, [r.sid], { onChange: load }) }, '⏱')));
      }))));
    mount(box,
      h('div', { class: 'row', style: { marginBottom: '10px' } }, h('b', null, last.title), badge('작성 중 ' + n('working')), badge('제출 ' + n('submitted'), 'ok'), badge('미시작 ' + n('none')), awayN ? badge('지금 이탈 중 ' + awayN, 'bad') : null, h('span', { class: 'muted small' }, '갱신 ' + fmtTime(Date.now()) + ' · 6초마다 자동'), h('button', { class: 'btn sm hot', onclick: () => openLive(aid), title: '별도 창에서 이탈·복사/붙여넣기를 한눈에 봐요' }, '🖥 실시간 감시 창 열기')),
      h('div', { class: 'row', style: { margin: '8px 0' } }, h('button', { class: 'btn', onclick: () => timeAdjustDialog(aid, [], { onChange: load }) }, '⏱ 학생별 시험 시간 조정'), h('span', { class: 'muted small' }, '학생마다 시간을 더하거나 줄이고, 총 시간을 따로 정할 수 있어요(시작 전 학생도 미리 가능).')),
      !last.leaveDetect ? h('div', { class: 'note warn' }, '이 수행평가는 이탈 감지가 꺼져 있어요(설정에서 켤 수 있어요).') : null, tbl,
      bar,
      h('p', { class: 'muted small' }, '💡 이탈 건수는 "대기" 상태로 쌓여요. 학번을 눌러 사건을 확인하고 [차감] 또는 [면제]를 정하세요. 알림 팝업 등 짧은 포커스 이탈(1.5초 이내)은 "참고"로만 기록돼요.'));
  }
  async function manualAsk(sid, sign) {
    let u = last.unit;
    if (!u) { const v = await promptBox('점수', { type: 'number', title: sid + (sign > 0 ? ' 차감' : ' 차감 되돌리기'), hint: '차감 단위가 아직 정해지지 않았어요. 평가계획안 기준으로 정한 점수를 입력하세요.' }); u = Number(v); if (!v || !isFinite(u) || u <= 0) return; }
    manual(sid, sign * u);
  }
  async function manual(sid, delta) {
    try { await rpc('deductManual', { aid, sid, delta, reason: delta > 0 ? '수동 차감' : '차감 되돌림' }); toast(delta > 0 ? '차감했어요' : '되돌렸어요', 'ok'); load(); } catch (e) { toast(e.message, 'bad'); }
  }
  const viewStudent = sid => studentModal(aid, sid, { onOpen: () => { openSid = sid; }, onClose: () => { openSid = null; }, onChange: load });
  load(); timer = setInterval(() => { if (!openSid && !dead && !document.hidden) load(); }, 6000);
  return () => { dead = true; clearInterval(timer); };
}

// 학생 화면 보기(모니터·실시간 감시판 공용)
export async function studentModal(aid, sid, hooks = {}) {
    hooks.onOpen && hooks.onOpen(); let closed = false;
    const body = h('div', null, loadingEl()); let ovTimer;
    const stop = () => { closed = true; clearInterval(ovTimer); hooks.onClose && hooks.onClose(); };
    const p = modal({ title: '🔎 ' + sid + ' 학생 화면 (실시간)', body, wide: true, actions: [{ label: '닫기', kind: 'primary', value: true }] }).then(stop);
    async function refresh() {
      try {
        const d = await rpc('attemptView', { aid, sid });
        const events = h('div', null, d.events.length ? d.events.slice().reverse().map(e => h('div', { class: 'event ' + e.status },
          h('b', null, fmtTime(e.t)), EVT[e.type] || e.type, h('span', { class: 'muted small' }, e.detail), e.stage != null ? badge((e.stage + 1) + '단계') : null, badge(e.status === 'pending' ? '대기' : e.status === 'counted' ? '차감됨' : e.status === 'waived' ? '면제됨' : '참고', e.status === 'counted' ? 'bad' : e.status === 'pending' ? 'warn' : ''),
          e.status !== 'info' ? h('span', { class: 'row' }, h('button', { class: 'btn sm danger', onclick: () => act(e, 'counted') }, '차감'), h('button', { class: 'btn sm', onclick: () => act(e, 'waived') }, '면제'), e.status !== 'pending' ? h('button', { class: 'btn sm ghost', onclick: () => act(e, 'pending') }, '되돌리기') : null) : null)) : h('p', { class: 'muted' }, '이탈 기록이 없어요 👍'));
        async function act(e, a) { try { await rpc('eventAct', { aid, sid, eventId: e.id, act: a }); refresh(); hooks.onChange && hooks.onChange(); } catch (er) { toast(er.message, 'bad'); } }
        const stages = await Promise.all(d.stages.map(async (s, i) => h('div', { class: 'card', style: { marginBottom: '10px', borderColor: i === d.nav.cur ? 'var(--c1)' : '' } },
          h('div', { class: 'row' }, h('b', null, (i + 1) + '. ' + s.title), s.mode === 'ai' ? badge('🤖 AI', 'ai') : badge('🔒'), i === d.nav.cur ? badge('현재 위치', 'info') : null, i < d.nav.floor ? badge('잠김(완료)') : i > d.nav.max ? badge('아직 안 열림') : null),
          s.questions.map((q, qi) => h('div', { class: 'q', style: { margin: '8px 0' } }, h('div', { class: 'small' }, 'Q' + (qi + 1) + '. ' + q.prompt), h('div', { style: { whiteSpace: 'pre-wrap', marginTop: '6px' } }, q.type === 'mcq' ? (q.choices && q.choices[Number(d.answers[q.id])] != null ? q.choices[Number(d.answers[q.id])] : '(무응답)') : (d.answers[q.id] || h('span', { class: 'muted' }, '(아직 비어 있음)')), photoThumbs((d.photos || {})[q.id]), fileButtons((d.files || {})[q.id])))),
          d.evidence[s.id] ? h('div', { class: 'ai-zone' }, h('b', null, 'AI 활용 기록'), d.evidence[s.id].links.length ? h('div', null, '링크: ', d.evidence[s.id].links.map(l => [safeLink(l), ' '])) : null, d.evidence[s.id].prompt ? h('pre', { style: { whiteSpace: 'pre-wrap', font: 'inherit' } }, '핵심 프롬프트: ' + d.evidence[s.id].prompt) : null, h('div', { class: 'thumbs' }, await Promise.all(d.evidence[s.id].images.map(async id => h('img', { alt: '프롬프트 캡처', src: await fileDataUrl(id).catch(() => '') }))))) : null)));
        const sc = h('div', { class: 'row small muted', style: { marginBottom: '8px' } }, badge(d.status === 'submitted' ? '제출 완료' : '작성 중', d.status === 'submitted' ? 'ok' : ''), '마지막 저장 ' + fmtTime(d.savedAt), d.beat ? '· 마지막 신호 ' + Math.round((d.serverNow - d.beat.t) / 1000) + '초 전' : '', d.beat && d.beat.away ? badge('이탈 중', 'bad') : null, '· 차감 합계 −' + d.deduct.total + '점');
        mount(body, sc, h('h3', null, '이탈 사건'), events, h('h3', { style: { marginTop: '14px' } }, '작성 내용 (읽기 전용)'), stages);
      } catch (e) { mount(body, h('p', { class: 'bad' }, e.message)); }
    }
    await refresh(); ovTimer = setInterval(() => { if (!closed) refresh(); }, 5000);
    await p;
  }

export function openLive(aid, team) {
  let cls = 'all'; try { cls = sessionStorage.getItem('sh_cls') || 'all'; } catch (e) { }
  const w = window.open(location.origin + location.pathname + '#/' + (team ? 'livet' : 'live') + '/' + aid + (/^\d{2}$/.test(cls) ? '/' + cls : ''), 'live-' + aid, 'popup=yes,width=1360,height=860');
  if (!w) toast('팝업이 차단됐어요. 주소창의 팝업 허용을 눌러 주세요.', 'bad');
  else w.focus();
}
