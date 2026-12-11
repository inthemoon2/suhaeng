import { h, mount, loadingEl, badge, download, csv, clsLabel, classBar, curCls, TYPE_INFO } from './ui.js';
import { rpc } from './api.js';

// 수행평가별 미참여 학생 관리: 반 일부만 빠진 평가의 결석생을 학번순으로 보여 준다.
export async function absentView(root) {
  mount(root, loadingEl('미참여 학생을 모으는 중…'));
  const { assessments, students } = await rpc('absentBoard');
  const body = h('div'), bar = classBar(students, () => draw());
  function draw() {
    const cur = curCls(students);
    const items = assessments.map(a => ({ a, groups: a.groups.filter(g => cur === 'all' || g.cls === cur) })).filter(x => x.groups.length);
    const rows = items.flatMap(({ a, groups }) => groups.flatMap(g => g.absent.map(sid => [a.title, clsLabel(g.cls), sid])));
    const per = {}; items.forEach(({ groups }) => groups.forEach(g => g.absent.forEach(sid => { per[sid] = (per[sid] || 0) + 1; })));
    const multi = Object.entries(per).filter(([, n]) => n >= 2).sort((x, y) => x[0].localeCompare(y[0]));
    mount(body,
      h('div', { class: 'row sp', style: { margin: '8px 0' } }, h('span', { class: 'muted' }, items.length ? '미참여 학생이 있는 평가 ' + items.length + '개 · 연인원 ' + rows.length + '명' : ''),
        items.length ? h('button', { class: 'btn sm', onclick: () => download('미참여학생.csv', csv([['수행평가', '반', '학번'], ...rows.sort((x, y) => x[2].localeCompare(y[2]) || x[0].localeCompare(y[0]))])) }, '⬇ CSV 내려받기') : null),
      items.length ? null : h('div', { class: 'card', style: { textAlign: 'center' } }, h('p', { style: { fontSize: '1.2rem' } }, '🎉 미참여 학생이 없어요'), h('p', { class: 'muted small' }, '반 전체가 하지 않은 평가는 목록에 넣지 않아요. 반 일부 학생만 빠진 평가가 있으면 여기에 나타나요.')),
      multi.length ? h('div', { class: 'note warn', style: { margin: '8px 0' } }, '⚠ 2개 이상 평가에 빠진 학생: ', multi.map(([sid, n]) => h('span', { class: 'member', style: { marginRight: '6px' } }, sid + ' (' + n + '개)'))) : null,
      items.map(({ a, groups }) => { const ti = TYPE_INFO[a.type] || {};
        return h('div', { class: 'card', style: { marginBottom: '12px' } },
          h('div', { class: 'row' }, h('h3', { style: { margin: 0 } }, a.title), badge((ti.icon || '') + ' ' + (a.child ? '이해도 평가' : ti.name || a.type)), h('span', { class: 'muted small' }, '기준: ' + a.what)),
          groups.map(g => h('div', { style: { margin: '10px 0 0' } },
            h('div', { class: 'row' }, h('b', null, clsLabel(g.cls)), h('span', { class: 'muted small' }, '참여 ' + g.joined + ' / ' + g.total + '명 · 미참여 ' + g.absent.length + '명')),
            h('div', { style: { marginTop: '6px' } }, g.absent.map(sid => h('span', { class: 'member', style: { marginRight: '6px' } }, sid))))));
      }));
  }
  mount(root, h('h1', null, '🚫 미참여 학생'), h('p', { class: 'muted' }, '수행평가마다 시작하지 않은 학생을 학번순으로 모았어요. 반 전체가 하지 않은 평가는 제외하고, 반 일부 학생만 빠진 경우만 보여 줘요. 이미 시작해서 작성 중인 학생은 미참여가 아니에요.'), bar, body);
  draw();
}
