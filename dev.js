'use strict';
/*
 * 스쿨레이더 로컬 서버
 *
 * 내 컴퓨터에서만 돈다. 인증도 로그인도 없다.
 *
 *   /api/<이름>  →  api/<이름>.js 모듈에 (req, res) 로 넘긴다.
 *                   이름은 목록으로 박지 않고 경로에서 뽑는다 — api 파일은 계속 늘어난다.
 *   /vault/...   →  vault/ 폴더. 여기에만 Content-Disposition 을 붙인다.
 *   그 밖        →  public/ 정적 서빙. / 는 index.html.
 */

const http = require('node:http');
const fs   = require('node:fs');
const fsp  = require('node:fs/promises');
const path = require('node:path');

const ROOT       = __dirname;
const API_DIR    = path.join(ROOT, 'api');
const PUBLIC_DIR = path.join(ROOT, 'public');
const VAULT_DIR  = path.join(ROOT, 'vault');
const PORT       = Number(process.env.PORT) || 3000;

/* ── 확장자별 Content-Type ─────────────────────────────────────── */

const MIME = {
  html: 'text/html; charset=utf-8',
  css:  'text/css; charset=utf-8',
  js:   'text/javascript; charset=utf-8',
  svg:  'image/svg+xml',
  png:  'image/png',
  ico:  'image/x-icon',
  json: 'application/json; charset=utf-8',
  pdf:  'application/pdf',
  csv:  'text/csv; charset=utf-8',
  md:   'text/markdown; charset=utf-8',
  txt:  'text/plain; charset=utf-8',
  xls:  'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

/* 브라우저 안에서 바로 열리는 것 — 나머지는 내려받기 */
const INLINE = new Set(['pdf', 'png', 'svg', 'txt', 'md', 'csv', 'json', 'html']);

const extOf  = p => path.extname(p).slice(1).toLowerCase();
const mimeOf = p => MIME[extOf(p)] || 'application/octet-stream';

/* ── 경로 안전 ─────────────────────────────────────────────────
 * .. 가 섞여 폴더 밖으로 나가면 null. 호출한 쪽에서 403 으로 답한다.      */

function safeJoin(baseDir, urlPath) {
  const rel0 = urlPath.startsWith('/') ? urlPath : '/' + urlPath;
  const full = path.resolve(baseDir, '.' + rel0);   /* 일부러 normalize 로 깎지 않는다 */
  const rel  = path.relative(baseDir, full);
  if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) return null;
  return full;
}

/* ── 핸들러가 쓸 res 헬퍼 ───────────────────────────────────────
 * status 는 체이닝된다: res.status(200).json({...})
 * 이미 setHeader 로 정해 둔 Content-Type 은 건드리지 않는다.            */

function decorate(res) {
  res.status = code => { res.statusCode = code; return res; };

  res.json = obj => {
    if (!res.headersSent && !res.getHeader('Content-Type')) {
      res.setHeader('Content-Type', MIME.json);
    }
    res.end(JSON.stringify(obj));
    return res;
  };

  res.send = body => {
    if (body === undefined || body === null) { res.end(); return res; }
    if (typeof body === 'object' && !Buffer.isBuffer(body)) return res.json(body);
    const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
    if (!res.headersSent) {
      if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Length', buf.length);
    }
    res.end(buf);   /* HEAD 면 Node 가 본문을 알아서 버린다 */
    return res;
  };

  return res;
}

/* ── 본문 모으기 ───────────────────────────────────────────────
 * 글자인 것만 문자열로. 나머지는 Buffer 그대로 — 파일이 지나간다.        */

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function asBody(buf, contentType) {
  const ct = String(contentType || '').toLowerCase();
  const isText = ct.startsWith('text/')
    || ct.includes('application/json')
    || ct.includes('application/x-www-form-urlencoded');
  return isText ? buf.toString('utf8') : buf;
}

/* ── Content-Disposition — vault 전용 ───────────────────────────
 * public/ 에는 붙이지 않는다. 붙이면 브라우저가 style.css 를 내려받는다.
 * 한글 파일명은 filename*=UTF-8'' 로 살린다.                          */

