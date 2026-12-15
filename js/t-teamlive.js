// 팀 프로젝트 실시간 작성 화면: 팀마다 지금 누가 어느 페이지를 쓰고 있는지, 진행률, 마지막 수정 시각을 한눈에 보고
import { fileButtons } from './files.js';
// 카드를 누르면 그 팀이 쓰고 있는 내용 전체(칸별 내용·사진·누가 언제 썼는지)를 읽기 전용으로 봅니다.
import { h, mount, toast, modal, badge, loadingEl, fmtTime, safeLink, classBar, curCls, inCls, clsLabel } from './ui.js';
import { rpc, fileDataUrl } from './api.js';

const ago = (ms) => {
  if (!ms) return '아직 작성 전';
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? s + '초 전' : s < 3600 ? Math.round(s / 60) + '분 전' : Math.round(s / 3600) + '시간 전';
};

// 팀 한 곳이 쓰고 있는 내용 전체(읽기 전용). 모달이 열려 있는 동안 5초마다 새로 읽어 와요.
export async function teamLiveDetail(aid, teamId, label) {
  const body = h('div', null, loadingEl());
  let dead = false, timer = null;
  async function load() {
    try {
      const d = await rpc('teamLiveDetail', { aid, teamId });
      const pageName = id => (d.pages.find(p => p.id === id) || {}).title || '';
      const writingNow = d.writing.length ? h('div', { class: 'note ok' }, '✎ 지금 쓰는 중: ', d.writing.map(w => h('span', { style: { marginRight: '10px' } }, w.sid + ' · ' + pageName(w.page)))) : h('div', { class: 'muted small' }, '지금 입력 중인 학생은 없어요.');
      const pages = await Promise.all(d.pages.map(async pg => {
        const files = (d.pageFiles[pg.id] || []);
        const imgs = async list => Promise.all(list.map(async f => /^image\//.test(f.mime)
          ? h('div', null, h('img', { class: 'report-img', alt: f.name, src: await fileDataUrl(f.id).catch(() => '') }), h('div', { class: 'small muted' }, f.by || ''))
          : fileButtons([f])));
        const fields = await Promise.all(pg.fields.map(async f => {
          const x = d.fields[pg.id + '.' + f.id] || {};
          const v = String(x.v || '');
          if (f.optional && !v.trim()) return null;
          const mine = files.filter(y => y.field === f.id);
          return h('div', { class: 'q' + (f.leaderOnly ? ' lead-q' : ''), style: { margin: '8px 0' } },
            h('div', { class: 'small' }, f.label, f.leaderOnly ? ' ' : '', f.leaderOnly ? badge('🧐 조장 점검', 'info') : null),
            h('div', { style: { whiteSpace: 'pre-wrap', marginTop: '4px' } }, v.trim() ? (f.type === 'url' && /^https:\/\/\S+$/i.test(v.trim()) ? safeLink(v.trim(), v.trim()) : v) : h('span', { class: 'muted' }, '(아직 비어 있음)')),
            x.by ? h('div', { class: 'small muted' }, '✎ ' + x.by + ' · ' + ago(d.now - x.t)) : null,
            mine.length ? h('div', { class: 'thumbs' }, await imgs(mine)) : null);
        }));
        const loose = files.filter(y => !y.field);
        return h('div', { class: 'card', style: { margin: '10px 0' } }, h('h4', null, pg.title), fields, loose.length ? h('div', { class: 'thumbs' }, await imgs(loose)) : null);
      }));
      mount(body,
        h('div', { class: 'row' }, badge(d.open ? '프로젝트 진행 중' : '아직 시작 전(역할 선택 중)', d.open ? 'ok' : 'warn'), d.submittedAt ? badge('제출 완료', 'ok') : null, h('span', { class: 'muted small' }, '구성원 ' + d.team.members.map(m => m + '(' + (d.team.roles[m] || []).length + '역할)').join(' · '))),
        writingNow, pages);
    } catch (e) { if (!dead) mount(body, h('p', { class: 'bad' }, e.message)); }
  }
  load(); timer = setInterval(() => { if (!dead) load(); }, 5000);
  await modal({ title: '👀 ' + label + ' 작성 화면 (읽기 전용 · 5초마다 갱신)', wide: true, body, actions: [{ label: '닫기', kind: 'primary', value: true }] });
  dead = true; clearInterval(timer);
}

