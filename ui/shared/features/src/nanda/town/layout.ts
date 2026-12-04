/**
 * Where the Town map draws everything (issue #12, slice 1b). Two quarters either side of a central avenue: the agents
 * to the left (west), the services to the right (east), and a road across the avenue for every agent-uses-service
 * link. Pure: the map component draws what this returns, and the tests check the geometry without rendering.
 *
 * The avenue is the band of screen x around 0 (|i - j| ≤ AVENUE_HALF). Agents grow down-left from it (columns along
 * j, rows along i) and services mirror them down-right (columns along i, rows along j); each quarter starts far enough
 * out that its nearest building corner stays one tile clear of the avenue. Each quarter is about square (a diamond on
 * screen), and the higher one is slid down along (1, 1), which moves it straight down the screen, until the two are
 * level. Coding harnesses use no gateway services, so they stand together as one building.
 */
import { HH, P, type Pt, ground, hull, up } from './iso'
import type { Town } from './model'
import { FLAG_HEIGHT, SHAPE } from './shapes'
import { agentTone, serviceTone, type Tone } from './tones'

export { FLAG_HEIGHT } from './shapes'

/** A building's footprint, in tiles. */
export const FOOT = 2
/** From one building's corner to the next one's: the footprint and a one-tile street. */
export const PITCH = 3
/** Half the avenue's width, in tiles of screen x. */
export const AVENUE_HALF = 2

/** The key and id of the one building that stands for every coding harness. */
export const HARNESSES = 'harnesses'

/** Half the widest name's width in px (16 characters at 11 px), framed either side of its anchor. */
export const LABEL_HALF_WIDTH = 56
/** A quarter's caption, above its back corner and clear of the tallest building standing there. */
export const CAPTION_RISE = 72
const MARGIN = 16

export type BuildingKind = 'agent' | 'harnesses' | 'service'

export interface Placed {
  /** `agent:<id>`, `service:<id>`, or `harnesses`. */
  key: string
  kind: BuildingKind
  id: string
  /** The footprint's back corner, in tiles. */
  i: number
  j: number
  /** Its kind of building and colour, which also sets how tall it stands (`SHAPE`). */
  tone: Tone
}

export interface Road {
  key: string
  agentId: string
  serviceId: string
  from: Pt
  to: Pt
  /** An SVG path: a curve from the agent's door across the avenue to the service's. */
  d: string
  /** The curve's middle, where a still traffic dot stands under reduced motion. */
  mid: Pt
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
  viewBox: ViewBox
}

/** Columns and rows for `n` buildings: about square, so a quarter is a diamond on screen. */
function grid(n: number) {
  const cols = Math.max(1, Math.ceil(Math.sqrt(n)))
  return { cols, rows: Math.max(1, Math.ceil(n / cols)) }
}

/** How far out a quarter of `rows` rows starts, so its nearest corner stays a tile clear of the avenue. */
const startFor = (rows: number) => (rows - 1) * PITCH + FOOT + AVENUE_HALF + 1

type Entry = Pick<Placed, 'key' | 'kind' | 'id' | 'tone'>
type Side = 'west' | 'east'

/** A quarter's buildings and ground, `drop` tiles further down the screen. West mirrors east across the avenue. */
function quarter(entries: readonly Entry[], side: Side, drop: number) {
  const { cols, rows } = grid(entries.length)
  const start = startFor(rows)
  const buildings: Placed[] = entries.map((e, k) => {
    const across = start + (k % cols) * PITCH
    const down = Math.floor(k / cols) * PITCH
    const [i, j] = side === 'west' ? [down, across] : [across, down]
    return { ...e, i: i + drop, j: j + drop }
  })
  const span = (n: number) => (n - 1) * PITCH + FOOT + 1
  const from = drop - 0.5
  const plot = !entries.length
    ? []
    : side === 'west'
      ? ground(from, start + from, span(rows), span(cols))
      : ground(start + from, from, span(cols), span(rows))
  return { buildings, plot }
}

const middleY = (plot: readonly Pt[]) => {
  const ys = plot.map(([, y]) => y)
  return (Math.min(...ys) + Math.max(...ys)) / 2
}

/** Both quarters, the higher one dropped until their middles are within a tile of each other. */
function level(west: readonly Entry[], east: readonly Entry[]) {
  const agents = quarter(west, 'west', 0)
  const services = quarter(east, 'east', 0)
  if (!agents.plot.length || !services.plot.length) return { agents, services }
  const gap = middleY(agents.plot) - middleY(services.plot)
  // Each tile of drop along (1, 1) moves a quarter 2 * HH px down the screen.
  const drop = Math.round(Math.abs(gap) / (2 * HH))
  return gap > 0
    ? { agents, services: quarter(east, 'east', drop) }
    : { agents: quarter(west, 'west', drop), services }
}

/**
 * Where a road meets a building: the middle of its face toward the avenue, where that wall meets the roof. On the
 * ground, the building diagonally in front (taller than the one-tile street) hid the door, and the road seemed to end
 * on that building instead.
 */
