import { h, mount, toast, modal, confirmBox, badge, loadingEl, TYPE_INFO, download, csv, clsLabel, promptBox } from './ui.js';
import { rpc, uploadFile } from './api.js';
import { readRoster, extractForAI, downloadRosterTemplate } from './files.js';

// ───────────────── 교사 대시보드 ─────────────────
export async function homeView(root) {
  const [{ assessments, students }, { cfg }, me] = await Promise.all([rpc('assessList'), rpc('cfgGet'), rpc('me')]);
  const term = h('input', { class: 'input', value: cfg.term || '', placeholder: '예) 2026학년도 2학기 (학교 이름은 쓰지 마세요)', maxlength: 40 });
  mount(root,
    h('div', { class: 'row sp' }, h('div', null, h('h1', null, h('span', { class: 'grad' }, '내 수행평가'), ' 한눈에'), h('p', { class: 'muted' }, '한 학기 수행평가를 한 곳에서 만들고, 지켜보고, 채점하고, 세특까지 정리해요.')),
      h('div', { class: 'row' }, badge('👥 학생 ' + students + '명'), me.demo ? badge('🧪 체험 모드', 'warn') : null, badge(me.ai ? '🤖 Claude 연결됨' : '🤖 모의 AI(키 없음)', me.ai ? 'ok' : 'warn'), badge('💾 ' + (me.storage === 'appsscript' ? 'Apps Script 저장' : '임시 메모리 저장'), me.storage === 'appsscript' ? 'ok' : 'warn'))),
    students === 0 ? h('div', { class: 'note warn' }, '먼저 ', h('a', { href: '#/roster' }, '학생 명단'), '(엑셀)을 올려 주세요. 학번만 올리면 돼요.') : null,
    h('div', { class: 'card', style: { margin: '16px 0' } }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('label', { class: 'lbl', style: { margin: 0 } }, '학기 이름'), term), h('button', { class: 'btn', onclick: async () => { try { await rpc('cfgSave', { term: term.value }); toast('저장했어요', 'ok'); } catch (e) { toast(e.message, 'bad'); } } }, '저장'))),
    h('div', { class: 'grid g2' },
      assessments.map(a => {
        const ti = TYPE_INFO[a.type];
        return h('div', { class: 'card hover', style: { '--acc': ti.color }, onclick: () => { location.hash = '#/a/' + a.id; } },
          h('div', { class: 'row' }, h('div', { class: 'type-badge' }, ti.icon), h('div', { class: 'grow' }, h('h3', null, a.title), h('div', { class: 'row' }, badge(ti.name), badge(a.status === 'open' ? '진행 중' : a.status === 'draft' ? '준비 중' : '마감', a.status === 'open' ? 'ok' : a.status === 'draft' ? 'warn' : ''), a.released ? badge('결과 공개', 'info') : null))),
          h('div', { class: 'row sp', style: { marginTop: '10px' } }, h('span', { class: 'muted' }, a.type === 'team' ? '팀 프로젝트' : '제출 ' + a.submitted + ' / 시작 ' + a.started + ' · ' + a.points + '점'),
            h('span', { class: 'row' }, a.type !== 'team' ? [h('a', { class: 'btn sm', href: '#/a/' + a.id + '/monitor', onclick: e => e.stopPropagation() }, '👀 모니터'), h('a', { class: 'btn sm', href: '#/a/' + a.id + '/grade', onclick: e => e.stopPropagation() }, '📝 채점')] : null)));
      }),
      h('div', { class: 'card hover', style: { '--acc': 'var(--c4)', borderStyle: 'dashed', display: 'grid', placeItems: 'center', minHeight: '150px' }, onclick: createFlow }, h('div', { class: 'center' }, h('div', { style: { fontSize: '40px' } }, '➕'), h('b', null, '새 수행평가 추가'), h('div', { class: 'muted small' }, '원하는 만큼 추가할 수 있어요')))));
}
async function createFlow() {
  let type = null;
  const title = h('input', { class: 'input', placeholder: '예) 1단원 데이터와 사회 서술형', maxlength: 80 });
  const box = h('div', { class: 'grid' }, Object.entries(TYPE_INFO).map(([k, v]) => h('div', { class: 'card hover', style: { '--acc': v.color, padding: '14px' }, tabindex: 0, onclick: e => { type = k; [...box.children].forEach(c => c.style.outline = ''); e.currentTarget.style.outline = '3px solid ' + 'var(--c1)'; } }, h('div', { class: 'row' }, h('div', { class: 'type-badge' }, v.icon), h('div', null, h('b', null, v.name), h('div', { class: 'muted small' }, v.desc))))));
  const r = await modal({ title: '어떤 유형의 수행평가인가요?', wide: true, body: [box, h('label', { class: 'lbl' }, '이름'), title], actions: [{ label: '취소', value: false }, { label: '만들기', kind: 'primary', value: true, onClick: () => { if (!type) { toast('유형을 먼저 골라 주세요', 'bad'); return false; } } }] });
  if (r !== true) return;
  try { const { assess } = await rpc('assessCreate', { type, title: title.value }); location.hash = '#/a/' + assess.id; } catch (e) { toast(e.message, 'bad'); }
}

