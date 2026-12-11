import { h, mount, toast, modal, confirmBox, promptBox, badge, loadingEl, tabs, TYPE_INFO } from './ui.js';
import { rpc, uploadFile } from './api.js';
import { extractForAI, downloadQuestionTemplate, readQuestionSheet } from './files.js';

const rid = () => 's' + Math.random().toString(36).slice(2, 8);
const qid = () => 'q' + Math.random().toString(36).slice(2, 9);

export async function assessView(root, aid, tab) {
  const data = await rpc('assessGet', { aid });
  const a = data.assess;
  const isTeam = a.type === 'team';
  const ti = TYPE_INFO[a.type];
  const T = isTeam ? [['edit', '⚙ 기본설정'], ['team', '👥 팀·역할'], ['tasks', '🧩 활동 문항'], ['sessions', '🗓 차시·과정평가'], ['present', '🎤 발표·녹음'], ['peer', '⭐ 동료평가'], ['quiz', '🧠 이해도 평가'], ['score', '🏆 점수·결과']]
    : [['edit', '⚙ 설정·활동지'], ['monitor', '👀 실시간 모니터'], ['grade', '📝 채점·피드백']];
  const cur = T.some(x => x[0] === tab) ? tab : 'edit';
  const body = h('div', null, loadingEl());
  mount(root,
    h('a', { href: '#/', class: 'muted' }, '← 대시보드'),
    h('div', { class: 'row sp', style: { marginTop: '6px' } }, h('div', { class: 'row' }, h('div', { class: 'type-badge', style: { '--acc': ti.color } }, ti.icon), h('div', null, h('h1', { style: { margin: 0 } }, a.title), h('div', { class: 'row' }, badge(ti.name), badge(a.status === 'open' ? '진행 중' : a.status === 'draft' ? '준비 중' : '마감', a.status === 'open' ? 'ok' : 'warn')))),
      h('div', { class: 'row' })),
    tabs(T, cur, id => { location.hash = '#/a/' + aid + '/' + id; }), body);
  let cleanup = null;
  try {
    if (cur === 'edit') mount(body, await editTab(data));
    else if (cur === 'monitor') cleanup = (await import('./t-monitor.js')).monitorView(body, aid);
    else if (cur === 'grade') cleanup = await (await import('./t-grade.js')).gradeView(body, aid);
    else if (cur === 'quiz') {
      if (!data.quizAssess) mount(body, h('div', { class: 'card' }, h('p', null, '역할별 이해도 문항이 아직 없어요. "🧩 활동 문항" 탭에서 문항을 만들고 저장하면 이 평가가 만들어져요.')));
      else {
        const qa = data.quizAssess, qbody = h('div');
        const sub = (location.hash.split('/')[4]) || 'monitor';
        mount(body, h('div', { class: 'card', style: { marginBottom: '12px' } }, h('div', { class: 'row sp' }, h('div', null, h('b', null, '🧠 역할 이해도 평가'), h('div', { class: 'muted small' }, '생성형 AI·다른 창 금지(이탈 감지). 학생에게는 자기 역할의 문항만 보여요.')),
          h('div', { class: 'row' }, h('select', { onchange: async e => { try { await rpc('assessSave', { assess: { id: qa.id, status: e.target.value } }); toast('상태를 바꿨어요', 'ok'); } catch (er) { toast(er.message, 'bad'); } } }, [['draft', '준비 중'], ['open', '진행 중(학생 시작 가능)'], ['closed', '마감']].map(([v, l]) => h('option', { value: v, selected: qa.status === v }, l))),
            h('label', { class: 'row small' }, '시작 비밀번호', h('input', { class: 'input', style: { width: '120px' }, value: qa.settings.startPw || '', onchange: async e => { await rpc('assessSave', { assess: { id: qa.id, settings: Object.assign({}, qa.settings, { startPw: e.target.value }) } }); toast('저장', 'ok'); } })),
            h('label', { class: 'row small' }, '제한(분)', h('input', { class: 'input', type: 'number', style: { width: '80px' }, value: qa.settings.durationMin, onchange: async e => { await rpc('assessSave', { assess: { id: qa.id, settings: Object.assign({}, qa.settings, { durationMin: Number(e.target.value) }) } }); toast('저장', 'ok'); } })),
            h('label', { class: 'row small' }, '차감 단위(점)', h('input', { class: 'input', type: 'number', step: '0.5', style: { width: '80px' }, value: qa.settings.deductUnit, onchange: async e => { await rpc('assessSave', { assess: { id: qa.id, settings: Object.assign({}, qa.settings, { deductUnit: Number(e.target.value) }) } }); toast('저장', 'ok'); } }))))),
          h('div', { class: 'tabs' }, h('button', { class: 'tab' + (sub === 'monitor' ? ' on' : ''), onclick: () => { location.hash = '#/a/' + aid + '/quiz/monitor'; } }, '👀 모니터'), h('button', { class: 'tab' + (sub === 'grade' ? ' on' : ''), onclick: () => { location.hash = '#/a/' + aid + '/quiz/grade'; } }, '📝 채점')), qbody);
        cleanup = sub === 'grade' ? await (await import('./t-grade.js')).gradeView(qbody, qa.id) : (await import('./t-monitor.js')).monitorView(qbody, qa.id);
      }
    } else mount(body, await (await import('./t-team.js')).teamTab(cur, data, aid));
  } catch (e) { mount(body, h('div', { class: 'card' }, h('p', { class: 'bad' }, e.message))); }
  return () => { if (typeof cleanup === 'function') cleanup(); };
}

