import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../lib/prisma'

export const maintenancesRouter = Router()

const createMaintenanceSchema = z.object({
  motorcycleId: z.string().uuid(),
  description: z.string().min(1),
  mileage: z.number().int().min(0),
  cost: z.number().min(0).optional(),
  date: z.coerce.date(),
})

maintenancesRouter.post('/', async (req, res, next) => {
  try {
    const data = createMaintenanceSchema.parse(req.body)

    const maintenance = await prisma.maintenance.create({ data })
    return res.status(201).json(maintenance)
  } catch (err) {
    next(err)
  }
})

maintenancesRouter.get('/motorcycle/:motorcycleId', async (req, res, next) => {
  try {
    const maintenances = await prisma.maintenance.findMany({
      where: { motorcycleId: req.params.motorcycleId },
      orderBy: { date: 'desc' },
    })

    return res.json(maintenances)
  } catch (err) {
    next(err)
  }
})

maintenancesRouter.delete('/:id', async (req, res, next) => {
  try {
    await prisma.maintenance.delete({ where: { id: req.params.id } })
    return res.status(204).send()
  } catch (err) {
    next(err)
  }
})
