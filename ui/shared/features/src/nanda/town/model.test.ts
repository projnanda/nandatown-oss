import { describe, expect, it } from 'vitest'
import {
  activeAgentIds,
  buildTown,
  isNew,
  type AgentInput,
  type AgentServiceInput,
  type ConnectorInput,
  type TownInput,
} from './model'
import { FUTURE_SKEW_MS, NEW_WITHIN_DAYS } from './tuning'

const NOW = new Date('2026-12-02T12:00:00Z')
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString()

const agent = (id: string, over: Partial<AgentInput> = {}): AgentInput => ({
  id,
  name: id,
  status: 'running',
  created_at: daysAgo(400),
  ...over,
})
const connector = (id: string, over: Partial<ConnectorInput> = {}): ConnectorInput => ({
  connector_id: id,
  name: id,
  created_at: daysAgo(400),
  ...over,
})
const row = (id: string, over: Partial<AgentServiceInput> = {}): AgentServiceInput => ({
  connector_id: id,
  name: id,
  ...over,
})
const town = (over: Partial<TownInput>) =>
  buildTown({ agents: [], connectors: [], reads: new Map(), now: NOW, ...over })

describe('isNew', () => {
  it('counts anything added within the window as new', () => {
    expect(isNew(daysAgo(NEW_WITHIN_DAYS - 1), NOW)).toBe(true)
    expect(isNew(daysAgo(NEW_WITHIN_DAYS + 1), NOW)).toBe(false)
  })

  it('allows a little clock skew into the future, but not a date far ahead', () => {
    expect(isNew(new Date(NOW.getTime() + 60_000).toISOString(), NOW)).toBe(true)
    expect(isNew(new Date(NOW.getTime() + FUTURE_SKEW_MS * 2).toISOString(), NOW)).toBe(false)
  })

  it('treats a missing or unreadable date as not new', () => {
    expect(isNew(null, NOW)).toBe(false)
    expect(isNew(undefined, NOW)).toBe(false)
    expect(isNew('not a date', NOW)).toBe(false)
  })
})

