import { useEffect, useState } from 'react'
import { getSocket } from './useSocket'

export interface NearbyUser {
  userId: string
  name: string
  vehicleType: 'MOTORCYCLE' | 'CAR'
  lat: number
  lng: number
  heading?: number
  speed?: number
}

export function useNearbyUsers(): NearbyUser[] {
  const [nearbyUsers, setNearbyUsers] = useState<NearbyUser[]>([])

  useEffect(() => {
    const socket = getSocket()
    if (!socket) return

    function onNearby(users: NearbyUser[]) {
      setNearbyUsers(users)
    }

    socket.on('location:nearby', onNearby)

    return () => {
      socket.off('location:nearby', onNearby)
    }
  }, [])

  return nearbyUsers
}
