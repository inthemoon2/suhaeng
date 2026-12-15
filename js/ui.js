// 화면 도구 모음: DOM 생성(h)은 항상 textContent를 쓰므로 학생 글이 HTML로 실행되지 않습니다(XSS 방지).
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

export function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style' && typeof v === 'object') { for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith('--')) e.style.setProperty(sk, sv); else e.style[sk] = sv; } }   // --변수도 적용
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value') e.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'readOnly' || k === 'hidden') e[k] = !!v;
    else if (k === 'href') { const s = String(v); if (/^(https?:|mailto:|#|\/)/i.test(s)) e.setAttribute('href', s); }
    else e.setAttribute(k, v === true ? '' : v);
  }
  add(e, kids);
  return e;
}
function add(e, kids) {
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false) continue;
    e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}
export const clear = e => { while (e.firstChild) e.removeChild(e.firstChild); return e; };
export const mount = (e, ...kids) => { clear(e); add(e, kids); return e; };

export const pad = n => String(n).padStart(2, '0');
export const fmtDur = sec => { sec = Math.max(0, Math.round(sec)); const hh = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60; return (hh ? hh + ':' + pad(m) : m) + ':' + pad(s); };
export const fmtTime = t => t ? new Date(t).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '-';
export const fmtDate = t => t ? new Date(t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-';
export const clsLabel = c => (c && c.length === 2 ? c[0] + '학년 ' + c[1] + '반' : (c || '') + '반');
// ── 반 선택(학번 앞 2자리 = 학년+반). 선택한 반은 모니터·채점·성적·명단 화면이 함께 기억한다.
export const clsOf = sid => String(sid).slice(0, 2);
export const curCls = sids => { let v = 'all'; try { v = sessionStorage.getItem('sh_cls') || 'all'; } catch (e) { } return v === 'all' || sids.some(s => clsOf(s) === v) ? v : 'all'; };
export const inCls = (sid, cur) => cur === 'all' || clsOf(sid) === cur;
export function classBar(sids, onChange) {
  const el = h('div', { class: 'cls-bar', role: 'tablist', 'aria-label': '반 선택' });
  el.redraw = () => {
    const cur = curCls(sids), counts = {}; sids.forEach(s => { counts[clsOf(s)] = (counts[clsOf(s)] || 0) + 1; });
    const items = [['all', '전체', sids.length], ...Object.keys(counts).sort().map(k => [k, clsLabel(k), counts[k]])];
    mount(el, h('span', { class: 'cls-label' }, '🏫 반 선택'), items.map(([k, l, n]) => h('button', { class: 'cls-chip' + (cur === k ? ' on' : ''), role: 'tab', 'aria-selected': String(cur === k), onclick: () => { try { sessionStorage.setItem('sh_cls', k); } catch (e) { } el.redraw(); if (onChange) onChange(k); } }, l, h('span', { class: 'cls-n' }, n))));
  };
  el.redraw(); return el;
}
export const TYPE_INFO = {
  solve: { icon: '🧮', name: '문제 풀이형', color: 'var(--c1)', desc: '생성형 AI 없이 문제를 풀어요' },
  report_ai: { icon: '🤖', name: '보고서형 (AI 활용 구간)', color: 'var(--c2)', desc: '보고서 중간에 생성형 AI를 활용해요' },
  team: { icon: '🚀', name: '팀 프로젝트형', color: 'var(--c3)', desc: '역할을 나눠 함께 만들어요' }
};

// ── 알림 ──
let toastBox;
export function toast(msg, kind = 'info', ms = 3600) {
  if (!toastBox) { toastBox = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }); document.body.append(toastBox); }
  const t = h('div', { class: 'toast ' + kind }, msg);
  toastBox.append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, ms);
}

