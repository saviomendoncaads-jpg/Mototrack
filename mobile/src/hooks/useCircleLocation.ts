import { useEffect, useRef, useState } from 'react'
import { getSocket } from './useSocket'
import { CircleLocationEvent } from '../types'

/**
 * Subscribes to circle:location events and maintains an up-to-date map of
 * member locations for the given circleId.
 */
export function useCircleLocation(circleId: string | null) {
  const [members, setMembers] = useState<Map<string, CircleLocationEvent>>(new Map())
  const circleIdRef = useRef(circleId)
  circleIdRef.current = circleId

  useEffect(() => {
    if (!circleId) return

    const socket = getSocket()
    if (!socket) return

    // Subscribe to the circle room
    socket.emit('circle:subscribe', circleId)

    function onLocation(event: CircleLocationEvent) {
      setMembers((prev) => {
        const next = new Map(prev)
        next.set(event.userId, event)
        return next
      })
    }

    socket.on('circle:location', onLocation)
    return () => {
      socket.off('circle:location', onLocation)
    }
  }, [circleId])

  return { memberLocations: members }
}
