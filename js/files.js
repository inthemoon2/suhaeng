// 브라우저에서 파일 읽기(엑셀 명단, 계획안 텍스트 추출) + PDF 만들기. 외부 라이브러리는 /vendor 에서만 불러옵니다.
import { h } from './ui.js';
import { b64FromBytes, blobToB64 } from './api.js';

const loaded = {};
export function loadScript(src) {
  if (!loaded[src]) loaded[src] = new Promise((res, rej) => { const s = h('script', { src }); s.onload = res; s.onerror = () => rej(new Error('필요한 부품을 불러오지 못했어요: ' + src)); document.head.append(s); });
  return loaded[src];
}

// ── 엑셀/CSV → 학번 목록 ──
export async function readRoster(file) {
  if (file.size > 2 * 1024 * 1024) throw new Error('명단 파일은 2MB 이하여야 해요.');
  await loadScript('/vendor/xlsx.full.min.js');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' });
  // '학번' 머리글이 있으면 그 열, 없으면 숫자 3~8자리가 가장 많은 열을 사용. 이름 열이 있어도 읽지 않습니다.
  let col = -1;
  for (const r of rows.slice(0, 5)) { const i = r.findIndex(c => /학번|id|번호/i.test(String(c))); if (i >= 0) { col = i; break; } }
  if (col < 0) {
    const width = Math.max(...rows.map(r => r.length), 1);
    let best = 0;
    for (let c = 0; c < width; c++) { const n = rows.filter(r => /^\d{4}$/.test(String(r[c]).trim())).length; if (n > best) { best = n; col = c; } }
  }
  if (col < 0) throw new Error('학번(숫자 3~8자리)이 들어 있는 열을 찾지 못했어요.');
  const sids = [...new Set(rows.map(r => String(r[col]).trim()).filter(v => /^\d{4}$/.test(v)))];
  return sids;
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
