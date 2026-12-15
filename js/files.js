// 브라우저에서 파일 읽기(엑셀 명단, 계획안 텍스트 추출) + PDF 만들기. 외부 라이브러리는 /vendor 에서만 불러옵니다.
import { h, toast, download } from './ui.js';
import { b64FromBytes, blobToB64, fileBlob } from './api.js';

const loaded = {};
export function loadScript(src) {
  if (!loaded[src]) loaded[src] = new Promise((res, rej) => { const s = h('script', { src }); s.onload = res; s.onerror = () => rej(new Error('필요한 부품을 불러오지 못했어요: ' + src)); document.head.append(s); });
  return loaded[src];
}

// ── 엑셀/CSV → 학번 목록 (4자리) ──
// 지원하는 모양: ① "학번" 열 ② 학년·반·번호가 따로 있는 3열 ③ 머리글 없이 4자리 숫자만 있는 열.
// 이름 열이 있어도 읽지 않습니다. 여러 시트가 있으면 학번이 나오는 시트를 찾아 읽습니다.
export async function readRoster(file) {
  if (file.size > 2 * 1024 * 1024) throw new Error('명단 파일은 2MB 이하여야 해요.');
  await loadScript('/vendor/xlsx.full.min.js');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const cell = v => String(v == null ? '' : v).trim().replace(/\.0+$/, '');
  const is4 = v => /^\d{4}$/.test(v);
  const seen = [];
  for (const name of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '' }).map(r => r.map(cell));
    if (!rows.length) continue;
    seen.push(name + ' (' + rows.length + '행)');
    let sids = [];
    // ① '학번' 머리글
    for (const [ri, r] of rows.slice(0, 10).entries()) {
      const c = r.findIndex(x => /학번/.test(x));
      if (c >= 0) { sids = rows.slice(ri + 1).map(x => cell(x[c])).filter(is4); if (sids.length) break; }
    }
    // ② 학년·반·번호 3열 → 4자리로 합치기
    if (!sids.length) {
      for (const [ri, r] of rows.slice(0, 10).entries()) {
        const g = r.findIndex(x => /^학년$/.test(x)), c = r.findIndex(x => /^반$/.test(x)), n = r.findIndex(x => /^번호$/.test(x));
        if (g >= 0 && c >= 0 && n >= 0) {
          sids = rows.slice(ri + 1).map(x => { const gg = cell(x[g]).replace(/\D/g, ''), cc = cell(x[c]).replace(/\D/g, ''), nn = cell(x[n]).replace(/\D/g, ''); return gg && cc && nn ? gg + cc + nn.padStart(2, '0') : ''; }).filter(is4);
          if (sids.length) break;
        }
      }
    }
    // ③ 머리글과 상관없이 4자리 숫자가 가장 많은 열
    if (!sids.length) {
      const width = Math.max(...rows.map(r => r.length), 1);
      let best = [];
      for (let c = 0; c < width; c++) { const col = rows.map(r => cell(r[c])).filter(is4); if (col.length > best.length) best = col; }
      sids = best;
    }
    if (sids.length) return [...new Set(sids)];
  }
  throw new Error('4자리 학번을 찾지 못했어요. 읽은 시트: ' + (seen.join(', ') || '없음') + '. 학번 열(예: 1107)이 있는지, 또는 학년·반·번호 열이 따로 있는지 확인해 주세요. 양식은 "명단 양식 내려받기"를 써 보세요.');
}
export async function downloadRosterTemplate() {
  await loadScript('/vendor/xlsx.full.min.js');
  const ws = XLSX.utils.aoa_to_sheet([['학번'], ['1101'], ['1102'], ['1103']]);
  ws['!cols'] = [{ wch: 10 }];
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, '명단');
  XLSX.writeFile(wb, '학생명단_양식.xlsx');
}

