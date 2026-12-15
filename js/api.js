import { toast } from './ui.js';

export class ApiError extends Error { constructor(m, code, need) { super(m); this.code = code; this.need = need; } }

// 교사 개인 Claude API 키: 이 브라우저 탭에만 두고(sessionStorage) 로그인·로그아웃 때 지운다
const AI_KEY = 'sh_ai_key';
export const getAiKey = () => { try { return sessionStorage.getItem(AI_KEY) || ''; } catch (e) { return ''; } };
export const setAiKey = k => { try { if (k) sessionStorage.setItem(AI_KEY, k); else sessionStorage.removeItem(AI_KEY); } catch (e) { } };
export async function rpc(action, payload) {
  let res;
  try {
    res = await fetch('/api/rpc', {
      method: 'POST', credentials: 'same-origin',
      headers: Object.assign({ 'Content-Type': 'application/json', 'X-SH': '1' }, getAiKey() ? { 'X-AI-Key': getAiKey() } : {}),
      body: JSON.stringify({ action, payload: payload || {} })
    });
  } catch (e) { throw new ApiError('인터넷 연결을 확인해 주세요.', 'NET'); }
  let j = {};
  try { j = await res.json(); } catch (e) { /* 본문 없음 */ }
  if (!res.ok) {
    if (res.status === 401 && j.code === 'LOGIN') window.dispatchEvent(new Event('sh-logout'));
    throw new ApiError(j.error || '요청에 실패했어요.', j.code, j.need);
  }
  return j;
}
// 이전에 받은 결과가 있으면 바로 돌려주고(화면이 곧바로 나타남), 새 결과는 뒤에서 받아 onFresh로 알려 준다.
// 저장소가 느려도 화면 전환이 빨라진다. 사용자가 바뀌면(로그인·로그아웃) 반드시 비운다.
const swrMem = new Map();
export function clearSWR() { swrMem.clear(); setAiKey(''); }
export async function rpcSWR(action, payload, onFresh) {
  const key = action + ':' + JSON.stringify(payload || {});
  const hit = swrMem.get(key);
  const p = rpc(action, payload).then(r => { swrMem.set(key, r); return r; });
  if (hit) { p.then(r => { if (onFresh) onFresh(r); }).catch(() => { }); return hit; }
  return p;
}
// 오류를 토스트로 보여 주고 undefined 반환
export async function safe(action, payload) {
  try { return await rpc(action, payload); } catch (e) { toast(e.message, 'bad'); return undefined; }
}
export const b64FromBytes = buf => { let s = ''; const b = new Uint8Array(buf); for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
export const blobToB64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); });

// 파일 → 서버(암호화 저장). 이미지는 올리기 전에 줄여서 용량을 아낍니다.
export async function shrinkImage(file, maxSide = 1400, quality = .82) {
  if (!/^image\/(png|jpe?g|webp|gif)$/.test(file.type)) return file;
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  return await new Promise(r => cv.toBlob(b => r(b || file), 'image/jpeg', quality));
}
export async function uploadFile(file, extra = {}) {
  const f = file.type.startsWith('image/') ? await shrinkImage(file) : file;
  if (f.size > 3 * 1024 * 1024) throw new ApiError('파일이 너무 커요(3MB 이하).');
  const r = await rpc('fileUpload', Object.assign({ name: file.name, mime: f.type || file.type, b64: await blobToB64(f) }, extra));
  return r;
}
const imgCache = new Map();
// 파일 id → data: URL (그림이 구글 드라이브 링크가 아니라 화면에 직접 보이도록)
export async function fileDataUrl(id) {
  if (imgCache.has(id)) return imgCache.get(id);
  const r = await rpc('fileGet', { id });
  const url = 'data:' + r.mime + ';base64,' + r.b64;
  imgCache.set(id, url); return url;
}
export async function fileBlob(id) {
  const r = await rpc('fileGet', { id });
  const bin = atob(r.b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return { blob: new Blob([u], { type: r.mime }), name: r.name };
}
