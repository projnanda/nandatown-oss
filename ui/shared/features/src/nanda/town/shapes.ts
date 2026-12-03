/**
 * How tall each kind of building on the Town map stands, in px. Shared by the layout (which puts each name on its own
 * building's roof and frames the tallest flag) and the drawing, so the two never disagree.
 */
import type { Tone } from './tones'

/** Wall height, and the rise of a house's pyramid roof (0 for a flat roof). */
export const SHAPE: Record<Tone, { wall: number; roof: number }> = {
  running: { wall: 24, roof: 18 },
  idle: { wall: 24, roof: 18 },
  harness: { wall: 18, roof: 0 },
  server: { wall: 40, roof: 0 },
  app: { wall: 30, roof: 0 },
  'always-on': { wall: 56, roof: 0 },
}

/** A New flag's pole, from the building's highest point. */
export const FLAG_HEIGHT = 18
