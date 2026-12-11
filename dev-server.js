'use strict';
// 로컬 개발용 서버: node dev-server.js  →  http://localhost:3000  (기본으로 체험 모드)
if (process.env.DEMO_MODE === undefined) process.env.DEMO_MODE = '1';
const http = require('http'), fs = require('fs'), path = require('path');
const { handle } = require('./lib/handler');
const ROOT = __dirname;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };
const PUBLIC = new Set(['index.html', 'favicon.svg']);

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/rpc') {
    const chunks = [];
    req.on('data', c => { chunks.push(c); if (Buffer.concat(chunks).length > 5e6) req.destroy(); });
    req.on('end', async () => {
      let body = Buffer.concat(chunks).toString('utf8');
      const r = await handle({ method: req.method, headers: req.headers, body, ip: req.socket.remoteAddress });
      res.writeHead(r.status, r.headers); res.end(r.body);
    });
    return;
  }
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/index.html';
  const rel = path.normalize(p).replace(/^[/\\]+/, '');
  const top = rel.split(/[\\/]/)[0];
  if (!(PUBLIC.has(rel) || ['js', 'css', 'vendor'].includes(top))) { res.writeHead(404); return res.end('Not found'); }
  const f = path.join(ROOT, rel);
  if (!f.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (e, d) => {
    if (e) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' });
    res.end(d);
  });
}).listen(process.env.PORT || 3000, () => console.log('http://localhost:' + (process.env.PORT || 3000) + '  (DEMO_MODE=' + process.env.DEMO_MODE + ')'));
