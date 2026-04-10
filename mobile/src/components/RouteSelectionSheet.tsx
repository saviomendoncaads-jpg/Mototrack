/**
 * RouteSelectionSheet
 *
 * BottomSheet de seleção de rotas alternativas — estilo Waze / Google Maps.
 * Lista rolável de cards com tempo, distância, custo total, pedágio, vias e alertas.
 * Botões "Sair depois" e "Ir agora" fixos na parte inferior.
 *
 * Uso real em navigate.tsx:
 *   <RouteSelectionSheet
 *     routes={alternatives}
 *     selectedIdx={selectedAltIdx}
 *     destination={destination}
 *     onSelectRoute={handleSelectAlternative}
 *     onStart={handleStartNavigation}
 *     onCancel={handleCancel}
 *     onLayout={(h) => { previewSheetH.current = h; inject(`window.SHEET_H=${h};refitMap()`) }}
 *   />
 */

import React from 'react'
import {
  Dimensions,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native'

const SCREEN_H = Dimensions.get('window').height

// ─── Types ─────────────────────────────────────────────────────────────────────

export type RouteProfile = 'fast' | 'notoll' | 'balanced'

export interface RouteAlert {
  /** 'traffic' | 'accident' | 'roadwork' | 'police' */
  type: 'traffic' | 'accident' | 'roadwork' | 'police'
  label: string
}

export interface SelectableRoute {
  id: string
  profile: RouteProfile
  label: string          // 'Rápida' | 'Sem Pedágio' | 'Alternativa'
  labelColor: string
  durationS: number
  distanceM: number
  tollCost: number       // custo total de pedágios em R$ (0 = sem pedágio)
  custoTotal: number     // combustível + pedágio em R$
  viaNames: string[]     // nomes das vias principais
  avgSpeedKmh: number
  alerts: RouteAlert[]
  hasRiskArea?: boolean  // true quando a rota passa por área de risco
}

export interface RouteSelectionSheetProps {
  routes: SelectableRoute[]
  selectedIdx: number
  destinationName: string
  destinationDisplayName?: string
  onSelectRoute: (idx: number) => void
  onStart: () => void
  onCancel: () => void
  onLayout?: (height: number) => void
}

// ─── Mock data (para desenvolvimento / storybook) ───────────────────────────

export const MOCK_ROUTES: SelectableRoute[] = [
  {
    id: 'fast',
    profile: 'fast',
    label: 'Rápida',
    labelColor: '#1A73E8',
    durationS: 2640,        // 44 min
    distanceM: 67400,       // 67.4 km
    tollCost: 11.10,
    custoTotal: 19.93,      // combustível (R$8.83) + pedágio (R$11.10)
    viaNames: ['BR-101', 'PE-009'],
    avgSpeedKmh: 91,        // livre
    alerts: [],
  },
  {
    id: 'notoll',
    profile: 'notoll',
    label: 'Sem Pedágio',
    labelColor: '#34A853',
    durationS: 3480,        // 58 min
    distanceM: 72100,       // 72.1 km
    tollCost: 0,
    custoTotal: 9.45,       // só combustível
    viaNames: ['PE-026', 'Av. Recife'],
    avgSpeedKmh: 54,        // normal
    alerts: [
      { type: 'traffic', label: 'Trânsito lento na PE-026' },
    ],
  },
  {
    id: 'balanced',
    profile: 'balanced',
    label: 'Alternativa',
    labelColor: '#F9AB00',
    durationS: 3120,        // 52 min
    distanceM: 69800,       // 69.8 km
    tollCost: 5.55,
    custoTotal: 14.70,
    viaNames: ['BR-232'],
    avgSpeedKmh: 38,        // pesado
    alerts: [
      { type: 'roadwork', label: 'Obras na BR-232, km 14' },
      { type: 'accident', label: 'Acidente à frente' },
    ],
  },
]

// ─── Helpers ────────────────────────────────────────────────────────────────

function fmtTime(s: number): string {
  const mins = Math.round(s / 60)
  if (mins < 1) return '< 1 min'
  return mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)}h ${mins % 60}min`
}

function fmtDist(m: number): string {
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`
}

function trafficStatus(avgSpeedKmh: number): { label: string; color: string } {
  if (avgSpeedKmh >= 80) return { label: 'Livre',  color: '#34A853' }
  if (avgSpeedKmh >= 45) return { label: 'Normal', color: '#F9AB00' }
  return                        { label: 'Pesado', color: '#EA4335' }
}

const ALERT_ICONS: Record<RouteAlert['type'], string> = {
  traffic:  '🚦',
  accident: '⚠️',
  roadwork: '🚧',
  police:   '👮',
}

// ─── RouteCard ───────────────────────────────────────────────────────────────

interface RouteCardProps {
  route: SelectableRoute
  isSelected: boolean
  onPress: () => void
}

