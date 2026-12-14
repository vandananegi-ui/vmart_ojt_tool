import { promisify } from 'node:util'
import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'

const scrypt = promisify(scryptCallback)
const scryptOptions = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }

export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 1024) {
    throw new Error('Password must be between 12 and 1024 characters.')
  }
  const salt = randomBytes(16)
  const hash = await scrypt(password, salt, 64, scryptOptions)
  return `scrypt$${scryptOptions.N}$${scryptOptions.r}$${scryptOptions.p}$${salt.toString('base64url')}$${hash.toString('base64url')}`
}

export async function verifyPassword(password, encodedHash) {
  if (typeof password !== 'string' || typeof encodedHash !== 'string') return false
  const parts = encodedHash.split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt'
    || parts[1] !== String(scryptOptions.N)
    || parts[2] !== String(scryptOptions.r)
    || parts[3] !== String(scryptOptions.p)) return false

  try {
    const salt = Buffer.from(parts[4], 'base64url')
    const expected = Buffer.from(parts[5], 'base64url')
    if (salt.length !== 16 || expected.length !== 64) return false
    const actual = await scrypt(password, salt, expected.length, scryptOptions)
    return timingSafeEqual(actual, expected)
  } catch {
    return false
  }
}