// ── 문제 엑셀 양식(내려받기 / 바로 가져오기) ──
const Q_HEAD = ['단계', '구간(AI금지/AI허용)', '유형(객관식/단답형/서술형)', '문제', '보기(여러 개는 / 로 구분)', '정답', '배점', '평가영역(영역:점수, 영역:점수)', '허용점수(쉼표)', '채점기준'];
export async function downloadQuestionTemplate() {
  await loadScript('/vendor/xlsx.full.min.js');
  const rows = [Q_HEAD,
    ['1단계 · 개념 확인', 'AI금지', '객관식', '다음 중 개인정보 비식별화 방법이 아닌 것은?', '가명처리/범주화/데이터 삭제/원본 공개', '원본 공개', 10, '', '10,0', ''],
    ['1단계 · 개념 확인', 'AI금지', '단답형', '결측치를 처리하는 방법 두 가지를 쓰세요.', '', '삭제, 평균 대체', 20, '', '20,15,10,5,0', '두 가지 이상 정확히 쓰면 만점'],
    ['2단계 · 서술형', 'AI금지', '서술형', '데이터 수집 과정에서 지켜야 할 윤리적 원칙을 사례와 함께 설명하세요.', '', '동의, 최소수집, 목적 제한, 보안', 70, '원칙 이해:30, 사례 적절성:20, 논리·표현:20', '', '원칙 2개 이상, 사례, 이유'],
  ];
  const guide = [['작성 방법'], ['· 1행(머리글)은 지우지 마세요. 예시 행은 지우고 내 문제를 쓰세요.'], ['· 같은 "단계" 이름이 이어지면 한 단계로 묶여요.'], ['· 구간: AI금지(기본, 이탈 감지 켜짐) 또는 AI허용(생성형 AI 사용 구간).'], ['· 객관식은 보기를 / 로 구분하고 정답에는 보기 글자 그대로(또는 번호)를 쓰세요.'], ['· 평가영역은 "영역:점수"를 쉼표로 이어 써요. 영역 점수의 합이 그 문항의 배점이 되고, 영역별로 채점·수정돼요.'], ['· 허용점수는 평가계획에서 줄 수 있는 점수만 쉼표로 쓰세요(비우면 0.5점 단위). 평가영역을 쓰면 비워 두세요.'], ['· 모든 수행평가는 100점 만점이에요. 배점 합이 100이 아니면 100점으로 환산돼요.'], ['· 배점에 0을 쓰면 점수 없는 기록 문항이에요. 문제 끝에 [사진]을 쓰면 사진 올리기 칸, [파일]을 쓰면 CSV·엑셀 올리기 칸이 생겨요.']];
  const ws = XLSX.utils.aoa_to_sheet(rows); ws['!cols'] = [18, 16, 18, 48, 36, 24, 8, 36, 16, 32].map(w => ({ wch: w }));
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, '문제'); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(guide), '작성 방법');
  XLSX.writeFile(wb, '문제_양식.xlsx');
}
export async function readQuestionSheet(file) {
  if (file.size > 3 * 1024 * 1024) throw new Error('파일은 3MB 이하여야 해요.');
  await loadScript('/vendor/xlsx.full.min.js');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const name = wb.SheetNames.find(n => /문제/.test(n)) || wb.SheetNames[0];
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '' }).map(r => r.map(c => String(c == null ? '' : c).trim()));
  const hi = rows.findIndex(r => r.some(c => /^문제$/.test(c)));
  if (hi < 0) throw new Error('"문제" 열이 있는 머리글 행을 찾지 못했어요. 문제 엑셀 양식을 내려받아 써 주세요.');
  const col = re => rows[hi].findIndex(c => re.test(c));
  const C = { stage: col(/^단계/), zone: col(/^구간/), type: col(/^유형/), q: col(/^문제$/), ch: col(/^보기/), ans: col(/^정답/), pts: col(/^배점/), area: col(/^평가영역/), lv: col(/^허용점수/), rub: col(/^채점기준/) };
  const get = (r, k) => (C[k] >= 0 ? r[C[k]] || '' : '');
  const stages = [], warns = []; let cur = null;
  for (const [i, r] of rows.slice(hi + 1).entries()) {
    const prompt = get(r, 'q'); if (!prompt) continue;
    const title = get(r, 'stage') || (cur ? cur.title : '1단계');
    const zone = /허용|AI\s*O|^ai$/i.test(get(r, 'zone')) && !/금지/.test(get(r, 'zone')) ? 'ai' : 'noai';
    if (!cur || cur.title !== title || cur.mode !== zone) { cur = { title, mode: zone, intro: '', questions: [] }; stages.push(cur); }
    const t = get(r, 'type'); const type = /객관|mcq/i.test(t) ? 'mcq' : /서술|long/i.test(t) ? 'long' : 'short';
    const photo = /\[사진\]/.test(prompt);   // 문제 끝의 [사진] 표시 = 문항 아래 사진 올리기 칸
    const dataFile = /\[파일\]/.test(prompt);   // [파일] 표시 = CSV·엑셀 올리기 칸
    const q = { type, prompt: prompt.replace(/\s*\[(사진|파일)\]\s*/g, ' ').trim(), answerKey: get(r, 'ans'), rubric: get(r, 'rub') };
    if (photo) q.photo = true;
    if (dataFile) q.dataFile = true;
    if (type === 'mcq') {
      q.choices = get(r, 'ch').split(/[\/\n|]/).map(x => x.trim()).filter(Boolean);
      const n = Number(q.answerKey); if (Number.isInteger(n) && n >= 1 && n <= q.choices.length) q.answerKey = q.choices[n - 1];
      if (q.choices.length < 2) warns.push((i + 1) + '번째 문제: 보기가 2개 이상 필요해요');
      if (q.answerKey && !q.choices.includes(q.answerKey)) warns.push((i + 1) + '번째 문제: 정답이 보기에 없어요');
    }
    const crit = type === 'mcq' ? [] : get(r, 'area').split(/[,，\n]/).map(x => x.trim()).filter(Boolean).map(x => { const m = x.match(/^(.+?)\s*[:：]\s*(\d+(?:\.\d+)?)$/); return m ? { name: m[1].trim(), points: Number(m[2]) } : null; }).filter(Boolean);
    if (crit.length) { q.criteria = crit; q.points = crit.reduce((n, c) => n + c.points, 0); }
    else {
      q.points = Number(get(r, 'pts')); if (get(r, 'pts') !== '0' && (!isFinite(q.points) || q.points <= 0)) { q.points = 10; warns.push((i + 1) + '번째 문제: 배점이 없어 10점으로 넣었어요'); }
      const lv = get(r, 'lv').split(/[,，\s]+/).map(Number).filter(x => isFinite(x) && x >= 0 && x <= q.points);
      if (lv.length) q.levels = [...new Set(lv)].sort((a, b) => b - a);
    }
    cur.questions.push(q);
  }
  if (!stages.length) throw new Error('읽을 수 있는 문제가 없어요. "문제" 열에 내용을 채워 주세요.');
  return { stages, warns };
}

