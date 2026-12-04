import { describe, expect, it } from 'vitest'
import { centreOf, layoutTown } from './layout'
import type { Town, TownAgent, TownService } from './model'
import { step, type Direction } from './navigation'

const agent = (id: string): TownAgent => ({
  id,
  label: id,
  description: null,
  skills: [],
  status: 'running',
  harness: false,
  createdAt: null,
  isNew: false,
  services: 'listed',
  active: false,
  serviceIds: [],
})
const service = (id: string): TownService => ({
  id,
  label: id,
  kind: 'server',
  inCatalog: true,
  createdAt: null,
  isNew: false,
  agentIds: [],
})
const many = (prefix: string, n: number) => Array.from({ length: n }, (_, k) => `${prefix}${k}`)
const { buildings } = layoutTown({
  agents: many('a', 12).map(agent),
  services: many('s', 9).map(service),
  links: 0,
  newAgents: 0,
  newServices: 0,
  pendingAgents: 0,
  failedAgents: 0,
} satisfies Town)
const at = new Map(buildings.map((b) => [b.key, centreOf(b)]))

/** How far `to` lies from `from` along the pressed direction, and across it, on screen. */
function offset(from: string, to: string, dir: Direction) {
  const [fx, fy] = at.get(from) ?? [0, 0]
  const [tx, ty] = at.get(to) ?? [0, 0]
  const [dx, dy] = [tx - fx, ty - fy]
  const along = { right: dx, left: -dx, down: dy, up: -dy }[dir]
  const across = dir === 'left' || dir === 'right' ? Math.abs(dy) : Math.abs(dx)
  return { along, across }
}

const DIRECTIONS: Direction[] = ['right', 'left', 'up', 'down']

describe('step', () => {
  it('moves the way the arrow points on screen, never backwards or more sideways than forwards', () => {
    for (const b of buildings)
      for (const dir of DIRECTIONS) {
        const to = step(buildings, b.key, dir)
        if (!to) continue
        const { along, across } = offset(b.key, to, dir)
        expect(along, `${dir} from ${b.key} to ${to}`).toBeGreaterThan(0)
        expect(across, `${dir} from ${b.key} to ${to}`).toBeLessThanOrEqual(along)
      }
  })

  it('moves whenever some building lies that way, and stays put at the edge', () => {
    for (const b of buildings)
      for (const dir of DIRECTIONS) {
        const somewhere = buildings.some((o) => {
          if (o.key === b.key) return false
          const { along, across } = offset(b.key, o.key, dir)
          return along > 0 && across <= along
        })
        expect(step(buildings, b.key, dir) !== null, `${dir} from ${b.key}`).toBe(somewhere)
      }
  })

  it('prefers the building straight ahead to one off to the side', () => {
    for (const b of buildings)
      for (const dir of DIRECTIONS) {
        const to = step(buildings, b.key, dir)
        const straight = buildings.find((o) => {
          const { along, across } = offset(b.key, o.key, dir)
          return o.key !== b.key && across === 0 && along > 0 && along <= 144
        })
        if (straight && to) expect(offset(b.key, to, dir).across, `${dir} from ${b.key}`).toBe(0)
      }
  })

  it('crosses the avenue: right from the agents reaches the services', () => {
    const rightmost = buildings
      .filter((b) => b.kind === 'agent')
      .toSorted((a, b) => (at.get(b.key)?.[0] ?? 0) - (at.get(a.key)?.[0] ?? 0))[0]
    const to = rightmost ? step(buildings, rightmost.key, 'right') : null
    expect(to?.startsWith('service:')).toBe(true)
  })

  it('knows nothing of a key that is not on the map', () => {
    expect(step(buildings, 'agent:gone', 'right')).toBeNull()
  })
})
