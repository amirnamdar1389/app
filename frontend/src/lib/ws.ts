import { getToken } from "./api";

type EventHandler = (event: string, data: any) => void;

/**
 * Dual-transport real-time client for Zirra Chat:
 * Primary: ZirraSSE v1 (/api/v1/events/stream) — guaranteed through Next.js rewrites & Cloudflare
 * Optional Upgrade: ZirraWS v1 (/ws/v1) for full-duplex typing & WebRTC signaling when proxied directly
 */
export class ZirraRealtimeClient {
  private sse: EventSource | null = null;
  private ws: WebSocket | null = null;
  private handler: EventHandler;
  private closed = false;
  private reconnectTimer: any = null;

  constructor(handler: EventHandler) {
    this.handler = handler;
  }

  connect() {
    this.closed = false;
    const token = getToken();
    if (!token || typeof window === "undefined") return;

    this.connectSSE(token);
    this.connectWS(token);
  }

  private connectSSE(token: string) {
    if (this.sse) {
      this.sse.close();
      this.sse = null;
    }
    try {
      const es = new EventSource(`/api/v1/events/stream?token=${encodeURIComponent(token)}`);
      es.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(ev.data);
          if (parsed?.event) {
            this.handler(parsed.event, parsed.data);
          }
        } catch {}
      };
      es.onerror = () => {
        es.close();
        if (!this.closed) {
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = setTimeout(() => {
            const fresh = getToken();
            if (fresh && !this.closed) this.connectSSE(fresh);
          }, 3500);
        }
      };
      this.sse = es;
    } catch {}
  }

  private connectWS(token: string) {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    try {
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/v1?token=${encodeURIComponent(token)}`);
      ws.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(ev.data);
          if (parsed?.event) {
            this.handler(parsed.event, parsed.data);
          }
        } catch {}
      };
      ws.onerror = () => {
        // Silently fall back to SSE when running behind HTTP-only dev proxy
      };
      this.ws = ws;
    } catch {}
  }

  send(event: string, data: any) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ event, data }));
    }
  }

  close() {
    this.closed = true;
    clearTimeout(this.reconnectTimer);
    if (this.sse) {
      this.sse.close();
      this.sse = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
