import { h, mount, toast, modal, badge, loadingEl, fmtDur, fmtTime, fmtDate, safeLink, clear } from './ui.js';
import { rpc, fileDataUrl } from './api.js';

const EVT = { hidden: '탭/창 이동', blur: '창 포커스 이탈', fullscreen_exit: '전체화면 해제', paste: '붙여넣기 시도', copy: '복사 시도', cut: '잘라내기 시도', contextmenu: '우클릭', shortcut: '단축키', drop: '끌어다 놓기', offline: '연결 끊김' };

// 실시간 모니터: 6초마다 갱신. 반환값은 정리 함수.
export function monitorView(root, aid) {
  let timer = null, dead = false, openSid = null, last = null, skew = 0;
  const box = h('div', null, loadingEl());
  mount(root, box);
  async function load() {
    try { last = await rpc('monitorGet', { aid }); skew = last.now - Date.now(); draw(); } catch (e) { if (!dead) mount(box, h('p', { class: 'bad' }, e.message)); }
  }
  function draw() {
    const rows = last.rows;
    const n = k => rows.filter(r => r.status === k).length;
    const awayN = rows.filter(r => r.status === 'working' && r.away).length;
    const tbl = h('div', { class: 'tbl-wrap' }, h('table', null,
      h('thead', null, h('tr', null, ['학번', '상태', '진행 시간', '현재 단계', '진행률', '이탈(대기/차감/면제/참고)', '차감 점수', '차감 조정'].map(x => h('th', null, x)))),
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
          h('td', null, r.status === 'none' ? '' : [h('button', { class: 'btn sm danger', title: '수동 차감 −' + last.unit, onclick: () => manual(r.sid, last.unit) }, '−' + last.unit), ' ', h('button', { class: 'btn sm', title: '차감 되돌리기', onclick: () => manual(r.sid, -last.unit) }, '+' + last.unit)]));
      }))));
    mount(box,
      h('div', { class: 'row', style: { marginBottom: '10px' } }, h('b', null, last.title), badge('작성 중 ' + n('working')), badge('제출 ' + n('submitted'), 'ok'), badge('미시작 ' + n('none')), awayN ? badge('지금 이탈 중 ' + awayN, 'bad') : null, h('span', { class: 'muted small' }, '갱신 ' + fmtTime(Date.now()) + ' · 6초마다 자동')),
      !last.leaveDetect ? h('div', { class: 'note warn' }, '이 수행평가는 이탈 감지가 꺼져 있어요(설정에서 켤 수 있어요).') : null, tbl,
      h('p', { class: 'muted small' }, '💡 이탈 건수는 "대기" 상태로 쌓여요. 학번을 눌러 사건을 확인하고 [차감] 또는 [면제]를 정하세요. 알림 팝업 등 짧은 포커스 이탈(1.5초 이내)은 "참고"로만 기록돼요.'));
  }
  async function manual(sid, delta) {
    try { await rpc('deductManual', { aid, sid, delta, reason: delta > 0 ? '수동 차감' : '차감 되돌림' }); toast(delta > 0 ? '차감했어요' : '되돌렸어요', 'ok'); load(); } catch (e) { toast(e.message, 'bad'); }
  }
  async function viewStudent(sid) {
    openSid = sid;
    const body = h('div', null, loadingEl()); let ovTimer;
    const stop = () => { clearInterval(ovTimer); openSid = null; };
    const p = modal({ title: '🔎 ' + sid + ' 학생 화면 (실시간)', body, wide: true, actions: [{ label: '닫기', kind: 'primary', value: true }] }).then(stop);
    async function refresh() {
      try {
        const d = await rpc('attemptView', { aid, sid });
        const events = h('div', null, d.events.length ? d.events.slice().reverse().map(e => h('div', { class: 'event ' + e.status },
          h('b', null, fmtTime(e.t)), EVT[e.type] || e.type, h('span', { class: 'muted small' }, e.detail), e.stage != null ? badge((e.stage + 1) + '단계') : null, badge(e.status === 'pending' ? '대기' : e.status === 'counted' ? '차감됨' : e.status === 'waived' ? '면제됨' : '참고', e.status === 'counted' ? 'bad' : e.status === 'pending' ? 'warn' : ''),
          e.status !== 'info' ? h('span', { class: 'row' }, h('button', { class: 'btn sm danger', onclick: () => act(e, 'counted') }, '차감'), h('button', { class: 'btn sm', onclick: () => act(e, 'waived') }, '면제'), e.status !== 'pending' ? h('button', { class: 'btn sm ghost', onclick: () => act(e, 'pending') }, '되돌리기') : null) : null)) : h('p', { class: 'muted' }, '이탈 기록이 없어요 👍'));
        async function act(e, a) { try { await rpc('eventAct', { aid, sid, eventId: e.id, act: a }); refresh(); load(); } catch (er) { toast(er.message, 'bad'); } }
        const stages = await Promise.all(d.stages.map(async (s, i) => h('div', { class: 'card', style: { marginBottom: '10px', borderColor: i === d.nav.cur ? 'var(--c1)' : '' } },
          h('div', { class: 'row' }, h('b', null, (i + 1) + '. ' + s.title), s.mode === 'ai' ? badge('🤖 AI', 'ai') : badge('🔒'), i === d.nav.cur ? badge('현재 위치', 'info') : null, i < d.nav.floor ? badge('잠김(완료)') : i > d.nav.max ? badge('아직 안 열림') : null),
          s.questions.map((q, qi) => h('div', { class: 'q', style: { margin: '8px 0' } }, h('div', { class: 'small' }, 'Q' + (qi + 1) + '. ' + q.prompt), h('div', { style: { whiteSpace: 'pre-wrap', marginTop: '6px' } }, q.type === 'mcq' ? (q.choices && q.choices[Number(d.answers[q.id])] != null ? q.choices[Number(d.answers[q.id])] : '(무응답)') : (d.answers[q.id] || h('span', { class: 'muted' }, '(아직 비어 있음)'))))),
          d.evidence[s.id] ? h('div', { class: 'ai-zone' }, h('b', null, 'AI 활용 기록'), d.evidence[s.id].links.length ? h('div', null, '링크: ', d.evidence[s.id].links.map(l => [safeLink(l), ' '])) : null, d.evidence[s.id].prompt ? h('pre', { style: { whiteSpace: 'pre-wrap', font: 'inherit' } }, '핵심 프롬프트: ' + d.evidence[s.id].prompt) : null, h('div', { class: 'thumbs' }, await Promise.all(d.evidence[s.id].images.map(async id => h('img', { alt: '프롬프트 캡처', src: await fileDataUrl(id).catch(() => '') }))))) : null)));
        const sc = h('div', { class: 'row small muted', style: { marginBottom: '8px' } }, badge(d.status === 'submitted' ? '제출 완료' : '작성 중', d.status === 'submitted' ? 'ok' : ''), '마지막 저장 ' + fmtTime(d.savedAt), d.beat ? '· 마지막 신호 ' + Math.round((d.serverNow - d.beat.t) / 1000) + '초 전' : '', d.beat && d.beat.away ? badge('이탈 중', 'bad') : null, '· 차감 합계 −' + d.deduct.total + '점');
        mount(body, sc, h('h3', null, '이탈 사건'), events, h('h3', { style: { marginTop: '14px' } }, '작성 내용 (읽기 전용)'), stages);
      } catch (e) { mount(body, h('p', { class: 'bad' }, e.message)); }
    }
    await refresh(); ovTimer = setInterval(() => { if (openSid === sid) refresh(); }, 5000);
    await p;
  }
  load(); timer = setInterval(() => { if (!openSid && !dead && !document.hidden) load(); }, 6000);
  return () => { dead = true; clearInterval(timer); };
}
