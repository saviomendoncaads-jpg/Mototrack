import { router, Tabs } from 'expo-router'
import { Text, TouchableOpacity } from 'react-native'
import { usePushNotifications } from '../../src/hooks/usePushNotifications'
import { useSocketConnection } from '../../src/hooks/useSocket'

// ─── Shared back button ────────────────────────────────────────────────────────
// 44×44 touch target (WCAG / mobile accessibility standard).
// Uses canGoBack() so it always has a safe fallback to the map screen.

function BackButton() {
  return (
    <TouchableOpacity
      onPress={() => router.canGoBack() ? router.back() : router.replace('/(app)')}
      activeOpacity={0.55}
      style={{
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
        marginLeft: 4,
      }}
    >
      <Text style={{ fontSize: 26, color: '#202124', lineHeight: 30 }}>←</Text>
    </TouchableOpacity>
  )
}

// ─── Layout ────────────────────────────────────────────────────────────────────

export default function AppLayout() {
  useSocketConnection()
  usePushNotifications()

  return (
    <Tabs
      screenOptions={{
        // Light-mode header — consistent with the rest of the app
        headerStyle: { backgroundColor: 'white' },
        headerTintColor: '#202124',
        headerTitleStyle: { fontWeight: 'bold', fontSize: 18 },
        headerShadowVisible: true,
        tabBarStyle: { display: 'none' },
      }}
    >
      {/* Map — no header, full-screen */}
      <Tabs.Screen
        name="index"
        options={{ headerShown: false }}
      />

      {/* Routes history */}
      <Tabs.Screen
        name="routes"
        options={{
          title: 'Histórico de Rotas',
          headerLeft: () => <BackButton />,
        }}
      />

      {/* Social circles */}
      <Tabs.Screen
        name="circles"
        options={{
          title: 'Círculos',
          headerLeft: () => <BackButton />,
        }}
      />

      {/* Settings */}
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Ajustes',
          headerLeft: () => <BackButton />,
        }}
      />

      {/* Screens accessible via router.push — hidden from tab bar */}
      <Tabs.Screen name="navigate" options={{ href: null }} />
      <Tabs.Screen name="map"      options={{ href: null }} />
    </Tabs>
  )
}
