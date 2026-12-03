import { describe, expect, it } from 'vitest'
import {
  buildTown,
  isNew,
  NEW_WITHIN_DAYS,
  type AgentConnectorInput,
  type AgentInput,
  type ConnectorInput,
} from './model'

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
  is_active: true,
  ...over,
})
const uses = (id: string, enabled = true, over: Partial<AgentConnectorInput> = {}) => ({
  connector_id: id,
  name: id,
  enabled,
  ...over,
})

describe('isNew', () => {
  it('counts anything added within the window as new', () => {
    expect(isNew(daysAgo(NEW_WITHIN_DAYS - 1), NOW)).toBe(true)
    expect(isNew(daysAgo(NEW_WITHIN_DAYS + 1), NOW)).toBe(false)
  })

  it('treats a date a little in the future (clock skew) as new, and a missing or bad one as not', () => {
    expect(isNew(new Date(NOW.getTime() + 60_000).toISOString(), NOW)).toBe(true)
    expect(isNew(null, NOW)).toBe(false)
    expect(isNew(undefined, NOW)).toBe(false)
    expect(isNew('not a date', NOW)).toBe(false)
  })
})

describe('buildTown', () => {
  it('links each agent to the services it has enabled, both ways', () => {
    const town = buildTown({
      agents: [agent('billing'), agent('support')],
      connectors: [connector('stripe'), connector('zendesk'), connector('unused')],
      agentConnectors: new Map([
        ['billing', [uses('stripe'), uses('zendesk', false)]],
        ['support', [uses('zendesk'), uses('stripe')]],
      ]),
      now: NOW,
    })
    const byId = new Map(town.services.map((s) => [s.id, s]))
    expect(town.agents.map((a) => [a.id, a.serviceIds])).toEqual([
      ['billing', ['stripe']],
      ['support', ['stripe', 'zendesk']],
    ])
    expect(byId.get('stripe')?.agentIds).toEqual(['billing', 'support'])
    expect(byId.get('zendesk')?.agentIds).toEqual(['support'])
    expect(byId.get('unused')?.agentIds).toEqual([])
    expect(town.links).toBe(3)
  })

  it('counts an always-on system connector as enabled', () => {
    const town = buildTown({
      agents: [agent('a')],
      connectors: [connector('memory')],
      agentConnectors: new Map([['a', [uses('memory', false, { provider_type: 'system' })]]]),
      now: NOW,
    })
    expect(town.agents[0]?.serviceIds).toEqual(['memory'])
  })

  it('lists a connector once when it is both yours and shared with you', () => {
    const town = buildTown({
      agents: [],
      connectors: [connector('stripe', { display_name: 'Stripe' }), connector('stripe')],
      agentConnectors: new Map(),
      now: NOW,
    })
    expect(town.services.map((s) => [s.id, s.label])).toEqual([['stripe', 'Stripe']])
  })

  it('keeps a service an agent uses that the viewer cannot see, marked unknown', () => {
    const town = buildTown({
      agents: [agent('a')],
      connectors: [],
      agentConnectors: new Map([['a', [uses('hidden', true, { display_name: 'Hidden CRM' })]]]),
      now: NOW,
    })
    expect(town.services).toEqual([
      expect.objectContaining({ id: 'hidden', label: 'Hidden CRM', known: false, isNew: false }),
    ])
  })

  it('marks new agents and services and counts them', () => {
    const town = buildTown({
      agents: [agent('fresh', { created_at: daysAgo(3) }), agent('old')],
      connectors: [connector('new-tool', { created_at: daysAgo(1) }), connector('old-tool')],
      agentConnectors: new Map(),
      now: NOW,
    })
    expect(town.agents.find((a) => a.id === 'fresh')?.isNew).toBe(true)
    expect(town.agents.find((a) => a.id === 'old')?.isNew).toBe(false)
    expect(town.newAgents).toBe(1)
    expect(town.newServices).toBe(1)
  })

  it('sorts by the name people see, falling back to the id-like name, and says what each agent does', () => {
    const town = buildTown({
      agents: [
        agent('z', { display_name: 'Accounts bot', description: 'Reconciles invoices' }),
        agent('a', { name: 'support', skills: [{ name: 'Answer tickets' }, { name: 'Refunds' }] }),
      ],
      connectors: [],
      agentConnectors: new Map(),
      now: NOW,
    })
    expect(town.agents.map((a) => a.label)).toEqual(['Accounts bot', 'support'])
    expect(town.agents[0]?.description).toBe('Reconciles invoices')
    expect(town.agents[1]?.skills).toEqual(['Answer tickets', 'Refunds'])
  })

  it('fills in what a row leaves out: active, no tools count, no dates, no description', () => {
    const town = buildTown({
      agents: [{ id: 'bare', name: 'bare', status: 'running' }],
      connectors: [{ connector_id: 'plain', name: 'plain' }],
      agentConnectors: new Map([['bare', [uses('plain')]]]),
      now: NOW,
    })
    expect(town.agents[0]).toEqual(
      expect.objectContaining({
        label: 'bare',
        description: null,
        skills: [],
        harness: false,
        createdAt: null,
        isNew: false,
      }),
    )
    expect(town.services[0]).toEqual(
      expect.objectContaining({
        label: 'plain',
        description: null,
        active: true,
        toolCount: null,
        createdAt: null,
        isNew: false,
        known: true,
      }),
    )
  })

  it('says when an agent’s services could not be read yet, rather than showing none', () => {
    const town = buildTown({
      agents: [agent('loaded'), agent('pending')],
      connectors: [connector('x')],
      agentConnectors: new Map([['loaded', []]]),
      now: NOW,
    })
    expect(town.agents.map((a) => [a.id, a.servicesKnown])).toEqual([
      ['loaded', true],
      ['pending', false],
    ])
  })
})
