import jwt from 'jsonwebtoken'

const ACCESS_SECRET = process.env.JWT_SECRET ?? 'dev_access_secret'
const REFRESH_SECRET = process.env.JWT_REFRESH_SECRET ?? 'dev_refresh_secret'

export const ACCESS_TOKEN_TTL = '15m'
export const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000 // 7 days in ms

export interface TokenPayload {
  sub: string // userId
}

export function signAccessToken(userId: string): string {
  return jwt.sign({ sub: userId } as TokenPayload, ACCESS_SECRET, {
    expiresIn: ACCESS_TOKEN_TTL,
  })
}

export function verifyAccessToken(token: string): TokenPayload {
  return jwt.verify(token, ACCESS_SECRET) as TokenPayload
}

export function signRefreshToken(userId: string): string {
  return jwt.sign({ sub: userId } as TokenPayload, REFRESH_SECRET, {
    expiresIn: '7d',
  })
}

export function verifyRefreshToken(token: string): TokenPayload {
  return jwt.verify(token, REFRESH_SECRET) as TokenPayload
}