// ── 계획안·문제 파일 → AI에 보낼 내용 ──
export async function extractForAI(file) {
  const name = file.name.toLowerCase();
  if (file.size > 3 * 1024 * 1024) throw new Error('파일은 3MB 이하여야 해요.');
  if (name.endsWith('.pdf')) return { pdfB64: await blobToB64(file), text: '' };
  if (/\.(txt|md|csv)$/.test(name)) return { text: await file.text() };
  if (name.endsWith('.docx')) {
    await loadScript('/vendor/jszip.min.js');
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const xml = await zip.file('word/document.xml').async('string');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const paras = [...doc.getElementsByTagName('w:p')].map(p => [...p.getElementsByTagName('w:t')].map(t => t.textContent).join(''));
    return { text: paras.filter(Boolean).join('\n') };
  }
  if (/\.(xlsx|xls)$/.test(name)) {
    await loadScript('/vendor/xlsx.full.min.js');
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    return { text: wb.SheetNames.map(n => XLSX.utils.sheet_to_csv(wb.Sheets[n])).join('\n') };
  }
  if (/\.(hwp|hwpx)$/.test(name)) throw new Error('한글(hwp) 파일은 읽을 수 없어요. 한글에서 PDF로 저장해 올려 주세요.');
  throw new Error('txt, md, csv, docx, xlsx, pdf 파일을 올려 주세요.');
}

