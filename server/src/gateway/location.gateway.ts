import { Server, Socket } from 'socket.io'
import { prisma } from '../lib/prisma'
import {
  getNearbyUsers,
  removeUserLocation,
  upsertUserLocation,
} from '../services/location.service'
import { bufferPoint, endRoute, startRoute } from '../services/route.service'
import {
  distanceMetres,
  getCircleGeofences,
  getUserCircleIds,
} from '../services/circle.service'
import { sendPushToCircleMembers } from '../services/push.service'

interface LocationPayload {
  lat: number
  lng: number
  heading?: number
  speed?: number
  altitude?: number
}

// Geofence state: tracks whether each user is currently inside each geofence.
// Key format: `${userId}:${geofenceId}`
const geofenceStates = new Map<string, boolean>()

// Location history write throttle: only persist once per 30s per user.
const lastHistoryWrite = new Map<string, number>()
const HISTORY_THROTTLE_MS = 30_000

export function registerLocationGateway(io: Server): void {
  io.on('connection', async (socket: Socket) => {
    const userId = socket.data.userId as string

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { name: true, vehicleType: true },
    })

    if (!user) {
      socket.disconnect(true)
      return
    }

    // Join a personal room so we can target this user from REST handlers
    socket.join(`user:${userId}`)

    // Join all circle rooms this user belongs to
    const circleIds = await getUserCircleIds(userId)
    for (const id of circleIds) socket.join(`circle:${id}`)

    console.log(`[WS] connected  userId=${userId} circles=${circleIds.length}`)

    // ── circle:subscribe ──────────────────────────────────────────────────────
    // Emitted by client after joining a circle via the REST API.
    socket.on('circle:subscribe', (circleId: string) => {
      socket.join(`circle:${circleId}`)
    })

    // ── location:update ───────────────────────────────────────────────────────
    socket.on('location:update', async (payload: LocationPayload) => {
      if (
        typeof payload?.lat !== 'number' ||
        typeof payload?.lng !== 'number'
      ) {
        return
      }

      upsertUserLocation({
        userId,
        name: user.name,
        vehicleType: user.vehicleType,
        lat: payload.lat,
        lng: payload.lng,
        heading: payload.heading,
        speed: payload.speed,
        lastSeen: new Date(),
      })

      // Buffer point if an active route is being recorded
      const activeRouteId = socket.data.activeRouteId as string | undefined
      if (activeRouteId) {
        bufferPoint(activeRouteId, {
          lat: payload.lat,
          lng: payload.lng,
          heading: payload.heading,
          speed: payload.speed,
          altitude: payload.altitude,
          timestamp: new Date(),
        })
      }

      // Broadcast location to circle members
      const currentCircleIds = [...socket.rooms]
        .filter((r) => r.startsWith('circle:'))
        .map((r) => r.slice(7))

      if (currentCircleIds.length) {
        const circleLocationEvent = {
          userId,
          name: user.name,
          vehicleType: user.vehicleType,
          lat: payload.lat,
          lng: payload.lng,
          heading: payload.heading,
          speed: payload.speed,
          timestamp: new Date().toISOString(),
        }

        for (const cId of currentCircleIds) {
          socket.to(`circle:${cId}`).emit('circle:location', circleLocationEvent)
        }

        // Geofence checks (async, non-blocking)
        checkGeofences(userId, user.name, payload.lat, payload.lng, currentCircleIds).catch(
          console.error,
        )
      }

      // Persist to location history (throttled)
      const now = Date.now()
      const lastWrite = lastHistoryWrite.get(userId) ?? 0
      if (now - lastWrite >= HISTORY_THROTTLE_MS) {
        lastHistoryWrite.set(userId, now)
        prisma.locationHistory
          .create({
            data: {
              userId,
              lat: payload.lat,
              lng: payload.lng,
              heading: payload.heading,
              speed: payload.speed,
            },
          })
          .catch(console.error)
      }

      socket.emit('location:nearby', getNearbyUsers(userId))
    })

    // ── route:start ───────────────────────────────────────────────────────────
    socket.on('route:start', async (_, callback) => {
      const routeId = await startRoute(userId)
      socket.data.activeRouteId = routeId
      if (typeof callback === 'function') callback({ routeId })
    })

    // ── route:end ─────────────────────────────────────────────────────────────
    socket.on('route:end', async (_, callback) => {
      const routeId = socket.data.activeRouteId as string | undefined
      if (routeId) {
        await endRoute(routeId)
        socket.data.activeRouteId = undefined
      }
      if (typeof callback === 'function') callback({ ok: true })
    })

    // ── disconnect ────────────────────────────────────────────────────────────
    socket.on('disconnect', async () => {
      removeUserLocation(userId)
      const routeId = socket.data.activeRouteId as string | undefined
      if (routeId) await endRoute(routeId)
      console.log(`[WS] disconnected userId=${userId}`)
    })
  })
}

// ─── Geofence checker ─────────────────────────────────────────────────────────

async function checkGeofences(
  userId: string,
  userName: string,
  lat: number,
  lng: number,
  circleIds: string[],
): Promise<void> {
  const geofences = await getCircleGeofences(circleIds)

  for (const gf of geofences) {
    const key = `${userId}:${gf.id}`
    const wasInside = geofenceStates.get(key) ?? false
    const distance = distanceMetres(lat, lng, gf.lat, gf.lng)
    const isInside = distance <= gf.radiusM

    if (isInside !== wasInside) {
      geofenceStates.set(key, isInside)

      const verb = isInside ? 'chegou em' : 'saiu de'
      await sendPushToCircleMembers(
        gf.circleId,
        userId,
        `📍 ${userName} ${verb} ${gf.name}`,
        isInside
          ? `${userName} entrou na área "${gf.name}"`
          : `${userName} saiu da área "${gf.name}"`,
        { type: isInside ? 'geofence:enter' : 'geofence:exit', geofenceId: gf.id },
      )
    }
  }
}
