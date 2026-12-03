/**
 * The Town's model (issue #12): the agent landscape a company sees — what runs as agents, which services (MCP
 * connectors) each one uses, and which of them are new. Pure: the page reads the APIs (`api.ts`) and hands their
 * rows here, so every rule below is tested without a server.
 */
import { isAlwaysOn } from '@nasiko/features/mcp/logic'

/** Added within this many days, an agent or a service counts as new. */
export const NEW_WITHIN_DAYS = 30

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
  /** A coding harness (Claude Code, Codex, …) rather than a deployed agent. */
  harness?: boolean
}

/** The parts of an MCP connector the Town reads (`GET /api/mcp/connectors`). */
export interface ConnectorInput {
  connector_id: string
  name: string
  display_name?: string | null
  description?: string | null
  is_active?: boolean | null
  tool_count?: number | null
  created_at?: string | null
}

/** One of an agent's connectors (`GET /api/mcp/agents/{id}/connectors`). */
export interface AgentConnectorInput {
  connector_id: string
  name: string
  display_name?: string | null
  description?: string | null
  enabled: boolean
  /** `system` connectors are always on for every agent (`isAlwaysOn`). */
  provider_type?: string
}

export interface TownAgent {
  id: string
  /** The name people see: the display name, else the agent's name. */
  label: string
  name: string
  description: string | null
  skills: string[]
  status: string
  harness: boolean
  createdAt: string | null
  isNew: boolean
  /** The services the agent has enabled, in the Town's order. */
  serviceIds: string[]
  /** False until the agent's connectors have been read; then an empty list means it uses none. */
  servicesKnown: boolean
}

export interface TownService {
  id: string
  label: string
  description: string | null
  active: boolean
  toolCount: number | null
  createdAt: string | null
  isNew: boolean
  /** False for a service an agent uses that is not in the viewer's catalog. */
  known: boolean
  /** The agents that use it, in the Town's order. */
  agentIds: string[]
}

export interface Town {
  agents: TownAgent[]
  services: TownService[]
  /** How many agent-uses-service links there are. */
  links: number
  newAgents: number
  newServices: number
}

export interface TownInput {
  agents: readonly AgentInput[]
  connectors: readonly ConnectorInput[]
  /** Per agent id; an agent missing here has not had its connectors read yet. */
  agentConnectors: ReadonlyMap<string, readonly AgentConnectorInput[]>
  now: Date
}

/** Added within [`NEW_WITHIN_DAYS`] of `now`. A date slightly ahead of `now` (clock skew) is new; none is not. */
export function isNew(createdAt: string | null | undefined, now: Date, days = NEW_WITHIN_DAYS): boolean {
  if (!createdAt) return false
  const at = Date.parse(createdAt)
  if (Number.isNaN(at)) return false
  return now.getTime() - at < days * DAY_MS
}

const byLabel = (a: { label: string; id: string }, b: { label: string; id: string }) =>
  a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id)

const uses = (c: AgentConnectorInput) => c.enabled || isAlwaysOn(c)

export function buildTown({ agents, connectors, agentConnectors, now }: TownInput): Town {
  const services = new Map<string, TownService>()
  for (const c of connectors) {
    if (services.has(c.connector_id)) continue
    services.set(c.connector_id, {
      id: c.connector_id,
      label: c.display_name || c.name,
      description: c.description ?? null,
      active: c.is_active ?? true,
      toolCount: c.tool_count ?? null,
      createdAt: c.created_at ?? null,
      isNew: isNew(c.created_at, now),
      known: true,
      agentIds: [],
    })
  }

  const townAgents: TownAgent[] = agents.map((a) => {
    const read = agentConnectors.get(a.id)
    const used = (read ?? []).filter(uses)
    for (const c of used) {
      if (!services.has(c.connector_id)) {
        services.set(c.connector_id, {
          id: c.connector_id,
          label: c.display_name || c.name,
          description: c.description ?? null,
          active: true,
          toolCount: null,
          createdAt: null,
          isNew: false,
          known: false,
          agentIds: [],
        })
      }
    }
    return {
      id: a.id,
      label: a.display_name || a.name,
      name: a.name,
      description: a.description ?? null,
      skills: (a.skills ?? []).map((s) => s.name),
      status: a.status,
      harness: a.harness ?? false,
      createdAt: a.created_at ?? null,
      isNew: isNew(a.created_at, now),
      serviceIds: [...new Set(used.map((c) => c.connector_id))],
      servicesKnown: read !== undefined,
    }
  })

  townAgents.sort(byLabel)
  const sortedServices = [...services.values()].sort(byLabel)
  const serviceOrder = new Map(sortedServices.map((s, i) => [s.id, i]))
  let links = 0
  for (const a of townAgents) {
    a.serviceIds.sort((x, y) => (serviceOrder.get(x) ?? 0) - (serviceOrder.get(y) ?? 0))
    for (const id of a.serviceIds) {
      services.get(id)?.agentIds.push(a.id)
      links += 1
    }
  }

  return {
    agents: townAgents,
    services: sortedServices,
    links,
    newAgents: townAgents.filter((a) => a.isNew).length,
    newServices: sortedServices.filter((s) => s.isNew).length,
  }
}