// ── DOM → PDF (한글 글꼴 문제 없이 화면 그대로) ──
export async function domToPdf(node, { maxBytes = 2.6 * 1024 * 1024 } = {}) {
  await loadScript('/vendor/html2canvas.min.js'); await loadScript('/vendor/jspdf.umd.min.js');
  const { jsPDF } = window.jspdf;
  for (const [scale, q] of [[1.6, .85], [1.25, .75], [1, .65], [.8, .55]]) {
    const cv = await html2canvas(node, { scale, backgroundColor: '#ffffff', useCORS: false, logging: false, windowWidth: node.scrollWidth });
    const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
    const pw = pdf.internal.pageSize.getWidth(), ph = pdf.internal.pageSize.getHeight();
    const ratio = pw / cv.width, pageH = Math.floor(ph / ratio);
    for (let y = 0, p = 0; y < cv.height; y += pageH, p++) {
      const sl = document.createElement('canvas'); sl.width = cv.width; sl.height = Math.min(pageH, cv.height - y);
      sl.getContext('2d').drawImage(cv, 0, y, cv.width, sl.height, 0, 0, cv.width, sl.height);
      if (p) pdf.addPage();
      pdf.addImage(sl.toDataURL('image/jpeg', q), 'JPEG', 0, 0, pw, sl.height * ratio);
    }
    const buf = pdf.output('arraybuffer');
    if (buf.byteLength <= maxBytes) return { b64: b64FromBytes(buf), blob: new Blob([buf], { type: 'application/pdf' }) };
  }
  throw new Error('PDF가 너무 커서 만들 수 없어요. 첨부 이미지를 줄여 주세요.');
}

// 📎 학생이 올린 데이터 파일 내려받기 버튼
export function fileButtons(list) {
  if (!list || !list.length) return null;
  return h('div', { class: 'row', style: { margin: '6px 0' } }, list.map(f => h('button', { class: 'btn sm', title: '내려받기', onclick: async () => {
    try { const r = await fileBlob(f.id); download(f.name, r.blob); } catch (e) { toast(e.message, 'bad'); }
  } }, '📎 ' + f.name)));
}

