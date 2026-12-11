# 수행평가 플랫폼 (한 학기를 한 링크로)

교사가 수행평가를 원하는 만큼 만들고, 학생·교사가 한 학기의 평가를 **한 링크**에서 관리합니다.
활동지 생성 → 이탈 감지 응시 → AI 자동 채점(교사 수정 가능) → 팀 프로젝트(역할·동료평가·과정평가) → 학기말 성적·세특 자료까지.

## 빠르게 둘러보기 (체험 모드, 외부 서비스 불필요)

```powershell
npm run dev        # http://localhost:3000  (DEMO_MODE=1, 가상 학생 23명: 1101~1123)
npm test           # 자동 테스트
```

로그인 화면의 "교사로 입장" / 학번 버튼으로 바로 들어갑니다. 체험 모드의 데이터는 메모리에만 있어 서버가 재시작되면 초기화됩니다.
ANTHROPIC_API_KEY가 없으면 Claude 대신 **모의 AI**가 활동지·채점·세특 초안을 만듭니다(흐름 확인용).

## 유형 3가지

| 유형 | 핵심 기능 |
|---|---|
| 🧮 문제 풀이 | 문제 파일 업로드 → Claude가 활동지 생성 → 객관식·서술형 자동 채점 → 교사 수정 |
| 🤖 AI 활용 보고서 | 구간별(AI 금지/허용) 진행. AI 구간은 시작·종료 비밀번호, 공유 링크·프롬프트 캡처 첨부, 구간을 마치면 이전 문항 잠김·다음 문항 미리보기 불가 |
| 🚀 팀 프로젝트 | 진로 입력 → AI 팀 편성(6~7팀, 최대 인원 설정) → 역할 안내·선택 → 기획 → 역할별 작성(역할 외 비활성) → 팀장 점검 → 보고서 → 동료평가 → 발표 피드백(녹음·요약) → 이해도 평가 → 과정평가 |

공통: 이탈 감지(탭 전환·창 이탈·붙여넣기 등), 교사 차감/면제 버튼(차감 단위 설정), 실시간 모니터(학번 클릭 시 학생 화면 보기), 제출 시 PDF 저장, 자동 채점+교사 점수 병행 기록(이력 보존), 학기말 성적표·세특 초안(근거는 실제 기록에서 수집).

## 보안·개인정보 설계

- 모든 문서는 **AES-256-GCM**으로 암호화되어 저장(`collection/id`를 AAD로 묶어 바꿔치기 방지). 키는 환경변수 `DATA_KEY`에서 HKDF로 파생.
- 학번은 저장소에 **HMAC 블라인드 인덱스**로만 존재. 성적·답안·세특은 암호문. Apps Script(시트·드라이브)는 **복호화할 수 없습니다.**
- 학교 이름 입력란이 없고, 저장·AI 전송 전 `redact()`가 학교명·이메일·전화번호를 지웁니다(`REDACT_TERMS`로 학교명 추가 등록 권장).
- 세션은 HttpOnly·SameSite=Strict 쿠키, CSRF(`X-SH` + 동일 출처 + JSON 전용), 로그인 시도 제한, scrypt 비밀번호 해시.
- 권한 판단은 모두 서버. 학생에게는 열리지 않은 단계·정답·채점기준을 보내지 않습니다.
- CSP(`script-src 'self'`), HSTS, X-Frame-Options DENY 등은 `vercel.json`.
- 비밀값(`DATA_KEY`, API 키, 교사 비밀번호)은 **코드·저장소에 넣지 않습니다.** `.env*`는 `.gitignore`에 포함.

## 정직한 한계