export const agentDoor = (b: Placed): Pt => up(P(b.i + FOOT, b.j + FOOT / 2), SHAPE[b.tone].wall)
export const serviceDoor = (b: Placed): Pt => up(P(b.i + FOOT / 2, b.j + FOOT), SHAPE[b.tone].wall)
/** The middle of a building's footprint, on the ground: where the map's arrow keys measure from. */
export const centreOf = (b: Placed): Pt => P(b.i + FOOT / 2, b.j + FOOT / 2)
const centre = centreOf

/**
 * Where a building's name sits: on its own roof (the flat top, or part way up a house's pyramid). Under the front
 * corner, a name landed on the building in front, so the map named the wrong one.
 */
export const labelAt = (b: Placed): Pt => {
  const { wall, roof } = SHAPE[b.tone]
  return up(centre(b), wall + roof * 0.4)
}

/** A building's outline on screen: its ground, its walls' tops and, for a house, its roof's apex. */
export function outlineOf(b: Placed): Pt[] {
  const { wall, roof } = SHAPE[b.tone]
  const base = ground(b.i, b.j, FOOT, FOOT)
  const apex = roof > 0 ? [up(centre(b), wall + roof)] : []
  return hull([...base, ...base.map((p) => up(p, wall)), ...apex])
}

/** Where a New flag stands: a house's apex, or a flat roof's back corner (above its name, never on it). */
export const peakOf = (b: Placed): Pt => {
  const { wall, roof } = SHAPE[b.tone]
  return roof > 0 ? up(centre(b), wall + roof) : up(P(b.i, b.j), wall)
}

/** Where a quarter's caption sits, or null for an empty quarter. */
export const captionAt = (plot: readonly Pt[]): Pt | null => {
  const back = plot[0]
  return back ? up(back, CAPTION_RISE) : null
}

const n1 = (v: number) => v.toFixed(1)

/** A road's two control points: pulled halfway across, so the curve leaves and arrives level. */
function controls(from: Pt, to: Pt): [Pt, Pt] {
  const pull = (to[0] - from[0]) / 2
  return [
    [from[0] + pull, from[1]],
    [to[0] - pull, to[1]],
  ]
}

function curve(from: Pt, to: Pt) {
  const [a, b] = controls(from, to)
  return `M${n1(from[0])},${n1(from[1])} C${n1(a[0])},${n1(a[1])} ${n1(b[0])},${n1(b[1])} ${n1(to[0])},${n1(to[1])}`
}

/**
 * The curve's middle (t = 1/2). With each control point level with its end and pulled halfway across, the cubic's
 * (P0 + 3 P1 + 3 P2 + P3) / 8 is exactly halfway between the ends.
 */
const middle = (from: Pt, to: Pt): Pt => [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]

/** The smallest box around the points, by a loop: spreading thousands of values into Math.min overflows the stack. */
function bounds(points: readonly Pt[]) {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of points) {
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  return { minX, minY, maxX, maxY }
}

/** Everything drawn: the ground, each building's footprint, flag and name, and the captions. */
function frame(buildings: readonly Placed[], plots: readonly (readonly Pt[])[]): ViewBox {
  const points: Pt[] = [
    ...plots.flat(),
    ...plots.flatMap((plot) => {
      const at = captionAt(plot)
      return at ? [at] : []
    }),
    ...buildings.flatMap((b) => {
      const [lx, ly] = labelAt(b)
      const [px, py] = peakOf(b)
      return [
        ...ground(b.i, b.j, FOOT, FOOT),
        [lx - LABEL_HALF_WIDTH, ly] as Pt,
        [lx + LABEL_HALF_WIDTH, ly] as Pt,
        [px, py - FLAG_HEIGHT] as Pt,
      ]
    }),
  ]
  // Nothing to draw: a small empty frame, so the view box is still valid.
  if (!points.length) return { x: -MARGIN, y: -MARGIN, w: 2 * MARGIN, h: 2 * MARGIN }
  const { minX, minY, maxX, maxY } = bounds(points)
  return {
    x: minX - MARGIN,
    y: minY - MARGIN,
    w: maxX - minX + 2 * MARGIN,
    h: maxY - minY + 2 * MARGIN,
  }
}

export function layoutTown(town: Town): TownLayout {
  const west: Entry[] = town.agents
    .filter((a) => !a.harness)
    .map((a) => ({ key: `agent:${a.id}`, kind: 'agent', id: a.id, tone: agentTone(a) }))
  const harnesses: Entry[] = town.agents.some((a) => a.harness)
    ? [{ key: HARNESSES, kind: 'harnesses', id: HARNESSES, tone: 'harness' }]
    : []
  const east: Entry[] = town.services.map((s) => ({
    key: `service:${s.id}`,
    kind: 'service',
    id: s.id,
    tone: serviceTone(s),
  }))
  const { agents, services } = level([...west, ...harnesses], east)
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
      return [
        {
          key: `${a.id}->${serviceId}`,
          agentId: a.id,
          serviceId,
          from: start,
          to: end,
          d: curve(start, end),
          mid: middle(start, end),
        },
      ]
    }),
  )

  return {
    buildings,
    roads,
    plots: { agents: agents.plot, services: services.plot },
    viewBox: frame(buildings, [agents.plot, services.plot]),
  }
}
