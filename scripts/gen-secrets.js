// 배포용 비밀값 생성기:  node scripts/gen-secrets.js
const c = require('crypto');
console.log('DATA_KEY=' + c.randomBytes(32).toString('base64'));
console.log('GAS_SHARED_SECRET=' + c.randomBytes(24).toString('base64url'));
console.log('# TEACHER_PASSWORD 는 직접 정하세요(12자 이상).');
