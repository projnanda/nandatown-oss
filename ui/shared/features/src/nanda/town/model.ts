/**
 * The Town's model (issue #12): the agent landscape a company sees — what runs as agents, which services (MCP
 * connectors) each one uses, and which of them are new. Pure: the page reads the APIs (`api.ts`) and hands their
 * rows here, so every rule below is tested without a server.
 *
 * An agent's services come from its own enabled list (`GET /api/mcp/agents/{id}/my-connections`), not from what the
 * viewer could configure on it, so a colleague's agent shows what it really uses.
 */
import { isAlwaysOn, labelOf } from '@nasiko/features/mcp/logic'
import { FUTURE_SKEW_MS, NEW_WITHIN_DAYS } from './tuning'

const DAY_MS = 86_400_000

/** The parts of an agent the Town reads (`GET /api/agents`). */
export interface AgentInput {
  id: string
  name: string
  display_name?: string | null
  description?: string | null
  status: string
  created_at?: string | null
  skills?: readonly { name: string }[] | null
  /** A coding harness (Claude Code, Codex, …): it brings its own MCP setup, which the gateway does not serve. */
  harness?: boolean
}

/** The parts of a catalog connector the Town reads (`GET /api/mcp/connectors`). */
export interface ConnectorInput {
  connector_id: string
  name: string
  display_name?: string | null
  created_at?: string | null
  /** `system` is always on for every agent (`isAlwaysOn`); `composio` is an app. */
  provider_type?: string
}

/** One connector enabled on an agent (`my-connections`): every enabled, active one, whatever the viewer connected. */
export interface AgentServiceInput {
  connector_id: string
  name: string
  display_name?: string | null
  provider_type?: string
}

/** An agent's read: its enabled connectors, or `'failed'`. An agent with no read yet is still being read. */
export type ServicesRead = readonly AgentServiceInput[] | 'failed'

/** What is known of an agent's services. */
export type ServicesState = 'listed' | 'pending' | 'failed' | 'harness'

/** An MCP server, an app (Composio), or a platform server that is on for every agent. */
export type ServiceKind = 'server' | 'app' | 'always-on'

export interface TownAgent {
  id: string
  /** The name people see: the display name, else the agent's name. */
  label: string
  description: string | null
  skills: string[]
  status: string
  harness: boolean
  createdAt: string | null
  isNew: boolean
  services: ServicesState
  /** Its enabled services in the Town's order, always-on ones aside; empty unless `services` is `listed`. */
  serviceIds: string[]
  /** Handling a request right now (the root agent of a running flow). */
  active: boolean
}

export interface TownService {
  id: string
  label: string
  kind: ServiceKind
  /** In the viewer's MCP catalog, so its page opens; otherwise it was seen only on an agent. */
  inCatalog: boolean
  createdAt: string | null
  isNew: boolean
  /** The agents found using it, in the Town's order; empty for an always-on service, which every agent has. */
  agentIds: string[]
}

export interface Town {
  agents: TownAgent[]
  services: TownService[]
  /** Agent-uses-service links found, always-on services aside. */
  links: number
  newAgents: number
  newServices: number
  /** Agents still being read, and agents that could not be read: until both are 0, "unused" is not known. */
  pendingAgents: number
  failedAgents: number
}

export interface TownInput {
  agents: readonly AgentInput[]
  connectors: readonly ConnectorInput[]
  /** Each agent's read, by agent id. */
  reads: ReadonlyMap<string, ServicesRead>
  now: Date
  /** Ids of the agents handling a request right now; none when absent. */
  active?: ReadonlySet<string>
}

/** A running flow's root agent, as the flows list names it. */
export interface FlowRoot {
  root_agent_id?: string | null
  root_agent_name?: string | null
}

/**
 * The agents behind running flows: by id when the directory has it, else by name when exactly one agent has that name
 * (the rule `AgentLink` resolves names by). A flow with an unknown id, or a name no single agent has, counts for no
 * one: matching it by name could light the wrong agent.
 */
export function activeAgentIds(
  flows: readonly FlowRoot[],
  agents: readonly AgentInput[],
): Set<string> {
  const ids = new Set(agents.map((a) => a.id))
  // Each name with the one agent that has it, or null once a second agent shares it: built once, not per flow.
  const byName = new Map<string, string | null>()
  for (const a of agents) byName.set(a.name, byName.has(a.name) ? null : a.id)
  return new Set(
    flows.flatMap((f) => {
      if (f.root_agent_id) return ids.has(f.root_agent_id) ? [f.root_agent_id] : []
      const only = f.root_agent_name ? byName.get(f.root_agent_name) : null
      return only ? [only] : []
    }),
  )
}

