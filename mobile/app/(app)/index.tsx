import * as Location from 'expo-location'
import * as SecureStore from 'expo-secure-store'
import { router } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  Animated,
  Dimensions,
  FlatList,
  ScrollView,
  StatusBar,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { WebView } from 'react-native-webview'
import { useLocation } from '../../src/hooks/useLocation'
import { useNearbyUsers } from '../../src/hooks/useNearbyUsers'
import { useRouteRecording } from '../../src/hooks/useRouteRecording'
import { useAuthStore } from '../../src/store/auth.store'

// ─── Types ─────────────────────────────────────────────────────────────────────

interface Place {
  id: string
  name: string
  displayName: string
  lat: number
  lng: number
}

interface RecentDest {
  name: string
  displayName: string
  lat: number
  lng: number
}

interface NominatimResult {
  place_id: string | number
  display_name: string
  lat: string
  lon: string
}


// ─── Constants ─────────────────────────────────────────────────────────────────

const RECENT_KEY = 'nav_recent_v1'
const { height: SCREEN_HEIGHT } = Dimensions.get('window')
const SHEET_HEIGHT = SCREEN_HEIGHT * 0.65

const SHORTCUTS = [
  { id: 'home', icon: '🏠', label: 'Casa' },
  { id: 'work', icon: '💼', label: 'Trabalho' },
  { id: 'new',  icon: '+',  label: 'Novo' },
]

// ─── Helpers ───────────────────────────────────────────────────────────────────

function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000
  const rad = (d: number) => (d * Math.PI) / 180
  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

function fmtDist(m: number): string {
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`
}

function fmtTime(s: number): string {
  const mins = Math.round(s / 60)
  return mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)}h ${mins % 60}min`
}

async function loadRecent(): Promise<RecentDest[]> {
  try {
    const s = await SecureStore.getItemAsync(RECENT_KEY)
    return s ? (JSON.parse(s) as RecentDest[]) : []
  } catch { return [] }
}

async function saveRecent(dest: RecentDest): Promise<void> {
  try {
    const all = await loadRecent()
    const deduped = all.filter(d => Math.abs(d.lat - dest.lat) > 0.0001 || Math.abs(d.lng - dest.lng) > 0.0001)
    await SecureStore.setItemAsync(RECENT_KEY, JSON.stringify([dest, ...deduped].slice(0, 5)))
  } catch {}
}

// ─── Leaflet map HTML ───────────────────────────────────────────────────────────

