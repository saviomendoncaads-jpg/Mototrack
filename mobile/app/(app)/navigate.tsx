import * as Location from 'expo-location'
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router'
import * as SecureStore from 'expo-secure-store'
import * as TaskManager from 'expo-task-manager'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Text,
  TextInput,
  ToastAndroid,
  TouchableOpacity,
  Vibration,
  View,
} from 'react-native'
import { WebView } from 'react-native-webview'
import { api } from '../../src/services/api'
import { getSocket } from '../../src/hooks/useSocket'
import { useAuthStore } from '../../src/store/auth.store'
import {
  calcAdjustmentFactor,
  calcDynamicCost,
  getDrivingClassification,
} from '../../src/utils/dynamicFuelCalculator'
import { MaterialCommunityIcons } from '@expo/vector-icons'
import ManeuverIcon, { stepToManeuverType } from '../../src/components/ManeuverIcon'
import RouteSelectionSheet from '../../src/components/RouteSelectionSheet'
import AlertReportSheet, { AlertType } from '../../src/components/AlertReportSheet'
import { checkRiskAreas } from '../../src/utils/riskArea'

// ─── Background location task ──────────────────────────────────────────────────
// Runs even when the app is minimised; keeps GPS alive during navigation.
// Cannot call React setState — stores the latest fix in a module-level variable
// that the component reads via AppState 'active' events.

const BG_NAV_TASK = 'mototrack-bg-nav'

interface BgLocFix {
  lat: number; lng: number
  speed?: number; heading?: number
  ts: number
}

let _bgNavLoc: BgLocFix | null = null

if (!TaskManager.isTaskDefined(BG_NAV_TASK)) {
  TaskManager.defineTask(BG_NAV_TASK, async ({ data, error }: { data: { locations: Location.LocationObject[] } | null; error: TaskManager.TaskManagerError | null }) => {
    if (error || !data?.locations?.length) return
    const loc = data.locations[data.locations.length - 1]
    _bgNavLoc = {
      lat: loc.coords.latitude,
      lng: loc.coords.longitude,
      speed: loc.coords.speed ?? undefined,
      heading: (loc.coords.heading != null && loc.coords.heading >= 0) ? loc.coords.heading : undefined,
      ts: loc.timestamp,
    }
  })
}

// ─── Fetch with retry ──────────────────────────────────────────────────────────
// Wraps fetch() with exponential back-off on transient errors (5xx, 429, network).
// maxRetries = 2 means up to 3 total attempts.

async function fetchWithRetry(
  url: string,
  options: RequestInit,
  maxRetries = 2,
): Promise<Response> {
  let lastErr: unknown
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const r = await fetch(url, options)
      if ((r.status === 429 || r.status >= 500) && attempt < maxRetries) {
        await new Promise(res => setTimeout(res, (attempt + 1) * 1200))
        continue
      }
      return r
    } catch (e) {
      lastErr = e
      if (attempt < maxRetries) await new Promise(res => setTimeout(res, (attempt + 1) * 1200))
    }
  }
  throw lastErr
}

// ─── Types ─────────────────────────────────────────────────────────────────────

type NavState = 'search' | 'preview' | 'navigating' | 'finished'

interface Place {
  id: string
  name: string
  displayName: string
  lat: number
  lng: number
}

interface OsrmStep {
  maneuver: { type: string; modifier?: string; location: [number, number] }
  name: string
  distance: number
  duration: number
  _instruction?: string  // pre-built instruction (Valhalla already returns Portuguese)
}

interface RouteData {
  distanceM: number
  durationS: number
  coords: [number, number][]
  steps: OsrmStep[]
  tollPositions: [number, number][]  // [lng, lat] of toll booths extracted from Valhalla maneuvers
  hasToll: boolean                   // true when Valhalla flagged this route as having tolls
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



interface RadarPoint {
  id: number
  lat: number
  lng: number
  maxspeed?: string
}

interface RadarAlert extends RadarPoint {
  distM: number
}

interface TollPoint {
  id: string | number        // UUID from DB or OSM node id from Overpass
  lat: number
  lng: number
  name?: string
  methods: string[]          // e.g. ['Dinheiro', 'Cartão', 'Tag']
  price: number              // toll fee in BRL
  priceIsEstimated: boolean  // true when price not found in DB/OSM — triggers "~" prefix
}

interface RoadsideRadarInfo {
  id: number
  lat: number
  lng: number
  maxspeed?: string
  distKm: number
}

interface RoadsideTollInfo {
  id: string | number
  lat: number
  lng: number
  name?: string
  methods: string[]
  distKm: number
}

// ─── Constants ─────────────────────────────────────────────────────────────────

const RECENT_KEY = 'nav_recent_v1'
const OFF_ROUTE_M = 80
const ARRIVE_THRESHOLD_M = 50
const RADAR_ALERT_M = 400   // start alerting when within 400 m of a speed camera

/** Dynamic step-advance threshold: faster speed → larger look-ahead window. */
function stepAdvanceM(speedKmh: number): number {
  if (speedKmh > 90) return 70
  if (speedKmh > 60) return 50
  if (speedKmh > 30) return 35
  return 20
}

// ─── Helpers ───────────────────────────────────────────────────────────────────

function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000
  const rad = (d: number) => (d * Math.PI) / 180
  const dLat = rad(lat2 - lat1)
  const dLon = rad(lon2 - lon1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

function fmtDist(m: number): string {
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`
}

function fmtTime(s: number): string {
  const mins = Math.round(s / 60)
  if (mins < 1) return '< 1 min'
  return mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)}h ${mins % 60}min`
}

function getInstruction(step: OsrmStep): string {
  if (step._instruction) return step._instruction
  const { type, modifier } = step.maneuver
  const st = step.name ? ` em ${step.name}` : ''
  if (type === 'arrive') return `Chegou${step.name ? ': ' + step.name : ''}`
  if (type === 'depart') return `Siga em frente${st}`
  if (type === 'roundabout' || type === 'rotary') return `Entre na rotatória${st}`
  if (type === 'merge') return `Incorpore na via${st}`
  if (type === 'fork') {
    if (modifier === 'left') return `Mantenha-se à esquerda${st}`
    if (modifier === 'right') return `Mantenha-se à direita${st}`
    return `Siga pelo caminho${st}`
  }
  if (modifier === 'uturn') return `Faça o retorno${st}`
  const dirs: Record<string, string> = {
    left: 'à esquerda', right: 'à direita',
    'slight left': 'levemente à esquerda', 'slight right': 'levemente à direita',
    'sharp left': 'acentuadamente à esquerda', 'sharp right': 'acentuadamente à direita',
  }
  return `Vire ${modifier ? (dirs[modifier] ?? 'em frente') : 'em frente'}${st}`
}

// ─── SecureStore helpers ────────────────────────────────────────────────────────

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

// ─── Routing helpers ────────────────────────────────────────────────────────────


/** Decode Valhalla's precision-6 encoded polyline → [lng, lat][] (GeoJSON order) */
function decodePolyline6(encoded: string): [number, number][] {
  const coords: [number, number][] = []
  let index = 0; let lat = 0; let lng = 0
  while (index < encoded.length) {
    let b: number; let shift = 0; let result = 0
    do { b = encoded.charCodeAt(index++) - 63; result |= (b & 0x1f) << shift; shift += 5 } while (b >= 0x20)
    lat += (result & 1) ? ~(result >> 1) : (result >> 1)
    shift = 0; result = 0
    do { b = encoded.charCodeAt(index++) - 63; result |= (b & 0x1f) << shift; shift += 5 } while (b >= 0x20)
    lng += (result & 1) ? ~(result >> 1) : (result >> 1)
    coords.push([lng / 1e6, lat / 1e6]) // Valhalla encodes [lat,lng]; swap to [lng,lat]
  }
  return coords
}

/** Map Valhalla maneuver type integer → OSRM-compatible type + modifier */
function valhallaManeuverType(type: number): { type: string; modifier?: string } {
  switch (type) {
    case 1: case 2: case 3: return { type: 'depart' }
    case 4: case 5: case 6: return { type: 'arrive' }
    case 7: case 8:          return { type: 'depart' }
    case 9:  return { type: 'turn', modifier: 'slight right' }
    case 10: return { type: 'turn', modifier: 'right' }
    case 11: return { type: 'turn', modifier: 'sharp right' }
    case 12: case 13: return { type: 'turn', modifier: 'uturn' }
    case 14: return { type: 'turn', modifier: 'sharp left' }
    case 15: return { type: 'turn', modifier: 'left' }
    case 16: return { type: 'turn', modifier: 'slight left' }
    case 25: return { type: 'merge' }
    case 26: case 27: return { type: 'roundabout' }
    default: return { type: 'turn' }
  }
}

interface ValhallaManeuver {
  type: number; instruction: string; street_names?: string[]
  time: number; length: number; begin_shape_index: number
  toll_booth?: boolean; verbal_pre_transition_instruction?: string
}
interface ValhallaResponse {
  trip: {
    summary: { time: number; length: number; has_toll?: boolean }
    legs: Array<{
      shape: string
      maneuvers: ValhallaManeuver[]
      summary?: { has_toll?: boolean }
    }>
  }
  alternates?: Array<{
    trip: {
      summary: { time: number; length: number; has_toll?: boolean }
      legs: Array<{ shape: string; maneuvers: ValhallaManeuver[]; summary?: { has_toll?: boolean } }>
    }
  }>
}

// ─── Rotas Alternativas ─────────────────────────────────────────────────────────

type RouteProfile = 'fast' | 'notoll' | 'balanced'

interface AlternateRoute extends RouteData {
  profile:      RouteProfile
  label:        string   // 'Rápida' | 'Sem Pedágio' | 'Alternativa'
  labelColor:   string
  viaNames:     string[] // nomes das vias principais extraídos dos steps
  tollCost:     number   // custo total de pedágios em R$
  tollBoothCount: number
  avgSpeedKmh:  number   // distância/tempo → determina status de tráfego
  hasRiskArea:  boolean
  riskCoords:   [number, number][][] // segmentos da rota dentro de áreas de risco [lat,lng] para Leaflet
}

/** Extrai os nomes das vias principais de um conjunto de steps */
function extractViaNames(steps: OsrmStep[]): string[] {
  const hwPattern = /\b(BR|PE|SP|PR|SC|RS|RJ|MG|BA|GO|DF|CE|PB|RN|AL|SE|PI|MA|PA|AM|RO|AC|RR|AP|TO|MS|MT|ES)-\d+|Rodovia|Autoestrada|Autopista/i
  const names = steps
    .map(s => s.name)
    .filter(n => n && hwPattern.test(n))
  const unique = [...new Set(names)]
  if (unique.length === 0) {
    // fallback: 2 nomes mais longos/frequentes
    const all = steps.map(s => s.name).filter(n => n && n.length > 4)
    const freq: Record<string, number> = {}
    for (const n of all) freq[n] = (freq[n] ?? 0) + 1
    return Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([n]) => n)
  }
  // Prioriza nomes federais (BR-), depois estaduais
  const federal  = unique.filter(n => /\bBR-\d+/.test(n))
  const estadual = unique.filter(n => !/\bBR-\d+/.test(n))
  return [...federal, ...estadual].slice(0, 2)
}

/** Status de tráfego baseado na velocidade média da rota */
function trafficStatus(avgSpeedKmh: number): { label: string; color: string } {
  if (avgSpeedKmh >= 80) return { label: 'Livre',  color: '#34A853' }
  if (avgSpeedKmh >= 45) return { label: 'Normal', color: '#F9AB00' }
  return                        { label: 'Pesado', color: '#EA4335' }
}

/** Monta costing_options por perfil de rota.
 *
 * fast     → mais rápida: prefere rodovias e aceita pedágios.
 * notoll   → sem pedágio: penaliza pedágios ao máximo, ainda aceita rodovias.
 * balanced → evita rodovias: usa vias secundárias/locais, ignora pedágios.
 *            Força um caminho geometricamente diferente do "fast".
 *
 * IMPORTANTE: não usar shortest:true — não suportado por motorcycle no Valhalla público.
 */
function buildCostingOptions(
  costing: string,
  vehicleType: 'MOTORCYCLE' | 'CAR',
  profile: RouteProfile,
) {
  const topSpeed = vehicleType === 'MOTORCYCLE' ? 120 : 130
  if (profile === 'fast') {
    // Prioriza tempo: usa rodovias e pedágios livremente
    return { [costing]: { use_highways: 1.0, use_tolls: 1.0, use_ferry: 0.2, top_speed: topSpeed } }
  }
  if (profile === 'notoll') {
    // Evita pedágios completamente, ainda usa rodovias quando não têm pedágio
    return { [costing]: { use_highways: 0.8, use_tolls: 0.0, use_ferry: 0.1, top_speed: topSpeed } }
  }
  // balanced → evita rodovias (use_highways: 0.0) para forçar vias secundárias
  // Geometricamente diferente mesmo que um pouco mais lento
  return { [costing]: { use_highways: 0.0, use_tolls: 0.5, use_ferry: 0.1, top_speed: topSpeed } }
}

/** Converte um `trip` da resposta Valhalla em RouteData. Reutilizado para main + alternates. */
function parseValhallaTrip(trip: ValhallaResponse['trip']): RouteData {
  const leg = trip.legs[0]
  const coords = decodePolyline6(leg.shape)
  const steps: OsrmStep[] = leg.maneuvers.map(m => ({
    maneuver: {
      ...valhallaManeuverType(m.type),
      location: coords[m.begin_shape_index] ?? coords[0],
    },
    name: m.street_names?.[0] ?? '',
    distance: m.length * 1000,
    duration: m.time,
    _instruction: m.instruction || undefined,
  }))
  const tollManeuvers = leg.maneuvers.filter(m => m.type === 22 || m.toll_booth === true)
  const tollPositions: [number, number][] = tollManeuvers
    .map(m => coords[m.begin_shape_index] ?? coords[0])
    .filter(Boolean)
  const hasToll = trip.summary.has_toll === true
    || leg.summary?.has_toll === true
    || tollManeuvers.length > 0
  return {
    distanceM: trip.summary.length * 1000,
    durationS: trip.summary.time,
    coords,
    steps,
    tollPositions,
    hasToll,
  }
}

/**
 * Fetch route from Valhalla. When numAlternates > 0, asks Valhalla for
 * additional diversified paths and returns them all (main + alternates).
 */
async function fetchValhallaRoute(
  fromLng: number, fromLat: number,
  toLng: number,   toLat: number,
  signal: AbortSignal,
  vehicleType: 'MOTORCYCLE' | 'CAR' = 'MOTORCYCLE',
  profile: RouteProfile = 'fast',
  numAlternates = 0,
): Promise<RouteData[]> {
  const costing = vehicleType === 'MOTORCYCLE' ? 'motorcycle' : 'auto'
  const body = JSON.stringify({
    locations: [{ lon: fromLng, lat: fromLat }, { lon: toLng, lat: toLat }],
    costing,
    costing_options: buildCostingOptions(costing, vehicleType, profile),
    directions_options: { language: 'pt-BR' },
    ...(numAlternates > 0 ? { alternates: numAlternates } : {}),
  })
  console.log('[Valhalla] POST /route | profile:', profile, '| alternates:', numAlternates)
  let r: Response
  try {
    r = await fetchWithRetry('https://valhalla1.openstreetmap.de/route', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'MotoTrack/1.0 (dev.mototrack.app)' },
      body,
      signal,
    })
  } catch (fetchErr) {
    console.log('[Valhalla] fetch error:', fetchErr instanceof Error ? fetchErr.message : fetchErr)
    throw fetchErr
  }
  console.log('[Valhalla] HTTP status:', r.status)
  if (!r.ok) throw new Error(`Valhalla HTTP ${r.status}`)
  const data = (await r.json()) as ValhallaResponse
  const main = parseValhallaTrip(data.trip)
  console.log('[Valhalla] main — dist:', (main.distanceM/1000).toFixed(1), 'km, dur:', Math.round(main.durationS/60), 'min')
  const all: RouteData[] = [main]
  if (data.alternates) {
    for (const alt of data.alternates) {
      const rd = parseValhallaTrip(alt.trip)
      console.log('[Valhalla] alt —  dist:', (rd.distanceM/1000).toFixed(1), 'km, dur:', Math.round(rd.durationS/60), 'min')
      all.push(rd)
    }
  }
  return all
}