describe('buildTown', () => {
  it('links each agent to the services enabled on it, both ways', () => {
    const t = town({
      agents: [agent('billing'), agent('support')],
      connectors: [connector('stripe'), connector('zendesk'), connector('unused')],
      reads: new Map([
        ['billing', [row('stripe')]],
        ['support', [row('zendesk'), row('stripe')]],
      ]),
    })
    const byId = new Map(t.services.map((s) => [s.id, s]))
    expect(t.agents.map((a) => [a.id, a.services, a.serviceIds])).toEqual([
      ['billing', 'listed', ['stripe']],
      ['support', 'listed', ['stripe', 'zendesk']],
    ])
    expect(byId.get('stripe')?.agentIds).toEqual(['billing', 'support'])
    expect(byId.get('zendesk')?.agentIds).toEqual(['support'])
    expect(byId.get('unused')?.agentIds).toEqual([])
    expect(t.links).toBe(3)
  })

  it('shows an always-on service once, for every agent, outside the links', () => {
    const t = town({
      agents: [agent('a'), agent('b')],
      connectors: [connector('workspace', { provider_type: 'system' }), connector('stripe')],
      reads: new Map([
        ['a', [row('stripe'), row('workspace', { provider_type: 'system' })]],
        ['b', []],
      ]),
    })
    const workspace = t.services.find((s) => s.id === 'workspace')
    expect(workspace).toEqual(expect.objectContaining({ kind: 'always-on', agentIds: [] }))
    expect(t.agents.map((a) => a.serviceIds)).toEqual([['stripe'], []])
    expect(t.links).toBe(1)
  })

  it('keeps services seen only on agents: apps, and servers not shared with the viewer', () => {
    const t = town({
      agents: [agent('a')],
      reads: new Map([
        [
          'a',
          [
            row('gmail', { provider_type: 'composio', display_name: 'Gmail' }),
            row('crm', { provider_type: 'mcp_server', display_name: 'Private CRM' }),
          ],
        ],
      ]),
    })
    expect(t.services).toEqual([
      expect.objectContaining({ id: 'gmail', label: 'Gmail', kind: 'app', inCatalog: false }),
      expect.objectContaining({
        id: 'crm',
        label: 'Private CRM',
        kind: 'server',
        inCatalog: false,
      }),
    ])
    expect(t.services.every((s) => s.createdAt === null && !s.isNew)).toBe(true)
  })

  it('says which agents are still being read, could not be read, or bring their own MCP setup', () => {
    const t = town({
      agents: [
        agent('listed'),
        agent('pending'),
        agent('failed'),
        agent('harness', { harness: true }),
      ],
      connectors: [connector('stripe')],
      reads: new Map<string, readonly AgentServiceInput[] | 'failed'>([
        ['listed', []],
        ['failed', 'failed'],
        ['harness', [row('stripe')]],
      ]),
    })
    expect(t.agents.map((a) => [a.id, a.services, a.serviceIds])).toEqual([
      ['failed', 'failed', []],
      ['harness', 'harness', []],
      ['listed', 'listed', []],
      ['pending', 'pending', []],
    ])
    expect([t.pendingAgents, t.failedAgents, t.links]).toEqual([1, 1, 0])
  })

  it('finds the agent behind a running flow by id, or by a name only one agent has', () => {
    const agents = [
      agent('a1', { name: 'writer' }),
      agent('a2', { name: 'twin' }),
      agent('a3', { name: 'twin' }),
    ]
    expect(
      [
        ...activeAgentIds(
          [
            { root_agent_id: 'a1', root_agent_name: 'writer' },
            { root_agent_id: null, root_agent_name: 'writer' },
            { root_agent_id: null, root_agent_name: 'twin' },
            { root_agent_id: null, root_agent_name: 'stranger' },
            { root_agent_id: 'gone', root_agent_name: null },
          ],
          agents,
        ),
      ].toSorted(),
    ).toEqual(['a1'])
    expect([
      ...activeAgentIds([{ root_agent_id: null, root_agent_name: 'writer' }], agents),
    ]).toEqual(['a1'])
    // An id the viewer cannot see may be another agent that shares the name: never fall back to it.
    expect([
      ...activeAgentIds([{ root_agent_id: 'gone', root_agent_name: 'writer' }], agents),
    ]).toEqual([])
  })

  it('marks the agents handling a request right now', () => {
    const t = town({ agents: [agent('busy'), agent('quiet')], active: new Set(['busy']) })
    expect(t.agents.map((a) => [a.id, a.active])).toEqual([
      ['busy', true],
      ['quiet', false],
    ])
    expect(town({ agents: [agent('x')] }).agents[0]?.active).toBe(false)
  })

  it('marks new agents and services and counts them', () => {
    const t = town({
      agents: [agent('fresh', { created_at: daysAgo(3) }), agent('old')],
      connectors: [connector('new-tool', { created_at: daysAgo(1) }), connector('old-tool')],
    })
    expect(t.agents.find((a) => a.id === 'fresh')?.isNew).toBe(true)
    expect(t.agents.find((a) => a.id === 'old')?.isNew).toBe(false)
    expect([t.newAgents, t.newServices]).toEqual([1, 1])
  })

  it('orders agents, services and each agent’s services by the name people see', () => {
    const t = town({
      agents: [
        agent('z1', { name: 'zeta' }),
        agent('a1', { name: 'alpha', display_name: 'Omega' }),
      ],
      connectors: [connector('s1', { name: 'yak' }), connector('s2', { name: 'beta' })],
      reads: new Map([['z1', [row('s1'), row('s2')]]]),
    })
    expect(t.agents.map((a) => a.label)).toEqual(['Omega', 'zeta'])
    expect(t.services.map((s) => s.label)).toEqual(['beta', 'yak'])
    expect(t.agents[1]?.serviceIds).toEqual(['s2', 's1'])
  })

  it('says what each agent does, and fills in what a row leaves out', () => {
    const t = town({
      agents: [
        agent('a', { description: '  Reconciles invoices ' }),
        agent('b', {
          description: '   ',
          skills: [{ name: 'Answer tickets' }, { name: 'Refunds' }],
        }),
        { id: 'c', name: 'c', status: 'running' },
      ],
      connectors: [{ connector_id: 'plain', name: 'plain' }],
    })
    expect(t.agents.map((a) => [a.description, a.skills])).toEqual([
      ['Reconciles invoices', []],
      [null, ['Answer tickets', 'Refunds']],
      [null, []],
    ])
    expect(t.agents[2]).toEqual(
      expect.objectContaining({
        harness: false,
        createdAt: null,
        isNew: false,
        services: 'pending',
      }),
    )
    expect(t.services[0]).toEqual(
      expect.objectContaining({ kind: 'server', inCatalog: true, createdAt: null, isNew: false }),
    )
  })

  it('never lists a service twice, nor an agent twice under one service', () => {
    const t = town({
      agents: [agent('a')],
      connectors: [connector('stripe', { display_name: 'Stripe' }), connector('stripe')],
      reads: new Map([['a', [row('stripe'), row('stripe'), row('crm'), row('crm')]]]),
    })
    expect(t.services.map((s) => s.id)).toEqual(['crm', 'stripe'])
    expect(t.services.find((s) => s.id === 'stripe')?.agentIds).toEqual(['a'])
    expect(t.agents[0]?.serviceIds).toEqual(['crm', 'stripe'])
  })
})
