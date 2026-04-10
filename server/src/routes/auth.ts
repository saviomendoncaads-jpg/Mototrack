import bcrypt from 'bcryptjs'
import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../lib/prisma'
import {
  REFRESH_TOKEN_TTL_MS,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../lib/jwt'
import { authenticate } from '../middlewares/auth'

export const authRouter = Router()

// ─── Schemas ─────────────────────────────────────────────────────────────────

const registerSchema = z.object({
  name: z.string().min(2, 'Nome deve ter ao menos 2 caracteres'),
  email: z.string().email('E-mail inválido'),
  phone: z
    .string()
    .regex(/^\+?[\d\s\-()]{10,15}$/, 'Telefone inválido')
    .optional(),
  password: z.string().min(6, 'Senha deve ter ao menos 6 caracteres'),
  vehicleType: z.enum(['MOTORCYCLE', 'CAR']).default('MOTORCYCLE'),
  plate: z.string().min(7).max(8).optional(),
})

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
})

const refreshSchema = z.object({
  refreshToken: z.string().min(1),
})

// ─── Helpers ─────────────────────────────────────────────────────────────────

const USER_PUBLIC_SELECT = {
  id: true,
  name: true,
  email: true,
  phone: true,
  avatarUrl: true,
  vehicleType: true,
  plate: true,
  fuelConsumptionKml: true,
  fuelPricePerLiter: true,
  createdAt: true,
} as const

async function createRefreshTokenRecord(userId: string) {
  const token = signRefreshToken(userId)
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS)

  await prisma.refreshToken.create({ data: { token, userId, expiresAt } })

  return token
}

// ─── POST /auth/register ─────────────────────────────────────────────────────

authRouter.post('/register', async (req, res, next) => {
  try {
    const { name, email, phone, password, vehicleType, plate } =
      registerSchema.parse(req.body)

    const existing = await prisma.user.findUnique({ where: { email } })
    if (existing) {
      return res.status(409).json({ message: 'E-mail já cadastrado' })
    }

    const hashedPassword = await bcrypt.hash(password, 10)

    const user = await prisma.user.create({
      data: { name, email, phone, password: hashedPassword, vehicleType, plate },
      select: USER_PUBLIC_SELECT,
    })

    const [accessToken, refreshToken] = await Promise.all([
      signAccessToken(user.id),
      createRefreshTokenRecord(user.id),
    ])

    return res.status(201).json({ user, accessToken, refreshToken })
  } catch (err) {
    next(err)
  }
})

// ─── POST /auth/login ─────────────────────────────────────────────────────────

authRouter.post('/login', async (req, res, next) => {
  try {
    const { email, password } = loginSchema.parse(req.body)

    const user = await prisma.user.findUnique({ where: { email } })
    if (!user) {
      return res.status(401).json({ message: 'Credenciais inválidas' })
    }

    if (!user.password || !await bcrypt.compare(password, user.password)) {
      return res.status(401).json({ message: 'Credenciais inválidas' })
    }

    const [accessToken, refreshToken] = await Promise.all([
      signAccessToken(user.id),
      createRefreshTokenRecord(user.id),
    ])

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { password: _pw, ...publicUser } = user

    return res.json({ user: publicUser, accessToken, refreshToken })
  } catch (err) {
    next(err)
  }
})

// ─── POST /auth/refresh ───────────────────────────────────────────────────────

authRouter.post('/refresh', async (req, res, next) => {
  try {
    const { refreshToken } = refreshSchema.parse(req.body)

    const stored = await prisma.refreshToken.findUnique({
      where: { token: refreshToken },
    })

    if (!stored || stored.expiresAt < new Date()) {
      return res.status(401).json({ message: 'Refresh token inválido ou expirado' })
    }

    // Verify signature
    const payload = verifyRefreshToken(refreshToken)

    // Rotate: delete old, issue new
    await prisma.refreshToken.delete({ where: { id: stored.id } })

    const [newAccessToken, newRefreshToken] = await Promise.all([
      signAccessToken(payload.sub),
      createRefreshTokenRecord(payload.sub),
    ])

    return res.json({ accessToken: newAccessToken, refreshToken: newRefreshToken })
  } catch (err) {
    next(err)
  }
})

// ─── POST /auth/logout ────────────────────────────────────────────────────────

authRouter.post('/logout', authenticate, async (req, res, next) => {
  try {
    const { refreshToken } = refreshSchema.parse(req.body)

    await prisma.refreshToken.deleteMany({
      where: { token: refreshToken, userId: req.userId },
    })

    return res.status(204).send()
  } catch (err) {
    next(err)
  }
})
