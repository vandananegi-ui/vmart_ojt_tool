import express from 'express'
import { isDatabaseConnected } from './config/database.js'
import { createAuthRouter } from './routes/authRoutes.js'
import { createAdminRouter } from './routes/adminRoutes.js'
import { createDevelopmentRouter } from './routes/developmentRoutes.js'
import { createConversionChecklistRouter, createConversionDashboardRouter } from './routes/conversionChecklistRoutes.js'
import { createConversionWorkspaceRouter } from './routes/conversionWorkspaceRoutes.js'
import { createOjtAdminRouter } from './routes/ojtAdminRoutes.js'
import { sanitizeClickHouseStatus } from './services/clickHouseService.js'

export function createApp({
  nodeEnv,
  mockAuthEnabled = false,
  standaloneAuthEnabled = false,
  frontendOrigin = null,
  sessionIdleMs = 15 * 60 * 1000,
  sessionAbsoluteMs = 8 * 60 * 60 * 1000,
  clickHouseService = { checkConnection: async () => 'not_configured' },
} = {}) {
  if (mockAuthEnabled && nodeEnv !== 'development') {
    throw new Error('Mock authentication may only be enabled when NODE_ENV is development.')
  }
  if (nodeEnv === 'production' && !standaloneAuthEnabled) {
    throw new Error('Standalone authentication must be enabled when NODE_ENV is production.')
  }
  if (standaloneAuthEnabled && nodeEnv === 'production' && !frontendOrigin) {
    throw new Error('FRONTEND_ORIGIN must be configured for standalone authentication in production.')
  }
  const secureAuthCookies = nodeEnv === 'production'

  const app = express()
  app.disable('x-powered-by')
  const devFrontendOrigin = nodeEnv === 'development' ? 'http://127.0.0.1:5173' : null
  app.locals.devFrontendOrigin = (mockAuthEnabled || standaloneAuthEnabled) ? devFrontendOrigin : null
  app.locals.frontendOrigin = frontendOrigin
  app.locals.secureAuthCookies = secureAuthCookies
  app.use((request, response, next) => {
    const origin = request.get('origin')
    const ownOrigin = `http://127.0.0.1:${request.socket.localPort}`
    const allowed = origin && (origin === ownOrigin
      || (mockAuthEnabled && origin === devFrontendOrigin)
      || (standaloneAuthEnabled && (origin === frontendOrigin
        || (!frontendOrigin && nodeEnv === 'development' && origin === devFrontendOrigin))))
    if (origin && allowed) {
      response.setHeader('Access-Control-Allow-Origin', origin)
      response.setHeader('Access-Control-Allow-Credentials', 'true')
      response.setHeader('Vary', 'Origin')
      if (request.method === 'OPTIONS') {
        response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS')
        response.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token')
        response.status(204).end()
        return
      }
    } else if (origin) {
      response.status(403).json({ error: 'Origin not allowed.' })
      return
    }
    next()
  })
  app.use(express.json({ limit: '32kb', strict: true }))

  app.get('/api/health', async (_request, response) => {
    const mongodbConnected = isDatabaseConnected()
    let clickHouseStatus = 'disconnected'
    try {
      clickHouseStatus = sanitizeClickHouseStatus(await clickHouseService.checkConnection())
    } catch {
      clickHouseStatus = 'disconnected'
    }
    response.status(mongodbConnected ? 200 : 503).json({
      api: 'running',
      mongodb: {
        connected: mongodbConnected,
        status: mongodbConnected ? 'connected' : 'disconnected',
      },
      clickhouse: { status: clickHouseStatus },
    })
  })

  app.use('/api/auth', createAuthRouter({
    mockAuthEnabled,
    standaloneAuthEnabled,
    idleMs: sessionIdleMs,
    absoluteMs: sessionAbsoluteMs,
    secureCookies: secureAuthCookies,
    frontendOrigin: standaloneAuthEnabled ? (frontendOrigin || devFrontendOrigin) : null,
    clickHouseService,
  }))

  app.use('/api/admin', createAdminRouter({
    mockAuthEnabled: mockAuthEnabled || standaloneAuthEnabled,
    standaloneAuthEnabled,
    idleMs: sessionIdleMs,
    secureCookies: secureAuthCookies,
    clickHouseService,
  }))

  app.use('/api/admin/ojt', createOjtAdminRouter({
    mockAuthEnabled: mockAuthEnabled || standaloneAuthEnabled,
    idleMs: sessionIdleMs,
    secureCookies: secureAuthCookies,
  }))

  app.use('/api/conversion/checklists', createConversionChecklistRouter({
    mockAuthEnabled: mockAuthEnabled || standaloneAuthEnabled,
    idleMs: sessionIdleMs,
    secureCookies: secureAuthCookies,
    clickHouseService,
  }))

  app.use('/api/conversion/dashboard', createConversionDashboardRouter({
    mockAuthEnabled: mockAuthEnabled || standaloneAuthEnabled,
    idleMs: sessionIdleMs,
    secureCookies: secureAuthCookies,
    clickHouseService,
  }))

  app.use('/api/conversion/workspace', createConversionWorkspaceRouter({
    mockAuthEnabled: mockAuthEnabled || standaloneAuthEnabled,
    idleMs: sessionIdleMs,
    secureCookies: secureAuthCookies,
  }))

  if (mockAuthEnabled) {
    app.use('/api/dev', createDevelopmentRouter({ idleMs: sessionIdleMs }))
  } else {
    app.use('/api/dev', (_request, response) => response.status(404).json({ error: 'Not found.' }))
  }

  app.use((error, _request, response, _next) => {
    const status = error?.type === 'entity.parse.failed' ? 400 : 500
    response.status(status).json({ error: status === 400 ? 'Invalid request body.' : 'Internal server error.' })
  })

  return app
}
