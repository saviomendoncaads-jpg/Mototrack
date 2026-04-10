import { useEffect, useState } from 'react'
import { ActivityIndicator, FlatList, Text, View } from 'react-native'
import { api } from '../../src/services/api'
import { useAuthStore } from '../../src/store/auth.store'
import type { Motorcycle } from '../../src/types'

export default function MotorcyclesScreen() {
  const { user } = useAuthStore()
  const [motorcycles, setMotorcycles] = useState<Motorcycle[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!user) return
    api
      .get(`/motorcycles/user/${user.id}`)
      .then((res) => setMotorcycles(res.data))
      .catch(console.error)
      .finally(() => setLoading(false))
  }, [user])

  if (loading) {
    return (
      <View className="flex-1 items-center justify-center bg-gray-100">
        <ActivityIndicator color="#2979c4" />
      </View>
    )
  }

  return (
    <View className="flex-1 bg-gray-100 px-4 pt-4">
      <FlatList
        data={motorcycles}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ paddingBottom: 24 }}
        ListEmptyComponent={
          <View className="items-center mt-20">
            <Text style={{ fontSize: 48 }}>🏍</Text>
            <Text className="text-gray-400 text-base text-center mt-4">
              Nenhuma moto cadastrada.
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <View
            className="bg-white rounded-2xl p-4 mb-3 border border-gray-100"
            style={{
              shadowColor: '#000',
              shadowOffset: { width: 0, height: 2 },
              shadowOpacity: 0.06,
              shadowRadius: 8,
              elevation: 2,
            }}
          >
            <View className="flex-row items-center gap-3">
              <View className="w-12 h-12 rounded-2xl items-center justify-center" style={{ backgroundColor: '#eff6ff' }}>
                <Text style={{ fontSize: 26 }}>🏍</Text>
              </View>
              <View className="flex-1">
                <Text className="font-bold text-base" style={{ color: '#1a3a5c' }}>
                  {item.brand} {item.model}
                </Text>
                <Text className="text-gray-400 text-sm mt-0.5">
                  {item.year} · {item.plate}
                </Text>
              </View>
            </View>
          </View>
        )}
      />
    </View>
  )
}
