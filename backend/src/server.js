'use strict';
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const { WebSocketServer } = require('ws');
const app = require('./app');
const C = require('./core');
const realtime = require('./realtime');
const { db } = C;

function start(port = Number(process.env.PORT || 3000), host = '0.0.0.0') {
  const server = http.createServer((req, res) => {
    // API under /api prefix is added by mounting below via rewrite
    if (req.url.startsWith('/api/') || req.url === '/api') {
      req.url = req.url.slice(4) || '/';
      return app(req, res);
    }
    if (req.url === '/health' || req.url.startsWith('/health')) return app(req, res);
    // static frontend (production build)
    const dist = process.env.FRONTEND_DIST || path.join(__dirname, '..', '..', 'frontend', 'dist');
    let urlPath = decodeURIComponent(req.url.split('?')[0]);
    if (urlPath.startsWith('/assets/') || /\.(js|css|png|jpg|svg|ico|json|woff2?)$/.test(urlPath)) {
      const file = path.join(dist, urlPath);
      if (file.startsWith(dist) && fs.existsSync(file)) return res.end(fs.readFileSync(file));
    }
    const index = path.join(dist, 'index.html');
    if (fs.existsSync(index)) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.end(fs.readFileSync(index));
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ app: 'ZIRAHAME', version: '1.0.0', api: '/api/health', frontend: 'build frontend/dist or run vite dev server' }));
  });

  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== '/ws' && url.pathname !== '/api/ws') { socket.destroy(); return; }
    const token = url.searchParams.get('token') || '';
    const payload = C.util.verifyJwt(token, C.jwtSecret);
    const session = payload && !payload.twofa ? db.prepare('SELECT * FROM sessions WHERE id=? AND revoked=0').get(payload.sid) : null;
    const user = session && session.token_hash === C.util.sha256(token) ? db.prepare('SELECT * FROM users WHERE id=?').get(payload.sub) : null;
    if (!user || user.deleted_at) { socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); socket.destroy(); return; }
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.userId = user.id;
      realtime.addClient(user.id, ws);
      ws.send(JSON.stringify({ event: 'connected', data: { user_id: user.id } }));
      ws.on('message', (raw) => {
        let msg; try { msg = JSON.parse(raw.toString()); } catch { return; }
        const { event, data = {} } = msg;
        try {
          if (event === 'typing') {
            for (const rid of C.memberIds(data.chat_id)) if (rid !== user.id)
              realtime.sendToUser(rid, 'typing', { chat_id: data.chat_id, user_id: user.id, typing: data.typing !== false });
          } else if (event === 'presence') {
            realtime.presence.set(user.id, { online: true, lastSeen: new Date().toISOString() });
            for (const rid of C.memberIds(data.chat_id || '')) if (rid !== user.id)
              realtime.sendToUser(rid, 'presence', { user_id: user.id, status: data.status || 'online' });
          } else if (['call:signal', 'call:offer', 'call:answer', 'call:ice', 'call:hangup'].includes(event)) {
            let to = data.to;
            if (!to && data.call_id) {
              const call = db.prepare('SELECT * FROM calls WHERE id=?').get(data.call_id);
              if (call) to = call.caller_id === user.id ? call.callee_id : call.caller_id;
            }
            if (to) realtime.sendToUser(to, event, { ...data, from: user.id });
          } else if (event === 'ping') ws.send(JSON.stringify({ event: 'pong', data: {} }));
        } catch (e) { console.error('[ws]', e); }
      });
      ws.on('close', () => {
        realtime.removeClient(user.id, ws);
        db.prepare('UPDATE users SET last_seen_at=? WHERE id=?').run(new Date().toISOString(), user.id);
      });
    });
  });

  return new Promise((resolve) => {
    server.listen(port, host, () => {
      const actual = server.address().port;
      console.log(`[ZIRA] ZIRAHAME server listening on http://${host}:${actual} (api: /api)`);
      resolve({ server, wss, port: actual });
    });
  });
}

if (require.main === module) start();
module.exports = { start, app };
