import * as Location from 'expo-location'
import * as TaskManager from 'expo-task-manager'
import { useEffect, useRef, useState } from 'react'
import { Platform } from 'react-native'
import { getSocket } from './useSocket'

export const BG_LOCATION_TASK = 'mototrack-bg-location'

// ─── Background task definition ───────────────────────────────────────────────
// Must live at module level (outside any component / hook).
TaskManager.defineTask(BG_LOCATION_TASK, ({ data, error }) => {
  if (error) {
    console.warn('[Location BG]', error.message)
    return
  }
  const { locations } = (data as { locations: Location.LocationObject[] }) ?? {}
  const loc = locations?.[0]
  if (!loc) return

  getSocket()?.emit('location:update', {
    lat: loc.coords.latitude,
    lng: loc.coords.longitude,
    heading: loc.coords.heading ?? undefined,
    speed: loc.coords.speed ?? undefined,
    altitude: loc.coords.altitude ?? undefined,
  })
})

// ─── Hook ─────────────────────────────────────────────────────────────────────

export interface CurrentLocation {
  lat: number
  lng: number
  heading?: number
  speed?: number
  altitude?: number
}

export function useLocation() {
  const [location, setLocation] = useState<CurrentLocation | null>(null)
  const [hasPermission, setHasPermission] = useState<boolean | null>(null)
  const [isTracking, setIsTracking] = useState(false)
  const watchRef = useRef<Location.LocationSubscription | null>(null)

  // ── auto-check permission on mount ─────────────────────────────────────────
  useEffect(() => {
    Location.getForegroundPermissionsAsync()
      .then(({ status }) => {
        if (status === 'granted') {
          setHasPermission(true)
        } else {
          return Location.requestForegroundPermissionsAsync().then(({ status: s }) => {
            setHasPermission(s === 'granted')
          })
        }
      })
      .catch(() => setHasPermission(false))
  }, [])

  // ── permission request ──────────────────────────────────────────────────────
  async function requestPermissions(): Promise<boolean> {
    const { status: fg } = await Location.requestForegroundPermissionsAsync()
    if (fg !== 'granted') {
      setHasPermission(false)
      return false
    }

    setHasPermission(true)

    // Background permission is optional (not supported in Expo Go)
    if (Platform.OS !== 'web') {
      try {
        await Location.requestBackgroundPermissionsAsync()
      } catch {
        // Silently ignore — background location not available in Expo Go
      }
    }

    return true
  }

  // ── start tracking ──────────────────────────────────────────────────────────
  async function startTracking(): Promise<boolean> {
    const granted = await requestPermissions()
    if (!granted) return false

    // Foreground: high-accuracy watch
    watchRef.current = await Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.BestForNavigation,
        timeInterval: 3000,   // ms
        distanceInterval: 10, // metres
      },
      (loc) => {
        const coords: CurrentLocation = {
          lat: loc.coords.latitude,
          lng: loc.coords.longitude,
          heading: loc.coords.heading ?? undefined,
          speed: loc.coords.speed ?? undefined,
          altitude: loc.coords.altitude ?? undefined,
        }
        setLocation(coords)
        getSocket()?.emit('location:update', coords)
      },
    )

    // Background: balanced accuracy (not available in Expo Go — ignore errors)
    try {
      const registered = await TaskManager.isTaskRegisteredAsync(BG_LOCATION_TASK)
      if (!registered) {
        await Location.startLocationUpdatesAsync(BG_LOCATION_TASK, {
          accuracy: Location.Accuracy.Balanced,
          timeInterval: 10_000,  // ms
          distanceInterval: 50,  // metres
          pausesUpdatesAutomatically: false,
          showsBackgroundLocationIndicator: true,
          foregroundService: {
            notificationTitle: 'MotoTrack',
            notificationBody: 'Rastreando localização em segundo plano',
            notificationColor: '#f97316',
          },
        })
      }
    } catch (err) {
      console.warn('[Location BG] Background tracking unavailable:', err)
    }

    setIsTracking(true)
    return true
  }

  // ── stop tracking ───────────────────────────────────────────────────────────
  async function stopTracking(): Promise<void> {
    watchRef.current?.remove()
    watchRef.current = null

    try {
      const registered = await TaskManager.isTaskRegisteredAsync(BG_LOCATION_TASK)
      if (registered) {
        await Location.stopLocationUpdatesAsync(BG_LOCATION_TASK)
      }
    } catch {
      // Ignore — background task may not exist in Expo Go
    }

    setIsTracking(false)
  }

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      watchRef.current?.remove()
    }
  }, [])

  return { location, hasPermission, isTracking, startTracking, stopTracking }
}
