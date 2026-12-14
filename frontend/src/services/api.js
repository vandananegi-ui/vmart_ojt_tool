const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:3000'

function csrfToken() {
  const entry = document.cookie.split('; ').find((item) => item.startsWith('vmart_dev_csrf='))
  return entry ? decodeURIComponent(entry.slice('vmart_dev_csrf='.length)) : ''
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
  getProfile: () => request('/api/dev/protected/me'),
  getAccess: () => request('/api/dev/protected/access'),
  login: (identityKey) => request('/api/auth/mock', { method: 'POST', body: { identityKey } }),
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
