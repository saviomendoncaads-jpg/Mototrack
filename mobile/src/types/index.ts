export type VehicleType = 'MOTORCYCLE' | 'CAR'

export interface User {
  id: string
  name: string
  email: string
  phone?: string
  avatarUrl?: string
  vehicleType: VehicleType
  plate?: string
  fuelConsumptionKml?: number
  fuelPricePerLiter?: number
  createdAt: string
  updatedAt: string
}

export interface Motorcycle {
  id: string
  brand: string
  model: string
  year: number
  plate: string
  userId: string
  createdAt: string
  updatedAt: string
}

export interface Maintenance {
  id: string
  motorcycleId: string
  description: string
  mileage: number
  cost?: number
  date: string
  createdAt: string
  updatedAt: string
}

export interface AuthResponse {
  user: User
  accessToken: string
  refreshToken: string
}

export interface Route {
  id: string
  userId: string
  startedAt: string
  endedAt: string | null
  distanceKm: number | null
  createdAt: string
}

export interface RoutePoint {
  lat: number
  lng: number
  heading?: number
  speed?: number
  timestamp: string
}

export interface RouteWithPoints extends Route {
  points: RoutePoint[]
}

// ─── Circles ──────────────────────────────────────────────────────────────────

export interface CircleMemberUser {
  id: string
  name: string
  email: string
  avatarUrl?: string
  vehicleType: VehicleType
  plate?: string
}

export interface CircleMember {
  id: string
  circleId: string
  userId: string
  joinedAt: string
  user: CircleMemberUser
}

export interface Geofence {
  id: string
  circleId: string
  name: string
  lat: number
  lng: number
  radiusM: number
  createdById: string
  createdAt: string
}

export interface Circle {
  id: string
  name: string
  inviteCode: string
  ownerId: string
  createdAt: string
  role?: 'owner' | 'member'
  _count?: { members: number }
  members?: CircleMember[]
  geofences?: Geofence[]
  owner?: CircleMemberUser
}

export interface CircleLocationEvent {
  userId: string
  name: string
  vehicleType: VehicleType
  lat: number
  lng: number
  heading?: number
  speed?: number
  timestamp: string
}

export interface LocationHistoryPoint {
  lat: number
  lng: number
  heading?: number
  speed?: number
  timestamp: string
}
