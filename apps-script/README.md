# Apps Script 저장소 설정

Apps Script는 **암호문만 보관하는 저장소**입니다. 복호화 키(`DATA_KEY`)는 Vercel에만 있습니다.

1. https://script.google.com → 새 프로젝트
2. `Code.gs` 내용을 이 폴더의 `Code.gs`로 교체, 프로젝트 설정 → "appsscript.json 매니페스트 파일 표시" 체크 후 `appsscript.json`도 교체
3. 프로젝트 설정 → 스크립트 속성 추가
   - `SHARED_SECRET` = `node scripts/gen-secrets.js`로 만든 `GAS_SHARED_SECRET`
4. 편집기에서 `setup` 함수를 한 번 실행(권한 승인) → 시트 `docs`와 드라이브 폴더가 만들어지고 `FOLDER_ID`가 저장됩니다.
5. 배포 → 새 배포 → 유형: 웹 앱 → 실행 사용자: **나**, 액세스: **모든 사용자**
   (요청은 HMAC 서명이 없으면 거부되므로 URL만으로는 데이터를 읽을 수 없습니다.)
6. 웹 앱 URL을 Vercel의 `GAS_URL`에 입력

코드를 고친 뒤에는 **배포 관리 → 수정(연필) → 버전: 새 버전 → 배포**를 해야 반영됩니다.

학교 Google Workspace 계정은 "모든 사용자" 배포가 막혀 있을 수 있습니다. 그 경우 개인 계정으로 만들거나 관리자에게 허용을 요청하세요.
