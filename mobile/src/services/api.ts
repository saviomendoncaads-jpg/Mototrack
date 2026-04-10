import axios from 'axios'
import { useAuthStore } from '../store/auth.store'

const BASE_URL = process.env.EXPO_PUBLIC_API_URL
if (!BASE_URL) throw new Error('[MotoTrack] EXPO_PUBLIC_API_URL não definida no .env')

// Tunnel adiciona ~1-2 s de latência extra — timeout generoso para não falhar em dados móveis ruins.
const TIMEOUT_MS = process.env.EXPO_PUBLIC_API_URL?.includes('ngrok') ||
                   process.env.EXPO_PUBLIC_API_URL?.includes('tunnel')
  ? 20_000  // modo tunnel: 20 s
  : 10_000  // Wi-Fi local: 10 s

export const api = axios.create({
  baseURL: BASE_URL,
  timeout: TIMEOUT_MS,
})

// Attach device ID to every request
api.interceptors.request.use((config) => {
  const deviceId = useAuthStore.getState().deviceId
  if (deviceId) {
    config.headers['x-device-id'] = deviceId
  }
  return config
})