// ── 팀 프로젝트 문제 엑셀 양식(지금 내용이 채워져 내려받기 / 바로 가져오기) ──
const T_HEAD = ['역할', '문제', '힌트', '칸 유형(서술/링크/선택)', '선택지(/ 로 구분)', '필수(O)', '조장 점검(O)', '사진·PDF 올리기(O)', 'CSV·엑셀 올리기(O)'];
const Z_HEAD = ['역할', '문제', '정답·핵심', '배점', '채점기준'];
const PLAN_ROLE = '기획';
const mark = v => (v ? 'O' : '');
export async function downloadTeamTemplate(cfg) {
  await loadScript('/vendor/xlsx.full.min.js');
  const tasks = [T_HEAD], quiz = [Z_HEAD];
  for (const f of cfg.planFields || []) tasks.push([PLAN_ROLE, f.label, f.hint || '', '서술', '', '', '', mark(f.attach), mark(f.dataFile)]);
  const guess = t => (t.attach != null ? !!t.attach : /캡처|캡쳐|스크린샷|화면|그래프|그림|사진|첨부/.test((t.prompt || '') + (t.hint || '')));
  for (const r of cfg.roles) {
    const rt = (cfg.roleTasks || {})[r.id] || {};
    if (!r.leader) {
      for (const t of rt.tasks || []) tasks.push([r.name, t.prompt, t.hint || '', t.type === 'url' ? '링크' : t.type === 'select' ? '선택' : '서술', (t.options || []).join(' / '), mark(t.required), mark(t.leaderOnly), mark(guess(t)), mark(t.dataFile)]);
      if (!(rt.tasks || []).length) tasks.push([r.name, '', '', '서술', '', '', '', '', '']);
    }
    for (const q of rt.quiz || []) quiz.push([r.name, q.prompt, q.answerKey || '', q.points, q.rubric || '']);
  }
  const guide = [['작성 방법'], ['· 1행(머리글)은 지우지 마세요. 문제가 빈 줄은 건너뛰어요.'], ['· 역할 칸에는 [팀·역할] 탭의 역할 이름을 그대로 쓰세요. "기획"은 모든 팀원이 함께 쓰는 기획 페이지예요.'], ['· 조장 역할은 과제 활동지가 없어요(이해도 문항만 만들 수 있어요).'], ['· 사진·파일 올리기와 필수·조장 점검은 O를 쓰면 켜져요.'], ['· 파일에 있는 역할만 바뀌어요. 역할당 과제 12개, 이해도 문항 8개, 기획 칸 10개까지예요.']];
  const wb = XLSX.utils.book_new();
  const add = (name, rows, widths) => { const ws = XLSX.utils.aoa_to_sheet(rows); ws['!cols'] = widths.map(w => ({ wch: w })); XLSX.utils.book_append_sheet(wb, ws, name); };
  add('과제', tasks, [22, 60, 36, 18, 30, 8, 12, 16, 16]); add('이해도 문항', quiz, [22, 60, 30, 8, 40]); add('작성 방법', guide, [90]);
  XLSX.writeFile(wb, '팀프로젝트_문제_양식.xlsx');
}
export async function readTeamSheet(file, cfg) {
  if (file.size > 3 * 1024 * 1024) throw new Error('파일은 3MB 이하여야 해요.');
  await loadScript('/vendor/xlsx.full.min.js');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const rowsOf = name => {
    if (!wb.Sheets[name]) return null;
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '' }).map(r => r.map(c => String(c == null ? '' : c).trim()));
    const hi = rows.findIndex(r => r.includes('역할') && r.includes('문제'));
    if (hi < 0) return null;
    return rows.slice(hi + 1).filter(r => r[rows[hi].indexOf('문제')]).map(r => re => { const i = rows[hi].findIndex(c => re.test(c)); return i >= 0 ? r[i] || '' : ''; });
  };
  const tr = rowsOf('과제'), zr = rowsOf('이해도 문항');
  if (!tr && !zr) throw new Error('"과제" 시트를 찾지 못했어요. [📥 문제 엑셀 양식]을 내려받아 써 주세요.');
  const norm = v => String(v).replace(/\s|담당|\(.*?\)/g, '');
  const roleOf = name => cfg.roles.find(r => r.name === name) || cfg.roles.find(r => norm(r.name) === norm(name));
  const yes = v => /^(o|○|ㅇ|v|✔|y|yes|예|1|true)$/i.test(v);
  const warns = [], tasks = {}, quiz = {}, plan = [];
  const push = (map, id, item, max, name) => { const arr = map[id] = map[id] || []; if (arr.length >= max) warns.push(name + ': ' + max + '개까지만 옮겼어요'); else arr.push(item); };
  for (const get of tr || []) {
    const name = get(/^역할/), prompt = get(/^문제$/);
    if (name === PLAN_ROLE) {
      const old = (cfg.planFields || []).find(f => f.label === prompt);
      if (plan.length >= 10) warns.push('기획 칸은 10개까지만 옮겼어요');
      else plan.push({ id: old ? old.id : 'pf' + Math.random().toString(36).slice(2, 6), label: prompt.slice(0, 60), hint: get(/^힌트/), attach: yes(get(/^사진/)) || undefined, dataFile: yes(get(/^CSV/)) || undefined });
      continue;
    }
    const role = roleOf(name);
    if (!role) { warns.push('"' + name + '" 역할이 없어 건너뛰었어요'); continue; }
    if (role.leader) { warns.push('조장 역할의 과제는 건너뛰었어요'); continue; }
    const k = get(/^칸 유형/), options = get(/^선택지/).split(/[\/,\n|]/).map(x => x.trim()).filter(Boolean);
    const type = /링크|url/i.test(k) ? 'url' : /선택|select/i.test(k) && options.length >= 2 ? 'select' : 'text';
    push(tasks, role.id, { prompt, hint: get(/^힌트/), type, options: type === 'select' ? options : undefined, required: yes(get(/^필수/)), leaderOnly: yes(get(/^조장/)), attach: yes(get(/^사진/)), dataFile: yes(get(/^CSV/)) || undefined }, 12, role.name);
  }
  for (const get of zr || []) {
    const role = roleOf(get(/^역할/));
    if (!role) { warns.push('"' + get(/^역할/) + '" 역할이 없어 건너뛰었어요'); continue; }
    push(quiz, role.id, { prompt: get(/^문제$/), answerKey: get(/^정답/), points: Number(get(/^배점/)) || 5, rubric: get(/^채점기준/) }, 8, role.name + ' 이해도');
  }
  const planFields = plan.length ? plan : null;
  if (!planFields && !Object.keys(tasks).length && !Object.keys(quiz).length) throw new Error('옮길 문제가 없어요. "문제" 칸을 채워 주세요.' + (warns.length ? ' (' + warns[0] + ')' : ''));
  return { planFields, tasks, quiz, warns: [...new Set(warns)] };
}
