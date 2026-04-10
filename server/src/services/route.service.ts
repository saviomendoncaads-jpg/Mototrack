import { prisma } from '../lib/prisma'

interface PointPayload {
  lat: number
  lng: number
  heading?: number
  speed?: number
  altitude?: number
  timestamp: Date
}

// Per-route in-memory buffer — flushed to DB on endRoute / disconnect
const routeBuffers = new Map<string, PointPayload[]>()

export async function startRoute(userId: string): Promise<string> {
  const route = await prisma.route.create({
    data: { userId, startedAt: new Date() },
  })
  routeBuffers.set(route.id, [])
  return route.id
}

export function bufferPoint(routeId: string, point: PointPayload): void {
  routeBuffers.get(routeId)?.push(point)
}

export async function endRoute(routeId: string): Promise<void> {
  const points = routeBuffers.get(routeId) ?? []
  routeBuffers.delete(routeId)

  if (points.length < 2) {
    // Not worth saving a route with fewer than 2 points
    await prisma.route.delete({ where: { id: routeId } }).catch(() => null)
    return
  }

  const distanceKm = calcTotalDistanceKm(points)

  await prisma.$transaction([
    prisma.routePoint.createMany({
      data: points.map((p) => ({ routeId, ...p })),
    }),
    prisma.route.update({
      where: { id: routeId },
      data: { endedAt: new Date(), distanceKm },
    }),
  ])
}

// ─── Haversine (local copy to keep service self-contained) ────────────────────

function calcTotalDistanceKm(points: PointPayload[]): number {
  let total = 0
  for (let i = 1; i < points.length; i++) {
    total += haversineKm(
      points[i - 1].lat,
      points[i - 1].lng,
      points[i].lat,
      points[i].lng,
    )
  }
  return Math.round(total * 1000) / 1000 // 3 decimal places
}

function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6371
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLng = ((lng2 - lng1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}
