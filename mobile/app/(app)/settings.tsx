import { router } from 'expo-router'
import { useEffect, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native'
import { api } from '../../src/services/api'
import { useAuthStore } from '../../src/store/auth.store'

// ─── MenuItem helper ───────────────────────────────────────────────────────────

function MenuItem({
  icon,
  label,
  subtitle,
  onPress,
  danger,
}: {
  icon: string
  label: string
  subtitle?: string
  onPress: () => void
  danger?: boolean
}) {
  return (
    <TouchableOpacity
      className="flex-row items-center bg-white px-4 py-4 border-b border-gray-100"
      onPress={onPress}
      activeOpacity={0.7}
    >
      <View
        className="w-9 h-9 rounded-xl items-center justify-center mr-3"
        style={{ backgroundColor: danger ? '#fee2e2' : '#eff6ff' }}
      >
        <Text style={{ fontSize: 20 }}>{icon}</Text>
      </View>
      <View className="flex-1">
        <Text className={`font-semibold text-sm ${danger ? 'text-red-500' : 'text-gray-800'}`}>
          {label}
        </Text>
        {subtitle && <Text className="text-gray-400 text-xs mt-0.5">{subtitle}</Text>}
      </View>
      {!danger && <Text className="text-gray-300 text-lg">›</Text>}
    </TouchableOpacity>
  )
}

// ─── Screen ────────────────────────────────────────────────────────────────────

export default function SettingsScreen() {
  const { user, updateUser } = useAuthStore()

  // Fuel config form
  const [kml, setKml] = useState(user?.fuelConsumptionKml?.toString() ?? '')
  const [price, setPrice] = useState(user?.fuelPricePerLiter?.toString() ?? '')
  const [saving, setSaving] = useState(false)
  const [savingVehicle, setSavingVehicle] = useState(false)

  // Keep inputs in sync if user object changes (e.g. fresh login)
  useEffect(() => {
    setKml(user?.fuelConsumptionKml?.toString() ?? '')
    setPrice(user?.fuelPricePerLiter?.toString() ?? '')
  }, [user?.fuelConsumptionKml, user?.fuelPricePerLiter])

  async function handleVehicleType(type: 'MOTORCYCLE' | 'CAR') {
    if (type === user?.vehicleType || savingVehicle) return
    setSavingVehicle(true)
    try {
      await api.patch('/users/me', { vehicleType: type })
      await updateUser({ vehicleType: type })
    } catch (err: any) {
      console.error('[Settings] handleVehicleType error:', err)
      if (err?.response?.status !== 401) {
        Alert.alert('Erro', 'Não foi possível alterar o tipo de veículo.')
      }
    } finally {
      setSavingVehicle(false)
    }
  }

  async function handleSaveFuel() {
    const parsedKml = parseFloat(kml.replace(',', '.'))
    const parsedPrice = parseFloat(price.replace(',', '.'))

    if (isNaN(parsedKml) || parsedKml <= 0) {
      Alert.alert('Valor inválido', 'Informe um consumo em km/L válido (ex: 25).')
      return
    }
    if (isNaN(parsedPrice) || parsedPrice <= 0) {
      Alert.alert('Valor inválido', 'Informe um preço em R$/L válido (ex: 6.50).')
      return
    }

    setSaving(true)
    try {
      await api.patch('/users/me', {
        fuelConsumptionKml: parsedKml,
        fuelPricePerLiter: parsedPrice,
      })
      await updateUser({
        fuelConsumptionKml: parsedKml,
        fuelPricePerLiter: parsedPrice,
      })
      Alert.alert('Salvo!', 'Configurações de combustível atualizadas.')
    } catch (err: any) {
      console.error('[Settings] handleSaveFuel error:', err)
      if (err?.response?.status !== 401) {
        Alert.alert('Erro', 'Não foi possível salvar. Tente novamente.')
      }
    } finally {
      setSaving(false)
    }
  }

  const vehicleLabel = user?.vehicleType === 'MOTORCYCLE' ? '🏍 Moto' : '🚗 Carro'
  const isFuelConfigured = user?.fuelConsumptionKml != null && user?.fuelPricePerLiter != null

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        className="flex-1 bg-gray-100"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 48 }}
      >
        {/* ── Perfil ──────────────────────────────────────────────────────── */}
        <View
          className="mx-4 mt-4 mb-5 bg-white rounded-2xl p-4 flex-row items-center gap-4"
          style={{ shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 8, elevation: 2 }}
        >
          <View className="w-16 h-16 rounded-full items-center justify-center" style={{ backgroundColor: '#1a3a5c' }}>
            <Text className="text-white text-2xl">👤</Text>
          </View>
          <View className="flex-1">
            <Text className="text-gray-800 font-bold text-base">{user?.name ?? '—'}</Text>
            {user?.email ? (
              <Text className="text-gray-500 text-sm mt-0.5">{user.email}</Text>
            ) : null}
            <View className="flex-row items-center gap-2 mt-1">
              <Text className="text-xs font-semibold" style={{ color: '#2979c4' }}>{vehicleLabel}</Text>
              {user?.plate && <Text className="text-xs text-gray-400">· {user.plate}</Text>}
            </View>
          </View>
        </View>

        {/* ── Combustível ─────────────────────────────────────────────────── */}
        <Text className="text-gray-400 text-xs font-semibold uppercase px-5 mb-2 tracking-wider">
          Combustível
        </Text>
        <View
          className="mx-4 bg-white rounded-2xl border border-gray-200 mb-5 overflow-hidden"
          style={{ shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.04, shadowRadius: 4, elevation: 1 }}
        >
          {/* Status badge */}
          <View className="flex-row items-center justify-between px-4 pt-4 pb-3 border-b border-gray-100">
            <Text className="text-gray-700 font-semibold text-sm">⛽ Configuração de consumo</Text>
            <View
              className="rounded-full px-2 py-0.5"
              style={{ backgroundColor: isFuelConfigured ? '#dcfce7' : '#fef9c3' }}
            >
              <Text
                className="text-xs font-semibold"
                style={{ color: isFuelConfigured ? '#16a34a' : '#ca8a04' }}
              >
                {isFuelConfigured ? 'Configurado' : 'Pendente'}
              </Text>
            </View>
          </View>

          <View className="px-4 pt-3 pb-2">
            {/* Vehicle type selector */}
            <Text className="text-gray-500 text-xs font-medium mb-2">
              Tipo de veículo
            </Text>
            <View className="flex-row bg-gray-100 rounded-xl p-1 mb-4">
              {(['MOTORCYCLE', 'CAR'] as const).map(type => {
                const active = (user?.vehicleType ?? 'MOTORCYCLE') === type
                return (
                  <TouchableOpacity
                    key={type}
                    onPress={() => handleVehicleType(type)}
                    disabled={savingVehicle}
                    activeOpacity={0.8}
                    style={{
                      flex: 1, flexDirection: 'row', alignItems: 'center',
                      justifyContent: 'center', gap: 6,
                      paddingVertical: 8, borderRadius: 10,
                      backgroundColor: active ? 'white' : 'transparent',
                      shadowColor: active ? '#000' : 'transparent',
                      shadowOffset: { width: 0, height: 1 },
                      shadowOpacity: active ? 0.08 : 0,
                      shadowRadius: 3, elevation: active ? 2 : 0,
                    }}
                  >
                    <Text style={{ fontSize: 16 }}>{type === 'MOTORCYCLE' ? '🏍' : '🚗'}</Text>
                    <Text style={{
                      fontSize: 13, fontWeight: active ? '700' : '500',
                      color: active ? '#1a3a5c' : '#9ca3af',
                    }}>
                      {type === 'MOTORCYCLE' ? 'Moto' : 'Carro'}
                    </Text>
                    {savingVehicle && active && (
                      <ActivityIndicator size="small" color="#2979c4" style={{ marginLeft: 4 }} />
                    )}
                  </TouchableOpacity>
                )
              })}
            </View>

            {/* km/L */}
            <Text className="text-gray-500 text-xs font-medium mb-1">
              Consumo do veículo (km/L)
            </Text>
            <View className="flex-row items-center bg-gray-50 rounded-xl border border-gray-200 px-3 mb-3">
              <Text className="text-gray-400 mr-2 text-sm">🛣</Text>
              <TextInput
                className="flex-1 text-gray-800 py-3 text-sm"
                placeholder={user?.vehicleType === 'MOTORCYCLE' ? 'Ex: 25' : 'Ex: 12'}
                placeholderTextColor="#9ca3af"
                keyboardType="decimal-pad"
                value={kml}
                onChangeText={setKml}
              />
              <Text className="text-gray-400 text-xs">km/L</Text>
            </View>

            {/* R$/L */}
            <Text className="text-gray-500 text-xs font-medium mb-1">
              Preço da gasolina (R$/L)
            </Text>
            <View className="flex-row items-center bg-gray-50 rounded-xl border border-gray-200 px-3 mb-4">
              <Text className="text-gray-500 mr-2 text-sm font-semibold">R$</Text>
              <TextInput
                className="flex-1 text-gray-800 py-3 text-sm"
                placeholder="Ex: 6.50"
                placeholderTextColor="#9ca3af"
                keyboardType="decimal-pad"
                value={price}
                onChangeText={setPrice}
              />
              <Text className="text-gray-400 text-xs">/L</Text>
            </View>

            {/* Preview da fórmula */}
            {kml.length > 0 && price.length > 0 && (() => {
              const k = parseFloat(kml.replace(',', '.'))
              const p = parseFloat(price.replace(',', '.'))
              if (!isNaN(k) && !isNaN(p) && k > 0 && p > 0) {
                const example = 52.9
                const cost = ((example / k) * p).toFixed(2)
                return (
                  <View className="bg-blue-50 rounded-xl px-3 py-2 mb-3 border border-blue-100">
                    <Text className="text-xs" style={{ color: '#1a3a5c' }}>
                      Exemplo: trajeto de {example} km → (
                      {example}/{k}) × R${p.toFixed(2)} ={' '}
                      <Text className="font-bold">R$ {cost}</Text>
                    </Text>
                  </View>
                )
              }
              return null
            })()}

            <TouchableOpacity
              className="rounded-xl py-3 items-center mb-1"
              style={{ backgroundColor: '#2979c4' }}
              onPress={handleSaveFuel}
              disabled={saving}
              activeOpacity={0.85}
            >
              {saving
                ? <ActivityIndicator color="white" size="small" />
                : <Text className="text-white font-bold">Salvar configuração</Text>
              }
            </TouchableOpacity>
          </View>
        </View>

        {/* ── Navegação ────────────────────────────────────────────────────── */}
        <Text className="text-gray-400 text-xs font-semibold uppercase px-5 mb-2 tracking-wider">
          Navegação
        </Text>
        <View
          className="mx-4 rounded-2xl overflow-hidden border border-gray-200 mb-5"
          style={{ shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.04, shadowRadius: 4, elevation: 1 }}
        >
          <MenuItem icon="🗺️" label="Histórico de Rotas" subtitle="Rotas gravadas" onPress={() => router.push('/(app)/routes')} />
          <MenuItem icon="🧭" label="Buscar Rota" subtitle="Navegação turn-by-turn" onPress={() => router.push('/(app)/navigate')} />
        </View>

        {/* ── Grupo ───────────────────────────────────────────────────────── */}
        <Text className="text-gray-400 text-xs font-semibold uppercase px-5 mb-2 tracking-wider">
          Grupo
        </Text>
        <View
          className="mx-4 rounded-2xl overflow-hidden border border-gray-200 mb-5"
          style={{ shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.04, shadowRadius: 4, elevation: 1 }}
        >
          <MenuItem icon="👥" label="Círculos" subtitle="Compartilhe localização com amigos" onPress={() => router.push('/(app)/circles')} />
        </View>

        <Text className="text-gray-300 text-xs text-center">MotoTrack v1.0</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}