// 별도 창(#/livet/<수행평가id>) 또는 교사 탭에서 쓰는 팀 카드판
export function teamLiveView(root, aid, clsParam) {
  if (/^\d{2}$/.test(clsParam || '')) { try { sessionStorage.setItem('sh_cls', clsParam); } catch (e) { } }
  let timer = null, dead = false, last = null, skew = 0, bar = null, modalOpen = false, filter = 'all';
  const grid = h('div', { class: 'live-grid' }, loadingEl());
  const head = h('div', { class: 'live-head' });
  mount(root, head, grid);
  async function load() {
    try { last = await rpc('teamLive', { aid }); skew = last.now - Date.now(); draw(); }
    catch (e) { if (!dead) mount(grid, h('p', { class: 'live-err' }, e.message)); }
  }
  const pageName = id => (last.pages.find(p => p.id === id) || {}).title || '';
  const isWriting = t => t.writing.length > 0;
  function draw() {
    const firstSid = t => t.members[0] || '';
    const all = last.teams.map(firstSid).filter(Boolean);
    if (!bar) bar = classBar(all, () => draw()); else bar.redraw();
    const cur = curCls(all);
    const teams = last.teams.filter(t => inCls(firstSid(t), cur));
    const cnt = f => teams.filter(f).length;
    const F = [['all', '전체 ' + teams.length], ['write', '작성 중 ' + cnt(isWriting)], ['idle', '쉬는 중 ' + cnt(t => t.open && !isWriting(t) && !t.submittedAt)], ['wait', '시작 전 ' + cnt(t => !t.open)], ['done', '제출 ' + cnt(t => !!t.submittedAt)]];
    mount(head,
      h('div', { class: 'live-title' }, h('b', null, '👀 ' + last.title + ' · 팀 작성 화면'), h('span', { class: 'live-sub' }, '갱신 ' + fmtTime(Date.now()) + ' · 4초마다 자동')),
      bar,
      h('div', { class: 'live-filters' }, F.map(([k, l]) => h('button', { class: 'live-chip' + (filter === k ? ' on' : ''), onclick: () => { filter = k; draw(); } }, l))),
      h('div', { class: 'live-note' }, h('span', null, '팀 카드를 누르면 그 팀이 쓰고 있는 내용 전체를 읽기 전용으로 볼 수 있어요.')));
    const show = teams.filter(t => filter === 'all' || (filter === 'write' && isWriting(t)) || (filter === 'idle' && t.open && !isWriting(t) && !t.submittedAt) || (filter === 'wait' && !t.open) || (filter === 'done' && !!t.submittedAt));
    mount(grid, show.length ? show.map(card) : h('p', { class: 'live-empty' }, '해당하는 팀이 없어요.'));
  }
  function card(t) {
    const idx = last.teams.indexOf(t) + 1, label = (t.name || '팀 ' + idx) + (t.cls ? ' (' + clsLabel(t.cls) + ')' : '');
    const st = t.submittedAt ? 'done' : isWriting(t) ? 'work' : 'none';
    const pct = Math.round((Number(t.progress) || 0) * 100);
    return h('div', { class: 'lcard ' + st },
      h('button', { class: 'lcard-sid', onclick: async () => { modalOpen = true; await teamLiveDetail(aid, t.id, label); modalOpen = false; load(); }, title: '클릭하면 이 팀이 쓰고 있는 화면을 봐요' }, label),
      h('div', { class: 'lcard-state' }, t.submittedAt ? '✓ 제출 완료' : !t.open ? '⏳ 시작 전 (역할 선택 중)' : isWriting(t) ? '✎ 작성 중' : '쉬는 중'),
      h('div', { class: 'bar', style: { margin: '6px 0' } }, h('i', { style: { width: Math.min(100, pct) + '%' } })),
      h('div', { class: 'small muted' }, '진행 ' + Math.min(100, pct) + '%'),
      t.writing.length ? h('div', { class: 'small' }, t.writing.map(w => h('div', null, '✎ ' + w.sid + ' · ' + pageName(w.page)))) : null,
      h('div', { class: 'lcard-remain' }, t.lastEdit ? '마지막 수정 ' + ago(Date.now() + skew - t.lastEdit) : '아직 작성 전'),
      h('div', { class: 'small muted' }, t.members.join(' · ')));
  }
  load(); timer = setInterval(() => { if (!dead && !modalOpen) load(); }, 4000);
  return () => { dead = true; clearInterval(timer); };
}