- **OS 알림·팝업은 웹페이지가 막을 수 없습니다.** 그래서 시험 전 점검표(방해금지 모드 등)를 띄우고, 짧은 이탈(1.5초 이하)은 정보로만 기록하며, 차감은 **교사가 확인 후** 결정합니다(`autoDeduct` 옵션도 있음).
- 이탈 감지는 억지력이지 완전한 방지가 아닙니다. 중요 평가는 교사 감독과 병행하세요.
- 발표 녹음→요약은 브라우저 Web Speech API(Chrome/Edge, 마이크 허용 필요, 음성이 브라우저 제공사 서버로 갈 수 있음)를 씁니다. **오디오는 저장하지 않고** 텍스트·요약만 저장합니다. 소음 환경에서는 정확도가 떨어지니 교사가 확인·수정하세요.
- Apps Script는 요청당 1~3초 걸릴 수 있습니다. 수백 명 규모 학교의 동시 응시에는 사전 부하 확인을 권합니다.
- `DATA_KEY`를 잃어버리면 데이터를 복구할 수 없습니다. 안전한 곳에 따로 보관하세요.
- 세특 초안은 **참고용**입니다. 금지 표현 점검기는 일부 패턴만 잡으므로 최신 학교생활기록부 기재요령을 반드시 확인하세요.
- 체험 모드는 메모리 저장이라 서버리스 환경에서 인스턴스마다 데이터가 달라질 수 있습니다. **실제 운영에서는 `DEMO_MODE`를 끄세요.**

## 배포 (GitHub + Vercel + Apps Script)

### 1) 비밀값 만들기
```powershell
node scripts/gen-secrets.js
```
출력된 `DATA_KEY`, `GAS_SHARED_SECRET`을 안전한 곳에 보관합니다(저장소에 커밋 금지).

### 2) Apps Script (암호화 저장소)
`apps-script/README.md` 순서대로 `Code.gs`를 붙여넣고, 스크립트 속성에 `SHARED_SECRET`(= `GAS_SHARED_SECRET`)을 넣은 뒤 웹앱으로 배포합니다. 나온 URL이 `GAS_URL`입니다.

### 3) GitHub
```powershell
git init
git add .
git status        # .env 파일이 목록에 없는지 확인
git commit -m "수행평가 플랫폼 초기 버전"
git branch -M main
git remote add origin https://github.com/<계정>/<저장소>.git
git push -u origin main
```

### 4) Vercel
1. vercel.com → Add New → Project → 위 GitHub 저장소 선택 (Framework: Other, Build 명령 없음)
2. Settings → Environment Variables에 등록 (Production):

| 이름 | 값 |
|---|---|
| `DATA_KEY` | 1단계에서 생성 |
| `TEACHER_PASSWORD` | 교사 로그인 비밀번호(길게) |
| `GAS_URL` | Apps Script 웹앱 URL |
| `GAS_SHARED_SECRET` | 1단계에서 생성(스크립트 속성 `SHARED_SECRET`과 동일) |
| `ANTHROPIC_API_KEY` | Claude API 키 (없으면 모의 AI) |
| `CLAUDE_MODEL` | 선택. 기본 `claude-sonnet-5-5` |
| `REDACT_TERMS` | 지울 학교명 등을 쉼표로 (예: `OO고,OO고등학교`) |
| `INITIAL_PIN` | (선택) 학생 초기 비밀번호를 모두 같은 값으로 정함(4~32자). 비우면 학생마다 무작위 6자리. 첫 로그인 때 학생이 반드시 바꿈 |

3. Deploy → `https://<프로젝트>.vercel.app` 가 학생·교사 공용 링크입니다. `DEMO_MODE`는 **설정하지 마세요**.

### 5) 첫 사용
교사 로그인 → 학생 명단 → 엑셀(학번 열) 업로드 → 학생별 1회용 PIN 출력·배부 → 수행평가 만들기 → 계획안/문제 파일 업로드 → 활동지 생성 → 공개.

## 구조

```
index.html, css/, js/      프론트(빌드 없음, ES 모듈)
api/rpc.js, lib/           Vercel 서버리스 (인증·암호화·Claude 호출·채점 로직)
apps-script/Code.gs        Google 시트·드라이브 저장소 (암호문만 보관)
vendor/                    jszip, xlsx, html2canvas, jsPDF (CSP 때문에 self 호스팅)
tests/                     smoke.js, run.js
```

## 이 프로젝트를 만들 때 쓰면 좋은 도구

- Claude API 스킬(모델·프롬프트 캐싱 점검), `security-review` / `code-review`(배포 전 점검)
- xlsx · pdf · docx 스킬(명단·보고서 파일 처리 확장)
- Vercel CLI(`npm i -g vercel`, `vercel --prod`)로 명령줄 배포
