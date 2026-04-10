import { useEffect } from 'react'
import * as Notifications from 'expo-notifications'
import type { NotificationBehavior } from 'expo-notifications'
import Constants from 'expo-constants'
import { Platform } from 'react-native'
import { api } from '../services/api'
import { useAuthStore } from '../store/auth.store'

// Configure how notifications are displayed while the app is in the foreground
Notifications.setNotificationHandler({
  handleNotification: async (): Promise<NotificationBehavior> => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
    priority: Notifications.AndroidNotificationPriority.HIGH,
  }),
})

async function registerForPushNotifications(): Promise<string | null> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'MotoTrack',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#f97316',
    })
  }

  const { status: existingStatus } = await Notifications.getPermissionsAsync()
  let finalStatus = existingStatus

  if (existingStatus !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync()
    finalStatus = status
  }

  if (finalStatus !== 'granted') return null

  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ??
    (Constants as any).easConfig?.projectId

  if (!projectId) {
    console.warn('[PushNotifications] No projectId configured — skipping push token registration')
    return null
  }

  const tokenData = await Notifications.getExpoPushTokenAsync({ projectId })
  return tokenData.data
}

/**
 * Call once inside the authenticated app layout to register the device push
 * token with the backend. Re-runs whenever the user changes.
 */
export function usePushNotifications() {
  const { user } = useAuthStore()

  useEffect(() => {
    if (!user) return

    registerForPushNotifications()
      .then((token) => {
        if (!token) return
        // Store token on the server (upsert — safe to call every launch)
        api.post('/circles/push-token', { token }).catch(console.error)
      })
      .catch(console.error)
  }, [user?.id])
}