/**
 * Fetch a single route via Valhalla (used by recalcRoute during navigation).
 * Total timeout: 30 seconds.
 */
async function fetchRoute(
  fromLng: number, fromLat: number,
  toLng: number,   toLat: number,
  vehicleType: 'MOTORCYCLE' | 'CAR' = 'MOTORCYCLE',
  profile: RouteProfile = 'fast',
): Promise<RouteData> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 30000)
  try {
    const routes = await fetchValhallaRoute(fromLng, fromLat, toLng, toLat, ctrl.signal, vehicleType, profile, 0)
    return routes[0]
  } catch (e) {
    if (ctrl.signal.aborted) throw new Error('Tempo esgotado (30s). Verifique sua conexão e tente novamente.')
    throw e
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Busca até 3 rotas via Valhalla com alternates:2 em um único request.
 * O Valhalla retorna a rota principal + até 2 alternativas geometricamente diferentes.
 * Nenhum dedup — exibe tudo que o Valhalla devolver, ordenado por duração.
 */
async function fetchAllRoutes(
  fromLng: number, fromLat: number,
  toLng: number,   toLat: number,
  vehicleType: 'MOTORCYCLE' | 'CAR',
): Promise<AlternateRoute[]> {
  const costing  = vehicleType === 'MOTORCYCLE' ? 'motorcycle' : 'auto'
  const topSpeed = vehicleType === 'MOTORCYCLE' ? 120 : 130

  const body = JSON.stringify({
    locations: [
      { lon: fromLng, lat: fromLat },
      { lon: toLng,   lat: toLat   },
    ],
    costing,
    costing_options: {
      [costing]: { use_highways: 1.0, use_tolls: 1.0, top_speed: topSpeed },
    },
    alternates: 2,
    units: 'kilometers',
    language: 'pt-BR',
  })

  const ctrl  = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 35000)
  let data: ValhallaResponse
  try {
    console.log('[Valhalla] POST /route — alternates:2, costing:', costing)
    const r = await fetchWithRetry('https://valhalla1.openstreetmap.de/route', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'MotoTrack/1.0 (dev.mototrack.app)' },
      body,
      signal: ctrl.signal,
    })
    console.log('[Valhalla] HTTP status:', r.status)
    if (!r.ok) throw new Error(`Valhalla HTTP ${r.status}`)
    data = await r.json() as ValhallaResponse
  } catch (e) {
    if (ctrl.signal.aborted) throw new Error('Tempo esgotado (35s). Verifique sua conexão.')
    throw e
  } finally {
    clearTimeout(timer)
  }

  // Coleta main trip + alternates (já vêm prontos do Valhalla)
  const rawRoutes: RouteData[] = [parseValhallaTrip(data.trip)]
  if (data.alternates) {
    for (const alt of data.alternates) {
      rawRoutes.push(parseValhallaTrip(alt.trip))
    }
  }
  console.log('[Valhalla] rotas recebidas:', rawRoutes.length, '(main + alternates)')

  // Ordena por duração — mais rápida sempre em primeiro
  rawRoutes.sort((a, b) => a.durationS - b.durationS)

  // Rotulagem automática baseada no hasToll de cada rota
  return rawRoutes.map((rd, i) => {
    const isFirst = i === 0
    const noToll  = !rd.hasToll
    const label      = isFirst ? 'Rápida'      : (noToll ? 'Sem Pedágio' : 'Alternativa')
    const labelColor = isFirst ? '#1A73E8'      : (noToll ? '#34A853'     : '#F9AB00')
    const profile    = isFirst ? 'fast' as RouteProfile
                                : (noToll ? 'notoll' : 'balanced') as RouteProfile
    const avgSpeedKmh = rd.durationS > 0 ? (rd.distanceM / rd.durationS) * 3.6 : 60
    console.log('[Routes]', label, '→', (rd.distanceM/1000).toFixed(1), 'km,', Math.round(rd.durationS/60), 'min, hasToll:', rd.hasToll)
    const { hasRisk, riskCoords } = checkRiskAreas(rd.coords)
    return {
      ...rd,
      profile,
      label,
      labelColor,
      viaNames: extractViaNames(rd.steps),
      tollCost: 0,
      tollBoothCount: 0,
      avgSpeedKmh,
      hasRiskArea: hasRisk,
      riskCoords,
    }
  })
}

// ─── Overpass speed-camera fetcher ─────────────────────────────────────────────

/**
 * Queries Overpass API for speed cameras (highway=speed_camera) within
 * 50 m of the route polyline. Samples the polyline to ≤ 120 points so the
 * query string stays within Overpass limits. Returns [] on any error.
 */
async function fetchRadars(coords: [number, number][]): Promise<RadarPoint[]> {
  const MAX_PTS = 120
  const step = Math.max(1, Math.floor(coords.length / MAX_PTS))
  const pts = coords.filter((_, i) => i % step === 0)
  // Overpass around: lat,lng pairs (Valhalla coords are [lng, lat] → swap)
  const polyStr = pts.map(([lng, lat]) => `${lat.toFixed(6)},${lng.toFixed(6)}`).join(',')
  const query = `[out:json][timeout:30];node["highway"="speed_camera"](around:50,${polyStr});out body;`
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 30000)
  try {
    const r = await fetchWithRetry('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'MotoTrack/1.0 (dev.mototrack.app)' },
      body: `data=${encodeURIComponent(query)}`,
      signal: ctrl.signal,
    })
    if (!r.ok) return []
    const data = await r.json() as {
      elements: Array<{ id: number; lat: number; lon: number; tags?: Record<string, string> }>
    }
    return data.elements.map(e => ({
      id: e.id,
      lat: e.lat,
      lng: e.lon,
      maxspeed: e.tags?.maxspeed,
    }))
  } catch { return [] }
  finally { clearTimeout(timer) }
}

/**
 * Queries Overpass API for toll booths (barrier=toll_booth) within 100 m
 * of the route polyline. Extracts payment method tags available in OSM.
 * Returns [] on any error — non-blocking, called in background.
 */
const TOLL_PRICE_DEFAULTS: Record<string, number> = { MOTORCYCLE: 7.00, CAR: 12.50 }

interface DBTollBooth {
  id: string; name: string; lat: number; lng: number
  priceCar: number; priceMoto: number
  priceCarWeekend: number | null; priceMotoWeekend: number | null
}

/**
 * Fetches toll booths from the MotoTrack database via GET /tolls/route.
 * Uses real prices stored in toll_booths table — no Overpass needed.
 * Automatically applies weekend tariff when applicable.
 * Returns [] on any network or server error (graceful degradation).
 */
async function fetchTollsFromDB(
  coords: [number, number][],
  vehicleType: 'MOTORCYCLE' | 'CAR',
): Promise<TollPoint[]> {
  const MAX_PTS = 150
  const step = Math.max(1, Math.floor(coords.length / MAX_PTS))
  const pts = coords.filter((_, i) => i % step === 0)
  const pointsParam = pts.map(([lng, lat]) => `${lat.toFixed(6)},${lng.toFixed(6)}`).join(';')
  try {
    const { data } = await api.get<DBTollBooth[]>('/tolls/route', { params: { points: pointsParam } })
    if (!Array.isArray(data) || data.length === 0) return []
    const isWeekend = [0, 6].includes(new Date().getDay())
    return data.map((b, idx) => {
      const price = vehicleType === 'MOTORCYCLE'
        ? (isWeekend && b.priceMotoWeekend != null ? b.priceMotoWeekend : b.priceMoto)
        : (isWeekend && b.priceCarWeekend  != null ? b.priceCarWeekend  : b.priceCar)
      return {
        id: idx + 1,
        lat: b.lat,
        lng: b.lng,
        name: b.name,
        methods: ['Dinheiro', 'Tag'],
        price,
        priceIsEstimated: false,  // real price from our DB
      }
    })
  } catch (err) {
    console.log('[DB Tolls] fetch error:', err instanceof Error ? err.message : err)
    return []
  }
}

/**
 * Builds TollPoint objects from OSM tags. Shared between Overpass results
 * and synthetic entries created from Valhalla toll maneuver positions.
 */
function buildTollPoint(
  id: number,
  lat: number,
  lng: number,
  tags: Record<string, string>,
  defaultPrice: number,
): TollPoint {
  const t = tags
  const methods: string[] = []
  if (t['payment:cash'] === 'yes')                                                        methods.push('Dinheiro')
  if (t['payment:credit_cards'] === 'yes' || t['payment:debit_cards'] === 'yes')          methods.push('Cartão')
  if (t['payment:electronic_purse'] === 'yes' || t['payment:sem_parar'] === 'yes' ||
      t['payment:veloe'] === 'yes'            || t['payment:conectcar'] === 'yes')         methods.push('Tag')
  const priceRaw = t['toll:fee'] ?? t['fee'] ?? t['charge'] ?? t['toll'] ?? null
  let price = defaultPrice
  let priceIsEstimated = true
  if (priceRaw) {
    const parsed = parseFloat(priceRaw.replace(',', '.').replace(/[^\d.]/g, ''))
    if (!isNaN(parsed) && parsed > 0) { price = parsed; priceIsEstimated = false }
  }
  return {
    id,
    lat,
    lng,
    name: t['name'] ?? t['operator'],
    methods: methods.length > 0 ? methods : ['Dinheiro', 'Tag'],
    price,
    priceIsEstimated,
  }
}

/**
 * Fetches toll booths via Overpass (primary source: OSM tags, 300 m buffer).
 * If Overpass returns nothing but Valhalla provided known toll positions,
 * falls back to synthetic TollPoints from those positions with estimated prices.
 * Returns [] only when neither source yields data.
 */
