const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { openDatabaseAsync } = require('../db/schema');
const { seedDatabase } = require('../db/seed');
const { handleApi } = require('../routes/api');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

async function createApp(dbPath) {
  const db = await openDatabaseAsync(dbPath);
  seedDatabase(db);

  const publicDir = path.join(__dirname, '..', 'public');

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      return handleApi(req, res, db);
    }

    let reqPath = url.pathname === '/' ? '/index.html' : url.pathname;
    const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
    let filePath = path.join(publicDir, safePath);

    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(publicDir, 'index.html');
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    fs.readFile(filePath, (err, content) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        return res.end('Not found');
      }
      res.writeHead(200, { 'Content-Type': contentType });
      res.end(content);
    });
  });

  return { server, db };
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  createApp().then(({ server }) => {
    server.listen(port, () => {
      console.log(`WINDALS ASSETHUB running at http://localhost:${port}`);
    });
  });
}

module.exports = { createApp };
