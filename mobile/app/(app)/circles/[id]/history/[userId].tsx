import { useEffect, useState, useCallback, useMemo } from 'react'
import { View, Text, ScrollView, ActivityIndicator } from 'react-native'
import { WebView } from 'react-native-webview'
import { useLocalSearchParams, Stack } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useCircle } from '../../../../../src/hooks/useCircle'
import { LocationHistoryPoint } from '../../../../../src/types'

function formatDate(iso: string) {
  const d = new Date(iso)
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })
}

function formatTime(iso: string) {
  const d = new Date(iso)
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

function groupByDay(points: LocationHistoryPoint[]) {
  const groups: Record<string, LocationHistoryPoint[]> = {}
  for (const p of points) {
    const day = new Date(p.timestamp).toLocaleDateString('pt-BR')
    if (!groups[day]) groups[day] = []
    groups[day].push(p)
  }
  return groups
}

function buildHistoryMapHTML(
  coords: Array<[number, number]>,
  centerLat: number,
  centerLng: number,
): string {
  const coordsJson = JSON.stringify(coords)
  const startJson = JSON.stringify(coords[0])
  const endJson = JSON.stringify(coords[coords.length - 1])
  return `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>*{margin:0;padding:0}html,body,#map{height:100%;width:100%;background:#18181b}</style>
</head>
<body>
<div id="map"></div>
<script>
var map=L.map('map',{zoomControl:false,attributionControl:false}).setView([${centerLat},${centerLng}],14);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19}).addTo(map);
var coords=${coordsJson};
if(coords.length>1){
  var line=L.polyline(coords,{color:'#f97316',weight:3}).addTo(map);
  map.fitBounds(line.getBounds(),{padding:[12,12]});
}
if(coords.length>0){
  var startIc=L.divIcon({html:'<div style="background:#22c55e;width:12px;height:12px;border-radius:50%;border:2px solid white"></div>',iconSize:[12,12],iconAnchor:[6,6],className:''});
  var endIc=L.divIcon({html:'<div style="background:#f97316;width:12px;height:12px;border-radius:50%;border:2px solid white"></div>',iconSize:[12,12],iconAnchor:[6,6],className:''});
  L.marker(${startJson},{icon:startIc}).bindPopup('In\\u00edcio').addTo(map);
  L.marker(${endJson},{icon:endIc}).bindPopup('\\u00daltimo ponto').addTo(map);
}
</script>
</body>
</html>`
}

export default function MemberHistoryScreen() {
  const { id, userId } = useLocalSearchParams<{ id: string; userId: string }>()
  const { getMemberHistory } = useCircle()
  const [history, setHistory] = useState<LocationHistoryPoint[]>([])
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    if (!id || !userId) return
    setLoading(true)
    const data = await getMemberHistory(id, userId, 7)
    setHistory(data)
    setLoading(false)
  }, [id, userId, getMemberHistory])

  useEffect(() => { load() }, [load])

  const coords = history.map((p): [number, number] => [p.lat, p.lng])

  // Build map HTML once history is available
  const mapHtml = useMemo(() => {
    if (coords.length === 0) return null
    const centerLat = coords[0][0]
    const centerLng = coords[0][1]
    return buildHistoryMapHTML(coords, centerLat, centerLng)
  }, [history])

  const grouped = groupByDay(history)

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Histórico (7 dias)',
          headerStyle: { backgroundColor: '#18181b' },
          headerTintColor: '#f97316',
        }}
      />
      <SafeAreaView className="flex-1 bg-zinc-900" edges={['bottom']}>
        {loading ? (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator color="#f97316" />
          </View>
        ) : (
          <>
            {/* Map showing full trace */}
            <View className="h-64 mx-4 mt-3 rounded-2xl overflow-hidden">
              {mapHtml ? (
                <WebView
                  source={{ html: mapHtml }}
                  style={{ flex: 1 }}
                  javaScriptEnabled
                  domStorageEnabled
                  originWhitelist={['*']}
                />
              ) : (
                <View className="flex-1 bg-zinc-800 items-center justify-center">
                  <Text className="text-zinc-500 text-sm">Sem pontos para exibir</Text>
                </View>
              )}
              <View className="absolute top-2 right-2 bg-zinc-900/80 rounded-lg px-2 py-1">
                <Text className="text-zinc-300 text-xs">{history.length} pontos</Text>
              </View>
            </View>

            {/* Timeline grouped by day */}
            <ScrollView
              className="flex-1 mt-3 px-4"
              contentContainerStyle={{ paddingBottom: 32 }}
            >
              {!history.length && (
                <Text className="text-zinc-500 text-center mt-10">
                  Sem histórico nos últimos 7 dias
                </Text>
              )}

              {Object.entries(grouped)
                .reverse()
                .map(([day, points]) => (
                  <View key={day} className="mb-4">
                    <Text className="text-orange-400 text-sm font-semibold mb-2">{day}</Text>
                    {points
                      .slice()
                      .reverse()
                      .map((p, i) => (
                        <View
                          key={i}
                          className="flex-row items-center bg-zinc-800 rounded-xl px-4 py-2.5 mb-1.5"
                        >
                          <Text className="text-zinc-500 text-xs w-12">
                            {formatTime(p.timestamp)}
                          </Text>
                          <View className="flex-row flex-1 gap-4 ml-2">
                            <Text className="text-zinc-300 text-xs">
                              {p.lat.toFixed(5)}, {p.lng.toFixed(5)}
                            </Text>
                          </View>
                          {p.speed != null && (
                            <Text className="text-zinc-500 text-xs">
                              {(p.speed * 3.6).toFixed(0)} km/h
                            </Text>
                          )}
                        </View>
                      ))}
                  </View>
                ))}
            </ScrollView>
          </>
        )}
      </SafeAreaView>
    </>
  )
}
