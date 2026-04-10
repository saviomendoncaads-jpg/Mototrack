import { prisma } from '../lib/prisma'

/** Returns all circle IDs (as owner or member) for a user. */
export async function getUserCircleIds(userId: string): Promise<string[]> {
  const [owned, memberships] = await Promise.all([
    prisma.circle.findMany({ where: { ownerId: userId }, select: { id: true } }),
    prisma.circleMember.findMany({
      where: { userId },
      select: { circleId: true },
    }),
  ])

  const ids = new Set<string>([
    ...owned.map((c) => c.id),
    ...memberships.map((m) => m.circleId),
  ])
  return [...ids]
}

/** Fetch active geofences for a list of circle IDs. */
export async function getCircleGeofences(circleIds: string[]) {
  if (!circleIds.length) return []
  return prisma.geofence.findMany({ where: { circleId: { in: circleIds } } })
}

// ─── Haversine distance in metres ────────────────────────────────────────────

export function distanceMetres(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6_371_000
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

function toRad(deg: number): number {
  return (deg * Math.PI) / 180
}
