import nearestPointOnLine from '@turf/nearest-point-on-line'
import { lineString, point } from '@turf/helpers'
import { Router } from 'express'
import { z } from 'zod'
import { authenticate } from '../middlewares/auth'
import { prisma } from '../lib/prisma'

export const tollsRouter = Router()

// ── Admin key middleware — protects the sync endpoint ──────────────────────
function adminKey(req: any, res: any, next: any) {
  const key = req.headers['x-admin-key']
  if (!key || key !== process.env.ADMIN_SYNC_KEY) {
    return res.status(401).json({ message: 'Unauthorized' })
  }
  next()
}

// ─── GET /tolls ─────────────────────────────────────────────────────────────
// Returns all toll booths, optionally filtered by state
tollsRouter.get('/', async (req, res, next) => {
  try {
    const state = typeof req.query.state === 'string' ? req.query.state.toUpperCase() : undefined
    const tolls = await prisma.tollBooth.findMany({
      where: state ? { state } : undefined,
      orderBy: { name: 'asc' },
    })
    return res.json(tolls)
  } catch (err) { next(err) }
})

// ─── GET /tolls/route ────────────────────────────────────────────────────────
// Returns toll booths within 500 m of any route point.
// Query: ?points=lat,lng;lat,lng;...  (semicolon-separated, max 200 points)
tollsRouter.get('/route', async (req, res, next) => {
  try {
    const raw = typeof req.query.points === 'string' ? req.query.points : ''
    const pairs = raw.split(';').slice(0, 200).map(p => {
      const [lat, lng] = p.split(',').map(Number)
      return { lat, lng }
    }).filter(p => !isNaN(p.lat) && !isNaN(p.lng))

    if (pairs.length === 0) return res.json([])

    // Rough bounding box to pre-filter (avoid full-table haversine)
    const lats = pairs.map(p => p.lat)
    const lngs = pairs.map(p => p.lng)
    const minLat = Math.min(...lats) - 0.01
    const maxLat = Math.max(...lats) + 0.01
    const minLng = Math.min(...lngs) - 0.01
    const maxLng = Math.max(...lngs) + 0.01

    const candidates = await prisma.tollBooth.findMany({
      where: {
        lat: { gte: minLat, lte: maxLat },
        lng: { gte: minLng, lte: maxLng },
      },
    })

    // Fine filter: within 300 m of any route point
    const RADIUS_M = 300
    const R = 6371000
    const toRad = (d: number) => (d * Math.PI) / 180

    const nearby = candidates.filter(toll => {
      if (toll.lat == null || toll.lng == null) return false
      return pairs.some(p => {
        const dLat = toRad(toll.lat! - p.lat)
        const dLng = toRad(toll.lng! - p.lng)
        const a = Math.sin(dLat / 2) ** 2
          + Math.cos(toRad(p.lat)) * Math.cos(toRad(toll.lat!)) * Math.sin(dLng / 2) ** 2
        return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) <= RADIUS_M
      })
    })

    return res.json(nearby)
  } catch (err) { next(err) }
})

// ─── POST /tolls/route-cost ──────────────────────────────────────────────────
// Authenticated. Receives route coords, returns toll booths found within 50 m
// of the LineString + a full cost breakdown (fuel + tolls) based on the
// authenticated user's vehicle type, consumption, and fuel price.
// This is the single source of truth for the navigation cost display.
const routeCostSchema = z.object({
  coords: z.array(z.tuple([z.number(), z.number()])).min(2),  // [lng, lat][]
  distanceM: z.number().positive(),
})