// ───────────────── 학생 명단 ─────────────────
export async function rosterView(root) {
  async function draw() {
    const [{ students }, { cfg }] = await Promise.all([rpc('rosterList'), rpc('cfgGet')]);
    const issuedBox = h('div');
    const dz = h('div', { class: 'card', style: { borderStyle: 'dashed' } },
      h('h3', null, '📥 학생 명단 올리기 (엑셀·CSV)'), h('p', { class: 'muted' }, '학번 열만 읽어요. 이름은 읽지도, 저장하지도 않아요. 학번은 암호화되어 저장됩니다.'),
      h('div', { class: 'row' }, h('button', { class: 'btn sm', onclick: () => downloadRosterTemplate().catch(er => toast(er.message, 'bad')) }, '📄 명단 양식 내려받기')),
      h('input', { type: 'file', accept: '.xlsx,.xls,.csv', style: { marginTop: '8px' }, onchange: async e => {
        const f = e.target.files[0]; if (!f) return;
        try {
          const sids = await readRoster(f);
          if (!(await confirmBox(sids.length + '명의 학번을 찾았어요 (예: ' + sids.slice(0, 3).join(', ') + '…). 등록하고 초기 비밀번호를 만들까요?', '등록하기'))) return;
          const r = await rpc('rosterUpload', { rows: sids.map(s => ({ sid: s })) });
          toast(r.issued.length + '명 등록 완료' + (r.skipped.length ? ' (건너뜀 ' + r.skipped.length + ')' : ''), 'ok');
          showIssued(r.issued); await draw();
        } catch (er) { toast(er.message, 'bad', 9000); }
        e.target.value = '';
      } }),
      h('p', { class: 'small muted' }, '학번은 4자리예요. 예: 1107 = 1학년 1반 7번. 열 머리글이 "학번"이면 자동으로 찾아요.'));
    function showIssued(list) {
      if (!list.length) return;
      mount(issuedBox, h('div', { class: 'card ai-zone', style: { margin: '14px 0' } }, h('h3', null, '🔑 초기 비밀번호 (이 화면에서만 보여요!)'), h('p', { class: 'bad small' }, '지금 내려받거나 인쇄해 학생에게 나눠 주세요. 다시는 볼 수 없고, 잊으면 재발급만 가능해요. 학생은 첫 로그인 때 바꿉니다.'),
        h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: () => download('초기비밀번호.csv', csv([['학번', '초기 비밀번호'], ...list.map(x => [x.sid, x.pin])])) }, 'CSV 내려받기'), h('button', { class: 'btn', onclick: () => window.print() }, '인쇄')),
        h('div', { class: 'tbl-wrap', style: { marginTop: '10px', maxHeight: '260px' } }, h('table', null, h('thead', null, h('tr', null, h('th', null, '학번'), h('th', null, '초기 비밀번호'))), h('tbody', null, list.map(x => h('tr', null, h('td', null, x.sid), h('td', { style: { fontFamily: 'monospace', fontSize: '1.1rem' } }, x.pin))))))));
      issuedBox.scrollIntoView({ behavior: 'smooth' });
    }
    const planFilesTxt = (cfg.semesterPlanFiles || []).map(f => f.name).join(', ');
    const planInfo = h('div', { class: 'small ' + (cfg.semesterPlan || planFilesTxt ? 'ok' : 'muted') }, (cfg.semesterPlan || planFilesTxt) ? ['✔ 저장됨', cfg.semesterPlan ? ' · 내용 ' + cfg.semesterPlan.length + '자 읽음' : '', planFilesTxt ? ' · 파일: ' + planFilesTxt : ''].join('') : '아직 올린 계획안이 없어요');
    mount(root,
      h('h1', null, '👥 학생 명단 · 학기 계획'),
      h('div', { class: 'grid g2' }, dz,
        h('div', { class: 'card' }, h('h3', null, '📑 학기 수행평가 계획안'), h('p', { class: 'muted' }, 'txt·docx·xlsx·pdf를 올리면 내용을 읽어 저장해요. 각 수행평가의 계획안은 해당 수행평가 화면에서 올려요.'),
          h('input', { type: 'file', accept: '.txt,.md,.docx,.xlsx,.pdf,.hwp,.hwpx', onchange: async e => {
            const f = e.target.files[0]; if (!f) return;
            try {
              let text = '', meta = null; const isDoc = /\.(pdf|hwp|hwpx)$/i.test(f.name);
              if (!isDoc) { text = (await extractForAI(f)).text || ''; if (!text.trim()) throw new Error('파일에서 읽을 수 있는 글이 없어요.'); }
              try { const up = await uploadFile(f, { kind: 'semester-plan' }); meta = { id: up.id, name: f.name }; }
              catch (er) { if (isDoc) throw er; toast('원본 파일 저장은 못 했지만 내용은 저장해요 (' + er.message + ')', 'bad', 7000); }
              await rpc('cfgSave', { term: cfg.term, semesterPlan: text || undefined, semesterPlanFile: meta });
              toast(isDoc ? '파일을 저장했어요. PDF·한글 파일은 각 수행평가 화면에서 올리면 AI가 읽어요.' : '학기 계획안을 저장했어요 (' + text.length + '자)', 'ok'); draw();
            } catch (er) { toast(er.message, 'bad', 9000); }
            e.target.value = '';
          } }), planInfo)),
      issuedBox,
      h('h2', { style: { marginTop: '24px' } }, '등록된 학생 (' + students.length + '명)'),
      students.length ? h('div', { class: 'tbl-wrap' }, h('table', null, h('thead', null, h('tr', null, ['학번', '반', '비밀번호 상태', ''].map(x => h('th', null, x)))),
        h('tbody', null, students.map(s => h('tr', null, h('td', null, s.sid), h('td', null, s.label), h('td', null, s.mustChange ? badge('초기 상태', 'warn') : badge('변경 완료', 'ok')), h('td', null,
          h('button', { class: 'btn sm', onclick: async () => { try { const r = await rpc('pinReset', { sid: s.sid }); await modal({ title: '새 비밀번호', body: [h('p', null, s.sid + ' 학생의 새 비밀번호예요. 지금만 볼 수 있어요.'), h('p', { style: { fontFamily: 'monospace', fontSize: '1.6rem' } }, r.pin)] }); draw(); } catch (e) { toast(e.message, 'bad'); } } }, '비번 재발급'), ' ',
          h('button', { class: 'btn sm danger', onclick: async () => { if (await confirmBox(s.sid + ' 학생을 명단에서 지울까요? (제출 기록은 남아 있어요)', '지우기', 'danger')) { await rpc('rosterRemove', { sid: s.sid }); draw(); } } }, '삭제'))))))) : h('p', { class: 'muted' }, '아직 없어요.'));
  }
  await draw();
}