// ───────────── 설정·활동지 편집 ─────────────
async function editTab(data) {
  const a = JSON.parse(JSON.stringify(data.assess));
  const secrets = JSON.parse(JSON.stringify(data.secrets || {}));
  const isTeam = a.type === 'team';
  const F = (label, el, hint) => h('div', null, h('label', { class: 'lbl' }, label), el, hint ? h('div', { class: 'muted small' }, hint) : null);
  const inp = (k, o = {}) => h('input', Object.assign({ class: 'input', value: a.settings[k] }, o));
  const sTitle = h('input', { class: 'input', value: a.title, maxlength: 80 });
  const sIntro = h('textarea', { rows: 3, maxlength: 3000 }, a.intro || '');
  const sStatus = h('select', null, [['draft', '준비 중(학생에게 안 보여요)'], ['open', '진행 중'], ['closed', '마감']].map(([v, l]) => h('option', { value: v, selected: a.status === v }, l)));
  const sPoints = inp('points', { type: 'number', min: 1, disabled: true }), sWeight = inp('weight', { type: 'number', min: 0, max: 100 });
  const sDue = inp('due', { placeholder: '예) 12/20' }), sDur = inp('durationMin', { type: 'number', min: 0 }), sPw = inp('startPw', { placeholder: '비우면 없음' });
  const sDeduct = h('input', { class: 'input', type: 'number', min: 0, step: '0.5', value: a.settings.deductUnit || '', placeholder: '계획안 기준으로 정해요' });
  let deductReason = a.settings.deductReason || '', planPdf = null;
  const deductBox = h('div');
  const sLeave = h('input', { type: 'checkbox', checked: a.settings.leaveDetect !== false });
  const sAuto = h('input', { type: 'checkbox', checked: !!a.settings.autoDeduct });
  const sPlan = h('textarea', { rows: 6, maxlength: 20000, placeholder: '수행평가 계획안(평가 요소·기준·점수)을 붙여 넣거나 파일로 올리세요. AI가 활동지와 문항을 만들 때 참고해요.' }, a.plan || '');
  const planFiles = a.planFiles || [], probFiles = a.problemFiles || [];
  const fileList = (arr, kind) => h('div', { class: 'small muted' }, arr.length ? '올린 파일: ' + arr.map(f => f.name).join(', ') : '아직 없어요');
  let probText = '', probPdf = null;
  const srcCache = {};   // 파일 id → 읽은 내용(이미 읽은 파일은 다시 내려받지 않음)
  const aiHint = h('input', { class: 'input', placeholder: '예) 서술형 위주로, 총 5문항, 난이도 중' });
  const sheetBox = h('div');

  async function pickFile(kind, label) {
    const f = await new Promise(res => { const i = h('input', { type: 'file', accept: '.txt,.md,.csv,.docx,.xlsx,.pdf,.hwp,.hwpx' }); i.onchange = () => res(i.files[0]); i.click(); });
    if (!f) return;
    let x = { text: '' };
    const isHwp = /\.(hwp|hwpx)$/i.test(f.name);
    try { if (!isHwp) x = await extractForAI(f); }
    catch (e) { return toast(e.message, 'bad', 8000); }
    let up = null;
    try { up = await uploadFile(f, { kind, aid: a.id, mime: f.type || '' }); }
    catch (e) { toast('원본 파일을 저장하지 못했어요: ' + e.message + ' (내용은 읽었어요)', 'bad', 8000); }
    const entry = up ? { id: up.id, name: f.name } : null;
    if (up) srcCache[up.id] = x;
    if (kind === 'plan') {
      if (x.text) sPlan.value = (sPlan.value ? sPlan.value + '\n\n' : '') + x.text;
      else if (x.pdfB64) toast('PDF 계획안은 AI가 직접 읽어요. (감점 단위·활동지 만들기에 사용)', 'info');
      if (x.pdfB64) { planPdf = x.pdfB64; probPdf = x.pdfB64; }
      if (entry) planFiles.push(entry); else readOnlyNames.push(f.name + ' (저장 안 됨)');
    } else {
      probText = x.text || ''; probPdf = x.pdfB64 || null;
      if (entry) probFiles.push(entry); else readOnlyNames.push(f.name + ' (저장 안 됨)');
    }
    toast(label + ' 파일을 읽었어요: ' + f.name, 'ok'); redrawFiles();
    if (kind === 'plan') suggestDeduct(true);
  }
  const planFilesEl = h('div'), probFilesEl = h('div'), readOnlyNames = [];
  const redrawFiles = () => { mount(planFilesEl, fileList(planFiles)); mount(probFilesEl, fileList(probFiles), readOnlyNames.length ? h('div', { class: 'small bad' }, '읽기만 함: ' + readOnlyNames.join(', ')) : null); };
  redrawFiles();

  // ── 단계·문항 편집기 ──
  const stagesBox = h('div');
  function drawStages() {
    mount(stagesBox, a.stages.map((s, si) => stageCard(s, si)), h('div', { class: 'row' },
      h('button', { class: 'btn', onclick: () => { a.stages.push({ id: rid(), title: (a.stages.length + 1) + '단계', mode: 'noai', intro: '', questions: [] }); drawStages(); } }, '+ 단계 추가'),
      a.type === 'report_ai' ? h('span', { class: 'muted small' }, '💡 "AI 활용" 단계를 넣으면 시작·종료 비밀번호를 정할 수 있어요.') : null));
  }
  function stageCard(s, si) {
    const sec = secrets[s.id] = secrets[s.id] || { start: '', end: '' };
    const move = d => { const j = si + d; if (j < 0 || j >= a.stages.length) return; [a.stages[si], a.stages[j]] = [a.stages[j], a.stages[si]]; drawStages(); };
    return h('div', { class: 'card', style: { marginBottom: '12px', borderColor: s.mode === 'ai' ? 'var(--c2)' : '' } },
      h('div', { class: 'row sp' }, h('b', null, (si + 1) + '단계'), h('div', { class: 'row' }, h('button', { class: 'btn sm', onclick: () => move(-1) }, '↑'), h('button', { class: 'btn sm', onclick: () => move(1) }, '↓'), h('button', { class: 'btn sm danger', onclick: async () => { if (await confirmBox('이 단계를 지울까요?', '지우기', 'danger')) { a.stages.splice(si, 1); drawStages(); } } }, '삭제'))),
      h('div', { class: 'grid g2' }, F('제목', h('input', { class: 'input', value: s.title, onInput: e => s.title = e.target.value })),
        F('생성형 AI', h('select', { onchange: e => { s.mode = e.target.value; drawStages(); } }, h('option', { value: 'noai', selected: s.mode !== 'ai' }, '🔒 사용 금지 (이탈 감지 켜짐)'), h('option', { value: 'ai', selected: s.mode === 'ai' }, '🤖 사용 허용 (이탈 감지 꺼짐)')))),
      F('안내문', h('textarea', { rows: 2, onInput: e => s.intro = e.target.value }, s.intro || '')),
      s.mode === 'ai' ? h('div', { class: 'ai-zone', style: { margin: '10px 0' } },
        h('b', null, '🔑 AI 구간 비밀번호 (학생에게는 보이지 않아요)'),
        h('div', { class: 'grid g2' }, F('시작 비밀번호 (입장할 때)', h('input', { class: 'input', value: sec.start, onInput: e => sec.start = e.target.value })), F('종료 비밀번호 (구간을 마칠 때)', h('input', { class: 'input', value: sec.end, onInput: e => sec.end = e.target.value }))),
        h('p', { class: 'muted small' }, '구간을 마치면 이전 문제는 수정할 수 없고, 다음 문제는 미리 볼 수 없어요. 학생은 AI 대화 링크·핵심 프롬프트 캡처를 올려요.'),
        F('AI 활용 안내(학생에게 보임)', h('input', { class: 'input', value: s.aiHint || '', onInput: e => s.aiHint = e.target.value, placeholder: '예) ChatGPT·Gemini·Claude 사용 가능' }))) : null,
      s.questions.map((q, qi) => questionCard(s, q, qi)),
      h('button', { class: 'btn sm', onclick: () => { s.questions.push({ id: qid(), type: 'long', prompt: '', points: 10, answerKey: '', rubric: '' }); drawStages(); } }, '+ 문항 추가'));
  }
  function questionCard(s, q, qi) {
    const hasC = () => q.criteria && q.criteria.length;
    const ptsInp = h('input', { class: 'input', type: 'number', min: 0, step: '0.5', value: q.points, onInput: e => q.points = Number(e.target.value) });
    const lvInp = h('input', { class: 'input', value: (q.levels || []).join(','), placeholder: '예) 10,8,6,4,0', onInput: e => q.levels = e.target.value.split(',').map(x => Number(x.trim())).filter(x => x >= 0 && isFinite(x) && e.target.value.trim()) });
    const critBox = h('div');
    const sync = () => { if (hasC()) { q.points = Math.round(q.criteria.reduce((n, c) => n + (Number(c.points) || 0), 0) * 10) / 10; q.levels = undefined; lvInp.value = ''; } ptsInp.value = q.points; ptsInp.disabled = lvInp.disabled = !!hasC(); };
    function drawCrit() {
      mount(critBox, (q.criteria || []).map((c, ci) => h('div', { class: 'row', style: { margin: '4px 0' } },
        h('input', { class: 'input', style: { flex: '2 1 160px' }, placeholder: '평가 영역 (예: 내용 충실성)', value: c.name, onInput: e => c.name = e.target.value }),
        h('input', { class: 'input', style: { width: '90px' }, type: 'number', min: 0, step: '0.5', placeholder: '배점', value: c.points, onInput: e => { c.points = Number(e.target.value); sync(); } }),
        h('input', { class: 'input', style: { flex: '1 1 140px' }, placeholder: '허용 점수(선택) 예) 10,7,4,0', value: (c.levels || []).join(','), onInput: e => { c.levels = e.target.value.split(',').map(x => Number(x.trim())).filter(x => x >= 0 && isFinite(x) && e.target.value.trim()); if (!c.levels.length) c.levels = undefined; } }),
        h('button', { class: 'btn sm danger', onclick: () => { q.criteria.splice(ci, 1); if (!q.criteria.length) q.criteria = undefined; sync(); drawCrit(); } }, '✕'))),
        h('button', { class: 'btn sm', onclick: () => { (q.criteria = q.criteria || []).push({ name: '', points: 5 }); sync(); drawCrit(); } }, '+ 평가 영역 추가'),
        hasC() ? h('span', { class: 'small muted', style: { marginLeft: '8px' } }, '영역 점수의 합 = 이 문항 배점 (' + q.points + '점)') : null);
    }
    drawCrit(); sync();
    return h('div', { class: 'q' },
      h('div', { class: 'row sp' }, h('b', null, 'Q' + (qi + 1)), h('div', { class: 'row' }, a.stages.length > 1 ? h('select', { class: 'sm', 'aria-label': '다른 단계로 옮기기', title: '다른 단계로 옮기기', onchange: e => { moveQ(a.stages, a.stages.indexOf(s), qi, Number(e.target.value)); drawStages(); } }, stageOpts(a.stages, a.stages.indexOf(s))) : null, qi > 0 ? h('button', { class: 'btn sm', title: '이 문항부터 새 단계로 나눠요', onclick: () => { splitAt(a.stages, a.stages.indexOf(s), qi); drawStages(); } }, '✂ 여기서 단계 나누기') : null, h('button', { class: 'btn sm hot', onclick: async ev => { ev.target.disabled = true; try { const nq = await regenQ(q); if (nq) { s.questions[qi] = nq; } } catch (e) { toast(e.message, 'bad'); } drawStages(); } }, '🔄 AI로 이 문항 다시'), h('button', { class: 'btn sm danger', onclick: () => { s.questions.splice(qi, 1); drawStages(); } }, '삭제'))),
      h('div', { class: 'grid g3' },
        F('유형', h('select', { onchange: e => { q.type = e.target.value; if (q.type === 'mcq') { q.criteria = undefined; if (!q.choices) q.choices = ['', '', '', '']; } drawStages(); } }, [['short', '단답형'], ['long', '서술형'], ['mcq', '객관식']].map(([v, l]) => h('option', { value: v, selected: q.type === v }, l)))),
        F('배점', ptsInp), F('허용 점수(쉼표, 선택)', lvInp, '평가계획에 있는 점수만 쓰도록 제한')),
      F('문제', h('textarea', { rows: 2, onInput: e => q.prompt = e.target.value }, q.prompt)),
      q.type === 'mcq' ? F('보기 (한 줄에 하나)', h('textarea', { rows: 4, onInput: e => q.choices = e.target.value.split('\n').filter(x => x.trim()) }, (q.choices || []).join('\n'))) : null,
      F(q.type === 'mcq' ? '정답(보기 글자 그대로)' : '정답·핵심 요소 (AI 채점 기준)', h('textarea', { rows: 2, onInput: e => q.answerKey = e.target.value }, q.answerKey || '')),
      q.type !== 'mcq' ? F('채점 기준(수준별)', h('textarea', { rows: 2, onInput: e => q.rubric = e.target.value }, q.rubric || '')) : null,
      q.type !== 'mcq' ? F('평가 영역별 배점 (선택)', critBox, '평가계획에 영역(내용·논리·표현 등)이 있으면 넣어요. 채점 화면에 영역별 점수가 나오고, 영역별로 자동 채점·교사 수정이 돼요.') : null);
  }
  drawStages();

  // 저장된(드라이브) 파일을 내려받아 AI에 줄 내용으로 읽는다. 이 화면에서 방금 올린 파일은 다시 내려받지 않는다.
  async function loadStored(list) {
    const texts = [], pdfs = [], skipped = [];
    for (const f of list) {
      try {
        if (!srcCache[f.id]) {
          const r = await rpc('fileGet', { id: f.id });
          const bin = atob(r.b64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
          srcCache[f.id] = await extractForAI(new File([u8], r.name || f.name, { type: r.mime || '' }));
        }
        const x = srcCache[f.id];
        if (x.text) texts.push({ name: f.name, text: x.text });
        if (x.pdfB64) pdfs.push(x.pdfB64);
      } catch (e) { skipped.push(f.name + ' (' + e.message + ')'); }
    }
    return { texts, pdfs, skipped };
  }
  // 계획안(입력칸·저장된 계획안 파일)과 문제 파일을 모아 AI에 보낼 자료를 만든다.
  async function gatherSources() {
    const plan = await loadStored(planFiles), prob = await loadStored(probFiles);
    const parts = [];
    const have = sPlan.value.trim();
    if (have) parts.push('[평가 계획안]\n' + have);
    for (const t of plan.texts) if (!have || !have.includes(t.text.trim().slice(0, 60))) parts.push('[계획안 파일: ' + t.name + ']\n' + t.text);
    for (const t of prob.texts) parts.push('[문제 파일: ' + t.name + ']\n' + t.text);
    if (probText && !prob.texts.length) parts.push('[문제 파일]\n' + probText);
    const pdfs = [...prob.pdfs, ...plan.pdfs]; if (probPdf && !pdfs.length) pdfs.push(probPdf);
    return { text: parts.join('\n\n').slice(0, 30000), pdfs: pdfs.slice(0, 2), skipped: [...plan.skipped, ...prob.skipped] };
  }
  // 구글 설문지처럼 단계(구간) 나누기·문항 옮기기. stages 배열을 직접 바꾼다.
  const newStage = (stages, mode = 'noai') => ({ id: rid(), title: (stages.length + 1) + '단계', mode, intro: '', questions: [] });
  function splitAt(stages, si, qi) {   // qi번째 문항부터 새 단계로
    const ns = newStage(stages); ns.questions = stages[si].questions.splice(qi);
    stages.splice(si + 1, 0, ns); stages.forEach((s, i) => { if (/^\d+단계$/.test(s.title)) s.title = (i + 1) + '단계'; });
  }
  function moveQ(stages, si, qi, to) {
    if (to === si || !stages[to]) return;
    const [q] = stages[si].questions.splice(qi, 1); stages[to].questions.push(q);
  }
  function delStage(stages, si) {   // 문항은 앞 단계(없으면 다음 단계)로 합친다
    const dst = si > 0 ? si - 1 : 1; if (stages[dst]) stages[dst].questions.push(...stages[si].questions);
    stages.splice(si, 1);
  }
  const stageOpts = (stages, cur) => stages.map((s, i) => h('option', { value: i, selected: i === cur }, (i + 1) + '단계 ' + (s.mode === 'ai' ? '🤖' : '🔒')));
  const stripQ = q => { const c = JSON.parse(JSON.stringify(q)); delete c._edit; return c; };
  // 문항 하나를 AI가 다시 만든다(교사 요청 반영). 취소하면 null
  async function regenQ(q) {
    const ins = await promptBox('어떻게 바꿀까요? (비워 두면 더 명확하게 다시 만들어요)', { title: '🔄 이 문항 AI로 다시 만들기', hint: '예) 더 쉽게 / 사례를 넣어서 / 객관식으로 / 영역별 배점을 나눠서' });
    if (ins === null) return null;
    const src = await gatherSources();
    const r = await rpc('aiRegenQuestion', { aid: a.id, text: src.text, pdfs: src.pdfs, instruction: ins, question: stripQ(q) });
    toast(r.mock ? '모의 AI로 다시 만들었어요(Claude 키를 넣으면 더 정확해요)' : '문항을 다시 만들었어요. 확인해 주세요.', 'ok');
    return Object.assign({}, r.question, { id: q.id });
  }
  // 만들어진 활동지 미리보기 + 문항별 수정. 적용하면 수정된 활동지를, 취소하면 null
  async function previewSheet(sh, note) {
    const sheet = JSON.parse(JSON.stringify(sh));
    const box = h('div');
    const TN = { short: '단답형', long: '서술형', mcq: '객관식' };
    const ta = (v, rows, fn) => h('textarea', { rows, onInput: e => fn(e.target.value) }, v || '');
    function qItem(st, q, qi, si) {
      const hasC = q.criteria && q.criteria.length;
      const head = h('div', { class: 'row sp' },
        h('span', null, h('span', { class: 'q-no' }, 'Q' + (qi + 1) + '. '), badge(TN[q.type] || q.type), ' ', h('b', null, q.points + '점')),
        h('div', { class: 'row' },
          h('button', { class: 'btn sm', onclick: () => { q._edit = !q._edit; draw(); } }, q._edit ? '✔ 수정 끝' : '✏️ 수정'),
          h('button', { class: 'btn sm hot', onclick: async ev => { ev.target.disabled = true; try { const nq = await regenQ(q); if (nq) st.questions[qi] = nq; } catch (e) { toast(e.message, 'bad'); } draw(); } }, '🔄 AI로 다시'),
          h('select', { class: 'sm', 'aria-label': '다른 단계로 옮기기', title: '다른 단계로 옮기기', onchange: e => { moveQ(sheet.stages, si, qi, Number(e.target.value)); draw(); } }, stageOpts(sheet.stages, si)),
          qi > 0 ? h('button', { class: 'btn sm', title: '이 문항부터 새 단계로 나눠요', onclick: () => { splitAt(sheet.stages, si, qi); draw(); } }, '✂ 여기서 단계 나누기') : null,
          h('button', { class: 'btn sm danger', onclick: () => { st.questions.splice(qi, 1); draw(); } }, '빼기')));
      if (q._edit) return h('div', { class: 'q' }, head,
        h('div', { class: 'grid g2' }, F('유형', h('select', { onchange: e => { q.type = e.target.value; if (q.type === 'mcq' && !q.choices) q.choices = ['', '', '', '']; draw(); } }, Object.entries(TN).map(([v, l]) => h('option', { value: v, selected: q.type === v }, l)))),
          F('배점' + (hasC ? ' (영역 합계)' : ''), h('input', { class: 'input', type: 'number', min: 0, step: '0.5', value: q.points, disabled: !!hasC, onInput: e => q.points = Number(e.target.value) }))),
        F('문제', ta(q.prompt, 3, v => q.prompt = v)),
        q.type === 'mcq' ? F('보기 (한 줄에 하나)', ta((q.choices || []).join('\n'), 4, v => q.choices = v.split('\n').filter(x => x.trim()))) : null,
        F(q.type === 'mcq' ? '정답(보기 글자 그대로)' : '정답·핵심 요소', ta(q.answerKey, 2, v => q.answerKey = v)),
        q.type !== 'mcq' ? F('채점 기준', ta(q.rubric, 2, v => q.rubric = v)) : null,
        hasC ? h('p', { class: 'muted small' }, '평가 영역: ' + q.criteria.map(c => c.name + ' ' + c.points + '점').join(' · ') + ' — 영역은 적용한 뒤 편집기에서 바꿀 수 있어요.') : null);
      return h('div', { class: 'q' }, head,
        h('p', { style: { whiteSpace: 'pre-wrap', margin: '6px 0' } }, q.prompt || '(문제 없음)'),
        q.type === 'mcq' ? h('ol', { style: { margin: '4px 0 4px 20px' } }, (q.choices || []).map(c => h('li', { class: c === q.answerKey ? 'ok' : '' }, c + (c === q.answerKey ? '  ✔ 정답' : '')))) : null,
        q.type !== 'mcq' && q.answerKey ? h('p', { class: 'small muted' }, '정답·핵심: ' + q.answerKey) : null,
        q.rubric ? h('p', { class: 'small muted' }, '채점 기준: ' + q.rubric) : null,
        hasC ? h('div', { class: 'tbl-wrap' }, h('table', null, h('thead', null, h('tr', null, h('th', null, '평가 영역'), h('th', { class: 'num' }, '배점'), h('th', null, '허용 점수'))), h('tbody', null, q.criteria.map(c => h('tr', null, h('td', null, c.name), h('td', { class: 'num' }, c.points), h('td', null, (c.levels || []).join(', ') || '-')))))) : (q.levels && q.levels.length ? h('p', { class: 'small muted' }, '허용 점수: ' + q.levels.join(', ')) : null));
    }
    function draw() {
      const total = sheet.stages.reduce((n, st) => n + st.questions.reduce((m, q) => m + (Number(q.points) || 0), 0), 0);
      mount(box,
        note ? h('div', { class: 'note warn' }, note) : null,
        h('div', { class: 'grid g2' }, F('활동지 제목', h('input', { class: 'input', value: sheet.title || '', onInput: e => sheet.title = e.target.value })), F('안내문', h('input', { class: 'input', value: sheet.intro || '', onInput: e => sheet.intro = e.target.value }))),
        h('p', { class: 'small muted' }, sheet.stages.length + '단계 · ' + sheet.stages.reduce((n, st) => n + st.questions.length, 0) + '문항 · 배점 합계 ' + total + '점 (점수는 100점 만점으로 환산돼요). 마음에 들지 않는 문항은 ✏️ 수정하거나 🔄 AI로 다시 만드세요.'),
        sheet.stages.map((st, si) => h('div', { class: 'card', style: { marginBottom: '10px', borderColor: st.mode === 'ai' ? 'var(--c2)' : '' } },
          h('div', { class: 'row sp' }, h('div', { class: 'row grow' }, h('b', null, (si + 1) + '단계'), h('input', { class: 'input', style: { maxWidth: '320px' }, value: st.title, 'aria-label': '단계 제목', onInput: e => st.title = e.target.value })),
            h('div', { class: 'row' }, h('select', { 'aria-label': '생성형 AI 사용 여부', onchange: e => { st.mode = e.target.value; draw(); } }, h('option', { value: 'noai', selected: st.mode !== 'ai' }, '🔒 AI 사용 금지 (이탈 감지)'), h('option', { value: 'ai', selected: st.mode === 'ai' }, '🤖 AI 사용 허용 구간')),
              sheet.stages.length > 1 ? h('button', { class: 'btn sm danger', title: '이 단계를 없애고 문항은 앞 단계로 합쳐요', onclick: () => { delStage(sheet.stages, si); draw(); } }, '단계 삭제') : null)),
          st.mode === 'ai' ? h('p', { class: 'small', style: { color: 'var(--c2)' } }, '🤖 이 구간에서는 이탈 감지가 꺼지고, 시작·종료 비밀번호는 적용 후 편집기에서 정해요.') : null,
          st.intro ? h('p', { class: 'muted small' }, st.intro) : null, st.questions.length ? st.questions.map((q, qi) => qItem(st, q, qi, si)) : h('p', { class: 'muted small' }, '문항이 없어요. 다른 단계의 문항에서 이 단계로 옮겨 오세요.'))),
        h('button', { class: 'btn', onclick: () => { sheet.stages.push(newStage(sheet.stages)); draw(); } }, '+ 단계 추가 (구글 설문지의 구간처럼)'));
    }
    draw();
    const r = await modal({ title: '👀 활동지 미리보기', body: box, wide: true, dismissable: false, actions: [{ label: '버리기', value: null }, { label: '이 활동지로 적용', kind: 'primary', value: 'apply' }] });
    if (r !== 'apply') return null;
    for (const st of sheet.stages) st.questions = st.questions.map(stripQ);
    return sheet;
  }
  async function generate() {
    const btn = document.getElementById('gen-btn'); btn.disabled = true; btn.textContent = '📂 저장된 파일을 읽는 중…';
    const reset = () => { btn.disabled = false; btn.textContent = '✨ AI로 활동지 만들기'; };
    try {
      const src = await gatherSources();
      if (!src.text.trim() && !src.pdfs.length) {
        reset();
        return toast('읽을 수 있는 계획안·문제 내용이 없어요.' + (src.skipped.length ? ' 읽지 못한 파일: ' + src.skipped.join(' / ') : ' 계획안·문제 파일을 올리고 [저장]을 누르거나, 계획 내용 칸에 글을 넣어 주세요.'), 'bad', 10000);
      }
      btn.textContent = '✨ Claude가 활동지를 만드는 중…';
      const r = await rpc('aiGenerateSheet', { aid: a.id, text: src.text, pdfs: src.pdfs, hint: aiHint.value });
      reset();
      const note = (r.mock ? '모의 AI로 만든 예시예요. Claude API 키를 넣으면 계획안·문제 내용에 맞게 만들어져요. ' : '') + (src.skipped.length ? '읽지 못한 파일: ' + src.skipped.join(' / ') : '');
      const done = await previewSheet(r.sheet, note.trim());
      if (!done) return toast('미리보기를 버렸어요. 기존 활동지는 그대로예요.', 'info');
      if (a.stages.length && !(await confirmBox('지금 있는 활동지를 이 활동지로 바꿀까요?', '바꾸기', 'danger'))) return;
      a.title = done.title || a.title; sTitle.value = a.title; a.intro = done.intro; sIntro.value = done.intro || '';
      a.stages = done.stages.map(st => Object.assign({}, st, { id: rid(), questions: st.questions.map(q => Object.assign({}, q, { id: qid() })) }));
      drawStages(); toast('활동지를 적용했어요. 아래에서 더 고치고 [저장]을 눌러 주세요.', 'ok');
    } catch (e) { reset(); toast(e.message, 'bad', 9000); }
  }
  async function suggestDeduct(auto) {
    if (!sPlan.value.trim() && !planPdf && !planFiles.length) { if (!auto) toast('평가 계획안을 먼저 올려 주세요.', 'bad'); return; }
    mount(deductBox, h('span', { class: 'muted small' }, '🔍 계획안에서 감점(이탈) 규정을 찾는 중…'));
    try {
      const pl = await loadStored(planFiles);
      const text = [sPlan.value.trim(), ...pl.texts.map(t => t.text)].filter(Boolean).join('\n\n').slice(0, 30000);
      const r = await rpc('aiSuggestDeduct', { text, pdfB64: planPdf || pl.pdfs[0] });
      mount(deductBox, h('div', { class: 'note ' + (r.unit ? 'ok' : 'warn') },
        r.unit ? h('div', null, h('b', null, '계획안 기준 제안: 이탈 1건당 −' + r.unit + '점')) : h('div', null, h('b', null, '계획안에서 이탈 감점 규정을 찾지 못했어요')),
        r.quote ? h('div', { class: 'small' }, '근거: “' + r.quote + '”') : null, h('div', { class: 'small muted' }, r.reason), r.bands ? h('div', { class: 'small muted' }, '평가 기준 점수 간격: ' + r.bands) : null,
        r.unit ? h('button', { class: 'btn sm primary', style: { marginTop: '6px' }, onclick: () => { sDeduct.value = r.unit; deductReason = r.quote || r.reason; toast('차감 단위를 ' + r.unit + '점으로 넣었어요. 저장을 눌러 주세요.', 'ok'); } }, '이 값으로 설정') : h('div', { class: 'small' }, '평가 기준표를 보고 아래 칸에 직접 입력해 주세요. (임의의 2점·4점이 자동으로 들어가지 않아요)')));
    } catch (e) { mount(deductBox, h('div', { class: 'note bad' }, e.message)); }
  }
  async function importExcel() {
    const f = await new Promise(res => { const i = h('input', { type: 'file', accept: '.xlsx,.xls,.csv' }); i.onchange = () => res(i.files[0]); i.click(); });
    if (!f) return;
    try {
      const { stages, warns } = await readQuestionSheet(f);
      const n = stages.reduce((m, st) => m + st.questions.length, 0);
      if (a.stages.length && !(await confirmBox('지금 있는 활동지를 엑셀의 ' + n + '문항으로 바꿀까요?', '바꾸기', 'danger'))) return;
      a.stages = stages.map(st => Object.assign({}, st, { id: rid(), questions: st.questions.map(q => Object.assign({}, q, { id: qid() })) }));
      drawStages(); toast('엑셀에서 ' + stages.length + '단계 ' + n + '문항을 가져왔어요. 아래에서 확인·수정하세요.' + (warns.length ? ' (확인 필요 ' + warns.length + '건: ' + warns.slice(0, 2).join(' / ') + ')' : ''), warns.length ? 'bad' : 'ok', 9000);
    } catch (e) { toast(e.message, 'bad', 9000); }
  }
  async function save() {
    const total = a.stages.reduce((n, s) => n + s.questions.reduce((m, q) => m + (Number(q.points) || 0), 0), 0);
    const payload = {
      id: a.id, title: sTitle.value, intro: sIntro.value, plan: sPlan.value, status: sStatus.value, planFiles, problemFiles: probFiles,
      settings: { points: Number(sPoints.value), weight: Number(sWeight.value), due: sDue.value, durationMin: Number(sDur.value), startPw: sPw.value, deductUnit: Number(sDeduct.value) || 0, deductReason, leaveDetect: sLeave.checked, autoDeduct: sAuto.checked },
    };
    if (!isTeam) payload.stages = a.stages;
    try {
      await rpc('assessSave', { assess: payload, secrets: isTeam ? undefined : secrets });
      if (!isTeam && sLeave.checked && !Number(sDeduct.value)) toast('⚠ 이탈 차감 단위가 비어 있어요. 평가계획안 기준으로 정하기 전까지 이탈은 기록만 되고 차감되지 않아요.', 'bad', 8000);
      toast('저장했어요 ✅' + (total && Number(sPoints.value) !== total ? ' (문항 배점 합 ' + total + '점은 ' + sPoints.value + '점 만점으로 환산돼요)' : ''), 'ok');
      if (!isTeam) { const fresh = await rpc('assessGet', { aid: a.id }); Object.assign(secrets, fresh.secrets); }
    } catch (e) { toast(e.message, 'bad'); }
  }

  return h('div', null,
    h('div', { class: 'card' }, h('h3', null, '기본 설정'),
      h('div', { class: 'grid g2' }, F('이름', sTitle), F('상태', sStatus)),
      F('학생 안내문', sIntro),
      h('div', { class: 'grid g3' }, F('만점(점)', sPoints, '모든 수행평가는 100점 만점이에요'), F('학기 반영 비율(%)', sWeight, '모든 수행평가의 비율을 더하면 100이 되어야 해요 (성적·세특 페이지에서 확인)'), F('마감(표시용)', sDue)),
      isTeam ? null : h('div', { class: 'grid g3' }, F('제한 시간(분, 0=없음)', sDur), F('시작 비밀번호(선택)', sPw), F('이탈 1건 차감 단위(점)', sDeduct, '평가계획안의 감점 규정·평가 기준에 맞게 정해요 (아래 계획안을 올리면 찾아 줘요)')),
      isTeam ? null : deductBox,
      isTeam ? h('p', { class: 'muted small' }, '팀 프로젝트의 세부 설정(팀 인원, 역할, 차시, 점수 구성, 동료평가)은 위 탭에서 해요.') : h('div', { class: 'row' },
        h('label', { class: 'chk' }, sLeave, '이탈 감지 사용 (AI 허용 단계에서는 자동으로 꺼져요)'), h('label', { class: 'chk' }, sAuto, '이탈 발생 시 자동 차감 (끄면 교사가 사건마다 차감/면제 결정)'))),
    h('div', { class: 'card', style: { marginTop: '14px' } }, h('h3', null, '📎 평가 계획안 · 문제 파일'),
      h('div', { class: 'grid g2' },
        h('div', null, h('b', null, '평가 계획안'), h('div', { class: 'row' }, h('button', { class: 'btn sm', onclick: () => pickFile('plan', '계획안') }, '계획안 올리기 (docx·pdf·xlsx·txt)'), isTeam ? null : h('button', { class: 'btn sm', onclick: () => suggestDeduct(false) }, '🔍 차감 단위 찾기')), planFilesEl),
        h('div', null, h('b', null, '문제 파일'), h('div', { class: 'row' }, h('button', { class: 'btn sm', onclick: () => pickFile('problem', '문제') }, '문제 파일 올리기'), isTeam ? null : h('button', { class: 'btn sm', onclick: () => downloadQuestionTemplate().catch(e => toast(e.message, 'bad')) }, '📥 문제 엑셀 양식'), isTeam ? null : h('button', { class: 'btn sm hot', onclick: importExcel }, '📤 엑셀로 문항 바로 만들기')), probFilesEl)),
      F('평가 계획 내용', sPlan, '파일을 올리면 내용이 여기에 들어가요. 직접 고쳐도 돼요.'),
      !isTeam ? h('div', null, F('AI에게 부탁할 점 (선택)', aiHint), h('button', { class: 'btn hot', id: 'gen-btn', style: { marginTop: '10px' }, onclick: generate }, '✨ AI로 활동지 만들기'), h('p', { class: 'muted small' }, '파일 내용은 학교명·연락처를 지운 뒤 Claude에 전달돼요. 만들어진 활동지는 아래에서 자유롭게 고칠 수 있어요.')) : null),
    isTeam ? null : h('div', { style: { marginTop: '14px' } }, h('h2', null, '📋 활동지 (단계·문항)'), stagesBox),
    h('div', { style: { position: 'sticky', bottom: '12px', marginTop: '16px', display: 'flex', gap: '10px' } }, h('button', { class: 'btn primary', onclick: save }, '💾 저장'), data.assess.status === 'draft' ? h('span', { class: 'muted small', style: { alignSelf: 'center' } }, '저장 전에 위의 "상태"를 진행 중으로 바꾸면 학생에게 열려요.') : null));
}
