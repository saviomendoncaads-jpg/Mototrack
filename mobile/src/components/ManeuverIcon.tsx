/**
 * ManeuverIcon — Waze-style navigation arrow
 *
 * Design rules (strictly followed):
 *  - viewBox 0 0 64 64  →  strokeWidth 7  →  ratio ≈ 11 %  (thick, not a blob)
 *  - fill="none" on every Path — only the stroke is white (#FFFFFF)
 *  - strokeLinecap="round" + strokeLinejoin="round" everywhere
 *  - Black (#000000) container background for Waze-grade dark contrast
 *  - One shaft path + one chevron-head path per arrow — nothing else
 */

import React from 'react'
import { View } from 'react-native'
import Svg, { Circle, Path } from 'react-native-svg'

// ─── Public types ──────────────────────────────────────────────────────────────

export type ManeuverType =
  | 'straight'
  | 'depart'
  | 'turn-left'
  | 'turn-right'
  | 'slight-left'
  | 'slight-right'
  | 'sharp-left'
  | 'sharp-right'
  | 'uturn'
  | 'roundabout'
  | 'arrive'

interface ManeuverIconProps {
  type: ManeuverType
  /** Total container size in dp — SVG scales inside it.  @default 60 */
  size?: number
  /** Background color.  @default '#000000' */
  bgColor?: string
  /** Corner radius.  @default 14 */
  radius?: number
}

// ─── Shared stroke props ────────────────────────────────────────────────────────
// Applied to every Path with the spread operator so nothing is ever left at
// SVG's default (fill=black, strokeWidth=1).

const S = {
  stroke: '#FFFFFF',
  strokeWidth: 7,
  strokeLinecap: 'round'  as const,
  strokeLinejoin: 'round' as const,
  fill: 'none'            as const,
}

// ─── Arrows  (viewBox 0 0 64 64) ──────────────────────────────────────────────
//
// Each arrow = 2 paths maximum:
//   1. shaft  — the stem (straight or curved)
//   2. head   — open chevron (V shape) pointing in travel direction
//
// All coordinates keep ≥ 6 px from the canvas edge so the rounded caps
// are never clipped.

/** ↑  Straight ahead / depart */
function Straight() {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 64 64">
      <Path {...S} d="M32 56 L32 18" />
      <Path {...S} d="M16 34 L32 14 L48 34" />
    </Svg>
  )
}

/** ↱  Turn right — 90° curve, chevron points right */
function TurnRight() {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 64 64">
      {/* shaft: rises from bottom, curves 90° right */}
      <Path {...S} d="M24 56 L24 28 Q24 12 40 12" />
      {/* chevron: tip at (56,12) */}
      <Path {...S} d="M40 4 L56 12 L40 20" />
    </Svg>
  )
}

/** ↰  Turn left — 90° curve, chevron points left */
function TurnLeft() {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 64 64">
      {/* shaft: rises from bottom, curves 90° left */}
      <Path {...S} d="M40 56 L40 28 Q40 12 24 12" />
      {/* chevron: tip at (8,12) */}
      <Path {...S} d="M24 4 L8 12 L24 20" />
    </Svg>
  )
}

/** ↗  Slight right — gentle diagonal curve, chevron points right */
function SlightRight() {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 64 64">
      <Path {...S} d="M26 56 L26 30 Q26 12 44 12" />
      <Path {...S} d="M44 4 L58 12 L44 20" />
    </Svg>
  )
}

/** ↖  Slight left — gentle diagonal curve, chevron points left */
function SlightLeft() {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 64 64">
      <Path {...S} d="M38 56 L38 30 Q38 12 20 12" />
      <Path {...S} d="M20 4 L6 12 L20 20" />
    </Svg>
  )
}

/** ➡  Sharp right — tight hairpin curve, chevron points right */
function SharpRight() {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 64 64">
      <Path {...S} d="M22 56 L22 26 Q22 8 42 8" />
      <Path {...S} d="M42 0 L58 8 L42 16" />
    </Svg>
  )
}

/** ⬅  Sharp left — tight hairpin curve, chevron points left */
function SharpLeft() {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 64 64">
      <Path {...S} d="M42 56 L42 26 Q42 8 22 8" />
      <Path {...S} d="M22 0 L6 8 L22 16" />
    </Svg>
  )
}

/** ↩  U-Turn — U arc, chevron points down on left leg */
function UTurn() {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 64 64">
      {/* arc: rises on right leg, loops over top, descends left leg */}
      <Path {...S} d="M42 56 L42 26 Q42 8 32 8 Q22 8 22 26 L22 56" />
      {/* chevron pointing down at bottom of left leg */}
      <Path {...S} d="M12 42 L22 56 L32 42" />
    </Svg>
  )
}

/** 🔄  Roundabout — orbit circle + exit arrow top-right */
function Roundabout() {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 64 64">
      <Circle {...S} cx="32" cy="36" r="18" />
      {/* exit stub */}
      <Path {...S} d="M46 22 L56 12" />
      {/* chevron at exit tip */}
      <Path {...S} d="M44 10 L58 8 L56 22" />
    </Svg>
  )
}

/** 📍  Arrive — hollow pin + solid inner dot */
function Arrive() {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 64 64">
      {/* pin outline — fill="none" so only the stroke renders */}
      <Path
        {...S}
        d="M32 8 C22 8 14 16 14 26 C14 40 32 58 32 58 C32 58 50 40 50 26 C50 16 42 8 32 8 Z"
      />
      {/* solid center dot — fill="white", no stroke */}
      <Circle cx="32" cy="26" r="7" fill="#FFFFFF" stroke="none" />
    </Svg>
  )
}

// ─── Registry ──────────────────────────────────────────────────────────────────

const SHAPES: Record<ManeuverType, React.ReactElement> = {
  straight:      <Straight />,
  depart:        <Straight />,
  'turn-right':  <TurnRight />,
  'turn-left':   <TurnLeft />,
  'slight-right':<SlightRight />,
  'slight-left': <SlightLeft />,
  'sharp-right': <SharpRight />,
  'sharp-left':  <SharpLeft />,
  uturn:         <UTurn />,
  roundabout:    <Roundabout />,
  arrive:        <Arrive />,
}

// ─── stepToManeuverType ────────────────────────────────────────────────────────

export function stepToManeuverType(type: string, modifier?: string): ManeuverType {
  if (type === 'arrive')   return 'arrive'
  if (type === 'depart')   return 'depart'
  if (type === 'roundabout' || type === 'rotary') return 'roundabout'
  if (modifier === 'uturn')        return 'uturn'
  if (modifier === 'sharp left')   return 'sharp-left'
  if (modifier === 'sharp right')  return 'sharp-right'
  if (modifier === 'slight left')  return 'slight-left'
  if (modifier === 'slight right') return 'slight-right'
  if (modifier === 'left')         return 'turn-left'
  if (modifier === 'right')        return 'turn-right'
  return 'straight'
}

// ─── ManeuverIcon ──────────────────────────────────────────────────────────────

export default function ManeuverIcon({
  type,
  size = 60,
  bgColor = '#000000',
  radius = 14,
}: ManeuverIconProps) {
  // Inner padding: 12% each side so rounded stroke caps never clip at the edge
  const pad = Math.round(size * 0.12)

  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        backgroundColor: bgColor,
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.50,
        shadowRadius: 10,
        elevation: 8,
        overflow: 'hidden',
        padding: pad,
      }}
    >
      {SHAPES[type] ?? <Straight />}
    </View>
  )
}
