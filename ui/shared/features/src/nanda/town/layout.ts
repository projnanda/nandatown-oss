/**
 * Where the Town map draws everything (issue #12, slice 1b). Two quarters either side of a central avenue: the agents
 * to the left (west), the services to the right (east), and a road across the avenue for every agent-uses-service
 * link. Pure: the map component draws what this returns, and the tests check the geometry without rendering.
 *
 * The avenue is the band of screen x around 0 (|i - j| ≤ AVENUE_HALF). Agents grow down-left from it (columns along
 * j, rows along i) and services mirror them down-right (columns along i, rows along j); each quarter starts far enough
 * out that its nearest building corner stays one tile clear of the avenue.
 */
import { HW, P, type Pt, ground } from './iso'
import type { Town } from './model'

/** A building's footprint, in tiles. */
export const FOOT = 2
/** From one building's corner to the next one's: the footprint and a one-tile street. */
export const PITCH = 3
/** Half the avenue's width, in tiles of screen x. */
export const AVENUE_HALF = 2
/** At most this many buildings across a quarter, then another row. */
export const MAX_COLUMNS = 5

/** Room above the ground for the tallest building and its flag, below the front corner for a label, and around all. */
const SKY = 90
const LABEL_BELOW = 32
const LABEL_HALF_WIDTH = 64
const MARGIN = 16

export type BuildingKind = 'agent' | 'service'

export interface Placed {
  /** `agent:<id>` or `service:<id>`. */
  key: string
  kind: BuildingKind
  id: string
  /** The footprint's back corner, in tiles. */
  i: number
  j: number
}

export interface Road {
  key: string
  agentId: string
  serviceId: string
  from: Pt
  to: Pt
  /** An SVG path: a curve from the agent's door across the avenue to the service's. */
  d: string
}

export interface ViewBox {
  x: number
  y: number
  w: number
  h: number
}

export interface TownLayout {
  /** Back to front, so each is drawn over the ones behind it. */
  buildings: Placed[]
  roads: Road[]
  /** The ground under each quarter; empty when the quarter has no buildings. */
  plots: { agents: Pt[]; services: Pt[] }
  avenue: Pt[]
  viewBox: ViewBox
}

/** Columns and rows for `n` buildings: about square, at most MAX_COLUMNS across. */
function grid(n: number) {
  const cols = Math.min(MAX_COLUMNS, Math.max(1, Math.ceil(Math.sqrt(n))))
  return { cols, rows: Math.max(1, Math.ceil(n / cols)) }
}

/** How far out a quarter of `rows` rows starts, so its nearest corner stays a tile clear of the avenue. */
const startFor = (rows: number) => (rows - 1) * PITCH + FOOT + AVENUE_HALF + 1

function agentQuarter(ids: readonly string[]) {
  const { cols, rows } = grid(ids.length)
  const start = startFor(rows)
  const buildings: Placed[] = ids.map((id, k) => ({
    key: `agent:${id}`,
    kind: 'agent',
    id,
    i: Math.floor(k / cols) * PITCH,
    j: start + (k % cols) * PITCH,
  }))
  const span = (n: number) => (n - 1) * PITCH + FOOT + 1
  const plot = ids.length ? ground(-0.5, start - 0.5, span(rows), span(cols)) : []
  return { buildings, plot }
}

function serviceQuarter(ids: readonly string[]) {
  const { cols, rows } = grid(ids.length)
  const start = startFor(rows)
  const buildings: Placed[] = ids.map((id, k) => ({
    key: `service:${id}`,
    kind: 'service',
    id,
    i: start + (k % cols) * PITCH,
    j: Math.floor(k / cols) * PITCH,
  }))
  const span = (n: number) => (n - 1) * PITCH + FOOT + 1
  const plot = ids.length ? ground(start - 0.5, -0.5, span(cols), span(rows)) : []
  return { buildings, plot }
}

