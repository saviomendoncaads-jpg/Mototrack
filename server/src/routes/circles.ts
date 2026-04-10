import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../lib/prisma'
import { authenticate } from '../middlewares/auth'

export const circlesRouter = Router()

circlesRouter.use(authenticate)

// ─── Helpers ─────────────────────────────────────────────────────────────────

function generateInviteCode(): string {
  return Math.random().toString(36).substring(2, 8).toUpperCase()
}

async function assertMember(circleId: string, userId: string): Promise<void> {
  const circle = await prisma.circle.findUnique({ where: { id: circleId } })
  if (!circle) throw Object.assign(new Error('Circle not found'), { status: 404 })

  const isMember =
    circle.ownerId === userId ||
    !!(await prisma.circleMember.findFirst({ where: { circleId, userId } }))

  if (!isMember) throw Object.assign(new Error('Forbidden'), { status: 403 })
}

// ─── Circles CRUD ─────────────────────────────────────────────────────────────

/** POST /circles — create a circle */
circlesRouter.post('/', async (req, res, next) => {
  try {
    const { name } = z.object({ name: z.string().min(1).max(60) }).parse(req.body)

    let inviteCode: string
    do {
      inviteCode = generateInviteCode()
    } while (await prisma.circle.findUnique({ where: { inviteCode } }))

    const circle = await prisma.circle.create({
      data: { name, inviteCode, ownerId: req.userId },
    })

    res.status(201).json(circle)
  } catch (err) {
    next(err)
  }
})

/** POST /circles/join — join via invite code */
circlesRouter.post('/join', async (req, res, next) => {
  try {
    const { inviteCode } = z
      .object({ inviteCode: z.string().length(6) })
      .parse(req.body)

    const circle = await prisma.circle.findUnique({ where: { inviteCode } })
    if (!circle) return res.status(404).json({ message: 'Invalid invite code' })

    if (circle.ownerId === req.userId) {
      return res.status(400).json({ message: 'You already own this circle' })
    }

    const existing = await prisma.circleMember.findFirst({
      where: { circleId: circle.id, userId: req.userId },
    })
    if (existing) return res.status(400).json({ message: 'Already a member' })

    await prisma.circleMember.create({
      data: { circleId: circle.id, userId: req.userId },
    })

    res.json(circle)
  } catch (err) {
    next(err)
  }
})

/** GET /circles — list circles the user belongs to */
circlesRouter.get('/', async (req, res, next) => {
  try {
    const [owned, memberships] = await Promise.all([
      prisma.circle.findMany({
        where: { ownerId: req.userId },
        include: { _count: { select: { members: true } } },
      }),
      prisma.circleMember.findMany({
        where: { userId: req.userId },
        include: {
          circle: { include: { _count: { select: { members: true } } } },
        },
      }),
    ])

    const circles = [
      ...owned.map((c) => ({ ...c, role: 'owner' })),
      ...memberships.map((m) => ({ ...m.circle, role: 'member' })),
    ]

    res.json(circles)
  } catch (err) {
    next(err)
  }
})

/** GET /circles/:id — get circle detail with members */
circlesRouter.get('/:id', async (req, res, next) => {
  try {
    await assertMember(req.params.id, req.userId)

    const circle = await prisma.circle.findUnique({
      where: { id: req.params.id },
      include: {
        members: {
          include: {
            user: {
              select: {
                id: true,
                name: true,
                email: true,
                avatarUrl: true,
                vehicleType: true,
                plate: true,
              },
            },
          },
        },
        geofences: true,
        owner: {
          select: {
            id: true,
            name: true,
            email: true,
            avatarUrl: true,
            vehicleType: true,
            plate: true,
          },
        },
      },
    })

    res.json(circle)
  } catch (err) {
    next(err)
  }
})

/** DELETE /circles/:id — delete circle (owner only) */
circlesRouter.delete('/:id', async (req, res, next) => {
  try {
    const circle = await prisma.circle.findUnique({ where: { id: req.params.id } })
    if (!circle) return res.status(404).json({ message: 'Circle not found' })
    if (circle.ownerId !== req.userId)
      return res.status(403).json({ message: 'Only the owner can delete a circle' })

    await prisma.circle.delete({ where: { id: req.params.id } })
    res.status(204).end()
  } catch (err) {
    next(err)
  }
})

/** DELETE /circles/:id/leave — leave a circle (member only) */
circlesRouter.delete('/:id/leave', async (req, res, next) => {
  try {
    const circle = await prisma.circle.findUnique({ where: { id: req.params.id } })
    if (!circle) return res.status(404).json({ message: 'Circle not found' })
    if (circle.ownerId === req.userId)
      return res.status(400).json({ message: 'Owner cannot leave — delete the circle instead' })

    await prisma.circleMember.deleteMany({
      where: { circleId: req.params.id, userId: req.userId },
    })
    res.status(204).end()
  } catch (err) {
    next(err)
  }
})

// ─── Geofences ────────────────────────────────────────────────────────────────

/** POST /circles/:id/geofences */
circlesRouter.post('/:id/geofences', async (req, res, next) => {
  try {
    await assertMember(req.params.id, req.userId)

    const schema = z.object({
      name: z.string().min(1).max(80),
      lat: z.number(),
      lng: z.number(),
      radiusM: z.number().positive(),
    })
    const data = schema.parse(req.body)

    const geofence = await prisma.geofence.create({
      data: { ...data, circleId: req.params.id, createdById: req.userId },
    })

    res.status(201).json(geofence)
  } catch (err) {
    next(err)
  }
})

/** GET /circles/:id/geofences */
circlesRouter.get('/:id/geofences', async (req, res, next) => {
  try {
    await assertMember(req.params.id, req.userId)
    const geofences = await prisma.geofence.findMany({
      where: { circleId: req.params.id },
    })
    res.json(geofences)
  } catch (err) {
    next(err)
  }
})

/** DELETE /circles/:id/geofences/:gfId */
circlesRouter.delete('/:id/geofences/:gfId', async (req, res, next) => {
  try {
    await assertMember(req.params.id, req.userId)
    await prisma.geofence.deleteMany({
      where: { id: req.params.gfId, circleId: req.params.id },
    })
    res.status(204).end()
  } catch (err) {
    next(err)
  }
})

// ─── Location history ─────────────────────────────────────────────────────────

/** GET /circles/:id/members/:userId/history?days=7 */
circlesRouter.get('/:id/members/:memberId/history', async (req, res, next) => {
  try {
    await assertMember(req.params.id, req.userId)

    const days = Math.min(Number(req.query.days ?? 7), 30)
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000)

    const history = await prisma.locationHistory.findMany({
      where: { userId: req.params.memberId, timestamp: { gte: since } },
      orderBy: { timestamp: 'asc' },
      select: { lat: true, lng: true, heading: true, speed: true, timestamp: true },
    })

    res.json(history)
  } catch (err) {
    next(err)
  }
})

// ─── Push token registration ──────────────────────────────────────────────────

/** POST /circles/push-token */
circlesRouter.post('/push-token', async (req, res, next) => {
  try {
    const { token } = z.object({ token: z.string().min(1) }).parse(req.body)

    await prisma.pushToken.upsert({
      where: { token },
      update: { userId: req.userId },
      create: { token, userId: req.userId },
    })

    res.status(204).end()
  } catch (err) {
    next(err)
  }
})
