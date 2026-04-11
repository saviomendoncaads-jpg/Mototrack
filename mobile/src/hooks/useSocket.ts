import { useEffect } from 'react'
import { io, Socket } from 'socket.io-client'
import { useAuthStore } from '../store/auth.store'

// Socket usa servidor dedicado (Railway) que suporta WebSocket persistente.
// Fallback para EXPO_PUBLIC_API_URL para rodar local sem configuração extra.
const BASE_URL = process.env.EXPO_PUBLIC_SOCKET_URL ?? process.env.EXPO_PUBLIC_API_URL ?? ''

// Module-level singleton — one socket for the entire app lifetime.
let socket: Socket | null = null

export function getSocket(): Socket | null {
  return socket
}

export function connectSocket(deviceId: string): Socket {
  if (socket?.connected) return socket

  socket?.disconnect()

  socket = io(BASE_URL, {
    auth: { deviceId },
    transports: ['websocket'],
    reconnection: true,
    reconnectionDelay: 2000,
    reconnectionAttempts: 10,
  })

  socket.on('connect', () => console.log('[Socket] connected', socket?.id))
  socket.on('connect_error', (err) => console.warn('[Socket] error', err.message))
  socket.on('disconnect', (reason) => console.log('[Socket] disconnected', reason))

  return socket
}

export function disconnectSocket(): void {
  socket?.disconnect()
  socket = null
}

/** Hook that ensures the socket is connected while the component is mounted. */
export function useSocketConnection(): Socket | null {
  const { deviceId } = useAuthStore()

  useEffect(() => {
    if (!deviceId) {
      disconnectSocket()
      return
    }

    connectSocket(deviceId)

    return () => {
      // Keep socket alive across screen navigations —
      // only disconnect explicitly when needed (disconnectSocket).
    }
  }, [deviceId])

  return socket
}
