import { h, mount, toast, modal, confirmBox, badge, loadingEl, tabs, TYPE_INFO } from './ui.js';
import { rpc, uploadFile } from './api.js';
import { extractForAI } from './files.js';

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
  const sDeduct = inp('deductUnit', { type: 'number', min: 0, step: '0.5' });
  const sLeave = h('input', { type: 'checkbox', checked: a.settings.leaveDetect !== false });
  const sAuto = h('input', { type: 'checkbox', checked: !!a.settings.autoDeduct });
  const sPlan = h('textarea', { rows: 6, maxlength: 20000, placeholder: '수행평가 계획안(평가 요소·기준·점수)을 붙여 넣거나 파일로 올리세요. AI가 활동지와 문항을 만들 때 참고해요.' }, a.plan || '');
  const planFiles = a.planFiles || [], probFiles = a.problemFiles || [];
  const fileList = (arr, kind) => h('div', { class: 'small muted' }, arr.length ? '올린 파일: ' + arr.map(f => f.name).join(', ') : '아직 없어요');
  let probText = '', probPdf = null;
  const aiHint = h('input', { class: 'input', placeholder: '예) 서술형 위주로, 총 5문항, 난이도 중' });
  const sheetBox = h('div');

  async function pickFile(kind, label) {
    const f = await new Promise(res => { const i = h('input', { type: 'file', accept: '.txt,.md,.csv,.docx,.xlsx,.pdf' }); i.onchange = () => res(i.files[0]); i.click(); });
    if (!f) return;
    try {
      const x = await extractForAI(f);
      const up = await uploadFile(f, { kind, aid: a.id, mime: f.type || 'application/octet-stream' }).catch(() => null);
      if (kind === 'plan') { if (x.text) { sPlan.value = (sPlan.value ? sPlan.value + '\n\n' : '') + x.text; } else toast('PDF 계획안은 활동지 생성 때 AI가 직접 읽어요.', 'info'); if (up) planFiles.push({ id: up.id, name: f.name }); if (x.pdfB64) { probPdf = x.pdfB64; } }
      else { probText = x.text || ''; probPdf = x.pdfB64 || null; if (up) probFiles.push({ id: up.id, name: f.name }); }
      toast(label + ' 파일을 읽었어요: ' + f.name, 'ok'); redrawFiles();
    } catch (e) { toast(e.message, 'bad'); }
  }
  const planFilesEl = h('div'), probFilesEl = h('div');
  const redrawFiles = () => { mount(planFilesEl, fileList(planFiles)); mount(probFilesEl, fileList(probFiles)); };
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
    return h('div', { class: 'q' },
      h('div', { class: 'row sp' }, h('b', null, 'Q' + (qi + 1)), h('button', { class: 'btn sm danger', onclick: () => { s.questions.splice(qi, 1); drawStages(); } }, '삭제')),
      h('div', { class: 'grid g3' },
        F('유형', h('select', { onchange: e => { q.type = e.target.value; if (q.type === 'mcq' && !q.choices) q.choices = ['', '', '', '']; drawStages(); } }, [['short', '단답형'], ['long', '서술형'], ['mcq', '객관식']].map(([v, l]) => h('option', { value: v, selected: q.type === v }, l)))),
        F('배점', h('input', { class: 'input', type: 'number', min: 0, step: '0.5', value: q.points, onInput: e => q.points = Number(e.target.value) })),
        F('허용 점수(쉼표, 선택)', h('input', { class: 'input', value: (q.levels || []).join(','), placeholder: '예) 10,8,6,4,0', onInput: e => q.levels = e.target.value.split(',').map(x => Number(x.trim())).filter(x => x >= 0 && isFinite(x) && e.target.value.trim()) }), '평가계획에 있는 점수만 쓰도록 제한')),
      F('문제', h('textarea', { rows: 2, onInput: e => q.prompt = e.target.value }, q.prompt)),
      q.type === 'mcq' ? F('보기 (한 줄에 하나)', h('textarea', { rows: 4, onInput: e => q.choices = e.target.value.split('\n').filter(x => x.trim()) }, (q.choices || []).join('\n'))) : null,
      F(q.type === 'mcq' ? '정답(보기 글자 그대로)' : '정답·핵심 요소 (AI 채점 기준)', h('textarea', { rows: 2, onInput: e => q.answerKey = e.target.value }, q.answerKey || '')),
      q.type !== 'mcq' ? F('채점 기준(수준별)', h('textarea', { rows: 2, onInput: e => q.rubric = e.target.value }, q.rubric || '')) : null);
  }
  drawStages();

  async function generate() {
    const useText = (probText || sPlan.value).trim();
    if (!useText && !probPdf) return toast('계획안이나 문제 파일을 먼저 올려 주세요.', 'bad');
    if (a.stages.length && !(await confirmBox('지금 있는 활동지를 AI가 만든 새 활동지로 바꿀까요?', '바꾸기', 'danger'))) return;
    const btn = document.getElementById('gen-btn'); btn.disabled = true; btn.textContent = '✨ AI가 만드는 중…';
    try {
      const r = await rpc('aiGenerateSheet', { aid: a.id, text: probText || sPlan.value, pdfB64: probPdf, hint: aiHint.value });
      const sh = r.sheet; a.title = sh.title || a.title; sTitle.value = a.title; a.intro = sh.intro; sIntro.value = sh.intro;
      a.stages = sh.stages.map(s => Object.assign({}, s, { id: rid(), questions: s.questions.map(q => Object.assign({}, q, { id: qid() })) }));
      drawStages(); toast(r.mock ? '모의 AI로 만들었어요(Claude 키를 넣으면 더 정확해요). 내용을 확인·수정하세요.' : '활동지를 만들었어요. 내용을 확인·수정하세요.', 'ok');
    } catch (e) { toast(e.message, 'bad'); }
    btn.disabled = false; btn.textContent = '✨ AI로 활동지 만들기';
  }
  async function save() {
    const total = a.stages.reduce((n, s) => n + s.questions.reduce((m, q) => m + (Number(q.points) || 0), 0), 0);
    const payload = {
      id: a.id, title: sTitle.value, intro: sIntro.value, plan: sPlan.value, status: sStatus.value, planFiles, problemFiles: probFiles,
      settings: { points: Number(sPoints.value), weight: Number(sWeight.value), due: sDue.value, durationMin: Number(sDur.value), startPw: sPw.value, deductUnit: Number(sDeduct.value), leaveDetect: sLeave.checked, autoDeduct: sAuto.checked },
    };
    if (!isTeam) payload.stages = a.stages;
    try {
      await rpc('assessSave', { assess: payload, secrets: isTeam ? undefined : secrets });
      toast('저장했어요 ✅' + (total && Number(sPoints.value) !== total ? ' (문항 배점 합 ' + total + '점은 ' + sPoints.value + '점 만점으로 환산돼요)' : ''), 'ok');
      if (!isTeam) { const fresh = await rpc('assessGet', { aid: a.id }); Object.assign(secrets, fresh.secrets); }
    } catch (e) { toast(e.message, 'bad'); }
  }

  return h('div', null,
    h('div', { class: 'card' }, h('h3', null, '기본 설정'),
      h('div', { class: 'grid g2' }, F('이름', sTitle), F('상태', sStatus)),
      F('학생 안내문', sIntro),
      h('div', { class: 'grid g3' }, F('만점(점)', sPoints, '모든 수행평가는 100점 만점이에요'), F('학기 반영 비율(%)', sWeight, '모든 수행평가의 비율을 더하면 100이 되어야 해요 (성적·세특 페이지에서 확인)'), F('마감(표시용)', sDue)),
      isTeam ? null : h('div', { class: 'grid g3' }, F('제한 시간(분, 0=없음)', sDur), F('시작 비밀번호(선택)', sPw), F('이탈 1건 차감 단위(점)', sDeduct)),
      isTeam ? h('p', { class: 'muted small' }, '팀 프로젝트의 세부 설정(팀 인원, 역할, 차시, 점수 구성, 동료평가)은 위 탭에서 해요.') : h('div', { class: 'row' },
        h('label', { class: 'chk' }, sLeave, '이탈 감지 사용 (AI 허용 단계에서는 자동으로 꺼져요)'), h('label', { class: 'chk' }, sAuto, '이탈 발생 시 자동 차감 (끄면 교사가 사건마다 차감/면제 결정)'))),
    h('div', { class: 'card', style: { marginTop: '14px' } }, h('h3', null, '📎 평가 계획안 · 문제 파일'),
      h('div', { class: 'grid g2' },
        h('div', null, h('b', null, '평가 계획안'), h('div', null, h('button', { class: 'btn sm', onclick: () => pickFile('plan', '계획안') }, '계획안 올리기 (docx·pdf·xlsx·txt)')), planFilesEl),
        h('div', null, h('b', null, '문제 파일'), h('div', null, h('button', { class: 'btn sm', onclick: () => pickFile('problem', '문제') }, '문제 파일 올리기')), probFilesEl)),
      F('평가 계획 내용', sPlan, '파일을 올리면 내용이 여기에 들어가요. 직접 고쳐도 돼요.'),
      !isTeam ? h('div', null, F('AI에게 부탁할 점 (선택)', aiHint), h('button', { class: 'btn hot', id: 'gen-btn', style: { marginTop: '10px' }, onclick: generate }, '✨ AI로 활동지 만들기'), h('p', { class: 'muted small' }, '파일 내용은 학교명·연락처를 지운 뒤 Claude에 전달돼요. 만들어진 활동지는 아래에서 자유롭게 고칠 수 있어요.')) : null),
    isTeam ? null : h('div', { style: { marginTop: '14px' } }, h('h2', null, '📋 활동지 (단계·문항)'), stagesBox),
    h('div', { style: { position: 'sticky', bottom: '12px', marginTop: '16px', display: 'flex', gap: '10px' } }, h('button', { class: 'btn primary', onclick: save }, '💾 저장'), data.assess.status === 'draft' ? h('span', { class: 'muted small', style: { alignSelf: 'center' } }, '저장 전에 위의 "상태"를 진행 중으로 바꾸면 학생에게 열려요.') : null));
}
