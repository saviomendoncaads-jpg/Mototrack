// ─── Dynamic Fuel Calculator ─────────────────────────────────────────────────
// Calculates real-time fuel cost adjusted to driving behavior.
// Used by the navigate screen to show 'Custo Tempo Real' alongside the fixed estimate.

/** Returns the arithmetic mean of an array of numbers */
function mean(samples: number[]): number {
  return samples.reduce((acc, v) => acc + v, 0) / samples.length
}

/** Returns the population standard deviation of an array of numbers */
function stdDev(samples: number[]): number {
  const m = mean(samples)
  const variance = samples.reduce((acc, v) => acc + (v - m) ** 2, 0) / samples.length
  return Math.sqrt(variance)
}

/**
 * Calculates a driving adjustment factor in the range [0.7, 1.0].
 *
 * A factor of 1.0 means smooth/efficient driving.
 * A factor of 0.7 means aggressive driving or heavy congestion.
 *
 * Two sub-factors are combined:
 *   - Variance factor: high speed variability (stop-and-go) → lower efficiency
 *   - Speed factor:    cruising above 100 km/h → ~7.5% aerodynamic penalty
 *
 * @param speedSamplesKmh  Recent GPS speed readings in km/h (last ~30 points)
 */
export function calcAdjustmentFactor(speedSamplesKmh: number[]): number {
  if (speedSamplesKmh.length < 2) return 1.0

  const avgSpeed = mean(speedSamplesKmh)
  const deviation = stdDev(speedSamplesKmh)

  // Variance-based factor: smooth → 1.0, moderate → ~0.9, aggressive/stop-go → ~0.75
  let varianceFactor: number
  if (deviation < 10) {
    // Low variance: steady speed, efficient driving
    varianceFactor = 1.0
  } else if (deviation < 20) {
    // Moderate variance: linear interpolation 1.0 → 0.85 as deviation goes from 10 → 20 km/h
    varianceFactor = 1.0 - ((deviation - 10) / 10) * 0.15
  } else {
    // High variance: linear interpolation 0.85 → 0.70 as deviation goes from 20 → 40 km/h
    varianceFactor = Math.max(0.70, 0.85 - ((deviation - 20) / 20) * 0.15)
  }

  // High-speed penalty: cruising above 100 km/h reduces efficiency by ~7.5%
  const speedFactor = avgSpeed > 100 ? 0.925 : 1.0

  return Math.max(0.7, Math.min(1.0, varianceFactor * speedFactor))
}

/** Driving style classification with display properties */
export interface DrivingClassification {
  label: string
  icon: string
  color: string
}

/**
 * Returns the driving classification for a given adjustment factor.
 *   >= 0.95 → Econômica  (green)
 *   >= 0.85 → Moderada   (amber)
 *   <  0.85 → Agressiva  (red)
 */
export function getDrivingClassification(factor: number): DrivingClassification {
  if (factor >= 0.95) return { label: 'Econômica', icon: '🟢', color: '#16a34a' }
  if (factor >= 0.85) return { label: 'Moderada',  icon: '🟡', color: '#ca8a04' }
  return                      { label: 'Agressiva', icon: '🔴', color: '#dc2626' }
}

/** Result of the dynamic cost calculation */
export interface DynamicCostResult {
  /** Adjusted consumption in km/L (base × factor) */
  consumoDinamicoKml: number
  /** Estimated liters used */
  litersUsed: number
  /** Estimated cost in R$ */
  cost: number
}

/**
 * Calculates fuel cost using the dynamic consumption model.
 *
 * Formula:
 *   consumo_dinamico = consumo_base × fator_ajuste
 *   litros           = distância / consumo_dinamico
 *   custo            = litros × preço
 *
 * @param distKm           Distance traveled in km
 * @param baseKml          User's base fuel consumption in km/L
 * @param pricePerLiter    Fuel price in R$/L
 * @param adjustmentFactor Driving adjustment factor (0.7–1.0)
 */
export function calcDynamicCost(
  distKm: number,
  baseKml: number,
  pricePerLiter: number,
  adjustmentFactor: number,
): DynamicCostResult {
  const consumoDinamicoKml = baseKml * adjustmentFactor
  const litersUsed = distKm / consumoDinamicoKml
  const cost = litersUsed * pricePerLiter
  return { consumoDinamicoKml, litersUsed, cost }
}
