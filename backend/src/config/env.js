import dotenv from 'dotenv'

dotenv.config()

export function resolveMockAuthEnabled(nodeEnv, mockAuthEnabledValue = 'false') {
  if (!['true', 'false'].includes(mockAuthEnabledValue)) {
    throw new Error('MOCK_AUTH_ENABLED must be either true or false.')
  }
  const enabled = mockAuthEnabledValue === 'true'
  if (enabled && nodeEnv !== 'development') {
    throw new Error('Mock authentication may only be enabled when NODE_ENV is development.')
  }

  return enabled
}

export function resolveStandaloneAuthConfig(nodeEnv, enabledValue = 'false', frontendOriginValue = '') {
  if (!['true', 'false'].includes(enabledValue)) {
    throw new Error('STANDALONE_AUTH_ENABLED must be either true or false.')
  }
  const enabled = enabledValue === 'true'
  const originValue = typeof frontendOriginValue === 'string' ? frontendOriginValue.trim() : ''
  if (!enabled) {
    if (nodeEnv === 'production') {
      throw new Error('STANDALONE_AUTH_ENABLED must be true when NODE_ENV is production.')
    }
    return Object.freeze({ enabled: false, frontendOrigin: null })
  }
  if (originValue) {
    let parsedOrigin
    try {
      parsedOrigin = new URL(originValue)
    } catch {
      throw new Error('FRONTEND_ORIGIN must be a valid HTTP or HTTPS origin.')
    }
    if (!['http:', 'https:'].includes(parsedOrigin.protocol)
      || parsedOrigin.username || parsedOrigin.password || parsedOrigin.pathname !== '/'
      || parsedOrigin.search || parsedOrigin.hash) {
      throw new Error('FRONTEND_ORIGIN must contain only an HTTP or HTTPS origin.')
    }
    if (nodeEnv === 'production' && parsedOrigin.protocol !== 'https:') {
      throw new Error('FRONTEND_ORIGIN must use HTTPS when NODE_ENV is production.')
    }
  } else if (nodeEnv === 'production') {
    throw new Error('FRONTEND_ORIGIN must be configured for standalone authentication in production.')
  }
  return Object.freeze({ enabled: true, frontendOrigin: originValue || null })
}

export function resolveClickHouseConfig(environment = process.env) {
  const urlValue = typeof environment.CLICKHOUSE_URL === 'string' ? environment.CLICKHOUSE_URL.trim() : ''
  const userValue = typeof environment.CLICKHOUSE_USER === 'string' ? environment.CLICKHOUSE_USER.trim() : ''
  const passwordValue = typeof environment.CLICKHOUSE_PASSWORD === 'string' ? environment.CLICKHOUSE_PASSWORD : ''
  const databaseValue = typeof environment.CLICKHOUSE_DATABASE === 'string' ? environment.CLICKHOUSE_DATABASE.trim() : ''
  const hasConnectionSettings = Boolean(urlValue || userValue || passwordValue)

  if (!hasConnectionSettings) return null
  if (!urlValue || !userValue || !passwordValue || !databaseValue) {
    return null
  }

  const rawTimeout = environment.CLICKHOUSE_REQUEST_TIMEOUT_MS
  const requestTimeoutMs = rawTimeout === undefined || rawTimeout === '' ? 2000 : Number(rawTimeout)
  if (!Number.isInteger(requestTimeoutMs) || requestTimeoutMs < 100 || requestTimeoutMs > 10000) {
    throw new Error('CLICKHOUSE_REQUEST_TIMEOUT_MS must be an integer from 100 to 10000.')
  }

  let parsedUrl
  try {
    parsedUrl = new URL(urlValue)
  } catch {
    throw new Error('CLICKHOUSE_URL must be a valid HTTP or HTTPS URL without embedded credentials.')
  }
  if (!['http:', 'https:'].includes(parsedUrl.protocol)
    || parsedUrl.username || parsedUrl.password || parsedUrl.search || parsedUrl.hash) {
    throw new Error('CLICKHOUSE_URL must be a valid HTTP or HTTPS URL without embedded credentials or query parameters.')
  }

  return Object.freeze({
    url: urlValue,
    username: userValue,
    password: passwordValue,
    database: databaseValue,
    requestTimeoutMs,
  })
}

const port = Number(process.env.PORT)
const nodeEnv = process.env.NODE_ENV

if (!process.env.MONGODB_URI) {
  throw new Error('MONGODB_URI is required.')
}

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535.')
}

export const config = Object.freeze({
  mongodbUri: process.env.MONGODB_URI,
  port,
  host: '127.0.0.1',
  nodeEnv,
  mockAuthEnabled: resolveMockAuthEnabled(nodeEnv, process.env.MOCK_AUTH_ENABLED ?? 'false'),
  standaloneAuth: resolveStandaloneAuthConfig(nodeEnv, process.env.STANDALONE_AUTH_ENABLED ?? 'false', process.env.FRONTEND_ORIGIN ?? ''),
  clickhouse: resolveClickHouseConfig(process.env),
  sessionIdleMinutes: Number(process.env.SESSION_IDLE_MINUTES ?? 15),
  sessionAbsoluteHours: Number(process.env.SESSION_ABSOLUTE_HOURS ?? 8),
})

if (!Number.isFinite(config.sessionIdleMinutes) || config.sessionIdleMinutes <= 0) {
  throw new Error('SESSION_IDLE_MINUTES must be a positive number.')
}

if (!Number.isFinite(config.sessionAbsoluteHours) || config.sessionAbsoluteHours <= 0) {
  throw new Error('SESSION_ABSOLUTE_HOURS must be a positive number.')
}
