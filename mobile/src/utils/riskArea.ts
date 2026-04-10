import { lineString, point } from '@turf/helpers'
import booleanIntersects from '@turf/boolean-intersects'
import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import type { Polygon, MultiPolygon, FeatureCollection } from 'geojson'

import riskAreasData from '../data/risk-areas.json'

const riskAreas = riskAreasData as FeatureCollection<Polygon | MultiPolygon>

/**
 * Verifica se a rota (array de [lng, lat]) passa por alguma área de risco.
 *
 * @returns hasRisk  — true se a rota intercepta pelo menos um polígono de risco
 * @returns riskCoords — pontos da rota que estão DENTRO de áreas de risco,
 *                       em formato [lat, lng] (pronto para o Leaflet)
 */
export function checkRiskAreas(coords: [number, number][]): {
  hasRisk: boolean
  riskCoords: [number, number][][]
} {
  if (coords.length < 2 || riskAreas.features.length === 0) {
    return { hasRisk: false, riskCoords: [] }
  }

  const line = lineString(coords) // coords já estão em [lng, lat] (GeoJSON)

  const intersectingPolygons = riskAreas.features.filter(
    f => booleanIntersects(line, f)
  )

  if (intersectingPolygons.length === 0) {
    return { hasRisk: false, riskCoords: [] }
  }

  // Para cada polígono que intercepta, extrai os segmentos da rota que estão dentro
  const riskCoords: [number, number][][] = []

  for (const polygon of intersectingPolygons) {
    let segment: [number, number][] = []

    for (const [lng, lat] of coords) {
      const inside = booleanPointInPolygon(point([lng, lat]), polygon)
      if (inside) {
        segment.push([lat, lng]) // Leaflet usa [lat, lng]
      } else if (segment.length > 0) {
        riskCoords.push(segment)
        segment = []
      }
    }

    if (segment.length > 0) riskCoords.push(segment)
  }

  return { hasRisk: true, riskCoords }
}
