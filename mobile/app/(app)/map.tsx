import { useCallback, useEffect, useRef } from 'react'
import {
  ActivityIndicator,
  Alert,
  Text,
  TouchableOpacity,
  View,
} from 'react-native'
import { WebView } from 'react-native-webview'
import { useLocation } from '../../src/hooks/useLocation'
import { useNearbyUsers } from '../../src/hooks/useNearbyUsers'
import { useRouteRecording } from '../../src/hooks/useRouteRecording'
import { useSocketConnection } from '../../src/hooks/useSocket'

function buildMapHTML(lat: number, lng: number): string {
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
var map=L.map('map',{zoomControl:true,attributionControl:false}).setView([${lat},${lng}],15);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19}).addTo(map);
var uMarker=null,nearbyM={},routeLine=null,routeCoords=[];
var uHeading=0,uLastRevGeo=null,uRevGeoTimer=null;
function mkIcon(bg,border,emoji,sz){
  return L.divIcon({
    html:'<div style="background:'+bg+';width:'+sz+'px;height:'+sz+'px;border-radius:50%;border:2px solid '+border+';display:flex;align-items:center;justify-content:center;font-size:'+(sz*0.55)+'px;box-shadow:0 2px 6px rgba(0,0,0,.4)">'+emoji+'</div>',
    iconSize:[sz,sz],iconAnchor:[sz/2,sz/2],className:''
  });
}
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
  uMarker=L.marker([lat,lng],{icon:icon,zIndexOffset:9999}).addTo(map);
}
/* Helper: query an element inside the user marker via Leaflet's getElement() */
function ulmEl(id){
  var root=uMarker?uMarker.getElement():null;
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
function updateUser(lat,lng,heading){
  /* Guard: reject null / NaN coordinates */
  var lt=parseFloat(lat),ln=parseFloat(lng);
  if(isNaN(lt)||isNaN(ln))return;
  /* Create marker if missing OR if its DOM element was lost (e.g. pane cleared) */
  if(!uMarker||!uMarker.getElement()){
    if(uMarker){try{map.removeLayer(uMarker);}catch(e){}uMarker=null;}
    initUserMarker(lt,ln);
  }else{
    uMarker.setLatLng([lt,ln]);
  }
  var h=(heading!=null&&!isNaN(Number(heading)))?Number(heading):uHeading;
  uHeading=h;
  var a=ulmEl('ulm-arrow');
  if(a)a.style.transform='rotate('+h+'deg)';
  doRevGeo(lt,ln);
}
function updateNearby(users){
  Object.values(nearbyM).forEach(function(m){map.removeLayer(m);});
  nearbyM={};
  users.forEach(function(u){
    var ic=mkIcon('#3f3f46','#71717a',u.vehicleType==='MOTORCYCLE'?'\\uD83C\\uDFCD':'\\uD83D\\uDE97',32);
    nearbyM[u.userId]=L.marker([u.lat,u.lng],{icon:ic}).bindPopup(u.name).addTo(map);
  });
}
function addPoint(lat,lng){
  routeCoords.push([lat,lng]);
  if(routeLine)map.removeLayer(routeLine);
  if(routeCoords.length>1)routeLine=L.polyline(routeCoords,{color:'#f97316',weight:4}).addTo(map);
}
function clearRoute(){routeCoords=[];if(routeLine){map.removeLayer(routeLine);routeLine=null;}}
function center(lat,lng){map.setView([lat,lng],map.getZoom());}
map.on('dragstart',function(){
  window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify({type:'pan'}));
});
</script>
</body>
</html>`
}

export default function MapScreen() {
  useSocketConnection()

  const { location, hasPermission, isTracking, startTracking, stopTracking } = useLocation()
  const nearbyUsers = useNearbyUsers()
  const { isRecording, startRecording, stopRecording } = useRouteRecording()

  const webViewRef = useRef<WebView>(null)
  const loaded = useRef(false)
  const followUser = useRef(true)
  const isRecordingRef = useRef(isRecording)
  const hadRoute = useRef(false)

  const inject = useCallback((js: string) => {
    if (loaded.current) webViewRef.current?.injectJavaScript(js + ';true;')
  }, [])

  useEffect(() => { isRecordingRef.current = isRecording }, [isRecording])

  // Clear polyline when recording stops
  useEffect(() => {
    if (!isRecording && hadRoute.current) {
      inject('clearRoute()')
      hadRoute.current = false
    }
  }, [isRecording, inject])

  // Update user marker and route on every location tick
  useEffect(() => {
    if (!location) return
    inject(`updateUser(${location.lat},${location.lng},${location.heading ?? 'null'})`)
    if (followUser.current) inject(`center(${location.lat},${location.lng})`)
    if (isRecordingRef.current) {
      inject(`addPoint(${location.lat},${location.lng})`)
      hadRoute.current = true
    }
  }, [location, inject])

  // Update nearby users markers
  useEffect(() => {
    inject(`updateNearby(${JSON.stringify(nearbyUsers)})`)
  }, [nearbyUsers, inject])

  async function handleToggleTracking() {
    if (isTracking) {
      if (isRecording) stopRecording()
      await stopTracking()
    } else {
      const ok = await startTracking()
      if (!ok) {
        Alert.alert(
          'Permissão necessária',
          'Ative a permissão de localização nas configurações do dispositivo.',
        )
      }
    }
  }

  function handleToggleRecording() {
    if (!isTracking) {
      Alert.alert('Atenção', 'Inicie o rastreamento antes de gravar uma rota.')
      return
    }
    if (isRecording) stopRecording()
    else startRecording()
  }

  const defaultLat = location?.lat ?? -23.5505
  const defaultLng = location?.lng ?? -46.6333

  if (hasPermission === null) {
    return (
      <View className="flex-1 items-center justify-center bg-zinc-900">
        <ActivityIndicator color="#f97316" />
        <Text className="text-zinc-400 mt-3 text-sm">
          Solicitando permissão de localização...
        </Text>
      </View>
    )
  }

  return (
    <View className="flex-1">
      {/* ── Leaflet map ── */}
      <WebView
        ref={webViewRef}
        source={{ html: buildMapHTML(defaultLat, defaultLng) }}
        style={{ flex: 1 }}
        onLoad={() => {
          loaded.current = true
          // Sync marker in case location already had a value before the map loaded
          if (location) {
            inject(`updateUser(${location.lat},${location.lng},${location.heading ?? 'null'})`)
          }
        }}
        onMessage={(e) => {
          try {
            const msg = JSON.parse(e.nativeEvent.data)
            if (msg.type === 'pan') followUser.current = false
          } catch {}
        }}
        javaScriptEnabled
        domStorageEnabled
        originWhitelist={['*']}
      />

      {/* ── HUD overlay ── */}
      <View className="absolute bottom-8 left-4 right-4 gap-3">
        {isTracking && (
          <View className="bg-zinc-900/90 rounded-2xl px-4 py-3 flex-row justify-between items-center">
            <View className="items-center">
              <Text className="text-zinc-400 text-xs">Velocidade</Text>
              <Text className="text-white font-bold text-lg">
                {location?.speed != null
                  ? `${Math.round((location.speed ?? 0) * 3.6)}`
                  : '--'}
                <Text className="text-zinc-400 text-xs font-normal"> km/h</Text>
              </Text>
            </View>
            <View className="items-center">
              <Text className="text-zinc-400 text-xs">Usuários próximos</Text>
              <Text className="text-white font-bold text-lg">{nearbyUsers.length}</Text>
            </View>
            <View className="items-center">
              <Text className="text-zinc-400 text-xs">Rota</Text>
              <Text
                className={`font-bold text-lg ${isRecording ? 'text-red-400' : 'text-zinc-400'}`}
              >
                {isRecording ? 'REC' : 'OFF'}
              </Text>
            </View>
          </View>
        )}

        <View className="flex-row gap-3">
          {/* Re-center */}
          <TouchableOpacity
            className="bg-zinc-800 rounded-2xl px-4 py-4 items-center justify-center"
            onPress={() => {
              followUser.current = true
              if (location) inject(`center(${location.lat},${location.lng})`)
            }}
            activeOpacity={0.8}
          >
            <Text className="text-white text-xl">🎯</Text>
          </TouchableOpacity>

          {/* Record route */}
          <TouchableOpacity
            className={`flex-1 rounded-2xl py-4 items-center justify-center ${
              isRecording ? 'bg-red-500' : 'bg-zinc-700'
            }`}
            onPress={handleToggleRecording}
            activeOpacity={0.8}
          >
            <Text className="text-white font-semibold">
              {isRecording ? '⏹ Parar rota' : '⏺ Gravar rota'}
            </Text>
          </TouchableOpacity>

          {/* Start/stop tracking */}
          <TouchableOpacity
            className={`flex-1 rounded-2xl py-4 items-center justify-center ${
              isTracking ? 'bg-zinc-700' : 'bg-brand-500'
            }`}
            onPress={handleToggleTracking}
            activeOpacity={0.8}
          >
            <Text className="text-white font-semibold">
              {isTracking ? '⏸ Pausar' : '▶ Iniciar'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  )
}
