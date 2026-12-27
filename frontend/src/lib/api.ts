const TOKEN_KEY = "zirra_access_token";

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string) {
  if (typeof window === "undefined") return;
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(TOKEN_KEY);
}

export async function apiFetch<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string>),
  };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  if (!(options.body instanceof FormData) && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: "include",
  });

  if (res.status === 401) {
    const text = await res.text();
    let detail = "نشست شما منقضی شده است.";
    try {
      detail = JSON.parse(text).detail || detail;
    } catch {}
    throw Object.assign(new Error(detail), { status: 401 });
  }

  const retryAfterHeader = res.headers.get("retry-after");
  const retryAfter = retryAfterHeader ? parseInt(retryAfterHeader, 10) : 0;
  const reqId = res.headers.get("x-request-id") || "";

  const contentType = res.headers.get("content-type") || "";
  let data: any = null;
  if (contentType.includes("application/json")) {
    data = await res.json().catch(() => null);
  } else {
    data = await res.text().catch(() => "");
  }

  if (!res.ok) {
    let detail =
      typeof data === "object" && data?.detail
        ? String(data.detail)
        : res.status === 502 || res.status === 503 || res.status === 504
        ? "سرویس موقتاً در دسترس نیست. لطفاً چند لحظه دیگر دوباره تلاش کنید."
        : `HTTP ${res.status}`;
    throw Object.assign(new Error(detail), {
      status: res.status,
      data,
      retryAfter: Number.isFinite(retryAfter) ? retryAfter : 0,
      requestId: reqId,
    });
  }
  return data as T;
}

export function formatTimeFa(iso?: string | null, lang: "fa" | "en" = "fa"): string {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString(lang === "fa" ? "fa-IR" : "en-US", {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return "0 KB";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function getInitials(name: string): string {
  const parts = (name || "Z").trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (parts[0]?.slice(0, 2) || "Z").toUpperCase();
}
