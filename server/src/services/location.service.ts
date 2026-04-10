// In-memory store for connected users' last known positions.
// Keyed by userId so each user has a single live entry.

export interface UserLocation {
  userId: string
  name: string
  vehicleType: string
  lat: number
  lng: number
  heading?: number
  speed?: number     // m/s
  lastSeen: Date
}

const onlineUsers = new Map<string, UserLocation>()

export function upsertUserLocation(data: UserLocation): void {
  onlineUsers.set(data.userId, { ...data, lastSeen: new Date() })
}

export function removeUserLocation(userId: string): void {
  onlineUsers.delete(userId)
}

export function getNearbyUsers(
  userId: string,
  radiusKm = 50,
): Omit<UserLocation, 'lastSeen'>[] {
  const me = onlineUsers.get(userId)
  if (!me) return []

  return [...onlineUsers.values()]
    .filter((u) => u.userId !== userId)
    .filter((u) => haversineKm(me.lat, me.lng, u.lat, u.lng) <= radiusKm)
    .map(({ userId, name, vehicleType, lat, lng, heading, speed }) => ({
      userId,
      name,
      vehicleType,
      lat,
      lng,
      heading,
      speed,
    }))
}

// ─── Haversine ────────────────────────────────────────────────────────────────

function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6371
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
