function resolveApiUrl() {
  const configured = import.meta.env.VITE_API_URL;
  const configuredUrl = configured || defaultApiUrl();
  const url = new URL(configuredUrl, window.location.origin);
  const loopbackHosts = ['localhost', '127.0.0.1', '::1'];

  if (configured && loopbackHosts.includes(url.hostname) && !loopbackHosts.includes(window.location.hostname)) {
    if (isDevFrontend()) {
      url.hostname = window.location.hostname;
    } else {
      return `${window.location.origin}/api`;
    }
  }

  return url.toString().replace(/\/$/, '');
}

function defaultApiUrl() {
  if (isDevFrontend()) {
    return `${window.location.protocol}//${formatHost(window.location.hostname)}:4000/api`;
  }
  return `${window.location.origin}/api`;
}

function isDevFrontend() {
  return ['5174', '4173'].includes(window.location.port);
}

function formatHost(hostname) {
  if (hostname.includes(':') && !hostname.startsWith('[')) return `[${hostname}]`;
  return hostname;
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

export async function blobApi(path) {
  const token = localStorage.getItem('wye_token');
  const response = await fetch(`${API_URL}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.message || 'File request failed.');
  }
  return {
    blob: await response.blob(),
    contentType: response.headers.get('Content-Type') || 'application/octet-stream',
  };
}
