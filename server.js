// 静态文件服务：本地预览用。数据已全部迁移到云数据库，这里不再有任何接口。
// 零依赖，只用 Node 内置模块。
const http = require('http');
const fs = require('fs');
const path = require('path');

const PUBLIC_DIR = path.join(__dirname, 'public');
const UPLOAD_DIR = path.join(__dirname, 'uploads');
const PORT = Number(process.env.PORT) || 7788;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

function serveStatic(req, res, url) {
  let rel;
  try {
    rel = decodeURIComponent(url.pathname);
  } catch (e) {
    res.writeHead(400);
    return res.end('Bad Request');
  }
  let baseDir = PUBLIC_DIR;
  if (rel.startsWith('/uploads/')) {
    baseDir = UPLOAD_DIR;
    rel = rel.slice('/uploads'.length);
  }
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.join(baseDir, rel);
  if (file !== baseDir && !file.startsWith(baseDir + path.sep)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(file).pipe(res);
  });
}

http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  serveStatic(req, res, url);
}).listen(PORT, '0.0.0.0', () => {
  console.log(`100 个 vibecoding 项目管理系统 已启动: http://localhost:${PORT}`);
  console.log('数据在云数据库，本地与线上共用同一份。');
});
