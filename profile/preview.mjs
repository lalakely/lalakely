// Local preview: README.md in light and dark side by side at GitHub's README width.
// Usage: node profile/preview.mjs [port]   then open http://localhost:4173/
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] ?? process.env.PORT ?? 4173);

// Pick one side of every <picture> so both themes can be seen at once.
function readmeFor(mode, md) {
  return md
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<picture><source media="\(prefers-color-scheme: dark\)" srcset="([^"]+)"><img src="([^"]+)"([^>]*)><\/picture>/g,
      (_, dark, light, rest) => `<img src="/${mode === 'dark' ? dark : light}"${rest}>`)
    // Like GitHub's markdown, each blank-line separated block of inline HTML becomes a paragraph.
    .split(/\n\s*\n/).map((b) => (/^\s*<\/?div/.test(b) ? b : `<p>${b.trim()}</p>`)).join('\n');
}

async function page() {
  const md = await readFile(path.join(root, 'README.md'), 'utf8');
  const col = (mode) => `<section class="${mode}"><h2>${mode}</h2><article>${readmeFor(mode, md)}</article></section>`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>Profile preview</title>
<style>
body{margin:0;font:14px -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;background:#888}
main{display:flex;gap:24px;padding:24px;align-items:flex-start;justify-content:center;flex-wrap:wrap}
section{border-radius:6px;padding:16px 0}
section h2{margin:0 0 12px 24px;font-size:13px;font-weight:600;text-transform:uppercase;letter-spacing:.05em}
.light{background:#fff;color:#1f2328;border:1px solid #d0d7de}
.dark{background:#0d1117;color:#e6edf3;border:1px solid #30363d}
/* GitHub's profile README box: 830px wide content area with 24px padding. */
article{width:830px;padding:0 24px;box-sizing:border-box}
article div[align=center]{text-align:center}
article img{max-width:100%;vertical-align:middle}
article a{text-decoration:none}
article p{margin:0 0 16px}
</style></head><body><main>${col('light')}${col('dark')}</main></body></html>`;
}

createServer(async (req, res) => {
  try {
    const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (url === '/' || url === '/index.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(await page());
    }
    const file = path.join(root, url);
    if (!file.startsWith(path.join(root, 'profile', 'cards') + path.sep) || !file.endsWith('.svg')) {
      res.writeHead(404); return res.end('not found');
    }
    res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'no-store' });
    res.end(await readFile(file));
  } catch {
    res.writeHead(404); res.end('not found');
  }
}).listen(port, () => console.log(`Preview: http://localhost:${port}/`));
