import * as SecureStore from 'expo-secure-store'
import { create } from 'zustand'

export interface AuthUser {
  id: string
  name: string
  email?: string | null
  phone?: string | null
  avatarUrl?: string | null
  vehicleType: 'MOTORCYCLE' | 'CAR'
  plate?: string | null
  fuelConsumptionKml?: number | null
  fuelPricePerLiter?: number | null
  homeLat?: number | null
  homeLng?: number | null
}

interface DeviceState {
  deviceId: string | null
  user: AuthUser | null
  isLoading: boolean
  initDevice: () => Promise<void>
  setUser: (user: AuthUser) => Promise<void>
  updateUser: (patch: Partial<AuthUser>) => Promise<void>
}

const KEYS = {
  deviceId: 'mototrack_device_id',
  user: 'mototrack_user',
}

function generateUUID(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

export const useAuthStore = create<DeviceState>((set, get) => ({
  deviceId: null,
  user: null,
  isLoading: true,

  initDevice: async () => {
    try {
      let deviceId = await SecureStore.getItemAsync(KEYS.deviceId)
      if (!deviceId) {
        deviceId = generateUUID()
        await SecureStore.setItemAsync(KEYS.deviceId, deviceId)
      }

      const userRaw = await SecureStore.getItemAsync(KEYS.user)
      const user = userRaw ? (JSON.parse(userRaw) as AuthUser) : null

      set({ deviceId, user })
    } finally {
      set({ isLoading: false })
    }
  },

  setUser: async (user) => {
    set({ user })
    await SecureStore.setItemAsync(KEYS.user, JSON.stringify(user))
  },

  updateUser: async (patch) => {
    const current = get().user
    if (!current) return
    const updated = { ...current, ...patch }
    set({ user: updated })
    await SecureStore.setItemAsync(KEYS.user, JSON.stringify(updated))
  },
}))
