import { useCallback, useEffect, useRef, useState } from 'react'
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Modal,
  TextInput,
  Alert,
  ActivityIndicator,
} from 'react-native'
import { WebView } from 'react-native-webview'
import { useLocalSearchParams, useRouter, Stack } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useCircle } from '../../../src/hooks/useCircle'
import { useCircleLocation } from '../../../src/hooks/useCircleLocation'
import { useAuthStore } from '../../../src/store/auth.store'
import { Circle, Geofence } from '../../../src/types'

// ─── Leaflet HTML ──────────────────────────────────────────────────────────────

function buildCircleMapHTML(
  geofences: Geofence[],
  centerLat: number,
  centerLng: number,
  zoom: number,
): string {
  const gfJson = JSON.stringify(
    geofences.map((g) => ({ lat: g.lat, lng: g.lng, radius: g.radiusM, name: g.name })),
  )
  return `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>*{margin:0;padding:0}html,body,#map{height:100%;width:100%;background:#e8edf2}</style>
</head>
<body>
<div id="map"></div>
<script>
var map=L.map('map',{zoomControl:true,attributionControl:false}).setView([${centerLat},${centerLng}],${zoom});
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19}).addTo(map);
var memberM={};
// Draw initial geofences
var gfs=${gfJson};
gfs.forEach(function(g){
  L.circle([g.lat,g.lng],{radius:g.radius,color:'#2979c4',fillColor:'#2979c4',fillOpacity:0.15,weight:2}).addTo(map);
  L.marker([g.lat,g.lng]).bindPopup(g.name).addTo(map);
});
function mkIcon(emoji,sz){
  return L.divIcon({
    html:'<div style="background:#2979c4;width:'+sz+'px;height:'+sz+'px;border-radius:50%;border:2px solid white;display:flex;align-items:center;justify-content:center;font-size:'+(sz*0.55)+'px;box-shadow:0 2px 6px rgba(0,0,0,.4)">'+emoji+'</div>',
    iconSize:[sz,sz],iconAnchor:[sz/2,sz/2],className:''
  });
}
function updateMembers(members){
  Object.values(memberM).forEach(function(m){map.removeLayer(m);});
  memberM={};
  members.forEach(function(u){
    var em=u.vehicleType==='MOTORCYCLE'?'\\uD83C\\uDFCD':'\\uD83D\\uDE97';
    memberM[u.userId]=L.marker([u.lat,u.lng],{icon:mkIcon(em,34)}).bindPopup(u.name).addTo(map);
  });
}
// Long-press to add geofence
var lpTimer=null;
document.getElementById('map').addEventListener('touchstart',function(e){
  var t=e.touches[0];
  lpTimer=setTimeout(function(){
    var pt=map.containerPointToLatLng(L.point(t.clientX,t.clientY));
    window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify({type:'longpress',lat:pt.lat,lng:pt.lng}));
  },700);
},{passive:true});
document.getElementById('map').addEventListener('touchmove',function(){clearTimeout(lpTimer);},{passive:true});
document.getElementById('map').addEventListener('touchend',function(){clearTimeout(lpTimer);},{passive:true});
</script>
</body>
</html>`
}

// ─── Component ─────────────────────────────────────────────────────────────────

