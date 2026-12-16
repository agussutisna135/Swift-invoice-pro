import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';

app.disable('x-powered-by');

// Block accidental access to local Node harness or metadata files
const BLOCKED = new Set([
  '/server.js',
  '/package.json',
  '/package-lock.json',
  '/metadata.json',
  '/.env',
  '/.env.example',
  '/.gitignore',
  '/worker.js',
  '/wrangler.toml',
  '/schema.sql',
  '/migrate-xendit-to-paypal.sql',
]);

app.use((req, res, next) => {
  if (BLOCKED.has(req.path) || req.path.startsWith('/node_modules/')) {
    return res.status(404).end();
  }
  next();
});

app.use(
  express.static(__dirname, {
    index: 'index.html',
    etag: false,
    setHeaders(res, filePath) {
      if (/\.(html|css|js)$/i.test(filePath)) {
        res.setHeader('Cache-Control', 'no-store');
      }
    },
  })
);

app.listen(PORT, HOST, () => {
  console.log(`Swift Invoice Pro listening on http://${HOST}:${PORT}`);
});
