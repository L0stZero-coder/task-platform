function resolveApiUrl() {
  const configured = import.meta.env.VITE_API_URL || 'http://localhost:4000/api';
  const url = new URL(configured, window.location.origin);
  const loopbackHosts = ['localhost', '127.0.0.1', '::1'];
  if (loopbackHosts.includes(url.hostname) && !loopbackHosts.includes(window.location.hostname)) {
    url.hostname = window.location.hostname;
  }
  return url.toString().replace(/\/$/, '');
}

export const API_URL = resolveApiUrl();

export async function api(path, options = {}) {
  const token = localStorage.getItem('wye_token');
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  if (response.status === 204) return null;
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.message || 'Request failed.');
    error.status = response.status;
    throw error;
  }
  return body;
}

export async function downloadApi(path) {
  const token = localStorage.getItem('wye_token');
  const response = await fetch(`${API_URL}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.message || 'Download failed.');
  }
  const disposition = response.headers.get('Content-Disposition') || '';
  const filename = disposition.match(/filename="([^"]+)"/)?.[1] || 'unitrix-report.csv';
  return { blob: await response.blob(), filename };
}