function RouteCard({ route, isSelected, onPress }: RouteCardProps) {
  const hasToll   = route.tollCost > 0
  const viaLabel  = route.viaNames.length > 0
    ? `Via ${route.viaNames.slice(0, 2).join(' e ')}`
    : 'Via principal'

  return (
    <TouchableOpacity
      activeOpacity={0.82}
      onPress={onPress}
      style={[
        styles.card,
        isSelected && {
          borderColor: route.labelColor,
          borderWidth: 2,
          backgroundColor: '#F0F6FF',
          shadowColor: route.labelColor,
          shadowOpacity: 0.22,
          shadowRadius: 12,
          elevation: 7,
        },
      ]}
    >
      {/* ── Linha 1: badge + tempo + distância ── */}
      <View style={styles.row}>
        <View style={[styles.badge, { backgroundColor: route.labelColor }]}>
          <Text style={styles.badgeText}>{route.label.toUpperCase()}</Text>
        </View>

        <Text style={[
          styles.duration,
          isSelected && { color: route.labelColor },
        ]}>
          {fmtTime(route.durationS)}
        </Text>

        <Text style={styles.distance}>· {fmtDist(route.distanceM)}</Text>

        {/* Badge de área de risco — exibido no lugar do tráfego */}
        {route.hasRiskArea && (
          <View style={styles.riskPill}>
            <Text style={styles.riskPillText}>⚠ ÁREA DE RISCO</Text>
          </View>
        )}
      </View>

      {/* ── Linha 2: custo total + tag de pedágio ── */}
      <View style={[styles.row, { marginTop: 10, gap: 0 }]}>
        {/* Custo total */}
        <View style={styles.costBlock}>
          <Text style={styles.costLabel}>CUSTO TOTAL</Text>
          <Text style={[
            styles.costValue,
            isSelected && { color: route.labelColor },
          ]}>
            R$ {route.custoTotal.toFixed(2)}
          </Text>
        </View>

        <View style={styles.divider} />

        {/* Tag de pedágio */}
        {hasToll ? (
          <View style={styles.tollTagAmber}>
            <Text style={styles.tollTagAmberLabel}>PEDÁGIO</Text>
            <Text style={styles.tollTagAmberValue}>🚧 R$ {route.tollCost.toFixed(2)}</Text>
          </View>
        ) : (
          <View style={styles.tollTagGreen}>
            <Text style={styles.tollTagGreenText}>✓  Sem pedágio</Text>
          </View>
        )}
      </View>

      {/* ── Linha 3: vias principais ── */}
      <Text style={styles.via} numberOfLines={1}>{viaLabel}</Text>

      {/* ── Linha 4: alertas (renderizado apenas se houver) ── */}
      {route.alerts.length > 0 && (
        <View style={styles.alertsRow}>
          {route.alerts.map((alert, idx) => (
            <View key={idx} style={styles.alertPill}>
              <Text style={styles.alertIcon}>{ALERT_ICONS[alert.type]}</Text>
              <Text style={styles.alertText} numberOfLines={1}>{alert.label}</Text>
            </View>
          ))}
        </View>
      )}
    </TouchableOpacity>
  )
}

// ─── RouteSelectionSheet ─────────────────────────────────────────────────────

export default function RouteSelectionSheet({
  routes,
  selectedIdx,
  destinationName,
  destinationDisplayName,
  onSelectRoute,
  onStart,
  onCancel,
  onLayout,
}: RouteSelectionSheetProps) {
  // Altura máxima em pixels absolutos (evita % + maxHeight que clippa sem scroll no RN)
  const maxSheetH = Math.round(SCREEN_H * 0.65)

  return (
    <View
      style={[styles.sheet, { maxHeight: maxSheetH }]}
      onLayout={onLayout
        ? (e) => onLayout(Math.ceil(e.nativeEvent.layout.height))
        : undefined
      }
    >
      {/* Handle */}
      <View style={styles.handle} />

      {/* Destino + contador de rotas (DEBUG — remova após confirmar) */}
      <View style={styles.destRow}>
        <View style={styles.destIcon}>
          <Text style={{ fontSize: 18 }}>📍</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.destName} numberOfLines={1}>{destinationName}</Text>
          {destinationDisplayName ? (
            <Text style={styles.destSub} numberOfLines={1}>{destinationDisplayName}</Text>
          ) : null}
        </View>
        {/* DEBUG: mostra quantas rotas chegaram — remova após confirmar */}
        <View style={{ backgroundColor: '#1A73E8', borderRadius: 99, paddingHorizontal: 8, paddingVertical: 3 }}>
          <Text style={{ color: 'white', fontSize: 11, fontWeight: '700' }}>{routes.length} rota{routes.length !== 1 ? 's' : ''}</Text>
        </View>
      </View>

      {/* Lista rolável — ScrollView com altura flexível entre header e footer */}
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {routes.map((item, index) => (
          <View key={item.id} style={index > 0 ? { marginTop: 8 } : undefined}>
            <RouteCard
              route={item}
              isSelected={index === selectedIdx}
              onPress={() => onSelectRoute(index)}
            />
          </View>
        ))}
      </ScrollView>

      {/* Botões fixos na base */}
      <View style={styles.actions}>
        <TouchableOpacity style={styles.btnSecondary} onPress={onCancel} activeOpacity={0.75}>
          <Text style={styles.btnSecondaryText}>Sair depois</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.btnPrimary} onPress={onStart} activeOpacity={0.82}>
          <Text style={styles.btnPrimaryText}>▶  Ir agora</Text>
        </TouchableOpacity>
      </View>
    </View>
  )
}

