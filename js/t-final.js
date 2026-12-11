import { h, mount, toast, badge, loadingEl, download, csv, fmtDate } from './ui.js';
import { rpc } from './api.js';

export async function finalView(root) {
  const { board, setuk, actlog } = await rpc('finalOverview');
  const AS = board.assessments;
  let sel = board.students[0] || null;
  const detail = h('div', { class: 'card' });
  const globalPick = new Set(AS.map(a => a.id));

  function scoreCell(c) {
    if (!c || c.score == null) return h('td', { class: 'num muted' }, c && c.status === 'working' ? '작성 중' : c && c.status === 'submitted' ? '미채점' : '-');
    return h('td', { class: 'num' }, h('b', null, c.score), c.edited ? h('span', { title: '교사가 수정한 점수가 포함돼요 (자동 채점 ' + c.auto + ')', style: { color: 'var(--c1)' } }, ' ✎') : null);
  }
  const table = h('div', { class: 'tbl-wrap' }, h('table', null,
    h('thead', null, h('tr', null, h('th', null, '학번'), AS.map(a => h('th', { class: 'num' }, a.title + ' (' + a.weight + '%)')), h('th', { class: 'num' }, '학기 환산(100점)'), h('th', null, '세특'))),
    h('tbody', null, board.students.map(sid => {
      const t = board.total[sid], s = setuk[sid];
      return h('tr', { style: sid === sel ? { background: 'var(--card2)' } : null },
        h('td', null, h('button', { class: 'sid-link', onclick: () => { sel = sid; mountDetail(); table.querySelectorAll('tr').forEach(r => r.style.background = ''); } }, sid)),
        AS.map(a => scoreCell(board.cells[sid][a.id])), h('td', { class: 'num' }, t && AS.some(a => a.weight > 0) ? h('b', null, t.weighted) : '-'),
        h('td', null, s ? badge('초안 ' + s.n + '건', 'ok') : badge('없음')));
    }))));
  mount(root,
    h('div', { class: 'row sp' }, h('div', null, h('h1', null, '🏆 전체 성적 · 세특'), h('p', { class: 'muted' }, '한 학기 수행평가 점수를 한곳에 모으고, 활동 기록으로 세특 초안을 만들어요. (✎ = 교사가 조정한 점수 포함)')),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => download('학기_전체성적.csv', csv([['학번', ...AS.map(a => a.title + '(100점, 반영 ' + a.weight + '%)'), '학기 환산(100점)'], ...board.students.map(sid => [sid, ...AS.map(a => { const c = board.cells[sid][a.id]; return c && c.score != null ? c.score : ''; }), board.total[sid] ? board.total[sid].weighted : ''])])) }, 'CSV 내려받기'), h('button', { class: 'btn', onclick: () => window.print() }, '인쇄'))),
    board.weightSum === 100 ? h('p', { class: 'small ok' }, '✔ 반영 비율 합계 100%: 각 수행평가(100점 만점)를 비율대로 합쳐 학기 100점으로 환산해요.') : h('p', { class: 'bad' }, '⚠ 반영 비율의 합이 ' + board.weightSum + '%예요. 합이 100이 되도록 각 수행평가 설정에서 비율을 맞춰 주세요. (현재 환산 점수는 100점을 넘거나 모자랄 수 있어요)'),
    table,
    h('h2', { style: { marginTop: '24px' } }, '📝 세특 활용 내용'), h('p', { class: 'muted' }, '학생의 요구에 맞게 수행평가를 골라 세특 초안을 만들어요. 초안은 반드시 교사가 읽고 고쳐 쓰세요.'),
    detail);

  async function mountDetail() {
    if (!sel) return mount(detail, h('p', { class: 'muted' }, '학생이 없어요.'));
    mount(detail, loadingEl());
    const [{ items }, { versions }] = await Promise.all([rpc('setukEvidence', { sid: sel }), rpc('setukGet', { sid: sel })]);
    const picks = new Set(items.map(i => i.aid));
    const req = h('textarea', { rows: 2, placeholder: '학생이 강조하고 싶은 점/희망 진로 등 (선택)', maxlength: 400 });
    const max = h('input', { class: 'input', type: 'number', value: 500, min: 100, max: 1500, style: { width: '100px' } });
    const out = h('textarea', { rows: 7, maxlength: 3000, placeholder: '생성된 초안이 여기에 나타나요. 직접 고쳐 쓰세요.' }, versions.length ? versions[versions.length - 1].text : '');
    const chk = h('div');
    const paintCheck = c => mount(chk, h('div', { class: 'row small' }, badge(c.chars + '자 / ' + c.bytes + 'byte', c.over ? 'bad' : 'ok'), c.flags.length ? c.flags.map(f => badge('⚠ ' + f.label + ': ' + f.word, 'bad')) : badge('주의 표현 없음', 'ok')), c.flags.length ? h('p', { class: 'bad small' }, '기재 금지·주의 표현이 있어요. 해당 학년도 학교생활기록부 기재요령을 확인해 고쳐 주세요.') : null);
    out.addEventListener('input', async () => { try { paintCheck((await rpc('setukCheck', { text: out.value, maxChars: Number(max.value) })).check); } catch (e) { } });
    if (out.value) out.dispatchEvent(new Event('input'));
    mount(detail,
      h('div', { class: 'row sp' }, h('h3', null, sel + ' 학생'), h('span', { class: 'muted small' }, '아래는 이 학생의 활동 기록이 자동으로 모인 내용이에요 (새로 지어낸 글이 아니에요)')),
      items.length ? h('div', { class: 'grid g2' }, items.map(it => h('div', { class: 'card' }, h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: true, onchange: e => e.target.checked ? picks.add(it.aid) : picks.delete(it.aid) }), h('b', null, it.title)), h('pre', { class: 'small', style: { whiteSpace: 'pre-wrap', font: 'inherit', margin: 0 } }, it.text)))) : h('p', { class: 'muted' }, '아직 이 학생의 기록이 없어요.'),
      (actlog[sel] || []).length ? h('details', { style: { marginTop: '8px' } }, h('summary', null, '자동 활동 기록 ' + actlog[sel].length + '건'), actlog[sel].map(e => h('div', { class: 'small muted' }, fmtDate(e.t) + ' · ' + e.title + ' · ' + e.text))) : null,
      h('label', { class: 'lbl' }, '학생 요구·강조점'), req,
      h('div', { class: 'row', style: { marginTop: '8px' } }, h('span', null, '글자 수 한도'), max, h('button', { class: 'btn hot', onclick: async () => {
        if (!picks.size) return toast('세특에 쓸 수행평가를 하나 이상 선택해 주세요.', 'bad');
        toast('✨ 세특 초안을 만드는 중…');
        try { const r = await rpc('setukGenerate', { sid: sel, aids: [...picks], request: req.value, maxChars: Number(max.value) }); out.value = r.text; paintCheck(r.check); toast(r.mock ? '모의 AI 초안이에요. Claude 키를 넣으면 더 자연스러워요.' : '초안을 만들었어요. 읽어 보고 고쳐 쓰세요.', 'ok'); } catch (e) { toast(e.message, 'bad'); }
      } }, '✨ 세특 초안 만들기')),
      h('label', { class: 'lbl' }, '세특 (교사 최종 편집)'), out, chk,
      h('div', { class: 'row', style: { marginTop: '8px' } }, h('button', { class: 'btn primary', onclick: async () => { try { const r = await rpc('setukSave', { sid: sel, text: out.value, maxChars: Number(max.value), aids: [...picks] }); paintCheck(r.check); toast('저장했어요 (이전 버전도 남아요)', 'ok'); } catch (e) { toast(e.message, 'bad'); } } }, '저장'), h('button', { class: 'btn', onclick: () => navigator.clipboard && navigator.clipboard.writeText(out.value).then(() => toast('복사했어요', 'ok')) }, '복사')),
      versions.length ? h('details', { style: { marginTop: '10px' } }, h('summary', null, '이전 버전 ' + versions.length + '개'), versions.slice().reverse().map(v => h('div', { class: 'card', style: { margin: '6px 0' } }, h('div', { class: 'small muted' }, fmtDate(v.t) + ' · ' + v.by), h('div', { style: { whiteSpace: 'pre-wrap' } }, v.text)))) : null);
  }
  await mountDetail();
}
