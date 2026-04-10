import { Server as HttpServer } from 'http'
import { Server } from 'socket.io'
import { prisma } from './prisma'

export type AppSocket = ReturnType<InstanceType<typeof Server>['sockets']['sockets']['values']> extends IterableIterator<infer S> ? S : never

let io: Server

export function createSocketServer(httpServer: HttpServer): Server {
  io = new Server(httpServer, {
    cors: { origin: '*', methods: ['GET', 'POST'] },
    transports: ['websocket', 'polling'],
  })

  // Device ID middleware — deviceId comes in socket.handshake.auth.deviceId
  io.use(async (socket, next) => {
    const deviceId = socket.handshake.auth?.deviceId as string | undefined
    if (!deviceId) return next(new Error('Unauthorized: missing device ID'))

    try {
      let user = await prisma.user.findUnique({ where: { deviceId } })
      if (!user) {
        user = await prisma.user.create({
          data: { deviceId, name: `Rider ${deviceId.slice(0, 6)}` },
        })
      }
      socket.data.userId = user.id
      next()
    } catch {
      next(new Error('Unauthorized: device lookup failed'))
    }
  })

  return io
}

export function getIO(): Server {
  if (!io) throw new Error('Socket.io not initialized')
  return io
}
