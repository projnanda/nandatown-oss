/**
 * Reads what the Town shows: every agent, the viewer's MCP catalog, and each agent's own enabled services.
 *
 * The per-agent read is `useMyConnections`' (`GET /api/mcp/agents/{id}/my-connections`, same key and parse, so the
 * shared-agent MCP tab and the Town share one cache entry). Unlike `.../connectors`, it lists every connector enabled
 * on the agent whatever the viewer has connected, which is what "the services this agent uses" means. One read per
 * agent until a batch read exists, through a limiter; coding harnesses are not read (the gateway does not serve them).
 */
import { useQueries, useQuery } from '@tanstack/react-query'
import { apiData } from '@nasiko/data-access/client'
import { useAgentsDirectory } from '@nasiko/features/agents/api'
import { isHarness } from '@nasiko/features/agents/status'
import { flowsListQuery } from '@nasiko/features/flows/api'
import { mcpKeys, useConnectors } from '@nasiko/features/mcp/api'
import { callerConnectionsSchema, type CallerConnections } from '@nasiko/features/mcp/types'
import { createLimiter } from '@nasiko/features/observability/limiter'
import {
  activeAgentIds,
  buildTown,
  type AgentInput,
  type FlowRoot,
  type ServicesRead,
  type Town,
} from './model'
import { ACTIVE_LOOKBACK_MS, ACTIVE_POLL_MS, TOWN_READ_CONCURRENCY } from './tuning'

const limiter = createLimiter(TOWN_READ_CONCURRENCY)

const agentServicesQuery = (agentId: string) => ({
  queryKey: [...mcpKeys.agent(agentId), 'mine'] as const,
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    limiter(signal, () =>
      apiData<CallerConnections>(`/api/mcp/agents/${encodeURIComponent(agentId)}/my-connections`, {
        signal,
        schema: callerConnectionsSchema,
      }),
    ),
})

export interface TownData {
  town: Town | null
  loading: boolean
  /** The agents could not be read: there is no town to show. */
  error: unknown
  /** The catalog could not be read: the town shows only services seen on agents, without dates. */
  catalogMissing: boolean
  retry: () => void
}

/**
 * The flows running right now (`GET /api/flows?status=running`), asked again every ACTIVE_POLL_MS; their root agents
 * are the ones handling a request (`activeAgentIds`). Traffic is a hint, so a failed read shows none, not an error.
 */
function useRunningFlows(now: Date): readonly FlowRoot[] {
  const running = useQuery({
    ...flowsListQuery({ status: 'running', sinceMs: now.getTime() - ACTIVE_LOOKBACK_MS }),
    refetchInterval: ACTIVE_POLL_MS,
  })
  return running.data?.rows ?? []
}

export function useTown(now: Date): TownData {
  const directory = useAgentsDirectory()
  const catalog = useConnectors()
  const agents: AgentInput[] = (directory.data ?? []).map((a) => ({ ...a, harness: isHarness(a) }))
  const readable = agents.filter((a) => !a.harness)
  const results = useQueries({ queries: readable.map((a) => agentServicesQuery(a.id)) })
  const running = useRunningFlows(now)

  // Refetches what failed: the agent list, the catalog, and any agent whose read failed.
  const retry = () => {
    void directory.refetch()
    void catalog.refetch()
    for (const r of results) if (r.isError) void r.refetch()
  }
  if (directory.isPending || catalog.isPending) {
    return { town: null, loading: true, error: null, catalogMissing: false, retry }
  }
  if (!directory.data) {
    return { town: null, loading: false, error: directory.error, catalogMissing: false, retry }
  }

  const reads = new Map<string, ServicesRead>(
    readable.flatMap((a, i): [string, ServicesRead][] => {
      const r = results[i]
      if (r?.data) return [[a.id, r.data.connectors]]
      return r?.isError ? [[a.id, 'failed']] : []
    }),
  )
  const connectors = catalog.data
    ? [...catalog.data.created_by_you, ...catalog.data.shared_with_you].map((c) => ({
        ...c,
        provider_type: typeof c['provider_type'] === 'string' ? c['provider_type'] : undefined,
      }))
    : []
  const active = activeAgentIds(running, agents)
  const town = buildTown({ agents, connectors, reads, now, active })
  return { town, loading: false, error: null, catalogMissing: !catalog.data, retry }
}
