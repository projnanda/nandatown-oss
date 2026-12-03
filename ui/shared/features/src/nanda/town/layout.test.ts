import { describe, expect, it } from 'vitest'
import { P } from './iso'
import { AVENUE_HALF, FOOT, layoutTown, type Placed } from './layout'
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

  it('frames everything it draws', () => {
    const { buildings, viewBox } = layoutTown(
      town(
        many('a', 5).map((id) => agent(id)),
        many('s', 2).map((id) => service(id)),
      ),
    )
    for (const [x, y] of buildings.flatMap(corners)) {
      expect(x).toBeGreaterThanOrEqual(viewBox.x)
      expect(x).toBeLessThanOrEqual(viewBox.x + viewBox.w)
      expect(y).toBeGreaterThanOrEqual(viewBox.y)
      expect(y).toBeLessThanOrEqual(viewBox.y + viewBox.h)
    }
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
