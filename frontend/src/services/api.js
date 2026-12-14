const API_BASE = import.meta.env.VITE_API_BASE_URL || (import.meta.env.DEV ? 'http://127.0.0.1:3000' : '')
const standaloneAuth = !import.meta.env.DEV || import.meta.env.VITE_AUTH_MODE === 'standalone'
const csrfCookieName = !import.meta.env.DEV ? '__Host-vmart_csrf' : 'vmart_dev_csrf'

function csrfToken() {
  const entry = document.cookie.split('; ').find((item) => item.startsWith(`${csrfCookieName}=`))
  return entry ? decodeURIComponent(entry.slice(`${csrfCookieName}=`.length)) : ''
}

async function request(path, { method = 'GET', body } = {}) {
  let response
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      credentials: 'include',
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(method === 'GET' ? {} : { 'X-CSRF-Token': csrfToken() }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  } catch {
    throw new Error('Authentication service is unavailable. Start the local backend and try again.')
  }
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(data.error || `Request failed (${response.status}).`)
    error.status = response.status
    throw error
  }
  return data
}

export const authApi = {
  getProfile: () => request('/api/auth/me'),
  getAccess: () => request('/api/auth/access'),
  login: (username, password) => standaloneAuth
    ? request('/api/auth/login', { method: 'POST', body: { username, password } })
    : request('/api/auth/mock', { method: 'POST', body: { identityKey: username } }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
}

export const adminApi = {
  getRoleCatalog: () => request('/api/admin/role-catalog'),
  searchUsers: ({ search, page = 1, limit = 25 }) => {
    const query = new URLSearchParams({ search, page: String(page), limit: String(limit) })
    return request(`/api/admin/users?${query.toString()}`)
  },
  getUserRoleHistory: (employeeKey, { page = 1, limit = 25 } = {}) => {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) })
    return request(`/api/admin/users/${encodeURIComponent(employeeKey)}/role-history?${query.toString()}`)
  },
}

export const conversionApi = {
  getChecklistTemplates: () => request('/api/conversion/checklists'),
  getMyChecklist: () => request('/api/conversion/checklists/mine'),
  saveMyChecklistDraft: (responses) => request('/api/conversion/checklists/mine/draft', { method: 'PUT', body: { responses } }),
  submitMyChecklist: (responses) => request('/api/conversion/checklists/mine/submit', { method: 'POST', body: { responses } }),
  getPendingReviews: () => request('/api/conversion/checklists/reviews/mine'),
  submitReview: (assignmentId, { decision, comment = '', remarks = [] }) => request(`/api/conversion/checklists/reviews/${encodeURIComponent(assignmentId)}`, { method: 'POST', body: { decision, comment, remarks } }),
  getStoreResults: () => request('/api/conversion/checklists/reports/store'),
  getAssociateObservationResults: () => request('/api/conversion/checklists/observations/mine'),
  getOrganisationResults: () => request('/api/conversion/checklists/reports/organisation'),
}
