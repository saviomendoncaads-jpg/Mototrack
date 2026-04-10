import { Router } from 'express'
import { prisma } from '../lib/prisma'
import { authenticate } from '../middlewares/auth'

export const routesRouter = Router()

routesRouter.use(authenticate)

// GET /routes — list authenticated user's routes
routesRouter.get('/', async (req, res, next) => {
  try {
    const routes = await prisma.route.findMany({
      where: { userId: req.userId, endedAt: { not: null } },
      orderBy: { startedAt: 'desc' },
      select: {
        id: true,
        startedAt: true,
        endedAt: true,
        distanceKm: true,
        _count: { select: { points: true } },
      },
    })
    return res.json(routes)
  } catch (err) {
    next(err)
  }
})

// GET /routes/:id — route detail with all points (for replay / map display)
routesRouter.get('/:id', async (req, res, next) => {
  try {
    const route = await prisma.route.findFirst({
      where: { id: req.params.id, userId: req.userId },
      include: {
        points: {
          orderBy: { timestamp: 'asc' },
          select: { lat: true, lng: true, heading: true, speed: true, timestamp: true },
        },
      },
    })
    if (!route) return res.status(404).json({ message: 'Route not found' })
    return res.json(route)
  } catch (err) {
    next(err)
  }
})

// DELETE /routes/:id
routesRouter.delete('/:id', async (req, res, next) => {
  try {
    const deleted = await prisma.route.deleteMany({
      where: { id: req.params.id, userId: req.userId },
    })
    if (deleted.count === 0) return res.status(404).json({ message: 'Route not found' })
    return res.status(204).send()
  } catch (err) {
    next(err)
  }
})
