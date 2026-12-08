// Only used inside a temporary project by the detached-launcher test.
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const root = process.cwd();
const port = Number(process.env.BRIDGE_CONFIG_UI_PORT);
const server = http.createServer((request, response) => {
  if (request.url !== '/api/health' || request.headers['x-bridge-token'] !== 'fixture') { response.writeHead(403).end(); return; }
  response.setHeader('Content-Type', 'application/json');
  response.end(JSON.stringify({ ok: true, root, pid: process.pid }));
});
server.listen(port, '127.0.0.1', () => {
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  fs.writeFileSync(path.join(root, 'data/config-ui-instance.json'), JSON.stringify({ pid: process.pid, root, port, url: `http://127.0.0.1:${port}/?token=fixture` }));
});
process.on('SIGTERM', () => server.close(() => process.exit(0)));
