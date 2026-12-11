// 음성 인식(브라우저 내장)으로 말한 내용을 글로 바꾸는 녹음 카드. 오디오는 저장하지 않고 글만 서버로 보낸다.
import { h, toast } from './ui.js';

export function recCard({ hint, placeholder, startLabel = '🎙 녹음(음성 인식) 시작', saveLabel = '글로 정리·요약해서 저장', onSave, rows = 4 }) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const tr = h('textarea', { rows, maxlength: 20000, placeholder: placeholder || '녹음하면 인식된 글이 여기에 쌓여요. 잘못 인식된 부분은 직접 고쳐도 돼요.' });
  let rec = null, running = false, base = '';
  const status = h('span', { class: 'muted small' }, SR ? '준비됨' : '이 브라우저는 음성 인식을 지원하지 않아요(크롬/엣지 권장). 글을 직접 붙여 넣어도 돼요.');
  const btn = h('button', { class: 'btn', type: 'button', disabled: !SR, onclick: () => {
    if (running) { rec.stop(); return; }
    rec = new SR(); rec.lang = 'ko-KR'; rec.continuous = true; rec.interimResults = true; base = tr.value ? tr.value + '\n' : '';
    rec.onresult = ev => { let fin = '', tmp = ''; for (let i = 0; i < ev.results.length; i++) (ev.results[i].isFinal ? (fin += ev.results[i][0].transcript + ' ') : (tmp += ev.results[i][0].transcript)); tr.value = base + fin + tmp; };
    rec.onend = () => { running = false; btn.textContent = startLabel; status.textContent = '멈춤 — 내용을 확인하고 저장하세요'; };
    rec.onerror = e => { status.textContent = '오류: ' + e.error + (e.error === 'not-allowed' ? ' (마이크 권한을 허용해 주세요)' : ''); };
    rec.start(); running = true; btn.textContent = '⏹ 멈추기'; status.replaceChildren(h('span', { class: 'rec-dot' }), ' 듣는 중…');
  } }, startLabel);
  const saveBtn = h('button', { class: 'btn sm hot', type: 'button', style: { marginTop: '6px' }, onclick: async () => {
    if (running && rec) rec.stop();
    if (tr.value.trim().length < 5) return toast('녹음된 내용이 거의 없어요.', 'bad');
    saveBtn.disabled = true;
    try { await onSave(tr.value); tr.value = ''; status.textContent = '저장했어요'; } catch (e) { toast(e.message, 'bad', 8000); }
    saveBtn.disabled = false;
  } }, saveLabel);
  return h('div', { class: 'ai-zone', style: { marginTop: '10px' } }, hint ? h('p', { class: 'muted small' }, hint) : null, h('div', { class: 'row' }, btn, status), tr, saveBtn);
}
