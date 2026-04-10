import { useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import {
  ActivityIndicator,
  FlatList,
  Text,
  TouchableOpacity,
  View,
} from 'react-native'
import { api } from '../../src/services/api'

interface RouteItem {
  id: string
  startedAt: string
  endedAt: string | null
  distanceKm: number | null
  _count: { points: number }
}

function formatDuration(start: string, end: string | null): string {
  if (!end) return '--'
  const ms = new Date(end).getTime() - new Date(start).getTime()
  const mins = Math.floor(ms / 60_000)
  if (mins < 60) return `${mins} min`
  return `${Math.floor(mins / 60)}h ${mins % 60}min`
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export default function RoutesScreen() {
  const [routes, setRoutes] = useState<RouteItem[]>([])
  const [loading, setLoading] = useState(true)

  useFocusEffect(
    useCallback(() => {
      setLoading(true)
      api
        .get<RouteItem[]>('/routes')
        .then((r) => setRoutes(r.data))
        .catch(console.error)
        .finally(() => setLoading(false))
    }, []),
  )

  async function deleteRoute(id: string) {
    await api.delete(`/routes/${id}`)
    setRoutes((prev) => prev.filter((r) => r.id !== id))
  }

  if (loading) {
    return (
      <View className="flex-1 items-center justify-center bg-gray-100">
        <ActivityIndicator color="#2979c4" />
      </View>
    )
  }

  return (
    <View className="flex-1 bg-gray-100">
      <FlatList
        data={routes}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
        ListEmptyComponent={
          <View className="items-center mt-20">
            <Text style={{ fontSize: 48 }}>📅</Text>
            <Text className="text-gray-400 text-base text-center mt-4">
              Nenhuma rota gravada ainda.
            </Text>
            <Text className="text-gray-300 text-sm text-center mt-1">
              Inicie o rastreamento na tela Mapa para gravar.
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <View
            className="bg-white rounded-2xl p-4 mb-3"
            style={{
              shadowColor: '#000',
              shadowOffset: { width: 0, height: 2 },
              shadowOpacity: 0.06,
              shadowRadius: 8,
              elevation: 2,
            }}
          >
            <View className="flex-row justify-between items-start mb-3">
              <View className="flex-row items-center gap-2">
                <View className="w-8 h-8 rounded-xl items-center justify-center" style={{ backgroundColor: '#eff6ff' }}>
                  <Text style={{ fontSize: 16 }}>🗺️</Text>
                </View>
                <Text className="text-gray-800 font-semibold text-sm">
                  {formatDate(item.startedAt)}
                </Text>
              </View>
              <TouchableOpacity
                className="px-3 py-1 rounded-lg bg-red-50 border border-red-100"
                onPress={() => deleteRoute(item.id)}
              >
                <Text className="text-red-400 text-xs font-semibold">Excluir</Text>
              </TouchableOpacity>
            </View>

            <View className="flex-row gap-4">
              <View className="flex-1 bg-gray-50 rounded-xl p-3 items-center border border-gray-100">
                <Text className="text-gray-400 text-xs mb-1">Distância</Text>
                <Text className="font-bold text-base" style={{ color: '#1a3a5c' }}>
                  {item.distanceKm != null ? `${item.distanceKm.toFixed(1)} km` : '--'}
                </Text>
              </View>
              <View className="flex-1 bg-gray-50 rounded-xl p-3 items-center border border-gray-100">
                <Text className="text-gray-400 text-xs mb-1">Duração</Text>
                <Text className="font-bold text-base" style={{ color: '#1a3a5c' }}>
                  {formatDuration(item.startedAt, item.endedAt)}
                </Text>
              </View>
              <View className="flex-1 bg-gray-50 rounded-xl p-3 items-center border border-gray-100">
                <Text className="text-gray-400 text-xs mb-1">Pontos</Text>
                <Text className="font-bold text-base" style={{ color: '#1a3a5c' }}>
                  {item._count.points}
                </Text>
              </View>
            </View>
          </View>
        )}
      />
    </View>
  )
}