tollsRouter.post('/route-cost', authenticate, async (req, res, next) => {
  try {
    const { coords, distanceM } = routeCostSchema.parse(req.body)

    // Fetch user profile (vehicle type + fuel config)
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { vehicleType: true, fuelConsumptionKml: true, fuelPricePerLiter: true },
    })
    if (!user) return res.status(404).json({ message: 'Usuário não encontrado' })

    const vehicleType = user.vehicleType as 'MOTORCYCLE' | 'CAR'
    const isWeekend = [0, 6].includes(new Date().getDay())

    // Build GeoJSON LineString from route coords ([lng, lat] order)
    const routeLine = lineString(coords as [number, number][])

    // Load all toll booths from toll_booths table that have coordinates
    const allBooths = await prisma.tollBooth.findMany({
      where: { lat: { not: null }, lng: { not: null } },
    })

    // Geospatial filter: turf nearestPointOnLine gives exact distance from booth
    // to the route LineString. 500 m radius accounts for approximate DB coordinates.
    const RADIUS_KM = 0.5  // 500 m — robust for approximate coordinates in toll_booths
    const nearbyBooths = allBooths.filter((booth: { name: string; lng: number | null; lat: number | null }) => {
      const pt = point([booth.lng!, booth.lat!])
      const snapped = nearestPointOnLine(routeLine, pt, { units: 'kilometers' })
      const distKm = (snapped.properties.dist as number | undefined) ?? Infinity
      console.log(`[Tolls] ${booth.name} → ${(distKm * 1000).toFixed(0)} m from route`)
      return distKm <= RADIUS_KM
    })

    console.log(`[Tolls] ${allBooths.length} booth(s) in DB, ${nearbyBooths.length} within ${RADIUS_KM * 1000} m of route`)

    // Calculate toll cost using vehicle type + weekend tariff
    const tollBooths = (nearbyBooths as Array<{ id: string; name: string; lat: number; lng: number; priceMoto: number; priceCar: number; priceMotoWeekend: number | null; priceCarWeekend: number | null }>).map(b => {
      const price = vehicleType === 'MOTORCYCLE'
        ? (isWeekend && b.priceMotoWeekend != null ? b.priceMotoWeekend : b.priceMoto)
        : (isWeekend && b.priceCarWeekend  != null ? b.priceCarWeekend  : b.priceCar)
      return { id: b.id, name: b.name, lat: b.lat!, lng: b.lng!, price, isWeekend }
    })

    const tollCost = tollBooths.reduce((sum: number, b: { price: number }) => sum + b.price, 0)

    // Fuel cost is calculated on the mobile using the user's live settings.
    // The server only returns toll data — it is the source of truth for toll costs.
    return res.json({
      vehicleType,
      isWeekend,
      tollBooths,
      tollCost,
    })
  } catch (err) { next(err) }
})

// ─── POST /tolls/sync ────────────────────────────────────────────────────────
// Called by the Python scraper every 15 days.
// Upserts toll booths by slug; only touches rows where a price actually changed.
const syncSchema = z.array(z.object({
  slug:                z.string().min(1),
  name:                z.string().min(1),
  highway:             z.string().optional(),
  concessionaire:      z.string().optional(),
  state:               z.string().length(2).toUpperCase(),
  lat:                 z.number().optional(),
  lng:                 z.number().optional(),
  priceCar:            z.number().positive(),
  priceMoto:           z.number().positive(),
  priceCarWeekend:     z.number().positive().optional(),
  priceMotoWeekend:    z.number().positive().optional(),
  sourceUrl:           z.string().url().optional(),
}))

tollsRouter.post('/sync', adminKey, async (req, res, next) => {
  try {
    const items = syncSchema.parse(req.body)
    const results: Array<{ slug: string; action: 'created' | 'updated' | 'unchanged' }> = []

    for (const item of items) {
      const existing = await prisma.tollBooth.findUnique({ where: { slug: item.slug } })

      if (!existing) {
        await prisma.tollBooth.create({ data: { ...item, lastUpdated: new Date() } })
        results.push({ slug: item.slug, action: 'created' })
        continue
      }

      const priceChanged =
        existing.priceCar          !== item.priceCar       ||
        existing.priceMoto         !== item.priceMoto      ||
        existing.priceCarWeekend   !== (item.priceCarWeekend  ?? null) ||
        existing.priceMotoWeekend  !== (item.priceMotoWeekend ?? null)

      if (priceChanged) {
        await prisma.tollBooth.update({
          where: { slug: item.slug },
          data: {
            priceCar:          item.priceCar,
            priceMoto:         item.priceMoto,
            priceCarWeekend:   item.priceCarWeekend  ?? null,
            priceMotoWeekend:  item.priceMotoWeekend ?? null,
            lastUpdated:       new Date(),
          },
        })
        results.push({ slug: item.slug, action: 'updated' })
      } else {
        results.push({ slug: item.slug, action: 'unchanged' })
      }
    }

    return res.json({ synced: results.length, results })
  } catch (err) { next(err) }
})
