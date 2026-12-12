import { h, mount, toast, badge, loadingEl, download, csv, fmtDate, classBar, curCls, inCls } from './ui.js';
import { rpc } from './api.js';

export async function finalView(root) {
  const { board, setuk, actlog, wish } = await rpc('finalOverview');
  const AS = board.assessments;
  const students = () => { const cur = curCls(board.students); return board.students.filter(x => inCls(x, cur)); };
  let sel = students()[0] || null;
  const detail = h('div', { class: 'card' });
  const globalPick = new Set(AS.map(a => a.id));

  function scoreCell(c) {
    if (!c || c.score == null) return h('td', { class: 'num muted' }, c && c.status === 'working' ? '작성 중' : c && c.status === 'submitted' ? '미채점' : '-');
    return h('td', { class: 'num' }, h('b', null, c.score), c.edited ? h('span', { title: '교사가 수정한 점수가 포함돼요 (자동 채점 ' + c.auto + ')', style: { color: 'var(--c1)' } }, ' ✎') : null);
  }
  const tableBox = h('div');
  const buildTable = () => h('div', { class: 'tbl-wrap' }, h('table', null,
    h('thead', null, h('tr', null, h('th', null, '학번'), AS.map(a => h('th', { class: 'num' }, a.title + ' (' + a.weight + '%)')), h('th', { class: 'num' }, '학기 환산(100점)'), h('th', null, '세특 희망'), h('th', null, '세특'))),
    h('tbody', null, students().map(sid => {
      const t = board.total[sid], s = setuk[sid];
      return h('tr', { style: sid === sel ? { background: 'var(--card2)' } : null },
        h('td', null, h('button', { class: 'sid-link', onclick: () => { sel = sid; mountDetail(); tableBox.querySelectorAll('tr').forEach(r => r.style.background = ''); } }, sid)),
        AS.map(a => scoreCell(board.cells[sid][a.id])), h('td', { class: 'num' }, t && AS.some(a => a.weight > 0) ? h('b', null, t.weighted) : '-'),
        h('td', { class: 'small' }, wish[sid] ? badge(wish[sid].aids.length + '개 선택', 'info') : h('span', { class: 'muted' }, '미선택')),
        h('td', null, s ? badge('초안 ' + s.n + '건', 'ok') : badge('없음')));
    }))));
  // ── 평가 기준(영역)별 점수표 ──
  let dsel = AS[0] ? AS[0].id : null;
  const detailBox = h('div');
  const fmt = v => v == null ? '-' : v;
  function drawDetail() {
    const a = AS.find(x => x.id === dsel); if (!a) return mount(detailBox, h('p', { class: 'muted' }, '수행평가가 없어요.'));
    const d = board.detail[a.id], cols = d.columns, isTeam = a.type === 'team';
    const groups = []; cols.forEach(c => { const g = groups[groups.length - 1]; if (g && g.name === c.group) g.n++; else groups.push({ name: c.group, n: 1 }); });
    const have = students().filter(sid => d.rows[sid]);
    const avg = key => { const v = have.map(sid => d.rows[sid].vals[key]).filter(x => x != null); return v.length ? Math.round(v.reduce((x, y) => x + y, 0) / v.length * 10) / 10 : null; };
    const maxSum = cols.reduce((n, c) => n + (c.key === 'quiz' || c.key === 'process' ? 0 : (c.max || 0)), 0);   // 이해도 점검·과정 평가는 합계에 넣지 않고 별도 차감
    mount(detailBox,
      h('div', { class: 'row', style: { margin: '8px 0' } }, AS.map(x => h('button', { class: 'btn sm' + (x.id === dsel ? ' primary' : ''), onclick: () => { dsel = x.id; drawDetail(); } }, x.title + ' (' + x.weight + '%)')),
        h('span', { class: 'grow' }), h('button', { class: 'btn sm', onclick: () => download(a.title + '_평가기준별점수.csv', csv([['학번', ...cols.map(c => c.group + ' ' + c.label + (c.max != null ? '(' + c.max + ')' : '')), ...(isTeam ? [] : ['감점']), '합계(100점)'], ...students().map(sid => { const r = d.rows[sid]; return [sid, ...cols.map(c => r && r.vals[c.key] != null ? r.vals[c.key] : ''), ...(isTeam ? [] : [r ? r.deduct : '']), r && r.final != null ? r.final : '']; })])) }, 'CSV')),
      h('p', { class: 'small muted' }, '점수는 이 수행평가의 ' + a.points + '점 만점 기준으로 환산한 값이에요. 열 머리글의 숫자는 그 기준의 배점(' + (isTeam ? '교사 보정은 ±로 더하고 뺌' : '기준 배점의 합 ' + Math.round(maxSum * 10) / 10 + '점, 감점은 이탈 차감') + ')이에요. 교사가 고친 점수가 반영돼 있어요.'),
      cols.length ? h('div', { class: 'tbl-wrap' }, h('table', { class: 'crit-table' },
        h('thead', null,
          h('tr', null, h('th', { rowspan: 2 }, '학번'), groups.map(g => h('th', { colspan: g.n, style: { textAlign: 'center', borderLeft: '1px solid var(--line)' } }, g.name)), isTeam ? null : h('th', { rowspan: 2, class: 'num' }, '감점'), h('th', { rowspan: 2, class: 'num' }, '합계')),
          h('tr', null, cols.map(c => h('th', { class: 'num', style: { borderLeft: '1px solid var(--line)', fontWeight: 600 } }, c.label, h('div', { class: 'small muted' }, c.max != null ? '/ ' + c.max : '±'))))),
        h('tbody', null, students().map(sid => {
          const r = d.rows[sid];
          return h('tr', null, h('td', null, h('button', { class: 'sid-link', onclick: () => { sel = sid; mountDetail(); } }, sid)),
            cols.map(c => h('td', { class: 'num' + (r && r.vals[c.key] == null ? ' muted' : ''), style: { borderLeft: '1px solid var(--line)' } }, r ? fmt(r.vals[c.key]) : '-')),
            isTeam ? null : h('td', { class: 'num' + (r && r.deduct ? ' bad' : ' muted') }, r ? (r.deduct ? '−' + r.deduct : '0') : '-'),
            h('td', { class: 'num' }, r && r.final != null ? h('b', null, r.final) : '-'));
        })),
        h('tfoot', null, h('tr', null, h('td', null, h('b', null, '평균')), cols.map(c => h('td', { class: 'num', style: { borderLeft: '1px solid var(--line)' } }, fmt(avg(c.key)))), isTeam ? null : h('td', null), h('td', null)))))
        : h('p', { class: 'muted' }, '이 수행평가에는 아직 평가 기준(문항)이 없어요.'));
  }
  const clsBar = classBar(board.students, () => { sel = students()[0] || null; mount(tableBox, buildTable()); drawDetail(); mountDetail(); });
  mount(tableBox, buildTable());
  drawDetail();
  mount(root,
    h('div', { class: 'row sp' }, h('div', null, h('h1', null, '🏆 전체 성적 · 세특'), h('p', { class: 'muted' }, '한 학기 수행평가 점수를 한곳에 모으고, 활동 기록으로 세특 초안을 만들어요. (✎ = 교사가 조정한 점수 포함)')),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => download('학기_전체성적.csv', csv([['학번', ...AS.map(a => a.title + '(100점, 반영 ' + a.weight + '%)'), '학기 환산(100점)'], ...students().map(sid => [sid, ...AS.map(a => { const c = board.cells[sid][a.id]; return c && c.score != null ? c.score : ''; }), board.total[sid] ? board.total[sid].weighted : ''])])) }, 'CSV 내려받기'), h('button', { class: 'btn', onclick: () => window.print() }, '인쇄'))),
    board.weightSum === 100 ? h('p', { class: 'small ok' }, '✔ 반영 비율 합계 100%: 각 수행평가(100점 만점)를 비율대로 합쳐 학기 100점으로 환산해요.') : h('p', { class: 'bad' }, '⚠ 반영 비율의 합이 ' + board.weightSum + '%예요. 합이 100이 되도록 각 수행평가 설정에서 비율을 맞춰 주세요. (현재 환산 점수는 100점을 넘거나 모자랄 수 있어요)'),
    clsBar,
    h('h2', null, '📋 수행평가별 전체 점수'), tableBox,
    h('h2', { style: { marginTop: '24px' } }, '📊 평가 기준별 점수'), h('p', { class: 'muted' }, '수행평가를 고르면 문항·평가 영역별로 학생이 받은 점수를 볼 수 있어요.'), detailBox,
    h('h2', { style: { marginTop: '24px' } }, '📝 세특 활용 내용'), h('p', { class: 'muted' }, '학생의 요구에 맞게 수행평가를 골라 세특 초안을 만들어요. 초안은 반드시 교사가 읽고 고쳐 쓰세요.'),
    detail);

  async function mountDetail() {
    if (!sel) return mount(detail, h('p', { class: 'muted' }, '학생이 없어요.'));
    mount(detail, loadingEl());
    const [{ items }, { versions }] = await Promise.all([rpc('setukEvidence', { sid: sel }), rpc('setukGet', { sid: sel })]);
    const byAid = Object.fromEntries(items.map(i => [i.aid, i]));
    const w = wish[sel] || null, wished = w ? w.aids.filter(x => byAid[x]) : [];
    const picks = new Set(w ? wished : items.map(i => i.aid));   // 학생이 희망을 골랐으면 그것만, 아니면 기록 있는 평가 전체
    const cardsBox = h('div');
    const drawCards = () => mount(cardsBox, h('div', { class: 'row', style: { margin: '6px 0' } },
        h('b', null, '세특에 쓸 수행평가 선택'), h('span', { class: 'grow' }),
        w ? h('button', { class: 'btn sm', onclick: () => { picks.clear(); wished.forEach(x => picks.add(x)); drawCards(); } }, '🙋 학생 희망대로') : null,
        h('button', { class: 'btn sm', onclick: () => { picks.clear(); items.forEach(i => picks.add(i.aid)); drawCards(); } }, '전체 선택'),
        h('button', { class: 'btn sm', onclick: () => { picks.clear(); drawCards(); } }, '모두 해제')),
      w ? h('div', { class: 'note ok' }, h('b', null, '🙋 이 학생이 희망한 평가: '), AS.filter(a => w.aids.includes(a.id)).map(a => a.title).join(' · ') || '(없음)', w.note ? h('div', { class: 'small' }, '학생 메모: “' + w.note + '”') : null)
        : h('div', { class: 'note warn' }, '학생이 아직 세특에 담을 평가를 고르지 않았어요. 기록이 있는 평가가 모두 선택돼 있으니, 필요한 것만 남겨 주세요.'),
      h('div', { class: 'grid g2' }, AS.map(a => { const it = byAid[a.id]; return h('div', { class: 'card', style: { opacity: it ? 1 : .55, borderColor: picks.has(a.id) ? 'var(--c1)' : '' } },
        h('label', { class: 'chk' }, h('input', { type: 'checkbox', disabled: !it, checked: picks.has(a.id), onchange: e => { e.target.checked ? picks.add(a.id) : picks.delete(a.id); drawCards(); } }), h('b', null, a.title), w && w.aids.includes(a.id) ? badge('🙋 학생 희망', 'info') : null, !it ? badge('기록 없음') : null),
        it ? h('pre', { class: 'small', style: { whiteSpace: 'pre-wrap', font: 'inherit', margin: 0 } }, it.text) : null); })),
      h('p', { class: 'small muted' }, '선택한 ' + picks.size + '개 평가의 기록만 세특 초안에 사용돼요.'));
    drawCards();
    const req = h('textarea', { rows: 2, placeholder: '학생이 강조하고 싶은 점/희망 진로 등 (선택)', maxlength: 400 }, w && w.note ? w.note : '');
    const max = h('input', { class: 'input', type: 'number', value: 500, min: 100, max: 1500, style: { width: '100px' } });
    const out = h('textarea', { rows: 7, maxlength: 3000, placeholder: '생성된 초안이 여기에 나타나요. 직접 고쳐 쓰세요.' }, versions.length ? versions[versions.length - 1].text : '');
    const chk = h('div');
    const paintCheck = c => mount(chk, h('div', { class: 'row small' }, badge(c.chars + '자 / ' + c.bytes + 'byte', c.over ? 'bad' : 'ok'), c.flags.length ? c.flags.map(f => badge('⚠ ' + f.label + ': ' + f.word, 'bad')) : badge('주의 표현 없음', 'ok')), c.flags.length ? h('p', { class: 'bad small' }, '기재 금지·주의 표현이 있어요. 해당 학년도 학교생활기록부 기재요령을 확인해 고쳐 주세요.') : null);
    out.addEventListener('input', async () => { try { paintCheck((await rpc('setukCheck', { text: out.value, maxChars: Number(max.value) })).check); } catch (e) { } });
    if (out.value) out.dispatchEvent(new Event('input'));
    mount(detail,
      h('div', { class: 'row sp' }, h('h3', null, sel + ' 학생'), h('span', { class: 'muted small' }, '아래는 이 학생의 활동 기록이 자동으로 모인 내용이에요 (새로 지어낸 글이 아니에요)')),
      items.length ? cardsBox : h('p', { class: 'muted' }, '아직 이 학생의 기록이 없어요.'),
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
