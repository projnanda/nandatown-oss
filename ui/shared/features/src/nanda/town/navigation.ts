/**
 * Moving between buildings on the Town map with the arrow keys, the way they point on screen. The list order (agents,
 * harnesses, services) runs down-left through the agents' quarter, so stepping through it made Right move focus down
 * and to the left; Home and End still use it. Pure.
 */
import { centreOf, type Placed } from './layout'

export type Direction = 'left' | 'right' | 'up' | 'down'

const AXIS: Record<Direction, readonly [number, number]> = {
  right: [1, 0],
  left: [-1, 0],
  down: [0, 1],
  up: [0, -1],
}

/** Every px off to the side counts as this many ahead, so the building straight ahead beats a diagonal one. */
const SIDEWAYS = 3

/**
 * The building to move to from `from` in `dir`: the nearest whose centre lies that way, within 45° of straight
 * ahead, with sideways offset weighed heavier than distance. Null at the edge, or for a key not on the map.
 */
export function step(buildings: readonly Placed[], from: string, dir: Direction): string | null {
  const origin = buildings.find((b) => b.key === from)
  if (!origin) return null
  const [ox, oy] = centreOf(origin)
  const [ax, ay] = AXIS[dir]
  const best = buildings.reduce<{ key: string; score: number } | null>((found, b) => {
    if (b.key === from) return found
    const [x, y] = centreOf(b)
    const [dx, dy] = [x - ox, y - oy]
    const along = dx * ax + dy * ay
    const across = Math.abs(dx * ay - dy * ax)
    if (along <= 0 || across > along) return found
    const score = along + SIDEWAYS * across
    return found && found.score <= score ? found : { key: b.key, score }
  }, null)
  return best?.key ?? null
}
