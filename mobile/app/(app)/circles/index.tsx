import { useCallback, useEffect, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import { useCircle } from '../../../src/hooks/useCircle'
import { Circle } from '../../../src/types'
import { getSocket } from '../../../src/hooks/useSocket'

export default function CirclesScreen() {
  const router = useRouter()
  const { loading, error, getCircles, createCircle, joinCircle, leaveCircle, deleteCircle } =
    useCircle()

  const [circles, setCircles] = useState<Circle[]>([])
  const [refreshing, setRefreshing] = useState(false)
  const [modal, setModal] = useState<'create' | 'join' | null>(null)
  const [inputValue, setInputValue] = useState('')

  const load = useCallback(async () => {
    setRefreshing(true)
    const data = await getCircles()
    setCircles(data)
    setRefreshing(false)
  }, [getCircles])

  useEffect(() => { load() }, [load])

  async function handleCreate() {
    if (!inputValue.trim()) return
    const circle = await createCircle(inputValue.trim())
    if (circle) {
      getSocket()?.emit('circle:subscribe', circle.id)
      setModal(null)
      setInputValue('')
      load()
    }
  }

  async function handleJoin() {
    const code = inputValue.trim().toUpperCase()
    if (code.length !== 6) {
      Alert.alert('Código inválido', 'O código de convite tem 6 caracteres.')
      return
    }
    const circle = await joinCircle(code)
    if (circle) {
      getSocket()?.emit('circle:subscribe', circle.id)
      setModal(null)
      setInputValue('')
      load()
    }
  }

  async function handleLeaveOrDelete(circle: Circle) {
    const isOwner = circle.role === 'owner'
    Alert.alert(
      isOwner ? 'Excluir círculo' : 'Sair do círculo',
      isOwner
        ? `Excluir "${circle.name}"? Todos os membros serão removidos.`
        : `Sair de "${circle.name}"?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: isOwner ? 'Excluir' : 'Sair',
          style: 'destructive',
          onPress: async () => {
            const ok = isOwner ? await deleteCircle(circle.id) : await leaveCircle(circle.id)
            if (ok) load()
          },
        },
      ],
    )
  }

  return (
    <SafeAreaView className="flex-1 bg-gray-100">
      {/* Header */}
      <View
        className="flex-row items-center justify-between px-4 py-3 bg-white border-b border-gray-100"
        style={{ shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.04, shadowRadius: 4, elevation: 1 }}
      >
        <Text className="font-bold text-xl" style={{ color: '#1a3a5c' }}>Círculos</Text>
        <View className="flex-row gap-2">
          <TouchableOpacity
            onPress={() => { setModal('join'); setInputValue('') }}
            className="bg-gray-100 rounded-xl px-4 py-2 border border-gray-200"
          >
            <Text className="text-gray-600 text-sm font-semibold">Entrar</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => { setModal('create'); setInputValue('') }}
            className="rounded-xl px-4 py-2"
            style={{ backgroundColor: '#2979c4' }}
          >
            <Text className="text-white text-sm font-bold">+ Criar</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* List */}
      <FlatList
        data={circles}
        keyExtractor={(c) => c.id}
        refreshing={refreshing}
        onRefresh={load}
        contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
        ListEmptyComponent={
          <View className="items-center mt-20">
            <Text style={{ fontSize: 48 }}>👥</Text>
            <Text className="text-gray-400 text-base text-center mt-4">
              Nenhum círculo ainda.
            </Text>
            <Text className="text-gray-300 text-sm text-center mt-1">
              Crie um grupo ou entre com um código de convite.
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <TouchableOpacity
            onPress={() => router.push(`/(app)/circles/${item.id}`)}
            onLongPress={() => handleLeaveOrDelete(item)}
            className="bg-white rounded-2xl p-4 mb-3"
            style={{
              shadowColor: '#000',
              shadowOffset: { width: 0, height: 2 },
              shadowOpacity: 0.06,
              shadowRadius: 8,
              elevation: 2,
            }}
            activeOpacity={0.75}
          >
            <View className="flex-row items-center gap-3">
              <View
                className="w-11 h-11 rounded-2xl items-center justify-center"
                style={{ backgroundColor: '#eff6ff' }}
              >
                <Text style={{ fontSize: 22 }}>
                  {item.role === 'owner' ? '👑' : '👥'}
                </Text>
              </View>
              <View className="flex-1">
                <Text className="font-semibold text-base" style={{ color: '#1a3a5c' }}>
                  {item.name}
                </Text>
                <Text className="text-gray-400 text-xs mt-0.5">
                  {item.role === 'owner' ? 'Proprietário' : 'Membro'} ·{' '}
                  {item._count?.members ?? 0} membro(s)
                </Text>
              </View>
              <View className="items-end">
                <View className="bg-gray-50 rounded-lg px-2 py-1 border border-gray-100">
                  <Text className="text-xs font-mono font-bold tracking-widest" style={{ color: '#2979c4' }}>
                    {item.inviteCode}
                  </Text>
                </View>
                <Text className="text-gray-300 text-xs mt-1">código</Text>
              </View>
            </View>
          </TouchableOpacity>
        )}
      />

      {/* Create / Join modal */}
      <Modal visible={!!modal} transparent animationType="fade">
        <View className="flex-1 items-center justify-center px-6" style={{ backgroundColor: 'rgba(0,0,0,0.45)' }}>
          <View
            className="bg-white rounded-3xl p-6 w-full"
            style={{ shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.18, shadowRadius: 24, elevation: 12 }}
          >
            <Text className="font-bold text-lg mb-1" style={{ color: '#1a3a5c' }}>
              {modal === 'create' ? 'Criar círculo' : 'Entrar com convite'}
            </Text>
            <Text className="text-gray-400 text-sm mb-5">
              {modal === 'create'
                ? 'Dê um nome para o seu grupo.'
                : 'Digite o código de 6 letras que você recebeu.'}
            </Text>

            <TextInput
              value={inputValue}
              onChangeText={setInputValue}
              placeholder={modal === 'create' ? 'Nome do círculo' : 'Código de 6 letras'}
              placeholderTextColor="#9ca3af"
              autoCapitalize={modal === 'join' ? 'characters' : 'words'}
              maxLength={modal === 'join' ? 6 : 60}
              className="bg-gray-50 text-gray-800 rounded-xl px-4 py-3 mb-4 border border-gray-200"
              style={{ fontSize: modal === 'join' ? 22 : 16, letterSpacing: modal === 'join' ? 6 : 0 }}
            />

            {error ? <Text className="text-red-400 text-sm mb-3">{error}</Text> : null}

            <View className="flex-row gap-3">
              <TouchableOpacity
                onPress={() => setModal(null)}
                className="flex-1 bg-gray-100 rounded-2xl py-3 items-center border border-gray-200"
              >
                <Text className="text-gray-600 font-semibold">Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={modal === 'create' ? handleCreate : handleJoin}
                disabled={loading}
                className="flex-1 rounded-2xl py-3 items-center"
                style={{ backgroundColor: '#2979c4' }}
              >
                {loading
                  ? <ActivityIndicator color="white" size="small" />
                  : <Text className="text-white font-bold">{modal === 'create' ? 'Criar' : 'Entrar'}</Text>
                }
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  )
}
