import express from 'express'
import { isDatabaseConnected } from './config/database.js'
import { createAuthRouter } from './routes/authRoutes.js'
import { createAdminRouter } from './routes/adminRoutes.js'
import { createDevelopmentRouter } from './routes/developmentRoutes.js'
import { createConversionChecklistRouter } from './routes/conversionChecklistRoutes.js'
import { sanitizeClickHouseStatus } from './services/clickHouseService.js'

export function createApp({
  nodeEnv,
  mockAuthEnabled = false,
  sessionIdleMs = 15 * 60 * 1000,
  sessionAbsoluteMs = 8 * 60 * 60 * 1000,
  clickHouseService = { checkConnection: async () => 'not_configured' },
} = {}) {
  if (mockAuthEnabled && nodeEnv !== 'development') {
    throw new Error('Mock authentication may only be enabled when NODE_ENV is development.')
  }

  const app = express()
  app.disable('x-powered-by')
  const devFrontendOrigin = nodeEnv === 'development' ? 'http://127.0.0.1:5173' : null
  app.locals.devFrontendOrigin = mockAuthEnabled ? devFrontendOrigin : null
  app.use((request, response, next) => {
    const origin = request.get('origin')
    const ownOrigin = `http://127.0.0.1:${request.socket.localPort}`
    const allowed = origin && (origin === ownOrigin || (mockAuthEnabled && origin === devFrontendOrigin))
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
    idleMs: sessionIdleMs,
    absoluteMs: sessionAbsoluteMs,
  }))

  app.use('/api/admin', createAdminRouter({
    mockAuthEnabled,
    idleMs: sessionIdleMs,
  }))

  app.use('/api/conversion/checklists', createConversionChecklistRouter({
    mockAuthEnabled,
    idleMs: sessionIdleMs,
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