// ─── Styles ──────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  // Sheet container
  sheet: {
    position: 'absolute',
    bottom: 0, left: 0, right: 0,
    backgroundColor: 'white',
    borderTopLeftRadius: 24, borderTopRightRadius: 24,
    paddingTop: 12,
    paddingBottom: Platform.OS === 'ios' ? 34 : 20,
    maxHeight: '65%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.12,
    shadowRadius: 20,
    elevation: 24,
  },
  handle: {
    width: 40, height: 4,
    backgroundColor: '#E8EAED',
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 14,
  },

  // Destino
  destRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingHorizontal: 16, marginBottom: 12,
  },
  destIcon: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: '#fce8e6',
    alignItems: 'center', justifyContent: 'center',
  },
  destName:  { color: '#202124', fontWeight: '700', fontSize: 14 },
  destSub:   { color: '#9AA0A6', fontSize: 11, marginTop: 1 },

  // Lista
  listContent: { paddingHorizontal: 12, paddingBottom: 4 },

  // Card base
  card: {
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#E8EAED',
    backgroundColor: 'white',
    padding: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 1,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },

  // Badge de perfil
  badge: {
    borderRadius: 6,
    paddingHorizontal: 8, paddingVertical: 3,
  },
  badgeText: {
    color: 'white', fontSize: 10,
    fontWeight: '800', letterSpacing: 0.5,
  },

  // Tempo e distância
  duration: {
    color: '#202124', fontWeight: '800', fontSize: 20,
  },
  distance: {
    color: '#5F6368', fontSize: 13, fontWeight: '500',
    flex: 1,
  },

  // Tráfego
  trafficPill: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    borderRadius: 99, paddingHorizontal: 8, paddingVertical: 4,
  },
  trafficDot: { width: 6, height: 6, borderRadius: 3 },
  trafficLabel: { fontSize: 11, fontWeight: '700' },

  // Área de risco
  riskPill: {
    backgroundColor: '#EA43351A',
    borderRadius: 99,
    paddingHorizontal: 8, paddingVertical: 4,
    borderWidth: 1,
    borderColor: '#EA4335',
  },
  riskPillText: {
    color: '#EA4335', fontSize: 10, fontWeight: '800', letterSpacing: 0.4,
  },

  // Custo total
  costBlock: { gap: 1 },
  costLabel: {
    color: '#9AA0A6', fontSize: 9,
    textTransform: 'uppercase', letterSpacing: 0.6,
  },
  costValue: {
    color: '#202124', fontWeight: '800', fontSize: 18,
  },
  divider: {
    width: 1, height: 34,
    backgroundColor: '#E8EAED',
    marginHorizontal: 10,
  },

  // Tags de pedágio
  tollTagAmber: {
    backgroundColor: '#FEF3C7',
    borderRadius: 10,
    paddingHorizontal: 10, paddingVertical: 6,
  },
  tollTagAmberLabel: {
    color: '#78350F', fontSize: 9,
    fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4,
  },
  tollTagAmberValue: {
    color: '#92400E', fontWeight: '800', fontSize: 14, marginTop: 1,
  },
  tollTagGreen: {
    backgroundColor: '#D1FAE5',
    borderRadius: 10,
    paddingHorizontal: 12, paddingVertical: 8,
    justifyContent: 'center',
  },
  tollTagGreenText: {
    color: '#065F46', fontSize: 13, fontWeight: '700',
  },

  // Via
  via: {
    color: '#5F6368', fontSize: 12,
    marginTop: 10,
  },

  // Alertas
  alertsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  alertPill: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: '#FFF8EC',
    borderRadius: 99, borderWidth: 1, borderColor: '#FBBF24',
    paddingHorizontal: 8, paddingVertical: 3,
    maxWidth: '100%',
  },
  alertIcon: { fontSize: 11 },
  alertText: {
    color: '#92400E', fontSize: 11, fontWeight: '600',
    flexShrink: 1,
  },

  // Botões de ação
  actions: {
    flexDirection: 'row', gap: 10,
    paddingHorizontal: 16,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F3F4',
    marginTop: 4,
  },
  btnSecondary: {
    flex: 1, borderRadius: 999, paddingVertical: 13,
    alignItems: 'center',
    backgroundColor: '#F1F3F4',
    borderWidth: 1, borderColor: '#E8EAED',
  },
  btnSecondaryText: {
    color: '#5F6368', fontWeight: '600', fontSize: 13,
  },
  btnPrimary: {
    flex: 2.2, borderRadius: 999, paddingVertical: 13,
    alignItems: 'center',
    backgroundColor: '#1A73E8',
    shadowColor: '#1A73E8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35, shadowRadius: 10,
    elevation: 6,
  },
  btnPrimaryText: {
    color: 'white', fontWeight: '700', fontSize: 14,
  },
})