export default function CircleDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const { user } = useAuthStore()
  const { getCircle, createGeofence, deleteGeofence, loading } = useCircle()
  const { memberLocations } = useCircleLocation(id ?? null)

  const [circle, setCircle] = useState<Circle | null>(null)
  const [tab, setTab] = useState<'map' | 'members' | 'zones'>('map')
  const [gfModal, setGfModal] = useState(false)
  const [gfName, setGfName] = useState('')
  const [gfRadius, setGfRadius] = useState('200')
  const [pendingPin, setPendingPin] = useState<{ lat: number; lng: number } | null>(null)

  const webViewRef = useRef<WebView>(null)
  const mapLoaded = useRef(false)

  const inject = useCallback((js: string) => {
    if (mapLoaded.current) webViewRef.current?.injectJavaScript(js + ';true;')
  }, [])

  const load = useCallback(async () => {
    if (!id) return
    const data = await getCircle(id)
    setCircle(data)
  }, [id, getCircle])

  useEffect(() => { load() }, [load])

  // Update live member markers
  useEffect(() => {
    const members = [...memberLocations.values()].map((l) => ({
      userId: l.userId,
      lat: l.lat,
      lng: l.lng,
      name: l.name,
      vehicleType: l.vehicleType,
    }))
    inject(`updateMembers(${JSON.stringify(members)})`)
  }, [memberLocations, inject])

  async function handleAddGeofence() {
    if (!id || !pendingPin || !gfName.trim()) return
    const radiusM = parseFloat(gfRadius)
    if (isNaN(radiusM) || radiusM <= 0) {
      Alert.alert('Raio inválido', 'Informe um raio em metros maior que 0.')
      return
    }
    const gf = await createGeofence(id, {
      name: gfName.trim(),
      lat: pendingPin.lat,
      lng: pendingPin.lng,
      radiusM,
    })
    if (gf) {
      setGfModal(false)
      setGfName('')
      setGfRadius('200')
      setPendingPin(null)
      load()
    }
  }

  async function handleDeleteGeofence(gf: Geofence) {
    if (!id) return
    Alert.alert('Remover zona', `Remover a zona "${gf.name}"?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Remover',
        style: 'destructive',
        onPress: async () => {
          await deleteGeofence(id, gf.id)
          load()
        },
      },
    ])
  }

  if (!circle) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: '#f3f4f6' }} className="items-center justify-center">
        <ActivityIndicator color="#2979c4" />
      </SafeAreaView>
    )
  }

  const allMembers = [
    ...(circle.owner ? [{ user: circle.owner, isOwner: true }] : []),
    ...(circle.members?.map((m) => ({ user: m.user, isOwner: false })) ?? []),
  ]

  // Use the first geofence or Brazil's center as initial view
  const initLat = circle.geofences?.[0]?.lat ?? -14.235
  const initLng = circle.geofences?.[0]?.lng ?? -51.925
  const initZoom = circle.geofences?.[0] ? 14 : 4

  return (
    <>
      <Stack.Screen
        options={{
          title: circle.name,
          headerStyle: { backgroundColor: '#1a3a5c' },
          headerTintColor: '#ffffff',
        }}
      />
      <SafeAreaView style={{ flex: 1, backgroundColor: '#f3f4f6' }} edges={['bottom']}>
        {/* Tabs */}
        <View className="flex-row bg-white mx-4 mt-3 rounded-xl p-1 border border-gray-200">
          {(['map', 'members', 'zones'] as const).map((t) => (
            <TouchableOpacity
              key={t}
              onPress={() => setTab(t)}
              className="flex-1 py-2 rounded-lg items-center"
              style={tab === t ? { backgroundColor: '#2979c4' } : undefined}
            >
              <Text
                className="text-sm font-semibold"
                style={{ color: tab === t ? 'white' : '#9ca3af' }}
              >
                {t === 'map' ? '🗺 Mapa' : t === 'members' ? '👥 Membros' : '📍 Zonas'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* MAP TAB */}
        {tab === 'map' && (
          <View className="flex-1 mt-3 mx-4 rounded-2xl overflow-hidden">
            <WebView
              ref={webViewRef}
              source={{
                html: buildCircleMapHTML(
                  circle.geofences ?? [],
                  initLat,
                  initLng,
                  initZoom,
                ),
              }}
              style={{ flex: 1 }}
              onLoadStart={() => { mapLoaded.current = false }}
              onLoad={() => {
                mapLoaded.current = true
                // Re-inject member locations after any WebView reload
                const members = [...memberLocations.values()].map((l) => ({
                  userId: l.userId,
                  lat: l.lat,
                  lng: l.lng,
                  name: l.name,
                  vehicleType: l.vehicleType,
                }))
                webViewRef.current?.injectJavaScript(
                  `updateMembers(${JSON.stringify(members)});true;`,
                )
              }}
              onMessage={(e) => {
                try {
                  const msg = JSON.parse(e.nativeEvent.data)
                  if (msg.type === 'longpress') {
                    setPendingPin({ lat: msg.lat, lng: msg.lng })
                    setGfModal(true)
                  }
                } catch {}
              }}
              javaScriptEnabled
              domStorageEnabled
              originWhitelist={['*']}
            />
            <View className="absolute bottom-3 right-3 bg-white/90 rounded-lg px-3 py-1.5 border border-gray-200">
              <Text className="text-gray-500 text-xs">
                Pressione e segure para criar zona
              </Text>
            </View>
          </View>
        )}

        {/* MEMBERS TAB */}
        {tab === 'members' && (
          <ScrollView
            className="flex-1 mt-3 px-4"
            contentContainerStyle={{ paddingBottom: 24 }}
          >
            {circle.role === 'owner' && (
              <View className="bg-white rounded-2xl p-4 mb-4 border border-gray-200">
                <Text className="text-gray-500 text-xs mb-1">Código de convite</Text>
                <Text className="text-3xl font-mono font-bold tracking-[8px]" style={{ color: '#2979c4' }}>
                  {circle.inviteCode}
                </Text>
                <Text className="text-gray-400 text-xs mt-1">
                  Compartilhe para adicionar membros
                </Text>
              </View>
            )}

            {allMembers.map(({ user: u, isOwner }) => {
              const liveData = memberLocations.get(u.id)
              return (
                <TouchableOpacity
                  key={u.id}
                  onPress={() => router.push(`/(app)/circles/${id}/history/${u.id}`)}
                  className="bg-white rounded-2xl p-4 mb-3 flex-row items-center border border-gray-100"
                  style={{ shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 4, elevation: 1 }}
                >
                  <View className="rounded-full w-11 h-11 items-center justify-center mr-3" style={{ backgroundColor: '#eff6ff' }}>
                    <Text style={{ fontSize: 22 }}>
                      {u.vehicleType === 'MOTORCYCLE' ? '🏍️' : '🚗'}
                    </Text>
                  </View>
                  <View className="flex-1">
                    <View className="flex-row items-center gap-2">
                      <Text className="text-gray-800 font-semibold">{u.name}</Text>
                      {isOwner && <Text className="text-xs">👑</Text>}
                      {u.id === user?.id && (
                        <Text className="text-gray-400 text-xs">(você)</Text>
                      )}
                    </View>
                    <Text className="text-gray-400 text-xs">{u.plate ?? u.email}</Text>
                  </View>
                  <View className="items-end">
                    <View className={`w-2.5 h-2.5 rounded-full ${liveData ? 'bg-green-500' : 'bg-gray-300'}`} />
                    <Text className="text-gray-400 text-xs mt-1">
                      {liveData ? 'online' : 'offline'}
                    </Text>
                  </View>
                </TouchableOpacity>
              )
            })}
          </ScrollView>
        )}

        {/* ZONES TAB */}
        {tab === 'zones' && (
          <ScrollView
            className="flex-1 mt-3 px-4"
            contentContainerStyle={{ paddingBottom: 24 }}
          >
            <TouchableOpacity
              onPress={() => setTab('map')}
              className="bg-white rounded-2xl p-4 mb-4 flex-row items-center gap-3 border border-gray-200"
            >
              <View className="w-9 h-9 rounded-xl items-center justify-center" style={{ backgroundColor: '#eff6ff' }}>
                <Text className="text-xl">➕</Text>
              </View>
              <View>
                <Text className="text-gray-800 font-semibold">Adicionar zona</Text>
                <Text className="text-gray-400 text-xs">
                  Pressione e segure no mapa para criar
                </Text>
              </View>
            </TouchableOpacity>

            {!circle.geofences?.length && (
              <Text className="text-gray-400 text-center mt-8">Nenhuma zona criada</Text>
            )}

            {circle.geofences?.map((gf) => (
              <View
                key={gf.id}
                className="bg-white rounded-2xl p-4 mb-3 flex-row items-center border border-gray-100"
                style={{ shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 4, elevation: 1 }}
              >
                <View className="w-9 h-9 rounded-xl items-center justify-center mr-3" style={{ backgroundColor: '#eff6ff' }}>
                  <Text>📍</Text>
                </View>
                <View className="flex-1">
                  <Text className="text-gray-800 font-semibold">{gf.name}</Text>
                  <Text className="text-gray-400 text-xs mt-0.5">
                    Raio: {gf.radiusM}m · {gf.lat.toFixed(4)}, {gf.lng.toFixed(4)}
                  </Text>
                </View>
                <TouchableOpacity onPress={() => handleDeleteGeofence(gf)}>
                  <Text className="text-red-400 text-lg">🗑</Text>
                </TouchableOpacity>
              </View>
            ))}
          </ScrollView>
        )}

        {/* Add geofence modal */}
        <Modal visible={gfModal} transparent animationType="fade">
          <View className="flex-1 items-center justify-center px-6" style={{ backgroundColor: 'rgba(0,0,0,0.45)' }}>
            <View className="bg-white rounded-3xl p-6 w-full" style={{ shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.15, shadowRadius: 24, elevation: 12 }}>
              <Text className="font-bold text-lg mb-1" style={{ color: '#1a3a5c' }}>
                Nova zona de notificação
              </Text>
              <Text className="text-gray-400 text-sm mb-4">
                Defina nome e raio para esta área.
              </Text>

              <TextInput
                value={gfName}
                onChangeText={setGfName}
                placeholder="Nome da zona (ex: Casa)"
                placeholderTextColor="#9ca3af"
                className="bg-gray-50 text-gray-800 rounded-xl px-4 py-3 mb-3 border border-gray-200"
              />
              <TextInput
                value={gfRadius}
                onChangeText={setGfRadius}
                placeholder="Raio em metros (ex: 200)"
                placeholderTextColor="#9ca3af"
                keyboardType="numeric"
                className="bg-gray-50 text-gray-800 rounded-xl px-4 py-3 mb-4 border border-gray-200"
              />

              <View className="flex-row gap-3">
                <TouchableOpacity
                  onPress={() => { setGfModal(false); setPendingPin(null) }}
                  className="flex-1 bg-gray-100 rounded-2xl py-3 items-center border border-gray-200"
                >
                  <Text className="text-gray-600 font-semibold">Cancelar</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleAddGeofence}
                  disabled={loading}
                  className="flex-1 rounded-2xl py-3 items-center"
                  style={{ backgroundColor: '#2979c4' }}
                >
                  {loading
                    ? <ActivityIndicator color="white" size="small" />
                    : <Text className="text-white font-bold">Criar</Text>
                  }
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      </SafeAreaView>
    </>
  )
}