function disposition(filename, attachment) {
  const kind  = attachment ? 'attachment' : 'inline';
  const ascii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_') || 'file';
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

/* ── 정적 파일 보내기 ──────────────────────────────────────────── */

async function sendFile(req, res, fullPath, attachHeader) {
  let st;
  try { st = await fsp.stat(fullPath); }
  catch { return notFound(req, res); }

  if (st.isDirectory()) {
    const index = path.join(fullPath, 'index.html');
    if (fs.existsSync(index)) return sendFile(req, res, index, attachHeader);
    return notFound(req, res);
  }

  res.statusCode = 200;
  res.setHeader('Content-Type', mimeOf(fullPath));
  res.setHeader('Content-Length', st.size);
  if (attachHeader) res.setHeader('Content-Disposition', attachHeader);

  if (req.method === 'HEAD') { res.end(); return; }

  await new Promise(resolve => {
    const stream = fs.createReadStream(fullPath);
    stream.on('error', () => { res.destroy(); resolve(); });
    res.on('close', resolve);
    stream.pipe(res);
  });
}

/* ── 짧은 응답들 ──────────────────────────────────────────────── */

function notFound(req, res) {
  if (res.writableEnded) return;
  res.statusCode = 404;
  if (req.url.startsWith('/api/')) return void res.json({ error: '없는 api 입니다.' });
  res.setHeader('Content-Type', MIME.txt);
  res.end('404');
}

function forbidden(res) {
  res.statusCode = 403;
  res.setHeader('Content-Type', MIME.txt);
  res.end('403 — 폴더 밖');
}

/* ── /api/<이름> ───────────────────────────────────────────────
 * 이름을 경로에서 뽑아 require 한다. 목록은 어디에도 없다.               */

async function serveApi(req, res, pathname) {
  const name = pathname.slice('/api/'.length);
  if (!name) { res.statusCode = 404; return void res.json({ error: 'api 이름이 없습니다.' }); }

  const file = safeJoin(API_DIR, '/' + name + '.js');
  if (!file) return forbidden(res);

  if (!fs.existsSync(file)) {
    res.statusCode = 404;
    return void res.json({ error: `api/${name}.js 가 없습니다.` });
  }

  let handler;
  try {
    handler = require(file);
    if (typeof handler !== 'function' && typeof handler?.default === 'function') {
      handler = handler.default;
    }
  } catch (e) {
    res.statusCode = 500;
    return void res.json({ error: `api/${name}.js 를 읽지 못했습니다 — ${e.message}` });
  }

  if (typeof handler !== 'function') {
    res.statusCode = 500;
    return void res.json({ error: `api/${name}.js 가 함수를 내보내지 않습니다.` });
  }

  await handler(req, res);
}

/* ── 요청 하나 ────────────────────────────────────────────────── */

async function handle(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  decorate(res);

  /* 경로는 raw 에서 직접 뽑는다 — new URL 은 .. 를 먼저 지워 버려서
     폴더 밖으로 나가려는 요청을 403 으로 잡을 수 없다. */
  let pathname, url;
  try {
    url = new URL(req.url, 'http://localhost');
    const raw = String(req.url || '/');
    const cut = raw.search(/[?#]/);
    pathname = decodeURIComponent(cut === -1 ? raw : raw.slice(0, cut));
    if (!pathname.startsWith('/')) pathname = '/' + pathname;
  } catch {
    res.statusCode = 400;
    res.setHeader('Content-Type', MIME.txt);
    return void res.end('400 — 주소를 읽지 못했습니다');
  }

  req.query = Object.fromEntries(url.searchParams);

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    req.body = asBody(await readBody(req), req.headers['content-type']);
  }

  /* /api/... */
  if (pathname === '/api' || pathname.startsWith('/api/')) {
    return serveApi(req, res, pathname === '/api' ? '/api/' : pathname);
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    res.setHeader('Content-Type', MIME.txt);
    return void res.end('405');
  }

  /* /vault/... — Content-Disposition 은 여기에만 */
  if (pathname === '/vault' || pathname.startsWith('/vault/')) {
    const rel  = pathname.slice('/vault'.length) || '/';
    const file = safeJoin(VAULT_DIR, rel);
    if (!file) return forbidden(res);
    const attach = url.searchParams.has('dl') || !INLINE.has(extOf(file));
    return sendFile(req, res, file, disposition(path.basename(file), attach));
  }

  /* 그 밖 — public/ */
  const rel  = pathname === '/' ? '/index.html' : pathname;
  const file = safeJoin(PUBLIC_DIR, rel);
  if (!file) return forbidden(res);
  return sendFile(req, res, file, null);   /* public 에는 안 붙인다 */
}

/* ── 서버 ─────────────────────────────────────────────────────── */

const server = http.createServer((req, res) => {
  handle(req, res).catch(e => {
    console.error(`[${req.method} ${req.url}]`, e);
    if (res.headersSent || res.writableEnded) { res.destroy(); return; }
    res.statusCode = 500;
    res.setHeader('Content-Type', MIME.json);
    res.end(JSON.stringify({ error: (e && e.message) || String(e) }));
  });
});

fs.mkdirSync(VAULT_DIR, { recursive: true });

server.listen(PORT, '127.0.0.1', () => {
  console.log(`스쿨레이더  http://localhost:${PORT}`);
  console.log(`vault       ${VAULT_DIR}`);
});
