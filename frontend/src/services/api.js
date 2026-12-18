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
    error.code = data.code || null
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
  verifySetupToken: (token) => request('/api/auth/setup/verify', { method: 'POST', body: { token } }),
  setInitialPassword: (token, password) => request('/api/auth/setup/password', { method: 'POST', body: { token, password } }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
}

export const adminApi = {
  getDashboard: ({ designation = 'all' } = {}) => {
    const query = designation === 'all' ? '' : `?designation=${encodeURIComponent(designation)}`
    return request(`/api/admin/dashboard${query}`)
  },
  getRoleCatalog: () => request('/api/admin/role-catalog'),
  searchUsers: ({ search = '', designation = '', status = '', page = 1, limit = 25 }) => {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) })
    if (search) query.set('search', search)
    if (designation) query.set('designation', designation)
    if (status) query.set('status', status)
    return request(`/api/admin/users?${query.toString()}`)
  },
  createUser: (employee) => request('/api/admin/users', { method: 'POST', body: employee }),
  getUser: (employeeKey) => request(`/api/admin/users/${encodeURIComponent(employeeKey)}`),
  updateUser: (employeeKey, details) => request(`/api/admin/users/${encodeURIComponent(employeeKey)}`, { method: 'PUT', body: details }),
  setUserStatus: (employeeKey, status) => request(`/api/admin/users/${encodeURIComponent(employeeKey)}/status`, { method: 'PUT', body: { status } }),
  issueSetupLink: (employeeKey) => request(`/api/admin/users/${encodeURIComponent(employeeKey)}/setup-link`, { method: 'POST', body: {} }),
  getUserAccountHistory: (employeeKey, { page = 1, limit = 25 } = {}) => {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) })
    return request(`/api/admin/users/${encodeURIComponent(employeeKey)}/account-history?${query.toString()}`)
  },
  getUserRoleAssignments: (employeeKey) => request(`/api/admin/users/${encodeURIComponent(employeeKey)}/role-assignments`),
  getUserRoleHistory: (employeeKey, { page = 1, limit = 25 } = {}) => {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) })
    return request(`/api/admin/users/${encodeURIComponent(employeeKey)}/role-history?${query.toString()}`)
  },
  grantRole: (assignment) => request('/api/admin/role-assignments', { method: 'POST', body: assignment }),
  revokeRole: (assignmentId, reason) => request(`/api/admin/role-assignments/${encodeURIComponent(assignmentId)}`, { method: 'DELETE', body: { reason } }),
  updateTrainingPermissions: (permissions, reason) => request('/api/admin/roles/ld-admin/training-permissions', {
    method: 'PUT',
    body: { permissions, reason },
  }),
  getAuditHistory: ({ page = 1, limit = 25 } = {}) => {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) })
    return request(`/api/admin/audit-history?${query.toString()}`)
  },
  getOjtRules: () => request('/api/admin/ojt/rules'),
  setOjtRuleStatus: (ruleId, active) => request(`/api/admin/ojt/rules/${encodeURIComponent(ruleId)}/status`, {
    method: 'PUT',
    body: { active },
  }),
  getOjtChecklists: () => request('/api/admin/ojt/checklists'),
  getOjtAssignments: ({ search = '', designation = '', status = '', page = 1, limit = 50 } = {}) => {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) })
    if (search) query.set('search', search)
    if (designation) query.set('designation', designation)
    if (status) query.set('status', status)
    return request(`/api/admin/ojt/assignments?${query.toString()}`)
  },
  getOjtTemplateAudit: () => request('/api/admin/ojt/templates/audit'),
  createOjtTemplate: (payload) => request('/api/admin/ojt/templates', {
    method: 'POST',
    body: payload,
  }),
  updateOjtTemplate: (id, payload) => request(`/api/admin/ojt/templates/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: payload,
  }),
  publishOjtTemplate: (id) => request(`/api/admin/ojt/templates/${encodeURIComponent(id)}/publish`, {
    method: 'POST',
    body: {},
  }),
  setOjtTemplateStatus: (id, status) => request(`/api/admin/ojt/templates/${encodeURIComponent(id)}/status`, {
    method: 'POST',
    body: { status },
  }),
  createOjtAssignment: ({ employeeKey, assignmentType = 'initial', previousAssignmentId }) => request('/api/admin/ojt/assignments', {
    method: 'POST',
    body: {
      employeeKey,
      assignmentType,
      ...(previousAssignmentId ? { previousAssignmentId } : {}),
    },
  }),
  runOjtProcessing: () => request('/api/admin/ojt/processing/run', { method: 'POST', body: {} }),
  getDirectoryZones: () => request('/api/admin/directory/zones'),
  getDirectoryRegions: (zone = '') => {
    const query = new URLSearchParams()
    if (zone) query.set('zone', zone)
    const qs = query.toString()
    return request(`/api/admin/directory/regions${qs ? `?${qs}` : ''}`)
  },
  getDirectoryStores: ({ zone = '', region = '' } = {}) => {
    const query = new URLSearchParams()
    if (zone) query.set('zone', zone)
    if (region) query.set('region', region)
    const qs = query.toString()
    return request(`/api/admin/directory/stores${qs ? `?${qs}` : ''}`)
  },
  getDirectoryEmployees: ({ zone = '', region = '', storeCode = '', search = '', designation = '', employmentStatus = '', page = 1, limit = 25 } = {}) => {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) })
    if (zone) query.set('zone', zone)
    if (region) query.set('region', region)
    if (storeCode) query.set('storeCode', storeCode)
    if (search) query.set('search', search)
    if (designation) query.set('designation', designation)
    if (employmentStatus) query.set('employmentStatus', employmentStatus)
    return request(`/api/admin/directory/employees?${query.toString()}`)
  },
  getDirectoryEmployee: (employeeCode) => request(`/api/admin/directory/employees/${encodeURIComponent(employeeCode)}`),
  getStoreReviewers: (storeCode) => request(`/api/admin/directory/stores/${encodeURIComponent(storeCode)}/reviewers`),
  assignStoreReviewer: (storeCode, { roleCode, employeeKey, reason }) => request(`/api/admin/directory/stores/${encodeURIComponent(storeCode)}/reviewers`, {
    method: 'POST',
    body: { roleCode, employeeKey, reason },
  }),
  getReviewerExceptions: () => request('/api/admin/reviewer-exceptions'),
  reconcileReviewerExceptions: (storeCode = '') => request('/api/admin/reviewer-exceptions/reconcile', {
    method: 'POST',
    body: storeCode ? { storeCode } : {},
  }),
  assignLeadershipRoles: ({ roleCode, scopeId, employeeKeys, reason }) => request('/api/admin/leadership-assignments', {
    method: 'POST',
    body: { roleCode, scopeId, employeeKeys, reason },
  }),
}

export const conversionApi = {
  getChecklistTemplates: () => request('/api/conversion/checklists'),
  getMyChecklist: () => request('/api/conversion/checklists/mine'),
  getMyDashboard: () => request('/api/conversion/workspace/dashboard'),
  getMyHistory: ({ page = 1 } = {}) => request(`/api/conversion/workspace/history?page=${page}`),
  getMyNotifications: ({ page = 1 } = {}) => request(`/api/conversion/workspace/notifications?page=${page}`),
  markNotificationRead: (notificationId) => request(`/api/conversion/workspace/notifications/${encodeURIComponent(notificationId)}/read`, { method: 'PUT', body: {} }),
  saveMyChecklistDraft: (responses) => request('/api/conversion/checklists/mine/draft', { method: 'PUT', body: { responses } }),
  submitMyChecklist: (responses) => request('/api/conversion/checklists/mine/submit', { method: 'POST', body: { responses } }),
  getDashboardFilters: ({ zone = '', region = '' } = {}) => {
    const query = new URLSearchParams()
    if (zone) query.set('zone', zone)
    if (region) query.set('region', region)
    const qs = query.toString()
    return request(`/api/conversion/dashboard/filters${qs ? `?${qs}` : ''}`)
  },
  getDashboardKpis: (filters = {}) => {
    const query = new URLSearchParams()
    Object.entries(filters).forEach(([k, v]) => {
      if (v) query.set(k, v)
    })
    const qs = query.toString()
    return request(`/api/conversion/dashboard/kpis${qs ? `?${qs}` : ''}`)
  },
  getPendingReviews: (queue) => request(`/api/conversion/checklists/reviews/mine${queue ? `?queue=${encodeURIComponent(queue)}` : ''}`),
  submitReview: (assignmentId, { decision, comment = '', remarks = [], correctedResponses }) => request(`/api/conversion/checklists/reviews/${encodeURIComponent(assignmentId)}`, {
    method: 'POST',
    body: { decision, comment, remarks, ...(correctedResponses ? { correctedResponses } : {}) },
  }),
  getStoreResults: () => request('/api/conversion/checklists/reports/store'),
  getAssociateObservationResults: () => request('/api/conversion/checklists/observations/mine'),
  getOrganisationResults: (filters = {}) => {
    const query = new URLSearchParams()
    Object.entries(filters).forEach(([k, v]) => {
      if (v) query.set(k, v)
    })
    const qs = query.toString()
    return request(`/api/conversion/checklists/reports/organisation${qs ? `?${qs}` : ''}`)
  },
  getScopedResults: (filters = {}) => {
    const query = new URLSearchParams()
    Object.entries(filters).forEach(([k, v]) => {
      if (v) query.set(k, v)
    })
    const qs = query.toString()
    return request(`/api/conversion/checklists/reports/scoped${qs ? `?${qs}` : ''}`)
  },
}