/** Where a road meets an agent: the middle of its face toward the avenue (front right). */
export const agentDoor = (b: Placed): Pt => P(b.i + FOOT, b.j + FOOT / 2)
/** Where a road meets a service: the middle of its face toward the avenue (front left). */
export const serviceDoor = (b: Placed): Pt => P(b.i + FOOT / 2, b.j + FOOT)
/** Where a building's name sits: under its front corner. */
export const labelAt = (b: Placed): Pt => {
  const [x, y] = P(b.i + FOOT, b.j + FOOT)
  return [x, y + 18]
}

const n1 = (v: number) => v.toFixed(1)

function curve(from: Pt, to: Pt) {
  const pull = (to[0] - from[0]) / 2
  return `M${n1(from[0])},${n1(from[1])} C${n1(from[0] + pull)},${n1(from[1])} ${n1(to[0] - pull)},${n1(to[1])} ${n1(to[0])},${n1(to[1])}`
}

/** The avenue: screen x within ±AVENUE_HALF tiles, from just above the first building to just below the last. */
function avenueOf(buildings: readonly Placed[]): Pt[] {
  const depths = buildings.map((b) => b.i + b.j)
  const top = depths.length ? Math.min(...depths) - 1 : 0
  const bottom = depths.length ? Math.max(...depths) + 2 * FOOT + 1 : 6
  // A point with screen x = s and depth t sits at tile ((t + s) / 2, (t - s) / 2).
  const at = (s: number, t: number) => P((t + s) / 2, (t - s) / 2)
  return [at(-AVENUE_HALF, top), at(AVENUE_HALF, top), at(AVENUE_HALF, bottom), at(-AVENUE_HALF, bottom)]
}

function frame(buildings: readonly Placed[], shapes: readonly Pt[]): ViewBox {
  const points: Pt[] = [
    ...shapes,
    ...buildings.flatMap((b) => {
      const corners = ground(b.i, b.j, FOOT, FOOT)
      const [lx, ly] = labelAt(b)
      const top = Math.min(...corners.map(([, y]) => y)) - SKY
      const front = Math.max(...corners.map(([, y]) => y)) + LABEL_BELOW
      return [
        ...corners,
        [lx - LABEL_HALF_WIDTH, ly] as Pt,
        [lx + LABEL_HALF_WIDTH, ly] as Pt,
        [lx, top] as Pt,
        [lx, front] as Pt,
      ]
    }),
  ]
  const x = Math.min(...points.map(([px]) => px)) - MARGIN
  const y = Math.min(...points.map(([, py]) => py)) - MARGIN
  const w = Math.max(...points.map(([px]) => px)) + MARGIN - x
  const h = Math.max(...points.map(([, py]) => py)) + MARGIN - y
  return { x, y, w, h }
}

export function layoutTown(town: Town): TownLayout {
  const agents = agentQuarter(town.agents.map((a) => a.id))
  const services = serviceQuarter(town.services.map((s) => s.id))
  const buildings = [...agents.buildings, ...services.buildings].toSorted(
    (a, b) => a.i + a.j - (b.i + b.j) || a.i - b.i,
  )
  const placed = new Map(buildings.map((b) => [b.key, b]))
  const alwaysOn = new Set(town.services.filter((s) => s.kind === 'always-on').map((s) => s.id))

  const roads: Road[] = town.agents.flatMap((a) =>
    a.serviceIds.flatMap((serviceId) => {
      const from = placed.get(`agent:${a.id}`)
      const to = placed.get(`service:${serviceId}`)
      if (!from || !to || alwaysOn.has(serviceId)) return []
      const start = agentDoor(from)
      const end = serviceDoor(to)
      return [{ key: `${a.id}->${serviceId}`, agentId: a.id, serviceId, from: start, to: end, d: curve(start, end) }]
    }),
  )

  const avenue = avenueOf(buildings)
  return {
    buildings,
    roads,
    plots: { agents: agents.plot, services: services.plot },
    avenue,
    viewBox: frame(buildings, [...agents.plot, ...services.plot, ...avenue]),
  }
}

/** The avenue's half-width in px, for the map's tests and drawing. */
export const AVENUE_HALF_PX = AVENUE_HALF * HW
