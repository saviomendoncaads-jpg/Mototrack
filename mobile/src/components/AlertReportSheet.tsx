import { MaterialCommunityIcons } from '@expo/vector-icons'
import {
  Modal,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native'

// ─── Types ───────────────────────────────────────────────────────────────────

export type AlertType =
  | 'traffic'
  | 'police'
  | 'accident'
  | 'hazard'
  | 'fuel_price'
  | 'chat'
  | 'map_error'
  | 'place'
  | 'sos'
  | 'road_closed'

interface AlertOption {
  type: AlertType
  label: string
  icon: string
  color: string
}

// ─── Data ────────────────────────────────────────────────────────────────────

const ALERT_OPTIONS: AlertOption[] = [
  { type: 'traffic',    label: 'Trânsito',          icon: 'car-multiple',       color: '#D93025' },
  { type: 'police',     label: 'Polícia',            icon: 'police-badge',       color: '#1A73E8' },
  { type: 'accident',   label: 'Acidente',           icon: 'car-crash',          color: '#5F6368' },
  { type: 'hazard',     label: 'Perigo',             icon: 'alert-rhombus',      color: '#F9AB00' },
  { type: 'fuel_price', label: 'Combustível',        icon: 'gas-station',        color: '#34A853' },
  { type: 'chat',       label: 'Bate-papo',          icon: 'chat',               color: '#1DE9B6' },
  { type: 'map_error',  label: 'Erro no mapa',       icon: 'map-marker-alert',   color: '#9AA0A6' },
  { type: 'place',      label: 'Local',              icon: 'map-marker',         color: '#7B1FA2' },
  { type: 'sos',        label: 'SOS',                icon: 'ambulance',          color: '#B71C1C' },
  { type: 'road_closed',label: 'Via interditada',    icon: 'road-variant',       color: '#F57C00' },
]

const GRID_ITEMS  = ALERT_OPTIONS.slice(0, 9)
const LAST_ITEM   = ALERT_OPTIONS[9]

// ─── Props ───────────────────────────────────────────────────────────────────

interface Props {
  visible: boolean
  onClose: () => void
  onSelectAlert: (alertType: AlertType) => void
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function AlertReportSheet({ visible, onClose, onSelectAlert }: Props) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      {/* Dim backdrop — tap to close */}
      <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} />

      <View style={styles.sheet}>
        {/* Drag handle */}
        <View style={styles.handle} />

        {/* Title */}
        <Text style={styles.title}>Atualize o mapa</Text>

        {/* 3×3 grid */}
        <View style={styles.grid}>
          {GRID_ITEMS.map((item) => (
            <AlertItem
              key={item.type}
              item={item}
              onPress={() => onSelectAlert(item.type)}
            />
          ))}
        </View>

        {/* 10th item — centered */}
        <View style={styles.centeredRow}>
          <AlertItem item={LAST_ITEM} onPress={() => onSelectAlert(LAST_ITEM.type)} />
        </View>

        {/* Disclaimer */}
        <Text style={styles.disclaimer}>
          Os alertas são públicos. Seu nome de usuário aparecerá com seu alerta.
        </Text>

        {/* Close */}
        <TouchableOpacity style={styles.closeBtn} onPress={onClose} activeOpacity={0.7}>
          <Text style={styles.closeBtnLabel}>FECHAR</Text>
        </TouchableOpacity>
      </View>
    </Modal>
  )
}

// ─── Sub-component ────────────────────────────────────────────────────────────

function AlertItem({ item, onPress }: { item: AlertOption; onPress: () => void }) {
  return (
    <TouchableOpacity style={styles.item} onPress={onPress} activeOpacity={0.72}>
      <View style={[styles.iconCircle, { backgroundColor: item.color }]}>
        <MaterialCommunityIcons name={item.icon as any} size={26} color="white" />
      </View>
      <Text style={styles.itemLabel} numberOfLines={2}>
        {item.label}
      </Text>
    </TouchableOpacity>
  )
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  sheet: {
    backgroundColor: 'white',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 10,
    paddingHorizontal: 20,
    paddingBottom: Platform.OS === 'ios' ? 36 : 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.12,
    shadowRadius: 20,
    elevation: 24,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#E8EAED',
    alignSelf: 'center',
    marginBottom: 18,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: '#202124',
    textAlign: 'center',
    marginBottom: 20,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 16,
    marginBottom: 16,
  },
  centeredRow: {
    alignItems: 'center',
    marginBottom: 20,
  },
  item: {
    width: '30%',
    alignItems: 'center',
    gap: 6,
  },
  iconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemLabel: {
    fontSize: 11,
    color: '#5F6368',
    textAlign: 'center',
    fontWeight: '500',
    lineHeight: 14,
  },
  disclaimer: {
    fontSize: 11,
    color: '#9AA0A6',
    textAlign: 'center',
    lineHeight: 16,
    marginBottom: 16,
    paddingHorizontal: 8,
  },
  closeBtn: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  closeBtnLabel: {
    color: '#1A73E8',
    fontWeight: '700',
    fontSize: 15,
    letterSpacing: 0.8,
  },
})
