// 后端接口调用
const TOKEN_KEY = 'vq_token';

export const getToken = () => localStorage.getItem(TOKEN_KEY) || '';
export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function request(path, { method = 'GET', body } = {}) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (e) {
    throw new Error('连不上本地服务，确认 server.js 还在运行');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) setToken('');
    throw new Error(data.error || `请求失败 (${res.status})`);
  }
  return data;
}

export const api = {
  state: () => request('/api/state'),
  login: (pass) => request('/api/login', { method: 'POST', body: { pass } }),
  logout: () => request('/api/logout', { method: 'POST' }),
  createProject: (p) => request('/api/projects', { method: 'POST', body: p }),
  updateProject: (id, p) => request(`/api/projects/${id}`, { method: 'PUT', body: p }),
  deleteProject: (id) => request(`/api/projects/${id}`, { method: 'DELETE' }),
  createLog: (l) => request('/api/logs', { method: 'POST', body: l }),
  updateLog: (id, l) => request(`/api/logs/${id}`, { method: 'PUT', body: l }),
  deleteLog: (id) => request(`/api/logs/${id}`, { method: 'DELETE' }),
  upload: (dataUrl) => request('/api/upload', { method: 'POST', body: { dataUrl } }),
};
