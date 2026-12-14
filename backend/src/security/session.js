import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import AuthSession from '../models/AuthSession.js'

export const SESSION_COOKIE = 'vmart_dev_session'
export const CSRF_COOKIE = 'vmart_dev_csrf'
export const SECURE_SESSION_COOKIE = '__Host-vmart_session'
export const SECURE_CSRF_COOKIE = '__Host-vmart_csrf'

export function sessionCookieNames(secure) {
  return secure
    ? { session: SECURE_SESSION_COOKIE, csrf: SECURE_CSRF_COOKIE }
    : { session: SESSION_COOKIE, csrf: CSRF_COOKIE }
}

export function hashValue(value) {
  return createHash('sha256').update(value).digest('hex')
}

export function cookieValue(request, cookieName) {
  const prefix = `${cookieName}=`
  const pair = (request.headers.cookie ?? '').split(';').map((part) => part.trim()).find((part) => part.startsWith(prefix))
  if (!pair) return null
  try {
    return decodeURIComponent(pair.slice(prefix.length))
  } catch {
    return null
  }
}

function appendCookie(response, name, value, { httpOnly, maxAgeSeconds, secure }) {
  const attributes = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
    `SameSite=${secure ? 'None' : 'Strict'}`,
  ]
  if (httpOnly) attributes.push('HttpOnly')
  if (secure) attributes.push('Secure')
  response.append('Set-Cookie', attributes.join('; '))
}

export function setSessionCookies(response, { sessionToken, csrfToken, maxAgeSeconds, secure = false }) {
  const names = sessionCookieNames(secure)
  appendCookie(response, names.session, sessionToken, { httpOnly: true, maxAgeSeconds, secure })
  appendCookie(response, names.csrf, csrfToken, { httpOnly: false, maxAgeSeconds, secure })
}

export function clearSessionCookies(response, { secure = false } = {}) {
  const names = sessionCookieNames(secure)
  appendCookie(response, names.session, '', { httpOnly: true, maxAgeSeconds: 0, secure })
  appendCookie(response, names.csrf, '', { httpOnly: false, maxAgeSeconds: 0, secure })
}

export async function createSession({ user, now = new Date(), idleMs, absoluteMs, authenticationMethod = 'development-mock' }) {
  const sessionToken = randomBytes(32).toString('base64url')
  const csrfToken = randomBytes(32).toString('base64url')
  const idleExpiresAt = new Date(now.getTime() + idleMs)
  const absoluteExpiresAt = new Date(now.getTime() + absoluteMs)
  const expiresAt = new Date(Math.min(idleExpiresAt.getTime(), absoluteExpiresAt.getTime()))

  const session = await AuthSession.create({
    tokenHash: hashValue(sessionToken),
    csrfTokenHash: hashValue(csrfToken),
    userId: user._id,
    employeeKey: user.employeeKey,
    authorizationVersion: user.authorizationVersion,
    authenticationMethod,
    issuedAt: now,
    lastSeenAt: now,
    idleExpiresAt,
    absoluteExpiresAt,
    expiresAt,
  })

  return { session, sessionToken, csrfToken, expiresAt }
}

export function csrfTokenMatches(presented, storedHash) {
  if (typeof presented !== 'string' || !storedHash) return false
  const presentedHash = Buffer.from(hashValue(presented), 'hex')
  const expectedHash = Buffer.from(storedHash, 'hex')
  return presentedHash.length === expectedHash.length && timingSafeEqual(presentedHash, expectedHash)
}

export async function touchSession(session, { now = new Date(), idleMs }) {
  const idleExpiresAt = new Date(Math.min(now.getTime() + idleMs, session.absoluteExpiresAt.getTime()))
  session.lastSeenAt = now
  session.idleExpiresAt = idleExpiresAt
  session.expiresAt = idleExpiresAt
  await session.save()
  return idleExpiresAt
}
