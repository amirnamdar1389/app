/* API client + realtime socket for ZIRAHAME */
const TOKEN_KEY = 'zira_token';
export const getToken = () => localStorage.getItem(TOKEN_KEY) || '';
export const setToken = (t: string) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY));

export class ApiError extends Error {
  status: number; code: string;
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code; }
}

export async function api<T = any>(method: string, path: string, body?: any, opts?: { chatPin?: string; raw?: boolean }): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (opts?.chatPin) headers['X-Chat-Pin'] = opts.chatPin;
  let payload: any;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(`/api${path}`, { method, headers, body: payload });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data?.error?.code || 'error', data?.error?.message || `خطای سرور (${res.status})`);
  return data as T;
}

export const uploadFiles = (files: File[], chatId?: string, kind = 'file', folder = '') => {
  const fd = new FormData();
  files.forEach((f) => fd.append('files', f));
  if (chatId) fd.append('chat_id', chatId);
  fd.append('kind', kind); fd.append('folder', folder);
  return api<{ files: any[] }>('POST', '/files/upload', fd);
};

export type WsHandler = (event: string, data: any) => void;
export class Socket {
  ws: WebSocket | null = null;
  handler: WsHandler = () => {};
  private retry = 0; private closed = false; private timer: any = null;
  connect() {
    const token = getToken();
    if (!token || this.closed) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/api/ws?token=${encodeURIComponent(token)}`);
    this.ws = ws;
    ws.onopen = () => { this.retry = 0; };
    ws.onmessage = (ev) => {
      try { const m = JSON.parse(ev.data); this.handler(m.event, m.data); } catch {}
    };
    ws.onclose = () => {
      if (this.closed) return;
      this.retry++;
      this.timer = setTimeout(() => this.connect(), Math.min(1000 * this.retry, 8000));
    };
    ws.onerror = () => { try { ws.close(); } catch {} };
  }
  send(event: string, data: any) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ event, data }));
  }
  disconnect() { this.closed = true; clearTimeout(this.timer); try { this.ws?.close(); } catch {} }
}

export const faNum = (n: any) => Number(n || 0).toLocaleString('fa-IR');
export const fmtSize = (b: any) => {
  const n = Number(b || 0);
  if (n < 1024) return `${faNum(n)} بایت`;
  if (n < 1048576) return `${faNum(Math.round(n / 1024))} کیلوبایت`;
  if (n < 1073741824) return `${faNum(Math.round(n / 104857.6) / 10)} مگابایت`;
  return `${faNum(Math.round(n / 10737418.24) / 100)} گیگابایت`;
};
export const fmtTime = (iso?: string) => {
  if (!iso) return '';
  try { return new Date(iso).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }); } catch { return ''; }
};
export const fmtDate = (iso?: string) => {
  if (!iso) return '';
  try { return new Date(iso).toLocaleDateString('fa-IR'); } catch { return ''; }
};