/** Added within [`NEW_WITHIN_DAYS`] of `now`. A date a little ahead of `now` is clock skew, and new; none is not. */
export function isNew(
  createdAt: string | null | undefined,
  now: Date,
  days = NEW_WITHIN_DAYS,
): boolean {
  if (!createdAt) return false
  const at = Date.parse(createdAt)
  if (Number.isNaN(at)) return false
  const age = now.getTime() - at
  return age < days * DAY_MS && age > -FUTURE_SKEW_MS
}

interface Labelled {
  id: string
  label: string
}

const byLabel = (a: Labelled, b: Labelled) =>
  a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id)

const kindOf = (c: { provider_type?: string }): ServiceKind => {
  if (isAlwaysOn(c)) return 'always-on'
  return c.provider_type === 'composio' ? 'app' : 'server'
}

/** The first row of each connector, in order. */
function firstOfEach<T extends { connector_id: string }>(rows: readonly T[]): T[] {
  const seen = new Set<string>()
  return rows.filter((r) => !seen.has(r.connector_id) && seen.add(r.connector_id))
}

function stateOf(a: AgentInput, read: ServicesRead | undefined): ServicesState {
  if (a.harness) return 'harness'
  if (read === undefined) return 'pending'
  return read === 'failed' ? 'failed' : 'listed'
}

interface Draft extends Labelled {
  input: AgentInput
  services: ServicesState
  rows: readonly AgentServiceInput[]
}

function draft(a: AgentInput, read: ServicesRead | undefined): Draft {
  const services = stateOf(a, read)
  const rows = services === 'listed' && read !== undefined && read !== 'failed' ? read : []
  return { id: a.id, label: labelOf(a), input: a, services, rows }
}

function servicesOf(catalog: readonly ConnectorInput[], drafts: readonly Draft[], now: Date) {
  const inCatalog = firstOfEach(catalog)
  const catalogIds = new Set(inCatalog.map((c) => c.connector_id))
  const onAgentsOnly = firstOfEach(drafts.flatMap((d) => d.rows)).filter(
    (r) => !catalogIds.has(r.connector_id),
  )
  return [
    ...inCatalog.map((c) => ({
      id: c.connector_id,
      label: labelOf(c),
      kind: kindOf(c),
      inCatalog: true,
      createdAt: c.created_at ?? null,
      isNew: isNew(c.created_at, now),
    })),
    ...onAgentsOnly.map((r) => ({
      id: r.connector_id,
      label: labelOf(r),
      kind: kindOf(r),
      inCatalog: false,
      createdAt: null,
      isNew: false,
    })),
  ]
}

export function buildTown({ agents, connectors, reads, now, active = new Set() }: TownInput): Town {
  const drafts = agents.map((a) => draft(a, reads.get(a.id))).toSorted(byLabel)
  const found = servicesOf(connectors, drafts, now)
  const alwaysOn = new Set(found.filter((s) => s.kind === 'always-on').map((s) => s.id))
  const usedBy = new Map(
    drafts.map((d) => [
      d.id,
      new Set(d.rows.map((r) => r.connector_id).filter((id) => !alwaysOn.has(id))),
    ]),
  )
  const services: TownService[] = found
    .map((s) => ({
      ...s,
      agentIds: drafts.filter((d) => usedBy.get(d.id)?.has(s.id)).map((d) => d.id),
    }))
    .toSorted(byLabel)
  const order = new Map(services.map((s, i) => [s.id, i]))

  const townAgents: TownAgent[] = drafts.map(({ input: a, label, services: state }) => ({
    id: a.id,
    label,
    description: a.description?.trim() || null,
    skills: (a.skills ?? []).map((s) => s.name),
    status: a.status,
    harness: a.harness ?? false,
    createdAt: a.created_at ?? null,
    isNew: isNew(a.created_at, now),
    services: state,
    active: active.has(a.id),
    serviceIds: [...(usedBy.get(a.id) ?? [])].toSorted(
      (x, y) => (order.get(x) ?? 0) - (order.get(y) ?? 0),
    ),
  }))

  return {
    agents: townAgents,
    services,
    links: townAgents.reduce((n, a) => n + a.serviceIds.length, 0),
    newAgents: townAgents.filter((a) => a.isNew).length,
    newServices: services.filter((s) => s.isNew).length,
    pendingAgents: townAgents.filter((a) => a.services === 'pending').length,
    failedAgents: townAgents.filter((a) => a.services === 'failed').length,
  }
}
