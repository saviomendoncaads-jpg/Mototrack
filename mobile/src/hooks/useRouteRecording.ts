import { useCallback, useState } from 'react'
import { getSocket } from './useSocket'

interface RouteRecordingState {
  isRecording: boolean
  routeId: string | null
  startRecording: () => void
  stopRecording: () => void
}

export function useRouteRecording(): RouteRecordingState {
  const [isRecording, setIsRecording] = useState(false)
  const [routeId, setRouteId] = useState<string | null>(null)

  const startRecording = useCallback(() => {
    const socket = getSocket()
    if (!socket) return

    socket.emit('route:start', {}, (response: { routeId: string }) => {
      setRouteId(response.routeId)
      setIsRecording(true)
    })
  }, [])

  const stopRecording = useCallback(() => {
    const socket = getSocket()
    if (!socket) return

    socket.emit('route:end', {}, () => {
      setRouteId(null)
      setIsRecording(false)
    })
  }, [])

  return { isRecording, routeId, startRecording, stopRecording }
}
