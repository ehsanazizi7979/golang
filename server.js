const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const ROOT = __dirname;

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(body);
}

const server = http.createServer((req, res) => {
  const reqUrl = new URL(req.url || '/', 'http://localhost');
  const pathname = reqUrl.pathname;

  if (pathname === '/api/health') {
    return sendJson(res, 200, {
      ok: true,
      book: 'Mastering Go, 4th Edition (Packt, 2024)',
      chapters: ['Chapter 1: A Quick Introduction to Go', 'Chapter 2: Basic Go Data Types', 'Chapter 3: Composite Data Types', 'Chapter 4: Go Generics', 'Chapter 5: Reflection and Interfaces', 'Chapter 6: Go Packages and Functions', 'Chapter 7: Telling a UNIX System What to Do', 'Chapter 8: Go Concurrency', 'Chapter 9: Building Web Services', 'Chapter 10: Working with TCP/IP and WebSocket', 'Chapter 11: Working with REST APIs', 'Chapter 12: Code Testing and Profiling'],
    });
  }

  if (pathname === '/api/which') {
    const rawBin = (reqUrl.searchParams.get('bin') || '').trim();
    const findAll = reqUrl.searchParams.get('all') === '1';
    const pathEnv = process.env.PATH || '';
    const dirs = pathEnv.split(path.delimiter).filter(Boolean);

    if (!rawBin || rawBin.includes('/') || rawBin.includes('\\') || rawBin === '.' || rawBin === '..') {
      return sendJson(res, 200, {
        source: 'live-linux-sandbox',
        pathEnv,
        checkedDirs: dirs.length,
        matches: [],
      });
    }

    const matches = [];
    for (const dir of dirs) {
      const fullPath = path.join(dir, rawBin);
      try {
        const st = fs.statSync(fullPath);
        if (!st.isFile()) continue;
        if ((st.mode & 0o111) !== 0) {
          matches.push(fullPath);
          if (!findAll) break;
        }
      } catch (_) {
        // File does not exist or cannot be stat'd — continue
      }
    }

    return sendJson(res, 200, {
      source: 'live-linux-sandbox',
      pathEnv,
      checkedDirs: dirs.length,
      matches,
    });
  }

  if (pathname === '/' || pathname === '/index.html') {
    const htmlPath = path.join(ROOT, 'index.html');
    fs.readFile(htmlPath, (err, data) => {
      if (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Failed to load index.html');
      }
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache',
      });
      res.end(data);
    });
    return;
  }

  if ((pathname.startsWith('/ch01/') || pathname.startsWith('/ch02/') || pathname.startsWith('/ch03/') || pathname.startsWith('/ch04/') || pathname.startsWith('/ch05/') || pathname.startsWith('/ch06/') || pathname.startsWith('/ch07/') || pathname.startsWith('/ch08/') || pathname.startsWith('/ch09/') || pathname.startsWith('/ch10/') || pathname.startsWith('/ch11/') || pathname.startsWith('/ch12/')) && pathname.endsWith('.go')) {
    const chapter = /^\/ch(0[1-9]|1[0-2])\//.exec(pathname)?.[1];
    const dir = `ch${chapter}`;
    const relative = pathname.slice(`/ch${chapter}/`.length);
    const goPath = path.resolve(ROOT, dir, relative);
    if (!goPath.startsWith(path.resolve(ROOT, dir) + path.sep)) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Invalid path');
    }
    fs.readFile(goPath, (err, data) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Not found');
      }
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(data);
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
});

server.listen(PORT, HOST, () => {
  console.log(`Mastering Go Chapter 1 Live Demo listening on http://${HOST}:${PORT}`);
});
