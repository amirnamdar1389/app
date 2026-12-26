// Tiny API client (cookie session, same-origin)
export async function api(path, { method = 'GET', body, form } = {}) {
  const opts = { method, credentials: 'same-origin', headers: {} };
  if (form) opts.body = form;
  else if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch('/api' + path, opts);
  const text = await res.text();
  let data = {};
  try { data = JSON.parse(text); } catch { data = { raw: text }; }
  if (!res.ok) {
    const err = new Error(data.error || 'http_' + res.status);
    err.code = data.error || 'http_' + res.status;
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

// Upload with progress (XHR)
export function uploadFile(file, onProgress) {
  return new Promise((resolve, reject) => {
    const fd = new FormData();
    fd.append('file', file);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload');
    xhr.withCredentials = true;
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText);
        if (xhr.status >= 200 && xhr.status < 300) resolve(data);
        else reject(Object.assign(new Error(data.error || 'upload_failed'), { code: data.error }));
      } catch { reject(new Error('upload_failed')); }
    };
    xhr.onerror = () => reject(new Error('upload_failed'));
    xhr.send(fd);
  });
}

export function downloadJson(filename, obj) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function toast(msg, icon = 'check') {
  window.dispatchEvent(new CustomEvent('onegram-toast', { detail: { msg, icon } }));
}
export function copyText(text, msg) {
  navigator.clipboard?.writeText(text).then(() => toast(msg || 'کپی شد ✓')).catch(() => {
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast(msg || 'کپی شد ✓'); } catch {}
    ta.remove();
  });
}
