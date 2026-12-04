import { describe, expect, it } from 'vitest'
import { hull, P, type Pt } from './iso'
import {
  AVENUE_HALF,
  captionAt,
  FLAG_HEIGHT,
  FOOT,
  LABEL_HALF_WIDTH,
  labelAt,
  layoutTown,
  outlineOf,
  peakOf,
  type Placed,
} from './layout'
import type { Town, TownAgent, TownService } from './model'

const agent = (id: string, serviceIds: string[] = []): TownAgent => ({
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
  serviceIds,
})
const service = (
  id: string,
  agentIds: string[] = [],
  over: Partial<TownService> = {},
): TownService => ({
  id,
  label: id,
  kind: 'server',
  inCatalog: true,
  createdAt: null,
  isNew: false,
  agentIds,
  ...over,
})
const town = (agents: TownAgent[], services: TownService[]): Town => ({
  agents,
  services,
  links: agents.reduce((n, a) => n + a.serviceIds.length, 0),
  newAgents: 0,
  newServices: 0,
  pendingAgents: 0,
  failedAgents: 0,
})

/** The four ground corners of a placed building's footprint, on screen. */
const corners = (b: Placed) => [
  P(b.i, b.j),
  P(b.i + FOOT, b.j),
  P(b.i + FOOT, b.j + FOOT),
  P(b.i, b.j + FOOT),
]
const xs = (b: Placed) => corners(b).map(([x]) => x)
const overlap = (a: Placed, b: Placed) =>
  a.i < b.i + FOOT && b.i < a.i + FOOT && a.j < b.j + FOOT && b.j < a.j + FOOT

const many = (prefix: string, n: number) => Array.from({ length: n }, (_, k) => `${prefix}${k}`)

const outline = outlineOf

/** Strictly inside a convex polygon. */
function inside(p: Pt, polygon: readonly Pt[]): boolean {
  const sides = polygon.map((a, k) => {
    const b = polygon[(k + 1) % polygon.length]!
    return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
  })
  return sides.every((s) => s > 0) || sides.every((s) => s < 0)
}

describe('hull', () => {
  it('keeps the corners and drops points inside or on an edge', () => {
    const square: Pt[] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ]
    const h = hull([...square, [5, 5], [5, 0], [10, 5]])
    expect(h).toHaveLength(4)
    expect(new Set(h.map((p) => p.join(',')))).toEqual(new Set(square.map((p) => p.join(','))))
  })

  it('outlines a building as a hexagon whose top is its wall height above its back corner', () => {
    const block: Placed = { key: 'service:s', kind: 'service', id: 's', i: 0, j: 0, tone: 'server' }
    const tall: Placed = { ...block, tone: 'always-on' }
    const top = (b: Placed) => Math.min(...outlineOf(b).map(([, y]) => y))
    expect(outlineOf(block)).toHaveLength(6)
    expect(top(block)).toBe(P(0, 0)[1] - 40)
    expect(top(tall)).toBe(P(0, 0)[1] - 56)
  })
})