function buildMapHTML(lat: number, lng: number): string {
  return `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>*{margin:0;padding:0}html,body,#map{height:100%;width:100%;background:#F8F9FA}</style>
</head>
<body>
<div id="map"></div>
<script>
var map=L.map('map',{zoomControl:false,attributionControl:false}).setView([${lat},${lng}],17);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19}).addTo(map);
var uMkr=null,homeMkr=null,nearbyM={},recLine=null,recCoords=[],routeLine=null,dMkr=null;
function mk(bg,b,e,sz){
  return L.divIcon({
    html:'<div style="background:'+bg+';width:'+sz+'px;height:'+sz+'px;border-radius:50%;border:2px solid '+b+';display:flex;align-items:center;justify-content:center;font-size:'+(sz*.55)+'px;box-shadow:0 2px 8px rgba(0,0,0,.35)">'+e+'</div>',
    iconSize:[sz,sz],iconAnchor:[sz/2,sz/2],className:''
  });
}
/* ── User location marker: directional arrow + street label ── */
var uHeading=0,uLastRevGeo=null,uRevGeoTimer=null;
function initUserMarker(lat,lng){
  var html=
    '<div style="position:relative;width:46px;height:46px">'+
      '<div style="width:46px;height:46px;border-radius:50%;'+
           'background:rgba(41,121,196,0.18);border:1.5px solid rgba(41,121,196,0.38);'+
           'display:flex;align-items:center;justify-content:center;'+
           'box-shadow:0 2px 14px rgba(41,121,196,0.32)">'+
        '<div id="ulm-arrow" style="transform:rotate(0deg);transition:transform 0.38s cubic-bezier(.4,0,.2,1);'+
             'display:flex;align-items:center;justify-content:center">'+
          '<svg width="20" height="24" viewBox="0 0 20 24" xmlns="http://www.w3.org/2000/svg">'+
          '<path d="M10 1L19 22L10 17.5L1 22Z" fill="#1A73E8" stroke="white" stroke-width="1.8" stroke-linejoin="round"/>'+
          '</svg>'+
        '</div>'+
      '</div>'+
      '<div id="ulm-street" style="'+
           'position:absolute;top:50px;left:50%;transform:translateX(-50%);'+
           'background:white;border-radius:10px;padding:3px 9px;'+
           'font-size:11px;font-weight:700;color:#1a3a5c;'+
           'white-space:nowrap;max-width:130px;overflow:hidden;text-overflow:ellipsis;'+
           'box-shadow:0 2px 8px rgba(0,0,0,0.18);font-family:sans-serif;'+
           'letter-spacing:0.15px;display:none;text-align:center">'+
      '</div>'+
    '</div>';
  var icon=L.divIcon({html:html,iconSize:[46,46],iconAnchor:[23,23],className:''});
  uMkr=L.marker([lat,lng],{icon:icon,zIndexOffset:9999}).addTo(map);
}
/* Helper: query an element inside the user marker via Leaflet's getElement() */
function ulmEl(id){
  var root=uMkr?uMkr.getElement():null;
  return root?root.querySelector('[id="'+id+'"]'):null;
}
function setStreetLabel(s){
  var lb=ulmEl('ulm-street');
  if(!lb)return;
  if(s){lb.textContent=s;lb.style.display='block';}else{lb.style.display='none';}
}
function doRevGeo(lat,lng){
  if(uLastRevGeo&&Math.abs(lat-uLastRevGeo[0])<0.0003&&Math.abs(lng-uLastRevGeo[1])<0.0003)return;
  if(uRevGeoTimer)clearTimeout(uRevGeoTimer);
  uRevGeoTimer=setTimeout(function(){
    uLastRevGeo=[lat,lng];
    fetch('https://nominatim.openstreetmap.org/reverse?format=json&lat='+lat+'&lon='+lng+'&zoom=18&addressdetails=1',
      {headers:{'User-Agent':'MotoTrack/1.0','Accept-Language':'pt-BR,pt;q=0.9'}})
    .then(function(r){return r.json();})
    .then(function(d){
      var a=d.address||{};
      var s=a.road||a.pedestrian||a.footway||a.path||a.residential||a.suburb||'';
      if(a.house_number&&s)s+=', '+a.house_number;
      setStreetLabel(s);
    }).catch(function(){});
  },1000);
}
/* Orange home pin — saved home address, anchor at pin tip */
function homePinIcon(){
  return L.divIcon({
    html:'<div style="position:relative;width:38px;height:46px;'+
         'filter:drop-shadow(0 4px 10px rgba(0,0,0,0.32))">'+
         '<svg viewBox="0 0 38 46" width="38" height="46" xmlns="http://www.w3.org/2000/svg">'+
         '<path d="M19 0C8.507 0 0 8.507 0 19 0 33.25 19 46 19 46s19-12.75 19-27C38 8.507 29.493 0 19 0Z" fill="#FF6D00"/>'+
         '<circle cx="19" cy="19" r="12" fill="white"/>'+
         '</svg>'+
         '<div style="position:absolute;top:6px;left:50%;transform:translateX(-50%);font-size:14px;line-height:1">🏠</div>'+
         '</div>',
    iconSize:[38,46],iconAnchor:[19,46],className:''
  });
}
/* Update user position + heading + street label */
function updateUser(lat,lng,heading){
  /* Guard: reject null / NaN coordinates */
  var lt=parseFloat(lat),ln=parseFloat(lng);
  if(isNaN(lt)||isNaN(ln))return;
  /* Create marker if missing OR if its DOM element was lost (e.g. pane cleared) */
  if(!uMkr||!uMkr.getElement()){
    if(uMkr){try{map.removeLayer(uMkr);}catch(e){}uMkr=null;}
    initUserMarker(lt,ln);
  }else{
    uMkr.setLatLng([lt,ln]);
  }
  var h=(heading!=null&&!isNaN(Number(heading)))?Number(heading):uHeading;
  uHeading=h;
  var a=ulmEl('ulm-arrow');
  if(a)a.style.transform='rotate('+h+'deg)';
  doRevGeo(lt,ln);
}
/* Show or move the home-address pin */
function showHome(lat,lng){
  if(homeMkr){homeMkr.setLatLng([lat,lng]);}
  else{homeMkr=L.marker([lat,lng],{icon:homePinIcon(),zIndexOffset:900}).addTo(map);}
}
/* Remove the home pin (e.g. when user clears their home address) */
function removeHome(){
  if(homeMkr){map.removeLayer(homeMkr);homeMkr=null;}
}
function updateNearby(users){
  Object.values(nearbyM).forEach(function(m){map.removeLayer(m);});
  nearbyM={};
  users.forEach(function(u){
    var ic=mk('#d1d5db','#9ca3af',u.vehicleType==='MOTORCYCLE'?'\\uD83C\\uDFCD':'\\uD83D\\uDE97',30);
    nearbyM[u.userId]=L.marker([u.lat,u.lng],{icon:ic}).bindPopup(u.name).addTo(map);
  });
}
function addPoint(lat,lng){
  recCoords.push([lat,lng]);
  if(recLine)map.removeLayer(recLine);
  if(recCoords.length>1)recLine=L.polyline(recCoords,{color:'#ef4444',weight:4}).addTo(map);
}
function clearRecRoute(){recCoords=[];if(recLine){map.removeLayer(recLine);recLine=null;}}
function showRoute(ll,dLat,dLng){
  if(routeLine)map.removeLayer(routeLine);
  routeLine=L.polyline(ll,{color:'#2979c4',weight:5,opacity:.85}).addTo(map);
  map.fitBounds(routeLine.getBounds(),{padding:[60,60]});
  if(dMkr)map.removeLayer(dMkr);
  dMkr=L.marker([dLat,dLng],{icon:mk('#ef4444','white','\\uD83D\\uDCCD',36)}).addTo(map);
}
function clearRoute(){
  if(routeLine){map.removeLayer(routeLine);routeLine=null;}
  if(dMkr){map.removeLayer(dMkr);dMkr=null;}
}
function center(lat,lng){map.setView([lat,lng],map.getZoom());}
map.on('dragstart',function(){
  window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify({type:'pan'}));
});
</script>
</body>
</html>`
}

