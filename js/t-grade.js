import { h, mount, toast, modal, confirmBox, badge, loadingEl, fmtDate, safeLink, download, csv, classBar, curCls, inCls } from './ui.js';
import { fileButtons } from './files.js';
import { rpc, fileDataUrl, fileBlob } from './api.js';

// 📷 문항에 올린 사진 보여 주기(사진은 비동기로 채워요)
function photoThumbs(ids) {
  if (!ids || !ids.length) return null;
  const box = h('div', { class: 'thumbs' });
  ids.forEach(async id => { box.append(h('img', { class: 'report-img', alt: '문항에 올린 사진', src: await fileDataUrl(id).catch(() => '') })); });
  return box;
}

export async function gradeView(root, aid) {
  const box = h('div', null, loadingEl());
  mount(root, box);
  let list = null, running = false, bar = null;
  async function load() { list = await rpc('gradeList', { aid }); draw(); }
  function draw() {
    if (!bar) bar = classBar(list.rows.map(r => r.sid), () => draw()); else bar.redraw();
    const cur = curCls(list.rows.map(r => r.sid));
    const rows = list.rows.filter(r => inCls(r.sid, cur));
    mount(box,
      h('div', { class: 'row sp', style: { marginBottom: '10px' } }, h('div', { class: 'row' }, badge('제출 ' + rows.filter(r => r.status === 'submitted').length + '명'), badge('채점됨 ' + rows.filter(r => r.graded).length + '명', 'ok'), badge(list.released ? '결과 공개 중' : '비공개', list.released ? 'info' : 'warn')),
        h('div', { class: 'row' },
          h('button', { class: 'btn hot', disabled: running, onclick: runAll }, '🤖 제출된 전체 자동 채점'),
          h('button', { class: 'btn', onclick: async () => { try { await rpc('gradeRelease', { aid, release: !list.released }); toast(list.released ? '비공개로 바꿨어요' : '학생에게 결과를 공개했어요 🎉', 'ok'); load(); } catch (e) { toast(e.message, 'bad'); } } }, list.released ? '결과 비공개로' : '📢 결과 공개'),
          h('button', { class: 'btn', onclick: () => download('채점결과.csv', csv([['학번', '상태', '자동 채점', '최종 점수', '이탈 차감', '교사 수정'], ...rows.map(r => [r.sid, r.status === 'submitted' ? '제출' : '작성 중', r.autoFinal, r.final, r.deduct, r.edited ? 'Y' : ''])])) }, 'CSV'))),
      bar,
      h('div', { id: 'gprog' }),
      h('div', { class: 'tbl-wrap' }, h('table', null, h('thead', null, h('tr', null, ['학번', '상태', '자동 채점 점수', '최종 점수(교사 반영)', '이탈 차감', '수정', ''].map(x => h('th', null, x)))),
        h('tbody', null, rows.map(r => h('tr', null, h('td', null, r.sid), h('td', null, r.status === 'submitted' ? badge('제출', 'ok') : r.status === 'none' ? badge('미응시') : badge('작성 중', 'warn')), h('td', { class: 'num' }, r.autoFinal == null ? '-' : r.autoFinal), h('td', { class: 'num' }, r.final == null ? '-' : h('b', null, r.final)), h('td', { class: 'num' }, r.deduct ? '−' + r.deduct : '0'), h('td', null, r.edited ? badge('교사 수정', 'info') : ''), h('td', null, r.status === 'none' ? h('span', { class: 'muted small' }, '응시 전') : h('button', { class: 'btn sm primary', onclick: () => open(r.sid) }, '열기 / 수정'))))))));
  }
  async function runAll() {
    const targets = list.rows.filter(r => r.status === 'submitted');
    if (!targets.length) return toast('제출된 답안이 없어요.', 'bad');
    running = true; draw();
    const prog = h('div', { class: 'card' }, h('div', { id: 'gp-t' }, '0 / ' + targets.length), h('div', { class: 'bar' }, h('i', { id: 'gp-b', style: { width: '0%' } })));
    document.getElementById('gprog').append(prog);
    let ok = 0;
    for (const [i, r] of targets.entries()) {
      try { await rpc('gradeRun', { aid, sid: r.sid }); ok++; } catch (e) { toast(r.sid + ': ' + e.message, 'bad'); }
      document.getElementById('gp-t').textContent = (i + 1) + ' / ' + targets.length + ' (' + r.sid + ')'; document.getElementById('gp-b').style.width = Math.round((i + 1) / targets.length * 100) + '%';
    }
    running = false; toast('자동 채점 완료 (' + ok + '명). 점수를 확인하고 필요하면 수정하세요.', 'ok'); await load();
  }
  async function open(sid) {
    let d = await rpc('gradeGet', { aid, sid });
    if (!d.grade.items || !Object.keys(d.grade.items).length) { toast('자동 채점을 먼저 실행해요…'); try { await rpc('gradeRun', { aid, sid, force: true }); d = await rpc('gradeGet', { aid, sid }); } catch (e) { toast(e.message, 'bad'); } }
    const body = h('div');
    const fb = h('textarea', { rows: 4, maxlength: 3000, placeholder: '학생에게 보일 피드백' }, d.grade.feedback.teacher || d.grade.feedback.auto || '');
    async function draw() {
      const stageEls = await Promise.all(d.stages.map(async s => h('div', { class: 'card', style: { marginBottom: '10px' } },
        h('b', null, s.title, ' ', s.mode === 'ai' ? badge('🤖 AI 구간', 'ai') : ''),
        s.questions.map((q, i) => {
          const it = d.grade.items[q.id] || { auto: null, teacher: null };
          const allowedOf = o => o.levels && o.levels.length ? o.levels : Array.from({ length: Math.floor(o.points * 2) + 1 }, (_, k) => o.points - k * .5);
          const allowed = allowedOf(q);
          const crit = q.criteria && q.criteria.length ? q.criteria : null;
          const aAuto = (it.areas && it.areas.auto) || {}, aTeach = (it.areas && it.areas.teacher) || {};
          const sel = h('select', { 'aria-label': '교사 점수' }, h('option', { value: '' }, '(자동 점수 유지)'), allowed.map(v => h('option', { value: v, selected: it.teacher === v }, v + '점')));
          const reason = h('input', { class: 'input', placeholder: '수정 사유', value: it.reason || '' });
          const areaSel = {};
          const areaTable = crit ? h('div', { class: 'tbl-wrap', style: { margin: '8px 0' } }, h('table', null,
            h('thead', null, h('tr', null, ['평가 영역', '배점', '🤖 자동', '교사 점수', '반영'].map(x => h('th', null, x)))),
            h('tbody', null, crit.map(c => {
              const sl = areaSel[c.name] = h('select', { 'aria-label': c.name + ' 교사 점수' }, h('option', { value: '' }, '(자동 유지)'), allowedOf(c).map(v => h('option', { value: v, selected: aTeach[c.name] === v }, v + '점')));
              const eff = aTeach[c.name] != null ? aTeach[c.name] : (aAuto[c.name] != null ? aAuto[c.name] : 0);
              return h('tr', null, h('td', null, h('b', null, c.name)), h('td', { class: 'num' }, c.points), h('td', { class: 'num' }, aAuto[c.name] != null ? aAuto[c.name] : '-'), h('td', null, sl), h('td', { class: 'num' }, h('b', null, eff), aTeach[c.name] != null ? badge('수정', 'info') : ''));
            })),
            h('tfoot', null, h('tr', null, h('td', null, h('b', null, '합계')), h('td', { class: 'num' }, q.points), h('td', { class: 'num' }, it.auto != null ? it.auto : '-'), h('td'), h('td', { class: 'num' }, h('b', null, (it.teacher != null ? it.teacher : (it.auto || 0)))))))) : null;
          return h('div', { class: 'q' },
            h('div', { class: 'q-head' }, h('span', null, 'Q' + (i + 1) + '. ' + q.prompt), badge(q.points + '점')),
            h('div', { style: { whiteSpace: 'pre-wrap', background: 'var(--card)', padding: '10px', borderRadius: '12px' } }, q.type === 'mcq' ? (q.choices && q.choices[Number(d.answers[q.id])] != null ? q.choices[Number(d.answers[q.id])] : '(무응답)') : (d.answers[q.id] || '(무응답)')),
            photoThumbs((d.photos || {})[q.id]), fileButtons((d.files || {})[q.id]),
            q.answerKey ? h('div', { class: 'muted small' }, '정답·핵심: ' + q.answerKey) : null, q.rubric ? h('div', { class: 'muted small' }, '기준: ' + q.rubric) : null,
            h('div', { class: 'row', style: { marginTop: '8px' } }, badge('🤖 자동 ' + (it.auto == null ? '실패' : it.auto + '점'), 'ai'), h('span', { class: 'muted small grow' }, it.why || ''), it.teacher != null ? badge('✏️ 교사 ' + it.teacher + '점', 'info') : null),
            areaTable,
            h('div', { class: 'row', style: { marginTop: '6px' } }, crit ? null : sel, h('span', { class: 'grow' }, reason), h('button', { class: 'btn sm primary', onclick: async () => {
              try {
                if (crit) {
                  const areas = {}; let changed = false;
                  for (const c of crit) { const v = areaSel[c.name].value; areas[c.name] = v; if (v !== '' && Number(v) !== (aAuto[c.name] != null ? aAuto[c.name] : 0)) changed = true; }
                  if (changed && !reason.value.trim()) return toast('점수를 바꿀 때는 사유를 적어 주세요.', 'bad');
                  await rpc('gradeSet', { aid, sid, qid: q.id, areas, reason: reason.value }); d = await rpc('gradeGet', { aid, sid }); toast('영역별 점수를 저장했어요 (자동 점수는 기록으로 남아요)', 'ok'); draw(); load(); return;
                }
                const v = sel.value === '' ? null : Number(sel.value); if (v != null && it.auto != null && v !== it.auto && !reason.value.trim()) return toast('점수를 바꿀 때는 사유를 적어 주세요.', 'bad'); const r = await rpc('gradeSet', { aid, sid, qid: q.id, score: v, reason: reason.value }); d = await rpc('gradeGet', { aid, sid }); toast('저장했어요 (자동 점수는 기록으로 남아요)', 'ok'); draw(); load(); } catch (e) { toast(e.message, 'bad'); } } }, '저장')));
        }),
        d.evidence[s.id] ? h('div', { class: 'ai-zone' }, h('b', null, '🤖 AI 활용 기록'), d.evidence[s.id].links.length ? h('div', null, '대화 링크: ', d.evidence[s.id].links.map(l => [safeLink(l), ' '])) : h('div', { class: 'muted small' }, '링크 없음'), d.evidence[s.id].prompt ? h('pre', { style: { whiteSpace: 'pre-wrap', font: 'inherit' } }, '핵심 프롬프트:\n' + d.evidence[s.id].prompt) : null, d.evidence[s.id].note ? h('div', { class: 'small' }, '검토 메모: ' + d.evidence[s.id].note) : null, h('div', { class: 'thumbs' }, await Promise.all((d.evidence[s.id].images || []).map(async id => h('img', { alt: '프롬프트 캡처', src: await fileDataUrl(id).catch(() => '') }))))) : null)));
      const sc = d.score;
      mount(body,
        h('div', { class: 'row sp' }, h('div', { class: 'row' }, badge('자동 ' + sc.autoFinal + '점', 'ai'), h('span', null, '→'), badge('최종 ' + sc.final + ' / ' + sc.points + '점', 'ok'), d.deduct.total ? badge('이탈 차감 −' + d.deduct.total, 'bad') : null), d.pdfId ? h('button', { class: 'btn sm', onclick: async () => { const f = await fileBlob(d.pdfId); download(sid + '_답안.pdf', f.blob); } }, '📄 제출 PDF') : null),
        stageEls,
        h('label', { class: 'lbl' }, '전체 피드백 (자동 초안 → 교사가 수정)'), fb,
        h('div', { class: 'row', style: { marginTop: '8px' } }, h('button', { class: 'btn primary', onclick: async () => { try { await rpc('gradeFeedback', { aid, sid, text: fb.value }); toast('피드백 저장', 'ok'); } catch (e) { toast(e.message, 'bad'); } } }, '피드백 저장'), h('button', { class: 'btn', onclick: async () => { toast('다시 자동 채점 중…'); await rpc('gradeRun', { aid, sid, force: true }); d = await rpc('gradeGet', { aid, sid }); draw(); load(); } }, '🔄 자동 채점 다시(교사 수정은 유지)')),
        h('details', { style: { marginTop: '12px' } }, h('summary', null, '변경 기록 (' + d.grade.history.length + '건) — 자동 점수와 교사 수정이 모두 남아요'), d.grade.history.slice().reverse().map(x => h('div', { class: 'small muted' }, fmtDate(x.t) + ' · ' + x.by + ' · ' + x.qid + ' : ' + (x.from == null ? '-' : x.from) + ' → ' + (x.to == null ? '-' : x.to) + (x.reason ? ' (' + x.reason + ')' : '') + (x.revert ? ' [교사 수정 취소]' : '')))));
    }
    await draw();
    await modal({ title: '📝 ' + sid + ' 학생 채점', body, wide: true, actions: [{ label: '닫기', kind: 'primary', value: true }] });
    load();
  }
  await load();
}
