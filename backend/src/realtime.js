'use strict';
// In-process realtime registry. With Redis scale-out this becomes a Redis pub/sub
// fan-out (see docs/ARCHITECTURE.md); persistence never lives only in memory.
const clients = new Map(); // userId -> Set<ws>
const presence = new Map(); // userId -> {online,lastSeen}
function addClient(userId, ws) {
  if (!clients.has(userId)) clients.set(userId, new Set());
  clients.get(userId).add(ws);
  presence.set(userId, { online: true, lastSeen: new Date().toISOString() });
}
function removeClient(userId, ws) {
  const set = clients.get(userId);
  if (set) { set.delete(ws); if (set.size === 0) clients.delete(userId); }
  if (!clients.has(userId)) presence.set(userId, { online: false, lastSeen: new Date().toISOString() });
}
function sendToUser(userId, event, data) {
  const set = clients.get(userId);
  if (!set) return;
  const payload = JSON.stringify({ event, data, ts: Date.now() });
  for (const ws of set) { try { if (ws.readyState === 1) ws.send(payload); } catch {} }
}
function sendToUsers(ids, event, data) { for (const id of new Set(ids)) sendToUser(id, event, data); }
function isOnline(userId) { return presence.get(userId)?.online || false; }
module.exports = { clients, presence, addClient, removeClient, sendToUser, sendToUsers, isOnline };
