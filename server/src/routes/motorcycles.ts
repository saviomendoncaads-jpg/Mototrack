import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../lib/prisma'

export const motorcyclesRouter = Router()

const createMotorcycleSchema = z.object({
  brand: z.string().min(1),
  model: z.string().min(1),
  year: z.number().int().min(1900).max(new Date().getFullYear() + 1),
  plate: z.string().min(7).max(8),
  userId: z.string().uuid(),
})

motorcyclesRouter.post('/', async (req, res, next) => {
  try {
    const data = createMotorcycleSchema.parse(req.body)

    const motorcycle = await prisma.motorcycle.create({ data })
    return res.status(201).json(motorcycle)
  } catch (err) {
    next(err)
  }
})

motorcyclesRouter.get('/user/:userId', async (req, res, next) => {
  try {
    const motorcycles = await prisma.motorcycle.findMany({
      where: { userId: req.params.userId },
      orderBy: { createdAt: 'desc' },
    })

    return res.json(motorcycles)
  } catch (err) {
    next(err)
  }
})

motorcyclesRouter.get('/:id', async (req, res, next) => {
  try {
    const motorcycle = await prisma.motorcycle.findUnique({
      where: { id: req.params.id },
      include: { maintenances: { orderBy: { date: 'desc' } } },
    })

    if (!motorcycle) return res.status(404).json({ message: 'Motorcycle not found' })

    return res.json(motorcycle)
  } catch (err) {
    next(err)
  }
})

motorcyclesRouter.delete('/:id', async (req, res, next) => {
  try {
    await prisma.motorcycle.delete({ where: { id: req.params.id } })
    return res.status(204).send()
  } catch (err) {
    next(err)
  }
})
