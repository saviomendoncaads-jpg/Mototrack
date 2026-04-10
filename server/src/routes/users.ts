import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../lib/prisma'
import { authenticate } from '../middlewares/auth'

export const usersRouter = Router()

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
  homeLat: true,
  homeLng: true,
  createdAt: true,
  updatedAt: true,
} as const

const updateProfileSchema = z.object({
  name: z.string().min(2).optional(),
  phone: z
    .string()
    .regex(/^\+?[\d\s\-()]{10,15}$/, 'Telefone inválido')
    .optional(),
  avatarUrl: z.string().url().optional(),
  vehicleType: z.enum(['MOTORCYCLE', 'CAR']).optional(),
  plate: z.string().min(7).max(8).optional(),
  fuelConsumptionKml: z.number().positive('Consumo deve ser positivo').optional(),
  fuelPricePerLiter: z.number().positive('Preço deve ser positivo').optional(),
  homeLat: z.number().min(-90).max(90).optional(),
  homeLng: z.number().min(-180).max(180).optional(),
})

// GET /users/me — retorna o perfil do usuário autenticado
usersRouter.get('/me', authenticate, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: USER_PUBLIC_SELECT,
    })

    if (!user) return res.status(404).json({ message: 'Usuário não encontrado' })

    return res.json(user)
  } catch (err) {
    next(err)
  }
})

// PATCH /users/me — atualiza o perfil do usuário autenticado
usersRouter.patch('/me', authenticate, async (req, res, next) => {
  try {
    const data = updateProfileSchema.parse(req.body)

    const user = await prisma.user.update({
      where: { id: req.userId },
      data,
      select: USER_PUBLIC_SELECT,
    })

    return res.json(user)
  } catch (err) {
    next(err)
  }
})
