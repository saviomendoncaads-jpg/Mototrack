import '../global.css'
import { initLogger } from '../src/utils/logger'
import { router, Slot } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useRef } from 'react'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { api } from '../src/services/api'
import { useAuthStore } from '../src/store/auth.store'

// Inicializa antes de qualquer render — captura erros JS desde o boot
initLogger()

// Initialises the device ID on startup and fetches the user profile.
// Since there is no login, the app always proceeds directly to (app).
function DeviceLoader() {
  const { initDevice, isLoading, setUser } = useAuthStore()
  const initialLoadDone = useRef(false)

  useEffect(() => {
    initDevice()
  }, [])

  useEffect(() => {
    if (isLoading) return
    if (initialLoadDone.current) return
    initialLoadDone.current = true

    // Fetch (or auto-create) the user profile for this device
    api
      .get('/users/me')
      .then(({ data }) => setUser(data))
      .catch(() => {})

    router.replace('/(app)')
  }, [isLoading])

  return <Slot />
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <DeviceLoader />
    </SafeAreaProvider>
  )
}