// ───────────────── 사용 안내 ─────────────────
export async function guideView(root) {
  const sec = (t, ...c) => h('div', { class: 'card', style: { marginBottom: '14px' } }, h('h3', null, t), c);
  const ul = items => h('ul', null, items.map(i => h('li', null, i)));
  mount(root, h('h1', null, '📖 사용 안내'),
    sec('1. 이렇게 시작하세요', ul(['학생 명단(엑셀) 올리기 → 초기 비밀번호 나눠 주기', '대시보드에서 ➕ 새 수행평가 → 유형 선택(문제 풀이 / AI 활용 보고서 / 팀 프로젝트)', '문제·계획 파일 올리기 → "AI로 활동지 만들기" → 문항 다듬기 → 상태를 "진행 중"으로 바꾸기', '모니터에서 이탈·진행 시간 확인, 사건별로 면제/차감 → 채점(자동 채점 후 교사가 수정) → 결과 공개', '마지막 "성적·세특" 화면에서 점수 총괄과 세특 초안 만들기'])),
    sec('2. 이탈 감지 — 이렇게 동작하고, 이런 한계가 있어요', ul([
      '감지: 탭·창 전환(hidden), 창 포커스 이탈(blur), 전체화면 해제, 복사·붙여넣기·우클릭·단축키 시도.',
      '팝업 오탐 줄이기: 1.5초 이내 포커스 이탈은 "참고(info)"로만 기록해요. 시작 전 점검에서 방해 금지(집중 지원) 모드와 알림 끄기를 체크하게 해요.',
      '한계: 웹페이지는 운영체제 알림/팝업을 직접 막을 수 없어요. 그래서 모든 사건은 교사가 "차감/면제"로 최종 결정해요. 가장 확실한 방법은 시험용 크롬북·학교 관리 PC의 방해 금지 설정이에요.',
      '생성형 AI 허용 구간에서는 감지가 꺼지고(서버도 이 구간의 신호는 버려요), 금지 구간으로 돌아오면 다시 켜져요.',
      'AI 구간 입장·종료에는 교사가 정한 비밀번호가 필요하고, 종료하면 이전 문제는 잠기며 다음 문제는 미리 볼 수 없어요(서버가 내용을 보내지 않아요).'])),
    sec('3. 발표 녹음 → 요약 (구현됨, 조건 있음)', ul([
      '교사 화면(팀 프로젝트 → 발표·녹음)에서 [녹음 시작]을 누르면 브라우저의 음성 인식(Web Speech API, 한국어)이 말을 글자로 바꾸고, 멈추면 Claude가 "잘한 점/보완할 점/후속 과제"로 요약해요.',
      '조건: 크롬/엣지 권장, 마이크 허용, 인터넷 필요. 음성 인식은 브라우저 제공 회사의 서버에서 처리될 수 있으니 학생 이름·학교명을 말하지 않도록 안내하세요.',
      '개인정보 보호를 위해 오디오 파일은 저장하지 않고, 글자(전사)와 요약만 암호화해서 저장해요. 정확도가 중요하면 인식된 글을 직접 고친 뒤 요약하세요.'])),
    sec('4. 보안은 이렇게 지켜요', ul([
      '학번·점수·답안 등 모든 기록은 AES-256-GCM으로 암호화해서 저장해요(구글 시트에는 알아볼 수 없는 글자만). 키(DATA_KEY)는 Vercel에만 있고, Apps Script는 암호를 풀 수 없어요.',
      '학생 이름은 받지 않고 학번만 써요. 학교 이름은 입력란이 없고, 글에 학교명이 보이면 [학교]로 자동 치환해 저장하고 AI에도 보내지 않아요. (REDACT_TERMS에 학교 이름을 넣으면 더 확실해요)',
      '로그인은 서버 서명 쿠키(HttpOnly, SameSite=Strict), 비밀번호는 scrypt 해시, 5번 실패하면 10분 잠금, 모든 권한 판단은 서버에서 해요.',
      'Claude API 키는 서버 환경변수에만 있어 브라우저로 나가지 않아요. AI에 보내는 글에서 학교명·연락처는 먼저 지워요.'])),
    sec('5. 추천 도구', ul(['Claude Code 플러그인/스킬: school-member-site(구글 시트·Apps Script 구조), claude-api(모델·프롬프트 캐싱 참고), pdf·xlsx·docx(파일 읽기·쓰기), code-review/security-review(배포 전 점검).', 'Vercel CLI(`npm i -g vercel`) 또는 GitHub 연동으로 자동 배포.'])));
}