export function modal({ title, body, actions, wide, dismissable = true }) {
  return new Promise(resolve => {
    const close = v => { ov.classList.add('out'); setTimeout(() => ov.remove(), 150); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = e => { if (e.key === 'Escape' && dismissable) close(null); };
    const box = h('div', { class: 'modal' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title || '대화상자' },
      title && h('h3', null, title), h('div', { class: 'modal-body' }, body),
      h('div', { class: 'modal-actions' }, (actions || [{ label: '확인', kind: 'primary', value: true }]).map(a => h('button', { class: 'btn ' + (a.kind || ''), onclick: async () => { if (a.onClick) { const r = await a.onClick(); if (r === false) return; } close(a.value === undefined ? true : a.value); } }, a.label))));
    const ov = h('div', { class: 'overlay', onclick: e => { if (e.target === ov && dismissable) close(null); } }, box);
    document.body.append(ov); document.addEventListener('keydown', onKey);
    const f = box.querySelector('input,textarea,select'); if (f) f.focus();
  });
}
export const confirmBox = (msg, ok = '확인', kind = 'primary') => modal({ title: '확인', body: h('p', null, msg), actions: [{ label: '취소', value: false }, { label: ok, kind, value: true }] }).then(v => v === true);
export async function promptBox(label, { type = 'text', value = '', title = '입력', hint } = {}) {
  const inp = h('input', { type, value, class: 'input', autocomplete: 'off', 'aria-label': label });
  const r = await modal({ title, body: [h('label', { class: 'lbl' }, label), inp, hint && h('p', { class: 'muted small' }, hint)], actions: [{ label: '취소', value: null }, { label: '확인', kind: 'primary', value: 'ok' }] });
  inp.addEventListener('keydown', e => { });
  return r === 'ok' ? inp.value : null;
}

export function confetti() {
  const cv = h('canvas', { class: 'confetti', 'aria-hidden': 'true' });
  cv.width = innerWidth; cv.height = innerHeight; document.body.append(cv);
  const ctx = cv.getContext('2d'), cols = ['#00754A', '#006241', '#1E3932', '#cba258', '#d4e9e2'];
  const ps = Array.from({ length: 140 }, () => ({ x: Math.random() * cv.width, y: -20 - Math.random() * cv.height * .5, vx: (Math.random() - .5) * 4, vy: 2 + Math.random() * 5, s: 5 + Math.random() * 6, c: cols[(Math.random() * cols.length) | 0], r: Math.random() * 6 }));
  let f = 0;
  (function loop() {
    ctx.clearRect(0, 0, cv.width, cv.height);
    ps.forEach(p => { p.x += p.vx; p.y += p.vy; p.r += .1; ctx.fillStyle = p.c; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore(); });
    if (++f < 150) requestAnimationFrame(loop); else cv.remove();
  })();
}

export function ring(pct, label, size = 64) {
  const r = size / 2 - 6, c = 2 * Math.PI * r, p = Math.max(0, Math.min(1, pct));
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', `0 0 ${size} ${size}`); svg.setAttribute('width', size); svg.setAttribute('height', size); svg.classList.add('ring');
  const mk = (cls, off) => { const e = document.createElementNS(ns, 'circle'); e.setAttribute('cx', size / 2); e.setAttribute('cy', size / 2); e.setAttribute('r', r); e.setAttribute('class', cls); e.setAttribute('stroke-dasharray', c); e.setAttribute('stroke-dashoffset', off); return e; };
  svg.append(mk('ring-bg', 0), mk('ring-fg', c * (1 - p)));
  const t = document.createElementNS(ns, 'text'); t.setAttribute('x', '50%'); t.setAttribute('y', '54%'); t.setAttribute('text-anchor', 'middle'); t.setAttribute('class', 'ring-t'); t.textContent = label != null ? label : Math.round(p * 100) + '%'; svg.append(t);
  return svg;
}
export const badge = (text, kind = '') => h('span', { class: 'badge ' + kind }, text);
export function tabs(items, active, onSelect) {
  const bar = h('div', { class: 'tabs', role: 'tablist' }, items.map(([id, label]) => h('button', { class: 'tab' + (id === active ? ' on' : ''), role: 'tab', 'aria-selected': id === active, onclick: () => onSelect(id) }, label)));
  return bar;
}
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export function download(name, content, mime = 'text/plain;charset=utf-8') {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const a = h('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
export function csv(rows) { return '﻿' + rows.map(r => r.map(c => { let s = String(c == null ? '' : c); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n'); }
export function debounce(fn, ms) { let t; const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; d.flush = (...a) => { clearTimeout(t); return fn(...a); }; d.cancel = () => clearTimeout(t); return d; }
export const loadingEl = (t = '불러오는 중…') => h('div', { class: 'loading' }, h('span', { class: 'spinner' }), t);
export function safeLink(url, text) { return /^https?:\/\//i.test(url) ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer nofollow' }, text || url) : h('span', null, text || url); }