async function fetchTolls(
  coords: [number, number][],
  vehicleType: 'MOTORCYCLE' | 'CAR' = 'CAR',
  knownTollPositions: [number, number][] = [],  // [lng, lat] from Valhalla toll maneuvers
): Promise<TollPoint[]> {
  const defaultPrice = TOLL_PRICE_DEFAULTS[vehicleType] ?? 12.50
  const MAX_PTS = 120
  const step = Math.max(1, Math.floor(coords.length / MAX_PTS))
  const pts = coords.filter((_, i) => i % step === 0)
  const polyStr = pts.map(([lng, lat]) => `${lat.toFixed(6)},${lng.toFixed(6)}`).join(',')
  // 300 m buffer — Brazilian toll plazas can span multiple lanes and be offset from the road
  const query = `[out:json][timeout:30];node["barrier"="toll_booth"](around:300,${polyStr});out body;`
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 30000)
  try {
    const r = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(query)}`,
      signal: ctrl.signal,
    })
    if (!r.ok) throw new Error(`Overpass ${r.status}`)
    const data = await r.json() as {
      elements: Array<{ id: number; lat: number; lon: number; tags?: Record<string, string> }>
    }
    console.log('[Overpass] toll_booth elements found:', data.elements.length)
    if (data.elements.length > 0) {
      return data.elements.map(e => buildTollPoint(e.id, e.lat, e.lon, e.tags ?? {}, defaultPrice))
    }
  } catch (err) {
    console.log('[Overpass] toll fetch failed:', err instanceof Error ? err.message : err)
  } finally {
    clearTimeout(timer)
  }

  // Overpass returned nothing — fall back to positions flagged by Valhalla
  if (knownTollPositions.length > 0) {
    console.log('[Tolls] Using', knownTollPositions.length, 'Valhalla toll position(s) as fallback')
    return knownTollPositions.map(([lng, lat], idx) =>
      buildTollPoint(
        -(idx + 1),  // negative id distinguishes synthetic entries from OSM ids
        lat, lng,
        {},          // no OSM tags — all fields will use defaults
        defaultPrice,
      )
    )
  }

  return []
}

// ─── Leaflet HTML ───────────────────────────────────────────────────────────────

function buildNavMapHTML(lat: number, lng: number): string {
  return `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:100%;height:100%;overflow:hidden;background:#F8F9FA}
#wrapper{position:absolute;inset:0;overflow:hidden}
#map{
  position:absolute;width:200%;height:200%;left:-50%;top:-50%;
  transform-origin:50% 58%;
  background:#F8F9FA;
  transition:transform 0.25s ease-out;
}
/* Floating pill — white with dark text, Google Maps style */
#street-banner{
  display:none;
  position:absolute;bottom:16px;left:50%;transform:translateX(-50%);
  background:rgba(255,255,255,0.97);
  backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);
  color:#202124;border-radius:999px;
  padding:7px 20px;
  font-size:12px;font-weight:700;font-family:sans-serif;
  letter-spacing:0.3px;
  box-shadow:0 2px 14px rgba(0,0,0,0.18),0 0 0 1px rgba(0,0,0,0.06);
  white-space:nowrap;max-width:72%;overflow:hidden;text-overflow:ellipsis;
  z-index:1000;
}
</style>
</head>
<body>
<div id="wrapper"><div id="map"></div><div id="street-banner"></div></div>
<script>
var map=L.map('map',{zoomControl:false,attributionControl:false}).setView([${lat},${lng}],15);

/* Single light tile — CartoDB Positron (white/grey, Google Maps-like, free) */
var lightTiles=L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',{maxZoom:19});
var activeTiles=lightTiles.addTo(map);

/* Route layers: glow → outline → fill (ahead) + passed section */
var rGlow=null,rOutline=null,rFill=null;
var rPassedGlow=null,rPassedOutline=null,rPassedFill=null;
var uMkr=null,accCircle=null,dMkr=null,sMkr=null;
var allCoords=[],isNavMode=false;
/* Alternative routes */
var altGroups=[];  // [[glow,outline,fill], ...]
/* Risk area overlay segments */
var riskLayers=[];
/* Speed camera markers */
var radarMkrs=[];
/* Smooth animation state */
var animFrame=null,animStart=null,animFrom=null,animTo=null,ANIM_MS=1200;

/* Generic emoji/icon circle */
function mk(bg,b,e,sz){
  return L.divIcon({html:'<div style="background:'+bg+';width:'+sz+'px;height:'+sz+'px;border-radius:50%;border:2px solid '+b+';display:flex;align-items:center;justify-content:center;font-size:'+(sz*.55)+'px;box-shadow:0 2px 8px rgba(0,0,0,.4)">'+e+'</div>',
  iconSize:[sz,sz],iconAnchor:[sz/2,sz/2],className:''});
}

/* 3D arrow — Google-blue gradient, floats over white map with hard shadow */
function arrowIcon(){
  return L.divIcon({
    html:'<div style="width:68px;height:68px;display:flex;align-items:center;justify-content:center;'+
         'filter:drop-shadow(0 6px 10px rgba(0,0,0,0.40)) drop-shadow(0 0 0 2px rgba(255,255,255,0.9))">'+
         '<svg width="46" height="58" viewBox="0 0 34 48">'+
         '<defs>'+
         '<linearGradient id="ag" x1="30%" y1="0%" x2="70%" y2="100%">'+
         '<stop offset="0%" stop-color="#4285F4"/>'+
         '<stop offset="100%" stop-color="#1A73E8"/>'+
         '</linearGradient>'+
         '</defs>'+
         '<polygon points="17,0 0,48 17,36 34,48" fill="url(#ag)" stroke="white" stroke-width="3" stroke-linejoin="round"/>'+
         '<polygon points="17,10 9,36 17,30" fill="rgba(0,0,0,0.15)"/>'+
         '</svg></div>',
    iconSize:[68,68],iconAnchor:[34,34],className:''
  });
}

/* Rotate + 3D perspective tilt: 52° in nav for strong depth effect */
function rotateMap(heading){
  if(heading==null||isNaN(heading))return;
  var rot='rotate('+(-heading)+'deg)';
  if(isNavMode){
    document.getElementById('map').style.transform='perspective(500px) rotateX(52deg) '+rot;
  } else {
    document.getElementById('map').style.transform=rot;
  }
}

/* Exibe múltiplas rotas alternativas; selecionada=azul, outras=cinza */
function showAlternates(routes,selIdx,dLat,dLng){
  altGroups.forEach(function(g){g.forEach(function(l){if(l)map.removeLayer(l);});});
  altGroups=[];
  [rGlow,rOutline,rFill,rPassedGlow,rPassedOutline,rPassedFill].forEach(function(l){if(l)map.removeLayer(l);});
  rGlow=null;rOutline=null;rFill=null;rPassedGlow=null;rPassedOutline=null;rPassedFill=null;
  // Render não-selecionadas primeiro (ficam embaixo)
  routes.forEach(function(ll,i){
    if(i===selIdx)return;
    var outline=L.polyline(ll,{color:'white',weight:9,opacity:0.85,lineCap:'round',lineJoin:'round'}).addTo(map);
    var fill=L.polyline(ll,{color:'#9AA0A6',weight:5,opacity:0.7,lineCap:'round',lineJoin:'round'}).addTo(map);
    altGroups[i]=[null,outline,fill];
  });
  // Render selecionada por cima
  var sl=routes[selIdx];
  if(sl){
    allCoords=sl;
    var g=L.polyline(sl,{color:'#1A73E8',weight:20,opacity:0.13,lineCap:'round',lineJoin:'round'}).addTo(map);
    var o=L.polyline(sl,{color:'white',weight:12,opacity:1,lineCap:'round',lineJoin:'round'}).addTo(map);
    var f=L.polyline(sl,{color:'#1A73E8',weight:7,opacity:1,lineCap:'round',lineJoin:'round'}).addTo(map);
    altGroups[selIdx]=[g,o,f];
    rGlow=g;rOutline=o;rFill=f;
    map.invalidateSize();
    setTimeout(function(){
      var all=routes.reduce(function(b,ll){return b?b.extend(ll):L.latLngBounds(ll);},null);
      if(all)map.fitBounds(all,{paddingTopLeft:[60,60],paddingBottomRight:[60,(window.SHEET_H||0)+60]});
    },150);
  }
  if(dMkr)map.removeLayer(dMkr);
  dMkr=L.marker([dLat,dLng],{icon:mk('#D93025','white','\\uD83D\\uDCCD',38)}).addTo(map);
}

/* Muda rota selecionada sem recriar tudo */
function selectAlt(selIdx){
  altGroups.forEach(function(g,i){
    if(!g)return;
    var isSel=i===selIdx;
    if(g[0]){g[0].setStyle({opacity:isSel?0.13:0});}
    if(g[1]){g[1].setStyle({weight:isSel?12:9,opacity:isSel?1:0.85});}
    if(g[2]){g[2].setStyle({color:isSel?'#1A73E8':'#9AA0A6',weight:isSel?7:5,opacity:isSel?1:0.7});}
    if(isSel&&g[2]){
      allCoords=g[2].getLatLngs().map(function(p){return[p.lat,p.lng];});
      rGlow=g[0];rOutline=g[1];rFill=g[2];
      setTimeout(function(){map.fitBounds(g[2].getBounds(),{paddingTopLeft:[60,60],paddingBottomRight:[60,(window.SHEET_H||0)+60]});},100);
      g[2].bringToFront();if(g[1])g[1].bringToFront();if(g[0])g[0].bringToFront();
    }
  });
  if(dMkr)dMkr.bringToFront();
}

/* Show route: soft blue glow → white border → Google-blue fill */
function showRoute(ll,dLat,dLng){
  allCoords=ll;
  [rGlow,rOutline,rFill,rPassedGlow,rPassedOutline,rPassedFill].forEach(function(l){if(l)map.removeLayer(l);});
  rPassedGlow=null;rPassedOutline=null;rPassedFill=null;
  rGlow=L.polyline(ll,{color:'#1A73E8',weight:20,opacity:0.13,lineCap:'round',lineJoin:'round'}).addTo(map);
  rOutline=L.polyline(ll,{color:'white',weight:12,opacity:1,lineCap:'round',lineJoin:'round'}).addTo(map);
  rFill=L.polyline(ll,{color:'#1A73E8',weight:7,opacity:1,lineCap:'round',lineJoin:'round'}).addTo(map);
  if(!isNavMode){map.invalidateSize();setTimeout(function(){map.fitBounds(rFill.getBounds(),{paddingTopLeft:[60,60],paddingBottomRight:[60,(window.SHEET_H||0)+60]});},150);}
  if(dMkr)map.removeLayer(dMkr);
  dMkr=L.marker([dLat,dLng],{icon:mk('#D93025','white','\\uD83D\\uDCCD',38)}).addTo(map);
}

/* Sobrepõe segmentos vermelhos nos trechos que passam por áreas de risco */
function showRiskSegments(segments){
  riskLayers.forEach(function(l){if(l)map.removeLayer(l);});
  riskLayers=[];
  if(!segments||segments.length===0)return;
  segments.forEach(function(seg){
    if(seg.length<2)return;
    var outline=L.polyline(seg,{color:'white',weight:12,opacity:1,lineCap:'round',lineJoin:'round'}).addTo(map);
    var fill=L.polyline(seg,{color:'#EA4335',weight:7,opacity:0.95,lineCap:'round',lineJoin:'round'}).addTo(map);
    riskLayers.push(outline,fill);
  });
}

/* Split: passed → light gray, ahead → Google-blue 3-layer */
function splitRoute(lat,lng){
  if(allCoords.length<2)return;
  var minD=Infinity,minI=0;
  for(var i=0;i<allCoords.length;i++){
    var dx=allCoords[i][0]-lat,dy=allCoords[i][1]-lng;
    var d=dx*dx+dy*dy;
    if(d<minD){minD=d;minI=i;}
  }
  var passed=allCoords.slice(0,minI+1);
  var ahead=allCoords.slice(minI);
  [rPassedGlow,rPassedOutline,rPassedFill,rGlow,rOutline,rFill].forEach(function(l){if(l)map.removeLayer(l);});
  if(passed.length>1){
    rPassedOutline=L.polyline(passed,{color:'white',weight:10,opacity:0.9,lineCap:'round',lineJoin:'round'}).addTo(map);
    rPassedFill=L.polyline(passed,{color:'#BDC1C6',weight:6,opacity:0.8,lineCap:'round',lineJoin:'round'}).addTo(map);
  }
  if(ahead.length>1){
    rGlow=L.polyline(ahead,{color:'#1A73E8',weight:20,opacity:0.13,lineCap:'round',lineJoin:'round'}).addTo(map);
    rOutline=L.polyline(ahead,{color:'white',weight:12,opacity:1,lineCap:'round',lineJoin:'round'}).addTo(map);
    rFill=L.polyline(ahead,{color:'#1A73E8',weight:7,opacity:1,lineCap:'round',lineJoin:'round'}).addTo(map);
  }
  if(dMkr)dMkr.bringToFront();
  if(uMkr)uMkr.bringToFront();
  if(accCircle)accCircle.bringToFront();
}

/* Smooth lerp animation between GPS positions */
function animateMkr(toLat,toLng){
  if(animFrame){cancelAnimationFrame(animFrame);animFrame=null;}
  var cur=uMkr.getLatLng();
  animFrom={lat:cur.lat,lng:cur.lng};
  animTo={lat:toLat,lng:toLng};
  animStart=null;
  function step(ts){
    if(!animStart)animStart=ts;
    var t=Math.min((ts-animStart)/ANIM_MS,1);
    var e=t<0.5?2*t*t:-1+(4-2*t)*t;
    var lat=animFrom.lat+(animTo.lat-animFrom.lat)*e;
    var lng=animFrom.lng+(animTo.lng-animFrom.lng)*e;
    uMkr.setLatLng([lat,lng]);
    if(accCircle)accCircle.setLatLng([lat,lng]);
    if(t<1)animFrame=requestAnimationFrame(step);
    else animFrame=null;
  }
  animFrame=requestAnimationFrame(step);
}

/* Update user marker — smooth animation after first placement */
function updPos(lat,lng){
  if(uMkr){
    animateMkr(lat,lng);
  } else {
    uMkr=L.marker([lat,lng],{icon:arrowIcon(),zIndexOffset:1000}).addTo(map);
    accCircle=L.circle([lat,lng],{radius:16,color:'#1A73E8',fillColor:'#1A73E8',fillOpacity:0.12,weight:1.5,opacity:0.5}).addTo(map);
  }
}

