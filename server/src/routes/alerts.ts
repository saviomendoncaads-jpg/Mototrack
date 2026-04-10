import { Router } from 'express'
import { prisma } from '../lib/prisma'
import { authenticate } from '../middlewares/auth'
import { getIO } from '../lib/socket'

export const alertsRouter = Router()

// Alerts live for 90 minutes, then expire.
const ALERT_TTL_MS = 90 * 60 * 1000

const VALID_TYPES = new Set([
  'traffic', 'police', 'accident', 'hazard', 'fuel_price',
  'chat', 'map_error', 'place', 'sos', 'road_closed',
])

// ── POST /alerts — report a new alert at caller's location ───────────────────

alertsRouter.post('/', authenticate, async (req, res, next) => {
  try {
    const { type, lat, lng } = req.body as { type?: string; lat?: unknown; lng?: unknown }

    if (!type || !VALID_TYPES.has(type)) {
      return res.status(400).json({ message: 'Invalid alert type' })
    }
    if (typeof lat !== 'number' || typeof lng !== 'number') {
      return res.status(400).json({ message: 'lat and lng must be numbers' })
    }

    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { name: true },
    })
    if (!user) return res.status(404).json({ message: 'User not found' })

    const expiresAt = new Date(Date.now() + ALERT_TTL_MS)
    const alert = await prisma.mapAlert.create({
      data: { type, lat, lng, userId: req.userId, reporterName: user.name, expiresAt },
    })

    const payload = {
      id:           alert.id,
      type:         alert.type,
      lat:          alert.lat,
      lng:          alert.lng,
      reporterName: alert.reporterName,
      createdAt:    alert.createdAt.toISOString(),
      expiresAt:    alert.expiresAt.toISOString(),
    }

    // Broadcast to every connected device in real-time
    getIO().emit('alert:new', payload)

    res.status(201).json(payload)
  } catch (err) {
    next(err)
  }
})

// ── GET /alerts — return all non-expired alerts (for initial map load) ────────

alertsRouter.get('/', authenticate, async (req, res, next) => {
  try {
    const alerts = await prisma.mapAlert.findMany({
      where:   { expiresAt: { gt: new Date() } },
      select:  { id: true, type: true, lat: true, lng: true, reporterName: true, createdAt: true, expiresAt: true },
      orderBy: { createdAt: 'desc' },
      take:    300,
    })
    res.json(alerts)
  } catch (err) {
    next(err)
  }
})