describe('layoutTown', () => {
  it('puts every agent left of the avenue and every service right of it', () => {
    const t = town(
      many('a', 13).map((id) => agent(id)),
      many('s', 7).map((id) => service(id)),
    )
    const { buildings } = layoutTown(t)
    const avenue = AVENUE_HALF * 24
    for (const b of buildings.filter((x) => x.kind === 'agent'))
      expect(Math.max(...xs(b))).toBeLessThan(-avenue)
    for (const b of buildings.filter((x) => x.kind === 'service'))
      expect(Math.min(...xs(b))).toBeGreaterThan(avenue)
    expect(buildings.filter((b) => b.kind === 'agent')).toHaveLength(13)
    expect(buildings.filter((b) => b.kind === 'service')).toHaveLength(7)
  })

  it('never lets two buildings overlap', () => {
    const { buildings } = layoutTown(
      town(
        many('a', 30).map((id) => agent(id)),
        many('s', 30).map((id) => service(id)),
      ),
    )
    const clashes = buildings.flatMap((a, x) =>
      buildings
        .slice(x + 1)
        .filter((b) => overlap(a, b))
        .map((b) => [a.key, b.key]),
    )
    expect(clashes).toEqual([])
  })

  it('knows the middle of each road, between its two ends', () => {
    const { roads } = layoutTown(
      town([agent('a', ['s', 't'])], [service('s', ['a']), service('t', ['a'])]),
    )
    // The control points are level with the ends, so the curve's middle is exactly halfway between them.
    for (const r of roads) {
      expect(r.mid[0]).toBeCloseTo((r.from[0] + r.to[0]) / 2, 6)
      expect(r.mid[1]).toBeCloseTo((r.from[1] + r.to[1]) / 2, 6)
    }
  })

  it('draws one road per link, from the agent’s side of the avenue to the service’s', () => {
    const t = town(
      [agent('billing', ['stripe', 'zendesk']), agent('support', ['zendesk'])],
      [service('stripe', ['billing']), service('zendesk', ['billing', 'support'])],
    )
    const { roads } = layoutTown(t)
    expect(roads.map((r) => [r.agentId, r.serviceId])).toEqual([
      ['billing', 'stripe'],
      ['billing', 'zendesk'],
      ['support', 'zendesk'],
    ])
    for (const r of roads) {
      expect(r.from[0]).toBeLessThan(0)
      expect(r.to[0]).toBeGreaterThan(0)
      expect(r.d.startsWith(`M${r.from[0].toFixed(1)},${r.from[1].toFixed(1)}`)).toBe(true)
    }
  })

  it('gives an always-on service no roads: every deployed agent has it', () => {
    const t = town(
      [agent('a', ['stripe'])],
      [service('stripe', ['a']), service('workspace', [], { kind: 'always-on' })],
    )
    expect(layoutTown(t).roads.map((r) => r.serviceId)).toEqual(['stripe'])
  })

  it('lists buildings back to front, so nearer ones are drawn over farther ones', () => {
    const { buildings } = layoutTown(
      town(
        many('a', 9).map((id) => agent(id)),
        many('s', 9).map((id) => service(id)),
      ),
    )
    const depth = buildings.map((b) => b.i + b.j)
    expect(depth).toEqual(depth.toSorted((x, y) => x - y))
  })

  it('frames everything it draws: roofs, flags, names and captions', () => {
    const { buildings, plots, viewBox } = layoutTown(
      town(
        many('a', 5).map((id) => agent(id)),
        [service('tall', [], { kind: 'always-on' }), service('s')],
      ),
    )
    const drawn: Pt[] = buildings.flatMap((b) => {
      const [lx, ly] = labelAt(b)
      const [px, py] = peakOf(b)
      return [
        ...corners(b),
        [lx - LABEL_HALF_WIDTH, ly] as Pt,
        [lx + LABEL_HALF_WIDTH, ly] as Pt,
        [px, py - FLAG_HEIGHT] as Pt,
      ]
    })
    const captions = [captionAt(plots.agents), captionAt(plots.services)].flatMap((c) =>
      c ? [c] : [],
    )
    expect(captions).toHaveLength(2)
    for (const [x, y] of [...drawn, ...captions]) {
      expect(x).toBeGreaterThanOrEqual(viewBox.x)
      expect(x).toBeLessThanOrEqual(viewBox.x + viewBox.w)
      expect(y).toBeGreaterThanOrEqual(viewBox.y)
      expect(y).toBeLessThanOrEqual(viewBox.y + viewBox.h)
    }
  })

  it('ends every road where it shows on its own building, not behind a nearer one', () => {
    const services = many('s', 12)
    const { buildings, roads } = layoutTown(
      town(
        many('a', 12).map((id, k) =>
          agent(
            id,
            services.filter((_, n) => (n + k) % 3 === 0),
          ),
        ),
        services.map((id) => service(id, [], { kind: id === 's5' ? 'always-on' : 'server' })),
      ),
    )
    const order = new Map(buildings.map((b, k) => [b.key, k]))
    const nearer = (key: string) => buildings.slice((order.get(key) ?? 0) + 1)
    expect(roads.length).toBeGreaterThan(20)
    for (const r of roads) {
      for (const b of nearer(`agent:${r.agentId}`))
        expect(inside(r.from, outline(b)), `${r.key} starts behind ${b.key}`).toBe(false)
      for (const b of nearer(`service:${r.serviceId}`))
        expect(inside(r.to, outline(b)), `${r.key} lands behind ${b.key}`).toBe(false)
    }
  })

  it('puts each name on its own building, and never on one drawn in front of it', () => {
    const idle = (id: string) => ({ ...agent(id), status: 'parked' })
    const harness = (id: string) => ({ ...agent(id), harness: true, services: 'harness' as const })
    const { buildings } = layoutTown(
      town(
        [...many('a', 9).map((id) => agent(id)), ...many('p', 6).map(idle), harness('h')],
        [
          ...many('s', 5).map((id) => service(id)),
          service('app', [], { kind: 'app' }),
          service('ws', [], { kind: 'always-on' }),
        ],
      ),
    )
    buildings.forEach((b, k) => {
      const at = labelAt(b)
      expect(inside(at, outline(b)), `${b.key}'s name on itself`).toBe(true)
      for (const nearer of buildings.slice(k + 1))
        expect(inside(at, outline(nearer)), `${b.key}'s name on ${nearer.key}`).toBe(false)
    })
  })

  it('gathers coding harnesses into one building: they bring their own MCP setup, so no roads', () => {
    const harness = (id: string) => ({ ...agent(id), harness: true, services: 'harness' as const })
    const { buildings } = layoutTown(
      town(
        [agent('billing'), harness('claude'), harness('codex'), agent('support')],
        [service('s')],
      ),
    )
    expect(buildings.filter((b) => b.kind !== 'service').map((b) => b.key)).toEqual(
      expect.arrayContaining(['agent:billing', 'agent:support', 'harnesses']),
    )
    expect(buildings.find((b) => b.key === 'harnesses')?.tone).toBe('harness')
    expect(buildings.filter((b) => b.kind !== 'service')).toHaveLength(3)
  })

  it('keeps a big quarter about square, not a long strip', () => {
    const { buildings } = layoutTown(
      town(
        many('a', 100).map((id) => agent(id)),
        [],
      ),
    )
    const span = (v: (b: Placed) => number) =>
      Math.max(...buildings.map(v)) - Math.min(...buildings.map(v))
    expect(Math.abs(span((b) => b.i) - span((b) => b.j))).toBeLessThanOrEqual(3)
  })

  it('keeps the two quarters level, so roads run across rather than up and down', () => {
    const { plots } = layoutTown(
      town(
        many('a', 40).map((id) => agent(id)),
        many('s', 4).map((id) => service(id)),
      ),
    )
    const middle = (plot: readonly (readonly [number, number])[]) => {
      const ys = plot.map(([, y]) => y)
      return (Math.min(...ys) + Math.max(...ys)) / 2
    }
    expect(Math.abs(middle(plots.agents) - middle(plots.services))).toBeLessThanOrEqual(24)
  })

  it('lays out an empty quarter, or an empty town, without breaking', () => {
    expect(layoutTown(town([], [service('s')])).buildings.map((b) => b.key)).toEqual(['service:s'])
    const empty = layoutTown(town([], []))
    expect(empty.buildings).toEqual([])
    expect(empty.viewBox.w).toBeGreaterThan(0)
    expect(empty.viewBox.h).toBeGreaterThan(0)
  })
})