/* Follow user — zoom 18 in nav mode for close street view */
function follow(lat,lng,heading){
  var z=isNavMode?(map.getZoom()<18?18:map.getZoom()):map.getZoom();
  map.setView([lat,lng],z);
  rotateMap(heading);
}

/* Turn marker for next maneuver */
function showStep(lat,lng){
  if(sMkr)map.removeLayer(sMkr);
  sMkr=L.marker([lat,lng],{icon:mk('#1a3a5c','white','\\u2192',26)}).addTo(map);
}

/* Show current street name in bottom banner */
function updateStreet(name){
  var el=document.getElementById('street-banner');
  if(!el)return;
  el.textContent=name||'';
  el.style.display=(name&&name.length>0)?'block':'none';
}

/* Switch nav mode: 3D tilt + close zoom vs flat overview (always light tiles) */
function setNavMode(active){
  isNavMode=active;
  if(!active){
    document.getElementById('map').style.transform='rotate(0deg)';
    updateStreet('');
  }
}

/* Speed camera icon — teal circle with camera emoji + optional speed limit */
function cameraIcon(maxspeed){
  return L.divIcon({
    html:'<div style="background:white;border:2.5px solid #0097A7;border-radius:50%;'+
         'width:36px;height:36px;display:flex;flex-direction:column;align-items:center;justify-content:center;'+
         'box-shadow:0 3px 10px rgba(0,0,0,0.25);overflow:hidden;">'+
         '<span style="font-size:16px;line-height:18px">📷</span>'+
         (maxspeed?'<span style="font-size:7px;font-weight:800;color:#0097A7;line-height:9px">'+maxspeed+'</span>':'')+
         '</div>',
    iconSize:[36,36],iconAnchor:[18,18],className:'',
  });
}
/* Add radar markers injected from React Native */
function addRadars(radars){
  radars.forEach(function(r){
    var m=L.marker([r.lat,r.lng],{icon:cameraIcon(r.maxspeed),zIndexOffset:600}).addTo(map);
    radarMkrs.push(m);
  });
}
/* Remove all radar markers */
function clearRadars(){
  radarMkrs.forEach(function(m){map.removeLayer(m);});
  radarMkrs=[];
}
/* Re-enquadra a rota inteira respeitando o SHEET_H atual — chamado sempre que o bottom sheet atualiza sua altura */
function refitMap(){
  map.invalidateSize();
  setTimeout(function(){
    var pad={paddingTopLeft:[60,60],paddingBottomRight:[60,(window.SHEET_H||0)+60]};
    if(rFill){
      map.fitBounds(rFill.getBounds(),pad);
    } else {
      var all=null;
      altGroups.forEach(function(g){
        if(g&&g[2]){var b=g[2].getBounds();all=all?all.extend(b):b;}
      });
      if(all)map.fitBounds(all,pad);
    }
  },80);
}
/* ── Alert markers — Waze-style user reports ─────────────────────────────── */
var alertMkrs={};
var ALERT_CFG={
  traffic:    {e:'🚦',c:'#D93025'},
  police:     {e:'👮',c:'#1A73E8'},
  accident:   {e:'💥',c:'#5F6368'},
  hazard:     {e:'⚠️',c:'#F9AB00'},
  fuel_price: {e:'⛽',c:'#34A853'},
  chat:       {e:'💬',c:'#1DE9B6'},
  map_error:  {e:'🗺',c:'#9AA0A6'},
  place:      {e:'📍',c:'#7B1FA2'},
  sos:        {e:'🆘',c:'#B71C1C'},
  road_closed:{e:'🚧',c:'#F57C00'},
};
function addAlertMkr(id,type,lat,lng){
  if(alertMkrs[id])return;
  var cfg=ALERT_CFG[type]||{e:'⚠️',c:'#F9AB00'};
  var m=L.marker([lat,lng],{icon:mk(cfg.c,'white',cfg.e,40),zIndexOffset:700}).addTo(map);
  alertMkrs[id]=m;
}
function loadAlerts(list){
  list.forEach(function(a){addAlertMkr(a.id,a.type,a.lat,a.lng);});
}
function removeAlertMkr(id){
  if(alertMkrs[id]){map.removeLayer(alertMkrs[id]);delete alertMkrs[id];}
}
map.on('dragstart',function(){window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify({type:'pan'}));});
</script>
</body>
</html>`
}

// ─── Component ──────────────────────────────────────────────────────────────────

export default function NavigateScreen() {
  const { user, updateUser } = useAuthStore()
  const params = useLocalSearchParams<{ name?: string; displayName?: string; lat?: string; lng?: string }>()

  const vehicleType = user?.vehicleType ?? 'CAR'
  const emoji = vehicleType === 'MOTORCYCLE' ? '🏍' : '🚗'
  const isFuelConfigured = user?.fuelConsumptionKml != null && user?.fuelPricePerLiter != null
  const userKml = user?.fuelConsumptionKml ?? 0
  const userPrice = user?.fuelPricePerLiter ?? 0

  const [navState, setNavState] = useState<NavState>('search')
  const [currentLoc, setCurrentLoc] = useState<{ lat: number; lng: number; speed?: number; heading?: number } | null>(null)
  const [query, setQuery] = useState('')
  const [suggestions, setSuggestions] = useState<Place[]>([])
  const [recentDests, setRecentDests] = useState<RecentDest[]>([])
  const [loadingSugg, setLoadingSugg] = useState(false)
  const [destination, setDestination] = useState<Place | null>(null)
  const [route, setRoute] = useState<RouteData | null>(null)
  const [alternatives, setAlternatives] = useState<AlternateRoute[]>([])
  const [selectedAltIdx, setSelectedAltIdx] = useState(0)
  const [loadingRoute, setLoadingRoute] = useState(false)
  const [currentStepIdx, setCurrentStepIdx] = useState(0)
  const [remainingDist, setRemainingDist] = useState(0)
  const [remainingTime, setRemainingTime] = useState(0)
  const [followMap, setFollowMap] = useState(true)
  const [tripDistKm, setTripDistKm] = useState(0)
  const [tripDurationS, setTripDurationS] = useState(0)
  // Dynamic fuel state
  const [dynamicFactor, setDynamicFactor] = useState(1.0)
  const [distTraveledKm, setDistTraveledKm] = useState(0)
  const [avgFactor, setAvgFactor] = useState(1.0)
  // Fixed route cost: calculated ONCE when navigation starts (total route distance × base consumption × price)
  const [fixedRouteCost, setFixedRouteCost] = useState<number | null>(null)
  // Radar / speed camera state
  const [radarAlert, setRadarAlert] = useState<RadarAlert | null>(null)
  const radarsRef = useRef<RadarPoint[]>([])
  const alertedRadarIdsRef = useRef<Set<number>>(new Set())
  const activeRadarIdRef = useRef<number | null>(null)

  // ── Roadside Awareness (Radar + Toll footer strip) ──────────────────────────
  const [roadsideRadar, setRoadsideRadar] = useState<RoadsideRadarInfo | null>(null)
  const [roadsideToll, setRoadsideToll]   = useState<RoadsideTollInfo  | null>(null)
  const tollsRef                 = useRef<TollPoint[]>([])
  const passedRoadsideRadarIds   = useRef<Set<number>>(new Set())
  const passedRoadsideTollIds    = useRef<Set<string | number>>(new Set())
  const lastRoadsidePosRef       = useRef<{ lat: number; lng: number } | null>(null)
  const prevNearestRadarDistRef  = useRef<number>(Infinity)
  const prevNearestTollDistRef   = useRef<number>(Infinity)

  // ── Dynamic Toll Cost tracking ──────────────────────────────────────────────
  const [remainingTollCost, setRemainingTollCost] = useState(0)
  const [totalTollCost, setTotalTollCost]         = useState(0)
  const [tollsLoaded, setTollsLoaded]             = useState(false)
  const [bottomCardHeight, setBottomCardHeight]   = useState(180)
  const [isAlertMenuVisible, setIsAlertMenuVisible] = useState(false)
  const hasEstimatedTollPriceRef  = useRef(false)
  const tollPersistKeyRef         = useRef<string | null>(null)
  const totalCostBounceAnim       = useRef(new Animated.Value(1))

  const webViewRef = useRef<WebView>(null)
  const mapLoaded = useRef(false)
  const locWatchRef = useRef<Location.LocationSubscription | null>(null)
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const routeRef = useRef<RouteData | null>(null)
  const destRef = useRef<Place | null>(null)
  const stepIdxRef = useRef(0)
  const arrivedRef = useRef(false)
  const offCountRef = useRef(0)
  const recalcRef = useRef(false)
  const startTimeRef = useRef<number | null>(null)
  const lastEtaUpdateRef = useRef<number>(0)
  const followMapRef = useRef(true)
  // Caches the last valid GPS heading so the map keeps rotating even when
  // heading becomes null (stationary, low speed, or GPS hiccup).
  const lastValidHeadingRef = useRef<number | null>(null)
  const previewSheetH = useRef(0)
  const navStateRef = useRef<NavState>('search')
  const paramsHandled = useRef(false)
  // Dynamic fuel refs (avoid re-renders on every GPS update)
  const speedSamplesRef = useRef<number[]>([])
  const prevLocDynRef = useRef<{ lat: number; lng: number } | null>(null)
  const distTraveledRef = useRef(0)
  const lastDynCalcRef = useRef(0)
  const factorHistoryRef = useRef<number[]>([])

  useEffect(() => { destRef.current = destination }, [destination])
  useEffect(() => { followMapRef.current = followMap }, [followMap])
  useEffect(() => {
    navStateRef.current = navState
    if (navState === 'search') mapLoaded.current = false
  }, [navState])

  const inject = useCallback((js: string) => {
    if (mapLoaded.current) webViewRef.current?.injectJavaScript(js + ';true;')
  }, [])

  // ── Socket: alertas de outros usuários ───────────────────────────────────────
  useEffect(() => {
    const socket = getSocket()
    if (!socket) return
    const handler = (payload: { id: string; type: string; lat: number; lng: number }) => {
      inject(`addAlertMkr(${JSON.stringify(payload.id)},${JSON.stringify(payload.type)},${payload.lat},${payload.lng})`)
    }
    socket.on('alert:new', handler)
    return () => { socket.off('alert:new', handler) }
  }, [inject])

  // Auto-start from params (e.g., from main map screen)
  useEffect(() => {
    if (paramsHandled.current || !params.lat || !params.lng || !params.name) return
    paramsHandled.current = true
    const place: Place = {
      id: `${params.lat}_${params.lng}`,
      name: params.name,
      displayName: params.displayName ?? params.name,
      lat: parseFloat(params.lat),
      lng: parseFloat(params.lng),
    }
    setQuery(place.name)
    void calcRoute(place)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.lat, params.lng, params.name])

  useFocusEffect(
    useCallback(() => {
      let active = true
      async function startWatch() {
        const { status } = await Location.getForegroundPermissionsAsync()
        let granted = status === 'granted'
        if (!granted) {
          const res = await Location.requestForegroundPermissionsAsync()
          granted = res.status === 'granted'
        }
        if (!granted || !active) return
        locWatchRef.current = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 2000, distanceInterval: 5 },
          (loc) => {
            if (!active) return
            // Cache the last valid heading so we can keep rotating the map
            // when GPS returns null (stationary, low speed, brief signal loss).
            const rawHeading = loc.coords.heading
            const validHeading = (rawHeading != null && rawHeading >= 0) ? rawHeading : null
            if (validHeading != null) lastValidHeadingRef.current = validHeading
            const heading = validHeading ?? lastValidHeadingRef.current ?? undefined
            setCurrentLoc({ lat: loc.coords.latitude, lng: loc.coords.longitude, speed: loc.coords.speed ?? undefined, heading })
          },
        )
      }
      async function syncUserFuel() {
        try {
          const { data } = await api.get('/users/me')
          if (active && data.fuelConsumptionKml != null && data.fuelPricePerLiter != null) {
            await updateUser({
              fuelConsumptionKml: data.fuelConsumptionKml,
              fuelPricePerLiter: data.fuelPricePerLiter,
            })
          }
        } catch {}
      }
      startWatch()
      loadRecent().then(setRecentDests)
      syncUserFuel()

      // When the app returns to foreground after being minimised, sync the
      // latest position captured by the background task (if newer than what
      // we already have in state).
      const appStateSub = AppState.addEventListener('change', (state) => {
        if (state !== 'active' || !_bgNavLoc) return
        setCurrentLoc(prev => {
          if (!prev) return { lat: _bgNavLoc!.lat, lng: _bgNavLoc!.lng, speed: _bgNavLoc!.speed, heading: _bgNavLoc!.heading }
          // Only update if bg fix is at least 5 m away (avoids stale-fix flicker)
          const dist = haversine(prev.lat, prev.lng, _bgNavLoc!.lat, _bgNavLoc!.lng)
          return dist > 5 ? { lat: _bgNavLoc!.lat, lng: _bgNavLoc!.lng, speed: _bgNavLoc!.speed, heading: _bgNavLoc!.heading } : prev
        })
      })

      return () => {
        active = false
        locWatchRef.current?.remove()
        locWatchRef.current = null
        if (searchTimer.current) clearTimeout(searchTimer.current)
        appStateSub.remove()
      }
    }, [updateUser]),
  )


  useEffect(() => {
    if (searchTimer.current) clearTimeout(searchTimer.current)
    if (query.length < 3) { setSuggestions([]); return }
    searchTimer.current = setTimeout(async () => {
      setLoadingSugg(true)
      try {
        const p = new URLSearchParams({ format: 'json', q: query, limit: '5', 'accept-language': 'pt-BR', countrycodes: 'br' })
        const r = await fetchWithRetry(`https://nominatim.openstreetmap.org/search?${p}`, { headers: { 'User-Agent': 'MotoTrack/1.0 (dev.mototrack.app)' } })
        const data = (await r.json()) as NominatimResult[]
        setSuggestions(data.map(d => ({ id: String(d.place_id), name: d.display_name.split(',')[0].trim(), displayName: d.display_name, lat: parseFloat(d.lat), lng: parseFloat(d.lon) })))
      } catch { setSuggestions([]) }
      finally { setLoadingSugg(false) }
    }, 600)
  }, [query])

  useEffect(() => {
    if (navStateRef.current !== 'navigating' || !currentLoc || !routeRef.current) return
    const r = routeRef.current
    const pos = currentLoc

    inject(`updPos(${pos.lat},${pos.lng})`)
    if (followMapRef.current) inject(`follow(${pos.lat},${pos.lng},${pos.heading ?? 'null'})`)
    inject(`splitRoute(${pos.lat},${pos.lng})`)

    let minDist = Infinity
    for (const [lng, lat] of r.coords) {
      const d = haversine(pos.lat, pos.lng, lat, lng)
      if (d < minDist) minDist = d
    }
    if (minDist > OFF_ROUTE_M) {
      offCountRef.current++
      if (offCountRef.current >= 3 && !recalcRef.current) void recalcRoute(pos.lat, pos.lng)
    } else { offCountRef.current = 0 }

    let idx = stepIdxRef.current
    const currentSpeedKmh = pos.speed != null ? pos.speed * 3.6 : 0
    const advanceM = stepAdvanceM(currentSpeedKmh)
    while (idx < r.steps.length - 1) {
      const [nLng, nLat] = r.steps[idx + 1].maneuver.location
      if (haversine(pos.lat, pos.lng, nLat, nLng) < advanceM) idx++
      else break
    }
    if (idx !== stepIdxRef.current) { stepIdxRef.current = idx; setCurrentStepIdx(idx) }
    // Update street name banner in map
    inject(`updateStreet(${JSON.stringify(r.steps[idx]?.name ?? '')})`)

    const dest = destRef.current
    if (dest && !arrivedRef.current && haversine(pos.lat, pos.lng, dest.lat, dest.lng) < ARRIVE_THRESHOLD_M) {
      arrivedRef.current = true
      handleArrived(r, dest)
      return
    }

    const nextStep = idx < r.steps.length - 1 ? r.steps[idx + 1] : null
    if (nextStep) { const [sLng, sLat] = nextStep.maneuver.location; inject(`showStep(${sLat},${sLng})`) }

    const remDist = dest ? haversine(pos.lat, pos.lng, dest.lat, dest.lng) : 0
    setRemainingDist(remDist)

    // ETA recalculated every 30 s using rolling average GPS speed (not instantaneous)
    const nowEta = Date.now()
    if (nowEta - lastEtaUpdateRef.current >= 30000 || lastEtaUpdateRef.current === 0) {
      lastEtaUpdateRef.current = nowEta
      const samples = speedSamplesRef.current
      const avgKmh = samples.length >= 3
        ? samples.reduce((a, b) => a + b, 0) / samples.length
        : (pos.speed != null && pos.speed > 1 ? pos.speed * 3.6 : 40) // fallback 40 km/h
      const speedMs = Math.max(avgKmh / 3.6, 1)
      setRemainingTime(remDist / speedMs)
    }

    // ── Dynamic fuel tracking ───────────────────────────────────────────────
    // Collect speed sample (convert m/s → km/h, keep last 30 points ≈ 60s)
    if (pos.speed != null) {
      speedSamplesRef.current = [...speedSamplesRef.current.slice(-29), pos.speed * 3.6]
    }
    // Accumulate GPS distance traveled
    if (prevLocDynRef.current) {
      const deltaKm = haversine(prevLocDynRef.current.lat, prevLocDynRef.current.lng, pos.lat, pos.lng) / 1000
      distTraveledRef.current += deltaKm
      setDistTraveledKm(distTraveledRef.current)
    }
    prevLocDynRef.current = { lat: pos.lat, lng: pos.lng }
    // Recalculate adjustment factor every 5 seconds (requires ≥ 3 speed samples)
    const now = Date.now()
    if (now - lastDynCalcRef.current >= 5000 && speedSamplesRef.current.length >= 3) {
      lastDynCalcRef.current = now
      const factor = calcAdjustmentFactor(speedSamplesRef.current)
      setDynamicFactor(factor)
      factorHistoryRef.current = [...factorHistoryRef.current, factor]
      const newAvg =
        factorHistoryRef.current.reduce((a, b) => a + b, 0) / factorHistoryRef.current.length
      setAvgFactor(newAvg)
    }
    // ── Radar proximity check ─────────────────────────────────────────────────
    if (radarsRef.current.length > 0) {
      // If there is an active alert, update its distance or clear it once passed
      if (activeRadarIdRef.current != null) {
        const active = radarsRef.current.find(r => r.id === activeRadarIdRef.current)
        if (active) {
          const d = haversine(pos.lat, pos.lng, active.lat, active.lng)
          if (d > RADAR_ALERT_M) {
            activeRadarIdRef.current = null
            setRadarAlert(null)
          } else {
            setRadarAlert(prev => prev ? { ...prev, distM: d } : null)
          }
        }
      } else {
        // Scan for the next unalereted radar within range
        for (const radar of radarsRef.current) {
          if (alertedRadarIdsRef.current.has(radar.id)) continue
          const d = haversine(pos.lat, pos.lng, radar.lat, radar.lng)
          if (d < RADAR_ALERT_M) {
            alertedRadarIdsRef.current.add(radar.id)
            activeRadarIdRef.current = radar.id
            setRadarAlert({ ...radar, distM: d })
            Vibration.vibrate(120)
            break
          }
        }
      }
    }

    // ── Roadside Awareness — update every ~100 m ─────────────────────────────
    // Uses the same Haversine logic as LEAD/FIRST_VALUE in a BI window function:
    // find the nearest upcoming event (radar or toll) ordered by ascending distance.
    const movedEnough = !lastRoadsidePosRef.current ||
      haversine(pos.lat, pos.lng, lastRoadsidePosRef.current.lat, lastRoadsidePosRef.current.lng) >= 100

    if (movedEnough) {
      lastRoadsidePosRef.current = { lat: pos.lat, lng: pos.lng }
      const ROADSIDE_KM = 5   // visibility threshold
      const PASSED_HYSTERESIS_KM = 0.08  // once this close, rising dist → passed

      // ── Nearest upcoming radar (not yet marked as passed) ──────────────────
      const nearestRadar = radarsRef.current
        .filter(r => !passedRoadsideRadarIds.current.has(r.id))
        .map(r    => ({ ...r, distKm: haversine(pos.lat, pos.lng, r.lat, r.lng) / 1000 }))
        .sort((a, b) => a.distKm - b.distKm)[0] ?? null

      if (nearestRadar) {
        const d = nearestRadar.distKm
        if (prevNearestRadarDistRef.current < PASSED_HYSTERESIS_KM && d > prevNearestRadarDistRef.current + 0.05) {
          // Distance is rising after being very close → user has passed this radar
          passedRoadsideRadarIds.current.add(nearestRadar.id)
          setRoadsideRadar(null)
          prevNearestRadarDistRef.current = Infinity
        } else if (d <= ROADSIDE_KM) {
          prevNearestRadarDistRef.current = d
          setRoadsideRadar({ id: nearestRadar.id, lat: nearestRadar.lat, lng: nearestRadar.lng, maxspeed: nearestRadar.maxspeed, distKm: d })
        } else {
          setRoadsideRadar(null)
          prevNearestRadarDistRef.current = Infinity
        }
      } else {
        setRoadsideRadar(null)
        prevNearestRadarDistRef.current = Infinity
      }

      // ── Nearest upcoming toll (not yet marked as passed) ───────────────────
      const nearestToll = tollsRef.current
        .filter(t => !passedRoadsideTollIds.current.has(t.id))
        .map(t    => ({ ...t, distKm: haversine(pos.lat, pos.lng, t.lat, t.lng) / 1000 }))
        .sort((a, b) => a.distKm - b.distKm)[0] ?? null

      if (nearestToll) {
        const d = nearestToll.distKm
        if (prevNearestTollDistRef.current < PASSED_HYSTERESIS_KM && d > prevNearestTollDistRef.current + 0.05) {
          passedRoadsideTollIds.current.add(nearestToll.id)
          setRoadsideToll(null)
          prevNearestTollDistRef.current = Infinity
          // Subtract toll price from remaining cost
          setRemainingTollCost(prev => Math.max(0, prev - nearestToll.price))
          // Persist passed toll IDs so cost survives background/foreground cycles
          if (tollPersistKeyRef.current) {
            const paidIds = [...passedRoadsideTollIds.current]
            SecureStore.setItemAsync(tollPersistKeyRef.current, JSON.stringify(paidIds)).catch(() => {})
          }
          // Bounce animation on Custo Total value
          totalCostBounceAnim.current.setValue(1.1)
          Animated.spring(totalCostBounceAnim.current, {
            toValue: 1, friction: 4, tension: 180, useNativeDriver: true,
          }).start()
        } else {
          // Always show the nearest upcoming toll regardless of distance
          prevNearestTollDistRef.current = d
          setRoadsideToll({ id: nearestToll.id, lat: nearestToll.lat, lng: nearestToll.lng, name: nearestToll.name, methods: nearestToll.methods, distKm: d })
        }
      } else {
        setRoadsideToll(null)
        prevNearestTollDistRef.current = Infinity
      }
    }
  }, [currentLoc, emoji, inject])

  async function calcRoute(dest: Place) {
    let fromLat = currentLoc?.lat
    let fromLng = currentLoc?.lng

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

    setLoadingRoute(true)
    setSelectedAltIdx(0)
    setAlternatives([])
    try {
      const alts = await fetchAllRoutes(fromLng, fromLat, dest.lng, dest.lat, vehicleType)
      if (alts.length === 0) throw new Error('Nenhuma rota encontrada.')

      setAlternatives(alts)
      setRoute(alts[0])
      routeRef.current = alts[0]
      setDestination(dest)
      setNavState('preview')

      // Mostrar todas as rotas no mapa, selecionada = índice 0
      const allLL = alts.map(r => r.coords.map(([lng, lat]) => [lat, lng]))
      inject(`showAlternates(${JSON.stringify(allLL)},0,${dest.lat},${dest.lng})`)

      // Sobrepor segmentos de risco da rota selecionada (índice 0)
      if (alts[0].riskCoords.length > 0) {
        inject(`showRiskSegments(${JSON.stringify(alts[0].riskCoords)})`)
      }

      // Buscar custo de pedágio para cada rota em paralelo
      void Promise.all(
        alts.map((r, idx) =>
          api.post('/tolls/route-cost', { coords: r.coords, distanceM: r.distanceM })
            .then(({ data }) => {
              setAlternatives(prev => {
                const updated = [...prev]
                if (updated[idx]) {
                  updated[idx] = {
                    ...updated[idx],
                    tollCost:       data.tollCost ?? 0,
                    tollBoothCount: (data.tollBooths ?? []).length,
                  }
                }
                return updated
              })
            })
            .catch(() => {})
        )
      )
    } catch (e) {
      Alert.alert('Erro', e instanceof Error ? e.message : 'Não foi possível calcular a rota. Tente novamente.')
    } finally {
      setLoadingRoute(false)
    }
  }

  async function recalcRoute(fromLat: number, fromLng: number) {
    const dest = destRef.current
    if (!dest || recalcRef.current) return
    recalcRef.current = true; offCountRef.current = 0
    try {
      const routeData = await fetchRoute(fromLng, fromLat, dest.lng, dest.lat, vehicleType)
      routeRef.current = routeData; setRoute(routeData); stepIdxRef.current = 0; setCurrentStepIdx(0)
      inject(`showRoute(${JSON.stringify(routeData.coords.map(([lng, lat]) => [lat, lng]))},${dest.lat},${dest.lng})`)
      // Re-fetch radars + tolls for the new route — reset all roadside state first
      inject('clearRadars()')
      radarsRef.current = []
      alertedRadarIdsRef.current = new Set()
      activeRadarIdRef.current = null
      setRadarAlert(null)
      void fetchRadars(routeData.coords).then(radars => {
        if (radars.length > 0) {
          radarsRef.current = radars
          inject(`addRadars(${JSON.stringify(radars)})`)
        }
      })
      tollsRef.current = []
      passedRoadsideRadarIds.current = new Set()
      passedRoadsideTollIds.current  = new Set()
      lastRoadsidePosRef.current     = null
      prevNearestRadarDistRef.current = Infinity
      prevNearestTollDistRef.current  = Infinity
      setRoadsideRadar(null)
      setRoadsideToll(null)
      setRemainingTollCost(0)
      setTotalTollCost(0)
      setTollsLoaded(false)
      hasEstimatedTollPriceRef.current = false
      void (async () => {
        try {
          const { data } = await api.post('/tolls/route-cost', {
            coords: routeData.coords,
            distanceM: routeData.distanceM,
          })
          const tolls: TollPoint[] = (data.tollBooths ?? []).map((b: { id: string; name: string; lat: number; lng: number; price: number }) => ({
            id: b.id, lat: b.lat, lng: b.lng, name: b.name,
            methods: ['Dinheiro', 'Tag'], price: b.price, priceIsEstimated: false,
          }))
          tollsRef.current = tolls
          setRemainingTollCost(data.tollCost ?? 0)
          setTotalTollCost(data.tollCost ?? 0)
          hasEstimatedTollPriceRef.current = false
        } catch {
          const tolls = await fetchTolls(routeData.coords, vehicleType, routeData.tollPositions)
          tollsRef.current = tolls
          const total = tolls.reduce((sum, t) => sum + t.price, 0)
          setRemainingTollCost(total)
          setTotalTollCost(total)
          hasEstimatedTollPriceRef.current = tolls.some(t => t.priceIsEstimated)
        } finally {
          setTollsLoaded(true)
        }
      })()
    } catch (e) {
      // Recalc failed — warn the user so they know to expect a stale route.
      const msg = e instanceof Error ? e.message : 'Verifique sua conexão.'
      if (Platform.OS === 'android') {
        ToastAndroid.show(`Recalculando rota falhou: ${msg}`, ToastAndroid.LONG)
      } else {
        Alert.alert('Rota desatualizada', `Não foi possível recalcular: ${msg}`)
      }
    }
    recalcRef.current = false
  }

  function handleArrived(r: RouteData, dest: Place) {
    void saveRecent({ name: dest.name, displayName: dest.displayName, lat: dest.lat, lng: dest.lng })
    const finalDistKm = distTraveledRef.current > 0.1 ? distTraveledRef.current : r.distanceM / 1000
    setTripDistKm(finalDistKm)
    setTripDurationS(startTimeRef.current ? (Date.now() - startTimeRef.current) / 1000 : r.durationS)
    // Clear radar state on arrival
    radarsRef.current = []
    alertedRadarIdsRef.current = new Set()
    activeRadarIdRef.current = null
    setRadarAlert(null)
    inject('clearRadars()')
    tollsRef.current = []
    setRoadsideRadar(null)
    setRoadsideToll(null)
    setRemainingTollCost(0)
    setTotalTollCost(0)
    setTollsLoaded(false)
    if (tollPersistKeyRef.current) {
      SecureStore.deleteItemAsync(tollPersistKeyRef.current).catch(() => {})
      tollPersistKeyRef.current = null
    }
    // Stop background GPS — no longer needed after arrival
    void Location.hasStartedLocationUpdatesAsync(BG_NAV_TASK)
      .then(running => { if (running) return Location.stopLocationUpdatesAsync(BG_NAV_TASK) })
      .catch(() => {})
    _bgNavLoc = null
    setNavState('finished')
  }

  function handleSelectPlace(place: Place) { setQuery(place.name); setSuggestions([]); void calcRoute(place) }
  function handleSelectRecent(r: RecentDest) { handleSelectPlace({ id: `${r.lat}_${r.lng}`, name: r.name, displayName: r.displayName, lat: r.lat, lng: r.lng }) }

  function handleStartNavigation() {
    if (!route || !destination) return
    stepIdxRef.current = 0; arrivedRef.current = false; offCountRef.current = 0; recalcRef.current = false
    setCurrentStepIdx(0); setRemainingDist(route.distanceM); setRemainingTime(route.durationS)
    setFollowMap(true); startTimeRef.current = Date.now(); setNavState('navigating')
    inject('setNavMode(true)')
    if (currentLoc) inject(`follow(${currentLoc.lat},${currentLoc.lng},${currentLoc.heading ?? 'null'})`)
    // Start background location task so GPS keeps running when app is minimised
    void (async () => {
      try {
        const bgGranted = await Location.getBackgroundPermissionsAsync()
          .then(r => r.status === 'granted')
          .catch(() => false)
        if (bgGranted) {
          const running = await Location.hasStartedLocationUpdatesAsync(BG_NAV_TASK).catch(() => false)
          if (!running) {
            await Location.startLocationUpdatesAsync(BG_NAV_TASK, {
              accuracy: Location.Accuracy.BestForNavigation,
              timeInterval: 3000,
              distanceInterval: 10,
              foregroundService: {
                notificationTitle: 'MotoTrack — navegando',
                notificationBody: 'Rastreando sua posição em segundo plano.',
                notificationColor: '#1A73E8',
              },
            })
          }
        }
      } catch {}
    })()
    // Reset dynamic fuel tracking for a fresh navigation session
    speedSamplesRef.current = []; prevLocDynRef.current = null
    distTraveledRef.current = 0; factorHistoryRef.current = []; lastDynCalcRef.current = 0
    setDynamicFactor(1.0); setDistTraveledKm(0); setAvgFactor(1.0)
    // Local estimate while server responds (avoids "--" flicker)
    setFixedRouteCost(isFuelConfigured ? (route.distanceM / 1000 / userKml) * userPrice : null)
    // Fetch speed cameras in background — non-blocking, inject when ready
    radarsRef.current = []
    alertedRadarIdsRef.current = new Set()
    activeRadarIdRef.current = null
    setRadarAlert(null)
    const routeCoords = route.coords
    void fetchRadars(routeCoords).then(radars => {
      if (radars.length > 0) {
        radarsRef.current = radars
        inject(`addRadars(${JSON.stringify(radars)})`)
      }
    })
    // Reset roadside awareness
    tollsRef.current = []
    passedRoadsideRadarIds.current = new Set()
    passedRoadsideTollIds.current  = new Set()
    lastRoadsidePosRef.current     = null
    prevNearestRadarDistRef.current = Infinity
    prevNearestTollDistRef.current  = Infinity
    setRoadsideRadar(null)
    setRoadsideToll(null)
    setRemainingTollCost(0)
    setTotalTollCost(0)
    setTollsLoaded(false)
    hasEstimatedTollPriceRef.current = false
    const routeStartKey = `mototrack_toll_paid_${Date.now()}`
    tollPersistKeyRef.current = routeStartKey
    // Cost calculation: server is source of truth (turf geospatial + user vehicle type)
    void (async () => {
      try {
        const { data } = await api.post('/tolls/route-cost', {
          coords: routeCoords,
          distanceM: route.distanceM,
        })
        // Fuel cost stays as the local estimate — server is only source of truth for tolls
        // Build TollPoint list from server-identified booths
        const tolls: TollPoint[] = (data.tollBooths ?? []).map((b: { id: string; name: string; lat: number; lng: number; price: number }) => ({
          id: b.id,
          lat: b.lat,
          lng: b.lng,
          name: b.name,
          methods: ['Dinheiro', 'Tag'],
          price: b.price,
          priceIsEstimated: false,
        }))
        tollsRef.current = tolls
        setRemainingTollCost(data.tollCost ?? 0)
        setTotalTollCost(data.tollCost ?? 0)
        hasEstimatedTollPriceRef.current = false
        console.log('[Tolls] server found', tolls.length, 'booth(s) | tollCost R$', data.tollCost, '| fuelCost R$', data.fuelCost)
      } catch (err) {
        // Fallback: Overpass + Valhalla (e.g. server offline or route outside DB coverage)
        console.log('[Tolls] route-cost failed, fallback to Overpass:', err instanceof Error ? err.message : err)
        const tolls = await fetchTolls(routeCoords, vehicleType, route.tollPositions)
        tollsRef.current = tolls
        const total = tolls.reduce((sum, t) => sum + t.price, 0)
        setRemainingTollCost(total)
        setTotalTollCost(total)
        hasEstimatedTollPriceRef.current = tolls.some(t => t.priceIsEstimated)
      } finally {
        setTollsLoaded(true)
      }
    })()
  }

  function handleSelectAlternative(idx: number) {
    if (idx === selectedAltIdx || !alternatives[idx]) return
    setSelectedAltIdx(idx)
    const alt = alternatives[idx]
    setRoute(alt)
    routeRef.current = alt
    inject(`selectAlt(${idx})`)
    // Atualizar segmentos de risco para a rota recém-selecionada
    inject(`showRiskSegments(${JSON.stringify(alt.riskCoords)})`)
  }

  function handleCancel() {
    setNavState('search'); setRoute(null); setDestination(null); setQuery(''); setSuggestions([])
    setAlternatives([]); setSelectedAltIdx(0)
    routeRef.current = null; destRef.current = null; stepIdxRef.current = 0
    arrivedRef.current = false; offCountRef.current = 0; recalcRef.current = false; mapLoaded.current = false
    paramsHandled.current = false; previewSheetH.current = 0
    // Reset dynamic fuel tracking
    speedSamplesRef.current = []; prevLocDynRef.current = null
    distTraveledRef.current = 0; factorHistoryRef.current = []; lastDynCalcRef.current = 0
    setDynamicFactor(1.0); setDistTraveledKm(0); setAvgFactor(1.0); setFixedRouteCost(null)
    radarsRef.current = []
    alertedRadarIdsRef.current = new Set()
    activeRadarIdRef.current = null
    setRadarAlert(null)
    inject('setNavMode(false)')
    inject('clearRadars()')
    tollsRef.current = []
    passedRoadsideRadarIds.current = new Set()
    passedRoadsideTollIds.current  = new Set()
    lastRoadsidePosRef.current     = null
    prevNearestRadarDistRef.current = Infinity
    prevNearestTollDistRef.current  = Infinity
    setRoadsideRadar(null)
    setRoadsideToll(null)
    setRemainingTollCost(0)
    setTotalTollCost(0)
    setTollsLoaded(false)
    hasEstimatedTollPriceRef.current = false
    if (tollPersistKeyRef.current) {
      SecureStore.deleteItemAsync(tollPersistKeyRef.current).catch(() => {})
      tollPersistKeyRef.current = null
    }
  }

  async function handleSelectAlert(alertType: AlertType) {
    setIsAlertMenuVisible(false)

    if (!currentLoc) {
      Alert.alert('Sem localização', 'Aguarde o GPS ser obtido para reportar um alerta.')
      return
    }

    const { lat, lng } = currentLoc
    try {
      const { data } = await api.post<{ id: string; type: string; lat: number; lng: number }>(
        '/alerts',
        { type: alertType, lat, lng },
      )

      // Renderiza o marcador imediatamente no mapa local
      inject(`addAlertMkr(${JSON.stringify(data.id)},${JSON.stringify(data.type)},${data.lat},${data.lng})`)

      if (Platform.OS === 'android') {
        ToastAndroid.show('Alerta registrado! Obrigado.', ToastAndroid.SHORT)
      } else {
        Alert.alert('Alerta registrado!', 'Obrigado por atualizar o mapa.')
      }
    } catch (err: unknown) {
      const status = (err as any)?.response?.status
      const serverMsg = (err as any)?.response?.data?.message ?? ''
      console.error('[AlertReport] falha ao registrar alerta:', {
        status,
        serverMsg,
        currentLoc: { lat, lng },
        alertType,
        raw: err,
      })
      const detail = status ? ` (HTTP ${status}${serverMsg ? ': ' + serverMsg : ''})` : ' (sem resposta do servidor)'
      Alert.alert('Erro', `Não foi possível registrar o alerta.${detail}`)
    }
  }

  // ─── Derived ───────────────────────────────────────────────────────────────

  const showSearch = navState === 'search'
  const showPreview = navState === 'preview'
  const showNavigating = navState === 'navigating'
  const showFinished = navState === 'finished'
  const steps = route?.steps ?? []
  const currentStep = steps[currentStepIdx] as OsrmStep | undefined
  const nextStep = steps[currentStepIdx + 1] as OsrmStep | undefined
  const speedKmh = currentLoc?.speed != null ? Math.round(currentLoc.speed * 3.6) : 0
  const defaultLat = currentLoc?.lat ?? -23.5505
  const defaultLng = currentLoc?.lng ?? -46.6333
  const previewCost = isFuelConfigured && route ? (((route.distanceM / 1000) / userKml) * userPrice).toFixed(2) : null
  const tripLiters = isFuelConfigured && tripDistKm > 0 ? (tripDistKm / userKml) : null
  const tripCost = isFuelConfigured && tripDistKm > 0 ? ((tripDistKm / userKml) * userPrice) : null

  // Dynamic fuel derived values (real-time, based on driving behavior)
  const dynamicClass = getDrivingClassification(dynamicFactor)
  const avgDynamicClass = getDrivingClassification(avgFactor)
  // Cost for distance traveled so far (shown during active navigation)
  const navDynamicResult = isFuelConfigured && distTraveledKm > 0.01
    ? calcDynamicCost(distTraveledKm, userKml, userPrice, dynamicFactor)
    : null
  // Final cost using average factor (shown in trip summary)
  const tripDynamicResult = isFuelConfigured && tripDistKm > 0
    ? calcDynamicCost(tripDistKm, userKml, userPrice, avgFactor)
    : null

  const eta = new Date(Date.now() + remainingTime * 1000)
  const etaStr = `${eta.getHours().toString().padStart(2, '0')}:${eta.getMinutes().toString().padStart(2, '0')}`

  // ─── Render ────────────────────────────────────────────────────────────────

  return (
    <View style={{ flex: 1, backgroundColor: '#F8F9FA' }}>
      <Stack.Screen options={{
        headerShown: !showNavigating,
        title: 'Buscar Destino',
        headerStyle: { backgroundColor: 'white' },
        headerTintColor: '#202124',
        headerTitleStyle: { fontWeight: 'bold', fontSize: 18 },
        headerShadowVisible: true,
        headerLeft: () => (
          <TouchableOpacity
            onPress={() => router.canGoBack() ? router.back() : router.replace('/(app)')}
            activeOpacity={0.55}
            style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginLeft: 4 }}
          >
            <Text style={{ fontSize: 26, color: '#202124', lineHeight: 30 }}>←</Text>
          </TouchableOpacity>
        ),
      }} />
      {/* Map — full-screen absolute, visible during preview and navigating */}
      {!showSearch && !showFinished && (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
          <WebView
            ref={webViewRef}
            source={{ html: buildNavMapHTML(defaultLat, defaultLng) }}
            style={{ flex: 1 }}
            javaScriptEnabled domStorageEnabled originWhitelist={['*']}
            onLoad={() => {
              mapLoaded.current = true
              // Injetar SHEET_H antes de showRoute para que o fitBounds inicial já use o valor correto
              if (previewSheetH.current > 0) inject(`window.SHEET_H=${previewSheetH.current}`)
              if (currentLoc) inject(`updPos(${currentLoc.lat},${currentLoc.lng})`)
              if (route && destination) {
                const ll = route.coords.map(([lng, lat]) => [lat, lng])
                inject(`showRoute(${JSON.stringify(ll)},${destination.lat},${destination.lng})`)
                if (nextStep) { const [sLng, sLat] = nextStep.maneuver.location; inject(`showStep(${sLat},${sLng})`) }
              }
              if (navStateRef.current === 'navigating') {
                inject('setNavMode(true)')
                if (currentLoc) inject(`follow(${currentLoc.lat},${currentLoc.lng},${currentLoc.heading ?? 'null'})`)
              }
              // Carregar alertas ativos no mapa
              api.get<{ id: string; type: string; lat: number; lng: number }[]>('/alerts')
                .then(({ data }) => { if (data.length) inject(`loadAlerts(${JSON.stringify(data)})`) })
                .catch(() => { /* alertas são opcionais — silencia falhas de rede */ })
            }}
            onMessage={(e) => {
              try { const msg = JSON.parse(e.nativeEvent.data) as { type: string }; if (msg.type === 'pan') setFollowMap(false) } catch {}
            }}
          />

        </View>
      )}

      {/* SEARCH — Google Maps + Waze identity */}
      {showSearch && (
        <KeyboardAvoidingView style={{ flex: 1, backgroundColor: '#F8F9FA' }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>

          {/* ── Search input ────────────────────────────────────────────────── */}
          <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
            <View style={{
              flexDirection: 'row', alignItems: 'center', gap: 12,
              backgroundColor: 'white', borderRadius: 999,
              paddingHorizontal: 18, paddingVertical: 13,
              shadowColor: '#000', shadowOffset: { width: 0, height: 2 },
              shadowOpacity: 0.08, shadowRadius: 8, elevation: 3,
              borderWidth: 1.5, borderColor: '#1A73E8',
            }}>
              <View style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: '#D93025' }} />
              <TextInput
                style={{ flex: 1, color: '#202124', fontSize: 14, fontWeight: '500' }}
                placeholder="Para onde?"
                placeholderTextColor="#9AA0A6"
                value={query}
                onChangeText={setQuery}
                autoCorrect={false}
                returnKeyType="search"
                autoFocus
              />
              {loadingSugg
                ? <ActivityIndicator size="small" color="#1A73E8" />
                : query.length > 0
                  ? <TouchableOpacity onPress={() => { setQuery(''); setSuggestions([]) }}>
                      <Text style={{ color: '#9AA0A6', fontSize: 18, lineHeight: 20 }}>✕</Text>
                    </TouchableOpacity>
                  : null
              }
            </View>
          </View>

          {/* ── Results / Recents list ──────────────────────────────────────── */}
          <FlatList
            data={query.length >= 3 ? suggestions : (recentDests as (Place | RecentDest)[])}
            keyExtractor={(item, i) => ('id' in item ? item.id : `r-${i}`)}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: 32 }}
            style={{ marginTop: 12 }}
            ListHeaderComponent={
              (query.length < 3 && recentDests.length > 0) || (query.length >= 3 && suggestions.length > 0)
                ? <Text style={{
                    color: '#9AA0A6', fontSize: 11, fontWeight: '700',
                    textTransform: 'uppercase', letterSpacing: 0.9,
                    paddingHorizontal: 20, paddingTop: 20, paddingBottom: 6,
                  }}>
                    {query.length < 3 ? 'Últimos destinos' : 'Resultados'}
                  </Text>
                : null
            }
            ListEmptyComponent={
              query.length >= 3 && !loadingSugg
                ? <Text style={{ color: '#9AA0A6', textAlign: 'center', marginTop: 36, fontSize: 14 }}>
                    Nenhum endereço encontrado
                  </Text>
                : query.length < 3 && recentDests.length === 0
                  ? <Text style={{ color: '#9AA0A6', textAlign: 'center', marginTop: 56, fontSize: 14, paddingHorizontal: 32 }}>
                      Digite um endereço para iniciar a navegação
                    </Text>
                  : null
            }
            renderItem={({ item }) => {
              const isPlace = 'id' in item
              const distM   = currentLoc ? haversine(currentLoc.lat, currentLoc.lng, item.lat, item.lng) : null
              const distKm  = distM != null ? (distM / 1000).toFixed(1) : null
              const timeMin = distM != null ? Math.round((distM / 1000 / 40) * 60) : null
              return (
                <TouchableOpacity
                  style={{
                    flexDirection: 'row', alignItems: 'center',
                    paddingHorizontal: 20, paddingVertical: 12,
                    borderBottomWidth: 1, borderBottomColor: '#F1F3F4',
                  }}
                  activeOpacity={0.7}
                  onPress={() => { if (isPlace) handleSelectPlace(item as Place); else handleSelectRecent(item as RecentDest) }}
                >
                  {/* Icon — clock in light circle */}
                  <View style={{
                    width: 40, height: 40, borderRadius: 20,
                    backgroundColor: '#F1F3F4',
                    alignItems: 'center', justifyContent: 'center',
                    marginRight: 14,
                  }}>
                    <Text style={{ fontSize: 18 }}>{isPlace ? '📍' : '🕐'}</Text>
                  </View>

                  {/* Text */}
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: '#202124', fontWeight: '600', fontSize: 14 }} numberOfLines={1}>
                      {item.name}
                    </Text>
                    <Text style={{ color: '#5F6368', fontSize: 12, marginTop: 2 }} numberOfLines={1}>
                      {item.displayName}
                    </Text>
                  </View>

                  {/* Distance + time */}
                  {distKm && (
                    <View style={{ alignItems: 'flex-end', marginLeft: 10 }}>
                      <Text style={{ color: '#9AA0A6', fontSize: 12, fontWeight: '500' }}>{distKm} km</Text>
                      {timeMin != null && (
                        <Text style={{ color: '#BDC1C6', fontSize: 11, marginTop: 1 }}>{timeMin} min</Text>
                      )}
                    </View>
                  )}
                </TouchableOpacity>
              )
            }}
          />

          {/* ── Route loading overlay ───────────────────────────────────────── */}
          {loadingRoute && (
            <View style={{
              position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
              backgroundColor: 'rgba(248,249,250,0.90)',
              alignItems: 'center', justifyContent: 'center',
            }}>
              <ActivityIndicator size="large" color="#1A73E8" />
              <Text style={{ color: '#5F6368', marginTop: 14, fontSize: 15, fontWeight: '600' }}>
                Calculando rota...
              </Text>
            </View>
          )}
        </KeyboardAvoidingView>
      )}

      {/* PREVIEW — Rotas Alternativas (estilo Waze) */}
      {showPreview && destination && (
        <RouteSelectionSheet
          routes={(alternatives.length > 0 ? alternatives : (route ? [route as AlternateRoute] : [])).map((alt, i) => {
            const fuelCost = isFuelConfigured ? ((alt.distanceM / 1000) / userKml) * userPrice : 0
            return {
              id: String(i),
              profile: alt.profile,
              label: alt.label,
              labelColor: alt.labelColor,
              durationS: alt.durationS,
              distanceM: alt.distanceM,
              tollCost: alt.tollCost,
              custoTotal: fuelCost + alt.tollCost,
              viaNames: alt.viaNames,
              avgSpeedKmh: alt.avgSpeedKmh,
              alerts: [],
              hasRiskArea: alt.hasRiskArea,
            }
          })}
          selectedIdx={selectedAltIdx}
          destinationName={destination.name}
          destinationDisplayName={destination.displayName}
          onSelectRoute={handleSelectAlternative}
          onStart={handleStartNavigation}
          onCancel={handleCancel}
          onLayout={(h) => {
            if (h !== previewSheetH.current) {
              previewSheetH.current = h
              inject(`window.SHEET_H=${h};refitMap()`)
            }
          }}
        />
      )}

      {/* NAVIGATING — Light mode, high-contrast, Google Maps clean style */}
      {showNavigating && (
        <>
          {/* ── Top instruction card — white, hard shadow ── */}
          <View style={{
            position: 'absolute', top: 0, left: 0, right: 0,
            backgroundColor: 'white',
            paddingTop: Platform.OS === 'ios' ? 54 : 32,
            paddingBottom: 14, paddingHorizontal: 16,
            shadowColor: '#000', shadowOffset: { width: 0, height: 4 },
            shadowOpacity: 0.12, shadowRadius: 16, elevation: 16,
          }}>
            {/* Distance to maneuver — Google blue */}
            {nextStep && currentLoc && (
              <Text style={{ color: '#1A73E8', fontWeight: '700', fontSize: 13, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 8 }}>
                em {fmtDist(haversine(currentLoc.lat, currentLoc.lng, nextStep.maneuver.location[1], nextStep.maneuver.location[0]))}
              </Text>
            )}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              {/* Maneuver icon — Waze-style SVG arrow */}
              <ManeuverIcon
                type={nextStep
                  ? stepToManeuverType(nextStep.maneuver.type, nextStep.maneuver.modifier)
                  : 'arrive'}
                size={64}
                bgColor="#1565C0"
                radius={16}
              />
              {/* Instruction — very dark for WCAG AA contrast on white */}
              <Text style={{ flex: 1, color: '#202124', fontWeight: '800', fontSize: 21, lineHeight: 27 }} numberOfLines={2}>
                {nextStep ? getInstruction(nextStep) : currentStep ? getInstruction(currentStep) : 'Chegou ao destino'}
              </Text>
            </View>
          </View>

          {/* ── Radar alert banner ── */}
          {radarAlert && (
            <View style={{
              position: 'absolute',
              top: Platform.OS === 'ios' ? 162 : 140,
              left: 16, right: 16,
              backgroundColor: 'white',
              borderRadius: 16,
              paddingVertical: 10, paddingHorizontal: 14,
              flexDirection: 'row', alignItems: 'center', gap: 12,
              borderLeftWidth: 4, borderLeftColor: '#0097A7',
              shadowColor: '#000', shadowOffset: { width: 0, height: 4 },
              shadowOpacity: 0.14, shadowRadius: 12, elevation: 12,
            }}>
              {/* Icon */}
              <View style={{
                width: 44, height: 44, borderRadius: 22,
                backgroundColor: '#E0F7FA',
                alignItems: 'center', justifyContent: 'center',
              }}>
                <Text style={{ fontSize: 22 }}>📷</Text>
              </View>
              {/* Text */}
              <View style={{ flex: 1 }}>
                <Text style={{ color: '#202124', fontWeight: '800', fontSize: 14 }}>
                  Radar Próximo
                </Text>
                <Text style={{ color: '#5F6368', fontSize: 12, marginTop: 2 }}>
                  {fmtDist(radarAlert.distM)}
                  {radarAlert.maxspeed ? `  ·  Limite ${radarAlert.maxspeed} km/h` : ''}
                </Text>
              </View>
              {/* Dismiss */}
              <TouchableOpacity
                onPress={() => { setRadarAlert(null); activeRadarIdRef.current = null }}
                style={{ padding: 6 }}
                activeOpacity={0.6}
              >
                <Text style={{ color: '#9AA0A6', fontSize: 18 }}>✕</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* ── Right-side FABs — heading arrow + recenter + warning ── */}
          <View style={{ position: 'absolute', right: 12, bottom: bottomCardHeight + 12, alignItems: 'center', gap: 2, zIndex: 10 }}>
            {/* Heading arrow — rotates com a direção do usuário */}
            <View style={{ width: 46, height: 34, alignItems: 'center', justifyContent: 'center' }}>
              <MaterialCommunityIcons
                name="navigation"
                size={30}
                color="#1A73E8"
                style={{ transform: [{ rotate: `${currentLoc?.heading ?? 0}deg` }] }}
              />
            </View>
            {/* Botão de recentralizar */}
            <TouchableOpacity
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              style={{
                width: 52, height: 52, borderRadius: 26, backgroundColor: 'white',
                alignItems: 'center', justifyContent: 'center',
                shadowColor: '#000', shadowOffset: { width: 0, height: 3 },
                shadowOpacity: 0.18, shadowRadius: 8, elevation: 8,
                opacity: followMap ? 0.4 : 1,
              }}
              onPress={() => {
                setFollowMap(true)
                if (currentLoc) inject(`follow(${currentLoc.lat},${currentLoc.lng},${currentLoc.heading ?? 'null'})`)
              }}
            >
              <MaterialCommunityIcons name="crosshairs-gps" size={24} color="#1A73E8" />
            </TouchableOpacity>
            {/* Botão de alerta */}
            <TouchableOpacity
              onPress={() => setIsAlertMenuVisible(true)}
              style={{
                marginTop: 8,
                width: 46, height: 46, borderRadius: 23, backgroundColor: 'white',
                alignItems: 'center', justifyContent: 'center',
                shadowColor: '#000', shadowOffset: { width: 0, height: 3 },
                shadowOpacity: 0.18, shadowRadius: 8, elevation: 8,
              }}
            >
              <Text style={{ fontSize: 20 }}>⚠️</Text>
            </TouchableOpacity>
          </View>

          {/* ── Speed circle — white, color-coded border ── */}
          <View style={{
            position: 'absolute', bottom: bottomCardHeight + 12, left: 12,
            width: 72, height: 72, borderRadius: 36,
            backgroundColor: 'white',
            borderWidth: 3,
            borderColor: speedKmh > 80 ? '#D93025' : speedKmh > 60 ? '#F9AB00' : '#34A853',
            alignItems: 'center', justifyContent: 'center',
            shadowColor: '#000', shadowOffset: { width: 0, height: 3 },
            shadowOpacity: 0.18, shadowRadius: 8, elevation: 8,
            zIndex: 10,
          }}>
            <Text style={{ color: '#202124', fontWeight: '900', fontSize: 22, lineHeight: 24 }}>{speedKmh}</Text>
            <Text style={{ color: '#5F6368', fontSize: 9, letterSpacing: 0.5 }}>km/h</Text>
          </View>

          {/* ── Bottom card — white, rounded top ── */}
          <View
            onLayout={(e) => setBottomCardHeight(e.nativeEvent.layout.height)}
            style={{
            position: 'absolute', bottom: 0, left: 0, right: 0,
            backgroundColor: 'white',
            borderTopLeftRadius: 22, borderTopRightRadius: 22,
            paddingTop: 14, paddingHorizontal: 16,
            paddingBottom: Platform.OS === 'ios' ? 32 : 16,
            shadowColor: '#000', shadowOffset: { width: 0, height: -4 },
            shadowOpacity: 0.10, shadowRadius: 20, elevation: 20,
          }}>
            {/* ETA dominant | time | distance | cancel */}
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: isFuelConfigured ? 12 : 0 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: '#202124', fontWeight: '900', fontSize: 34, letterSpacing: -0.5, lineHeight: 38 }}>{etaStr}</Text>
                <Text style={{ color: '#9AA0A6', fontSize: 10, textTransform: 'uppercase', letterSpacing: 0.8 }}>chegada</Text>
              </View>
              <View style={{ alignItems: 'center', paddingHorizontal: 14 }}>
                <Text style={{ color: '#202124', fontWeight: '700', fontSize: 18 }}>{fmtTime(remainingTime)}</Text>
                <Text style={{ color: '#9AA0A6', fontSize: 10 }}>restante</Text>
              </View>
              <View style={{ alignItems: 'center', paddingHorizontal: 14, borderLeftWidth: 1, borderLeftColor: '#E8EAED' }}>
                <Text style={{ color: '#202124', fontWeight: '700', fontSize: 18 }}>{fmtDist(remainingDist)}</Text>
                <Text style={{ color: '#9AA0A6', fontSize: 10 }}>distância</Text>
              </View>
              <TouchableOpacity
                onPress={handleCancel}
                style={{
                  width: 40, height: 40, borderRadius: 20, marginLeft: 8,
                  backgroundColor: '#F1F3F4', borderWidth: 1, borderColor: '#E8EAED',
                  alignItems: 'center', justifyContent: 'center',
                }}
              >
                <Text style={{ color: '#5F6368', fontWeight: 'bold', fontSize: 16 }}>✕</Text>
              </TouchableOpacity>
            </View>

            {/* Fuel row — light separator, high-contrast labels */}
            {isFuelConfigured && (
              <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: '#E8EAED', paddingTop: 10, gap: 4 }}>
                <Animated.View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 7, transform: [{ scale: totalCostBounceAnim.current }] }}>
                  <View>
                    <Text style={{ color: '#9AA0A6', fontSize: 9, textTransform: 'uppercase', letterSpacing: 0.5 }}>Custo Total</Text>
                    <Text style={{ color: '#BDC1C6', fontSize: 7.5, letterSpacing: 0.2 }}>Gas + Pedágio</Text>
                    <Text style={{ color: '#202124', fontWeight: '700', fontSize: 13 }}>
                      {fixedRouteCost != null || totalTollCost > 0
                        ? `${hasEstimatedTollPriceRef.current && totalTollCost > 0 ? '~' : ''}R$ ${((fixedRouteCost ?? 0) + remainingTollCost).toFixed(2)}`
                        : '--'}
                    </Text>
                  </View>
                </Animated.View>
                <View style={{ width: 1, backgroundColor: '#E8EAED' }} />
                <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                  <MaterialCommunityIcons name="gas-station" size={18} color="#1A73E8" />
                  <View>
                    <Text style={{ color: '#9AA0A6', fontSize: 9, textTransform: 'uppercase', letterSpacing: 0.5 }}>Tempo Real</Text>
                    <Text style={{ color: '#BDC1C6', fontSize: 7.5, letterSpacing: 0.2 }}>Custo Dinâmico</Text>
                    <Text style={{ color: '#1A73E8', fontWeight: '700', fontSize: 13 }}>
                      {navDynamicResult != null ? `~R$ ${navDynamicResult.cost.toFixed(2)}` : '--'}
                    </Text>
                  </View>
                </View>
                <View style={{ width: 1, backgroundColor: '#E8EAED' }} />
                <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                  <Text style={{ fontSize: 16 }}>{dynamicClass.icon}</Text>
                  <View>
                    <Text style={{ color: '#9AA0A6', fontSize: 9, textTransform: 'uppercase', letterSpacing: 0.5 }}>Condução</Text>
                    <Text style={{ fontWeight: '700', fontSize: 13, color: dynamicClass.color }}>{dynamicClass.label}</Text>
                  </View>
                </View>
              </View>
            )}

            {/* ── Roadside Awareness strip — radar: within 5 km | toll: always visible once loaded ── */}
            {(roadsideRadar != null || tollsLoaded) && (
              <View style={{
                flexDirection: 'row',
                borderTopWidth: 1, borderTopColor: '#E8EAED',
                marginTop: 10, paddingTop: 10, gap: 0,
              }}>

                {/* Left: Radar — only shown when there is an active alert */}
                {roadsideRadar != null && (
                  <>
                    <View style={{ flex: 1, paddingRight: 10 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 4 }}>
                        <Text style={{ fontSize: 13 }}>📷</Text>
                        <Text style={{ color: '#9AA0A6', fontSize: 9, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.8 }}>
                          Próximo Radar
                        </Text>
                      </View>
                      {roadsideRadar.maxspeed ? (
                        <Text style={{ color: '#202124', fontWeight: '800', fontSize: 15, lineHeight: 18 }}>
                          {roadsideRadar.maxspeed} km/h
                        </Text>
                      ) : (
                        <Text style={{ color: '#5F6368', fontWeight: '600', fontSize: 13 }}>Radar</Text>
                      )}
                      <Text style={{ color: '#D93025', fontWeight: '700', fontSize: 12, marginTop: 2 }}>
                        {roadsideRadar.distKm < 1
                          ? `${Math.round(roadsideRadar.distKm * 1000)} m`
                          : `${roadsideRadar.distKm.toFixed(1)} km`}
                      </Text>
                    </View>
                    <View style={{ width: 1, backgroundColor: '#E8EAED' }} />
                  </>
                )}

                {/* Right: Toll — always visible once tolls are loaded */}
                {tollsLoaded && (
                  <View style={{ flex: 1, paddingLeft: roadsideRadar != null ? 10 : 0 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 4 }}>
                      <Text style={{ fontSize: 13 }}>🚧</Text>
                      <Text style={{ color: '#9AA0A6', fontSize: 9, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.8 }}>
                        Próximo Pedágio
                      </Text>
                    </View>
                    {roadsideToll ? (
                      <>
                        <Text style={{ color: '#202124', fontWeight: '800', fontSize: 13, lineHeight: 17 }} numberOfLines={2}>
                          {roadsideToll.name
                            ? `${roadsideToll.name} · ${roadsideToll.distKm < 1 ? `${Math.round(roadsideToll.distKm * 1000)} m` : `${roadsideToll.distKm.toFixed(1)} km`}`
                            : (roadsideToll.distKm < 1 ? `${Math.round(roadsideToll.distKm * 1000)} m` : `${roadsideToll.distKm.toFixed(1)} km`)}
                        </Text>
                        {roadsideToll.methods.length > 0 && (
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 3 }}>
                            {roadsideToll.methods.slice(0, 3).map(m => (
                              <View key={m} style={{
                                backgroundColor: '#F1F3F4', borderRadius: 4,
                                paddingHorizontal: 5, paddingVertical: 1,
                              }}>
                                <Text style={{ color: '#5F6368', fontSize: 9, fontWeight: '700' }}>{m}</Text>
                              </View>
                            ))}
                          </View>
                        )}
                      </>
                    ) : (
                      <Text style={{ color: '#BDC1C6', fontSize: 11 }}>Rota sem pedágios</Text>
                    )}
                  </View>
                )}

              </View>
            )}
          </View>
        </>
      )}

      {/* FINISHED */}
      {showFinished && (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, backgroundColor: '#f3f4f6' }}>
          <View className="bg-white rounded-3xl p-6 w-full" style={{ shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.08, shadowRadius: 16, elevation: 6 }}>
            <Text className="text-5xl text-center mb-3">🏁</Text>
            <Text className="text-gray-800 font-bold text-xl text-center mb-1">Chegou ao destino!</Text>
            <Text className="text-gray-400 text-sm text-center mb-6" numberOfLines={2}>{destination?.name}</Text>

            <View className="bg-gray-50 rounded-2xl p-4 mb-4 border border-gray-200 gap-3">

              {/* Distância | Tempo */}
              <View className="flex-row">
                <View className="flex-1 items-center">
                  <Text className="text-gray-400 text-xs mb-1">Distância</Text>
                  <Text className="font-bold text-lg" style={{ color: '#1a3a5c' }}>{tripDistKm.toFixed(1)} km</Text>
                </View>
                <View className="w-px bg-gray-200" />
                <View className="flex-1 items-center">
                  <Text className="text-gray-400 text-xs mb-1">Tempo</Text>
                  <Text className="font-bold text-lg" style={{ color: '#1a3a5c' }}>{fmtTime(tripDurationS)}</Text>
                </View>
              </View>

              <View className="h-px bg-gray-200" />

              {/* Custo Gasolina (fixo) | Litros Estimados */}
              <View className="flex-row">
                <View className="flex-1 items-center">
                  <Text className="text-gray-400 text-xs mb-1">Custo Gasolina</Text>
                  {tripCost !== null
                    ? <Text className="font-bold text-lg" style={{ color: '#1a3a5c' }}>R$ {tripCost.toFixed(2)}</Text>
                    : <TouchableOpacity onPress={() => router.push('/(app)/settings')}>
                        <Text className="font-bold text-sm" style={{ color: '#ca8a04' }}>Configurar ›</Text>
                      </TouchableOpacity>
                  }
                </View>
                <View className="w-px bg-gray-200" />
                <View className="flex-1 items-center">
                  <Text className="text-gray-400 text-xs mb-1">Litros Estimados</Text>
                  {tripLiters !== null
                    ? <Text className="font-bold text-lg" style={{ color: '#1a3a5c' }}>{tripLiters.toFixed(2)} L</Text>
                    : <TouchableOpacity onPress={() => router.push('/(app)/settings')}>
                        <Text className="font-bold text-sm" style={{ color: '#ca8a04' }}>Configurar ›</Text>
                      </TouchableOpacity>
                  }
                </View>
              </View>

              {/* Custo Tempo Real (dinâmico) | Classificação de Condução */}
              {tripDynamicResult !== null && (
                <>
                  <View className="h-px bg-gray-200" />
                  <View className="flex-row">
                    <View className="flex-1 items-center">
                      <Text className="text-gray-400 text-xs mb-1">Custo Tempo Real</Text>
                      <Text className="font-bold text-lg" style={{ color: '#2979c4' }}>
                        ~R$ {tripDynamicResult.cost.toFixed(2)}
                      </Text>
                      <Text className="text-gray-400 text-xs">{tripDynamicResult.litersUsed.toFixed(2)} L</Text>
                    </View>
                    <View className="w-px bg-gray-200" />
                    <View className="flex-1 items-center">
                      <Text className="text-gray-400 text-xs mb-1">Condução</Text>
                      <Text className="font-bold text-base" style={{ color: avgDynamicClass.color }}>
                        {avgDynamicClass.icon} {avgDynamicClass.label}
                      </Text>
                      <Text className="text-gray-400 text-xs">fator {avgFactor.toFixed(2)}</Text>
                    </View>
                  </View>
                  <Text className="text-gray-400 text-xs text-center">
                    * Custo Tempo Real é uma estimativa baseada no comportamento de condução
                  </Text>
                </>
              )}

            </View>

            <TouchableOpacity className="rounded-2xl py-4 items-center" style={{ backgroundColor: '#2979c4' }} onPress={handleCancel}>
              <Text className="text-white font-bold text-base">Nova Rota</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
      <AlertReportSheet
        visible={isAlertMenuVisible}
        onClose={() => setIsAlertMenuVisible(false)}
        onSelectAlert={handleSelectAlert}
      />
    </View>
  )
}