// ─── Component ──────────────────────────────────────────────────────────────────

export default function MapScreen() {
  const insets = useSafeAreaInsets()
  const { user } = useAuthStore()
  const { location, hasPermission, isTracking, startTracking, stopTracking } = useLocation()
  const nearbyUsers = useNearbyUsers()
  const { isRecording, startRecording, stopRecording } = useRouteRecording()

  const webViewRef = useRef<WebView>(null)
  const mapLoaded = useRef(false)
  const followUser = useRef(true)
  const isRecordingRef = useRef(isRecording)
  const hadRoute = useRef(false)
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const destInputRef = useRef<TextInput>(null)

  // ── Initial GPS bootstrap (eliminates the São Paulo → real-location jump) ──
  const [initialCoords, setInitialCoords] = useState<{ lat: number; lng: number } | null>(null)
  const [gpsReady, setGpsReady] = useState(false)

  const [sheetOpen, setSheetOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [suggestions, setSuggestions] = useState<Place[]>([])
  const [recentDests, setRecentDests] = useState<RecentDest[]>([])
  const [loadingSugg, setLoadingSugg] = useState(false)

  const sheetAnim = useRef(new Animated.Value(SHEET_HEIGHT)).current

  const inject = useCallback((js: string) => {
    if (mapLoaded.current) webViewRef.current?.injectJavaScript(js + ';true;')
  }, [])

  // Bootstrap: get real coordinates BEFORE rendering the map WebView.
  // Step 1 — getLastKnownPositionAsync: returns instantly from OS cache (most devices).
  // Step 2 — getCurrentPositionAsync: more accurate, may take 1-3 s.
  // In either case setGpsReady(true) so the spinner disappears.
  useEffect(() => {
    let cancelled = false
    async function bootstrap() {
      const { status } = await Location.requestForegroundPermissionsAsync()
      if (cancelled) return
      if (status !== 'granted') {
        setGpsReady(true) // show map with fallback coords
        return
      }
      // Fast path — last known (usually instant)
      try {
        const last = await Location.getLastKnownPositionAsync()
        if (last && !cancelled) {
          setInitialCoords({ lat: last.coords.latitude, lng: last.coords.longitude })
          setGpsReady(true)
          return
        }
      } catch {}
      // Slow path — current position
      try {
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })
        if (!cancelled) setInitialCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude })
      } catch {}
      if (!cancelled) setGpsReady(true)
    }
    bootstrap()
    return () => { cancelled = true }
  }, [])

  useEffect(() => { isRecordingRef.current = isRecording }, [isRecording])

  useEffect(() => {
    if (!isRecording && hadRoute.current) { inject('clearRecRoute()'); hadRoute.current = false }
  }, [isRecording, inject])

  useEffect(() => {
    if (!location) return
    inject(`updateUser(${location.lat},${location.lng},${location.heading ?? 'null'})`)
    if (followUser.current) inject(`center(${location.lat},${location.lng})`)
    if (isRecordingRef.current) { inject(`addPoint(${location.lat},${location.lng})`); hadRoute.current = true }
  }, [location, inject])

  useEffect(() => { inject(`updateNearby(${JSON.stringify(nearbyUsers)})`) }, [nearbyUsers, inject])

  // ── Home address pin ────────────────────────────────────────────────────────
  // Runs whenever the map becomes ready OR user profile changes (e.g. after
  // settings screen saves new home coordinates).
  useEffect(() => {
    if (!mapLoaded.current) return
    if (user?.homeLat != null && user?.homeLng != null) {
      inject(`showHome(${user.homeLat},${user.homeLng})`)
    } else {
      inject('removeHome()')
    }
  }, [user?.homeLat, user?.homeLng, inject])

  useEffect(() => { loadRecent().then(setRecentDests) }, [])

  useEffect(() => {
    if (searchTimer.current) clearTimeout(searchTimer.current)
    if (query.length < 3) { setSuggestions([]); return }
    searchTimer.current = setTimeout(async () => {
      setLoadingSugg(true)
      try {
        const p = new URLSearchParams({ format: 'json', q: query, limit: '5', 'accept-language': 'pt-BR', countrycodes: 'br' })
        const r = await fetch(`https://nominatim.openstreetmap.org/search?${p}`, { headers: { 'User-Agent': 'MotoTrack/1.0' } })
        const data = (await r.json()) as NominatimResult[]
        setSuggestions(data.map(d => ({
          id: String(d.place_id),
          name: d.display_name.split(',')[0].trim(),
          displayName: d.display_name,
          lat: parseFloat(d.lat),
          lng: parseFloat(d.lon),
        })))
      } catch { setSuggestions([]) }
      finally { setLoadingSugg(false) }
    }, 600)
  }, [query])

  // ── Sheet animation ─────────────────────────────────────────────────────────

  function openSheet() {
    setSheetOpen(true)
    Animated.spring(sheetAnim, { toValue: 0, useNativeDriver: true, tension: 80, friction: 12 }).start(() => {
      destInputRef.current?.focus()
    })
  }

  function closeSheet() {
    Animated.spring(sheetAnim, { toValue: SHEET_HEIGHT, useNativeDriver: true, tension: 100, friction: 14 }).start(() => {
      setSheetOpen(false)
      setQuery('')
      setSuggestions([])
      inject('clearRoute()')
    })
  }

  // ── Navigate to destination ─────────────────────────────────────────────────

  async function handleSelectPlace(place: Place) {
    let fromLat = location?.lat
    let fromLng = location?.lng

    if (fromLat == null || fromLng == null) {
      try {
        const pos = await Location.getLastKnownPositionAsync()
        if (pos) { fromLat = pos.coords.latitude; fromLng = pos.coords.longitude }
      } catch {}
    }

    if (fromLat == null || fromLng == null) {
      Alert.alert('Localização indisponível', 'Não foi possível obter sua posição. Verifique as permissões de localização.')
      return
    }

    void saveRecent({ name: place.name, displayName: place.displayName, lat: place.lat, lng: place.lng })
    closeSheet()
    router.push({
      pathname: '/(app)/navigate',
      params: { name: place.name, displayName: place.displayName, lat: String(place.lat), lng: String(place.lng) },
    })
  }

  function handleSelectRecent(r: RecentDest) {
    void handleSelectPlace({ id: `${r.lat}_${r.lng}`, name: r.name, displayName: r.displayName, lat: r.lat, lng: r.lng })
  }

  function handleShortcut(id: string) {
    if (id === 'gas')     { setQuery('Posto de gasolina'); openSheet() }
    else if (id === 'parking') { setQuery('Estacionamento');  openSheet() }
    else openSheet()
  }

  async function handleToggleTracking() {
    if (isTracking) {
      if (isRecording) stopRecording()
      await stopTracking()
    } else {
      const ok = await startTracking()
      if (!ok) Alert.alert('Permissão necessária', 'Ative a permissão de localização.')
    }
  }

  // ─── Derived ───────────────────────────────────────────────────────────────

  // initialCoords comes from the bootstrap effect (real GPS); only fall back to SP if everything fails
  const defaultLat = initialCoords?.lat ?? location?.lat ?? -23.5505
  const defaultLng = initialCoords?.lng ?? location?.lng ?? -46.6333
  const speedKmh = location?.speed != null ? Math.round(location.speed * 3.6) : 0
  const listData: (Place | RecentDest)[] = query.length >= 3 ? suggestions : recentDests

  // ─── Render ────────────────────────────────────────────────────────────────

  return (
    <View style={{ flex: 1, backgroundColor: '#e8edf2' }}>
      <StatusBar barStyle="dark-content" translucent backgroundColor="transparent" />

      {/* ── Full-screen map ─────────────────────────────────────────────────── */}
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
        {gpsReady ? (
          <WebView
            ref={webViewRef}
            source={{ html: buildMapHTML(defaultLat, defaultLng) }}
            style={{ flex: 1 }}
            javaScriptEnabled domStorageEnabled originWhitelist={['*']}
            onLoad={() => {
              mapLoaded.current = true
              // Inject user marker immediately with best available coords.
              // Without this, a race condition prevents the marker from appearing:
              // the location useEffect may have already fired while loaded=false.
              const lat = location?.lat ?? initialCoords?.lat
              const lng = location?.lng ?? initialCoords?.lng
              if (lat != null && lng != null) {
                inject(`updateUser(${lat},${lng},${location?.heading ?? 'null'})`)
              }
              if (user?.homeLat != null && user?.homeLng != null) {
                inject(`showHome(${user.homeLat},${user.homeLng})`)
              }
            }}
            onMessage={(e) => {
              try {
                const msg = JSON.parse(e.nativeEvent.data) as { type: string }
                if (msg.type === 'pan') followUser.current = false
              } catch {}
            }}
          />
        ) : (
          <View style={{ flex: 1, backgroundColor: '#F8F9FA', alignItems: 'center', justifyContent: 'center', gap: 14 }}>
            <ActivityIndicator size="large" color="#1A73E8" />
            <Text style={{ color: '#5F6368', fontSize: 15, fontWeight: '500' }}>Obtendo localização...</Text>
          </View>
        )}
      </View>

      {/* ── Floating top buttons ─────────────────────────────────────────── */}
      <View style={{
        position: 'absolute', top: insets.top + 10, left: 12, right: 12,
        flexDirection: 'row', justifyContent: 'space-between',
      }}>
        {/* Hamburger → Settings (square shape) */}
        <TouchableOpacity
          style={styles.floatBtnSquare}
          onPress={() => router.push('/(app)/settings')}
          activeOpacity={0.8}
        >
          <Text style={{ fontSize: 20 }}>☰</Text>
        </TouchableOpacity>

        {/* Music note — pink circular button */}
        <TouchableOpacity
          style={styles.floatBtnPink}
          onPress={() => router.push('/(app)/settings')}
          activeOpacity={0.8}
        >
          <Text style={{ fontSize: 22 }}>♪</Text>
        </TouchableOpacity>
      </View>

      {/* ── Speed HUD (when tracking) ─────────────────────────────────────── */}
      {isTracking && (
        <View style={[styles.hudCard, { position: 'absolute', top: insets.top + 68, left: 12 }]}>
          <Text style={{ color: '#6b7280', fontSize: 10 }}>km/h</Text>
          <Text style={{ color: '#1a3a5c', fontWeight: 'bold', fontSize: 18, lineHeight: 22 }}>{speedKmh}</Text>
        </View>
      )}

      {/* ── Nearby count (when tracking) ──────────────────────────────────── */}
      {isTracking && nearbyUsers.length > 0 && (
        <View style={[styles.hudCard, { position: 'absolute', top: insets.top + 68, right: 12 }]}>
          <Text style={{ color: '#6b7280', fontSize: 10 }}>próx.</Text>
          <Text style={{ color: '#1a3a5c', fontWeight: 'bold', fontSize: 18, lineHeight: 22 }}>{nearbyUsers.length}</Text>
        </View>
      )}

      {/* ── Floating controls bottom-right ────────────────────────────────── */}
      <View style={{ position: 'absolute', bottom: 175, right: 12, gap: 10 }}>
        {/* Recenter */}
        <TouchableOpacity
          style={styles.floatBtn}
          onPress={() => { followUser.current = true; if (location) inject(`center(${location.lat},${location.lng})`) }}
          activeOpacity={0.8}
        >
          <Text style={{ fontSize: 20 }}>🎯</Text>
        </TouchableOpacity>
      </View>

      {/* ── Tracking / recording controls bottom-left ─────────────────────── */}
      <View style={{ position: 'absolute', bottom: 175, left: 12, gap: 8 }}>
        <TouchableOpacity
          style={[styles.floatBtn, isTracking && { backgroundColor: '#1a3a5c' }]}
          onPress={handleToggleTracking}
          activeOpacity={0.8}
        >
          <Text style={{ fontSize: 18 }}>{isTracking ? '⏸' : '▶'}</Text>
        </TouchableOpacity>
        {isTracking && (
          <TouchableOpacity
            style={[styles.floatBtn, isRecording && { backgroundColor: '#ef4444' }]}
            onPress={() => { if (isRecording) stopRecording(); else startRecording() }}
            activeOpacity={0.8}
          >
            <Text style={{ fontSize: 18 }}>{isRecording ? '⏹' : '⏺'}</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* ── Speed indicator — bottom-left, just above bottom sheet ─────── */}
      {!sheetOpen && (
        <View style={{
          position: 'absolute', bottom: 220, left: 12,
          width: 54, height: 54, borderRadius: 27,
          backgroundColor: '#1a1a2e', alignItems: 'center', justifyContent: 'center',
          shadowColor: '#000', shadowOffset: { width: 0, height: 3 },
          shadowOpacity: 0.3, shadowRadius: 8, elevation: 8,
        }}>
          <Text style={{ color: 'white', fontWeight: 'bold', fontSize: 16, lineHeight: 18 }}>{speedKmh}</Text>
          <Text style={{ color: '#9ca3af', fontSize: 9 }}>km/h</Text>
        </View>
      )}

      {/* ── Alert report button — bottom-right, just above bottom sheet ── */}
      {!sheetOpen && (
        <TouchableOpacity
          style={{
            position: 'absolute', bottom: 220, right: 12,
            width: 54, height: 54, alignItems: 'center', justifyContent: 'center',
          }}
          activeOpacity={0.8}
        >
          {/* Black outline triangle (slightly larger, behind) */}
          <View style={{
            width: 0, height: 0,
            borderLeftWidth: 29, borderRightWidth: 29, borderBottomWidth: 50,
            borderLeftColor: 'transparent', borderRightColor: 'transparent',
            borderBottomColor: '#1a1a1a',
            position: 'absolute',
          }} />
          {/* Yellow filled triangle */}
          <View style={{
            width: 0, height: 0,
            borderLeftWidth: 25, borderRightWidth: 25, borderBottomWidth: 43,
            borderLeftColor: 'transparent', borderRightColor: 'transparent',
            borderBottomColor: '#FFCC00',
            position: 'absolute', bottom: 4,
          }} />
          <Text style={{ color: '#1a1a1a', fontWeight: 'bold', fontSize: 18, marginTop: 20, zIndex: 1 }}>+</Text>
        </TouchableOpacity>
      )}

      {/* ── Permanent bottom panel ─────────────────────────────────────────── */}
      {!sheetOpen && (
        <View style={{
          position: 'absolute', bottom: 0, left: 0, right: 0,
          backgroundColor: 'white', borderTopLeftRadius: 22, borderTopRightRadius: 22,
          paddingTop: 8, paddingBottom: insets.bottom + 10, paddingHorizontal: 14,
          shadowColor: '#000', shadowOffset: { width: 0, height: -3 },
          shadowOpacity: 0.1, shadowRadius: 12, elevation: 12,
        }}>
          {/* Handle */}
          <View style={{ width: 36, height: 4, backgroundColor: '#d1d5db', borderRadius: 2, alignSelf: 'center', marginBottom: 10 }} />

          {/* Search bar — pill shape with mic icon */}
          <TouchableOpacity
            onPress={openSheet}
            activeOpacity={0.85}
            style={{
              flexDirection: 'row', alignItems: 'center', gap: 12,
              backgroundColor: 'white', borderRadius: 999,
              paddingHorizontal: 18, paddingVertical: 13,
              shadowColor: '#000', shadowOffset: { width: 0, height: 3 },
              shadowOpacity: 0.14, shadowRadius: 10, elevation: 6,
              borderWidth: 1, borderColor: '#e5e7eb',
            }}
          >
            <Text style={{ fontSize: 18, color: '#9ca3af' }}>🔍</Text>
            <Text style={{ flex: 1, color: '#9ca3af', fontSize: 15 }}>Para onde?</Text>
            <Text style={{ fontSize: 20, color: '#6b7280' }}>🎙️</Text>
          </TouchableOpacity>

          {/* Shortcuts row — outlined rectangular pill buttons */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 14 }} contentContainerStyle={{ gap: 8, paddingRight: 4 }}>
            {SHORTCUTS.map(s => (
              <TouchableOpacity
                key={s.id}
                onPress={() => handleShortcut(s.id)}
                activeOpacity={0.7}
                style={{
                  flexDirection: 'row', alignItems: 'center', gap: 6,
                  borderWidth: 1.5, borderColor: '#d1d5db', borderRadius: 12,
                  paddingHorizontal: 14, paddingVertical: 10,
                  backgroundColor: 'white',
                }}
              >
                <Text style={{ fontSize: s.id === 'new' ? 16 : 18, color: s.id === 'new' ? '#374151' : undefined, fontWeight: s.id === 'new' ? '600' : 'normal' }}>
                  {s.icon}
                </Text>
                <Text style={{ fontSize: 13, color: '#374151', fontWeight: '600' }}>{s.label}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {/* Recent destinations — label + list */}
          {recentDests.length > 0 && (
            <Text style={{ color: '#9ca3af', fontSize: 12, fontWeight: '500', marginTop: 14, marginBottom: 2, letterSpacing: 0.2 }}>
              Recentes
            </Text>
          )}
          {recentDests.slice(0, 3).map((r, i) => {
            const distM   = location ? haversine(location.lat, location.lng, r.lat, r.lng) : null
            const distKm  = distM != null ? distM / 1000 : null
            const timeMin = distKm != null ? Math.round((distKm / 40) * 60) : null
            const subtitle = distKm != null && timeMin != null
              ? `${timeMin} min • ${distKm.toFixed(1)} km`
              : r.displayName
            return (
              <TouchableOpacity
                key={i}
                onPress={() => handleSelectRecent(r)}
                activeOpacity={0.7}
                style={{
                  flexDirection: 'row', alignItems: 'center',
                  paddingVertical: 10,
                  borderTopWidth: i === 0 ? 0 : 1, borderTopColor: '#f3f4f6',
                }}
              >
                <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: '#f3f4f6', alignItems: 'center', justifyContent: 'center', marginRight: 14 }}>
                  <Text style={{ fontSize: 18, color: '#6b7280' }}>↺</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: '#111827', fontWeight: '600', fontSize: 13 }} numberOfLines={1}>{r.name}</Text>
                  <Text style={{ color: '#9ca3af', fontSize: 12, marginTop: 2 }} numberOfLines={1}>{subtitle}</Text>
                </View>
                <Text style={{ color: '#d1d5db', fontSize: 18, marginLeft: 8 }}>›</Text>
              </TouchableOpacity>
            )
          })}
        </View>
      )}

      {/* ── Animated bottom sheet (search + preview) ──────────────────────── */}
      {sheetOpen && (
        <>
          <TouchableOpacity
            style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.2)' }}
            onPress={closeSheet}
            activeOpacity={1}
          />
          <Animated.View style={{
            position: 'absolute', bottom: 0, left: 0, right: 0,
            height: SHEET_HEIGHT,
            transform: [{ translateY: sheetAnim }],
            backgroundColor: 'white',
            borderTopLeftRadius: 22, borderTopRightRadius: 22,
            shadowColor: '#000', shadowOffset: { width: 0, height: -4 },
            shadowOpacity: 0.15, shadowRadius: 16, elevation: 16,
          }}>
            <View style={{ width: 36, height: 4, backgroundColor: '#d1d5db', borderRadius: 2, alignSelf: 'center', marginTop: 10, marginBottom: 12 }} />

            <>
                {/* Destination input — pill shape */}
                <View style={{
                  flexDirection: 'row', alignItems: 'center', gap: 10,
                  marginHorizontal: 16, backgroundColor: 'white', borderRadius: 999,
                  paddingHorizontal: 18, paddingVertical: 11,
                  borderWidth: 1.5, borderColor: '#2979c4', marginBottom: 4,
                  shadowColor: '#2979c4', shadowOffset: { width: 0, height: 2 },
                  shadowOpacity: 0.12, shadowRadius: 8, elevation: 4,
                }}>
                  <Text style={{ fontSize: 18, color: '#2979c4' }}>🔍</Text>
                  <TextInput
                    ref={destInputRef}
                    style={{ flex: 1, color: '#111827', fontSize: 15 }}
                    placeholder="Para onde?"
                    placeholderTextColor="#9ca3af"
                    value={query}
                    onChangeText={setQuery}
                    autoCorrect={false}
                    returnKeyType="search"
                  />
                  {loadingSugg
                    ? <ActivityIndicator size="small" color="#2979c4" />
                    : query.length > 0
                      ? <TouchableOpacity onPress={() => { setQuery(''); setSuggestions([]) }}>
                          <Text style={{ color: '#9ca3af', fontSize: 18 }}>✕</Text>
                        </TouchableOpacity>
                      : null
                  }
                </View>

                {/* Section label */}
                {listData.length > 0 && (
                  <Text style={{ color: '#9ca3af', fontSize: 11, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 4 }}>
                    {query.length >= 3 ? 'Resultados' : 'Recentes'}
                  </Text>
                )}

                <FlatList
                  data={listData}
                  keyExtractor={(item, i) => ('id' in item ? item.id : `r-${i}`)}
                  keyboardShouldPersistTaps="handled"
                  ListEmptyComponent={
                    query.length >= 3 && !loadingSugg
                      ? <Text style={{ color: '#9ca3af', textAlign: 'center', marginTop: 24, fontSize: 14 }}>Nenhum endereço encontrado</Text>
                      : null
                  }
                  renderItem={({ item }) => {
                    const isPlace = 'id' in item
                    const distKm = location
                      ? (haversine(location.lat, location.lng, item.lat, item.lng) / 1000).toFixed(1)
                      : null
                    return (
                      <TouchableOpacity
                        style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: '#f3f4f6' }}
                        onPress={() => { if (isPlace) void handleSelectPlace(item as Place); else void handleSelectPlace({ id: `${item.lat}_${item.lng}`, name: item.name, displayName: item.displayName, lat: item.lat, lng: item.lng }) }}
                      >
                        <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: '#f3f4f6', alignItems: 'center', justifyContent: 'center', marginRight: 14 }}>
                          <Text style={{ fontSize: 18, color: isPlace ? '#ef4444' : '#6b7280' }}>{isPlace ? '📍' : '↺'}</Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={{ color: '#111827', fontWeight: '500', fontSize: 14 }} numberOfLines={1}>{item.name}</Text>
                          <Text style={{ color: '#9ca3af', fontSize: 12, marginTop: 2 }} numberOfLines={1}>{item.displayName}</Text>
                        </View>
                        {distKm && <Text style={{ color: '#9ca3af', fontSize: 13, marginLeft: 8 }}>{distKm} km</Text>}
                      </TouchableOpacity>
                    )
                  }}
                />

            </>
          </Animated.View>
        </>
      )}
    </View>
  )
}

// ─── Shared styles ─────────────────────────────────────────────────────────────

const styles = {
  floatBtn: {
    backgroundColor: 'white',
    width: 46, height: 46, borderRadius: 23,
    alignItems: 'center' as const, justifyContent: 'center' as const,
    shadowColor: '#000', shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28, shadowRadius: 10, elevation: 9,
  },
  /** Square-ish hamburger button with slight shadow */
  floatBtnSquare: {
    backgroundColor: 'white',
    width: 46, height: 46, borderRadius: 10,
    alignItems: 'center' as const, justifyContent: 'center' as const,
    shadowColor: '#000', shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22, shadowRadius: 8, elevation: 8,
  },
  /** Pink circular button for music note */
  floatBtnPink: {
    backgroundColor: '#E91E8C',
    width: 46, height: 46, borderRadius: 23,
    alignItems: 'center' as const, justifyContent: 'center' as const,
    shadowColor: '#E91E8C', shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4, shadowRadius: 10, elevation: 9,
  },
  hudCard: {
    backgroundColor: 'white',
    borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6,
    alignItems: 'center' as const,
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12, shadowRadius: 6, elevation: 4,
  },
}
