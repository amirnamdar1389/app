const http = require("http");
const express = require("express");
const { WebSocketServer } = require("ws");

const PORT = parseInt(process.env.REALTIME_PORT || "4000", 10);
const app = express();
app.use(express.json({ limit: "64kb" }));

// Security headers
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("X-Zirra-Protocol", "ZirraRTC-Edge-v1");
  next();
});

const rooms = new Map(); // roomId -> Set<WebSocket>
let totalSignals = 0;

app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "zirra-realtime-gateway",
    active_rooms: rooms.size,
    total_signals: totalSignals,
    uptime_sec: Math.round(process.uptime()),
  });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/rtc" });

wss.on("connection", (ws, req) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const roomId = (url.searchParams.get("room") || "").slice(0, 80);
  if (!roomId) {
    ws.close(1008, "Room required");
    return;
  }

  if (!rooms.has(roomId)) rooms.set(roomId, new Set());
  const peers = rooms.get(roomId);
  peers.add(ws);

  ws.send(JSON.stringify({ event: "rtc.joined", room: roomId, peers: peers.size }));

  ws.on("message", (buf) => {
    totalSignals += 1;
    let payload;
    try {
      payload = JSON.parse(buf.toString("utf8"));
    } catch {
      return;
    }
    const msg = JSON.stringify(payload);
    for (const peer of peers) {
      if (peer !== ws && peer.readyState === 1) {
        peer.send(msg);
      }
    }
  });

  ws.on("close", () => {
    peers.delete(ws);
    if (peers.size === 0) rooms.delete(roomId);
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`[Zirra Realtime Gateway] listening on 0.0.0.0:${PORT}`);
});
