/**
 * Reads what the Town shows: every agent, every MCP connector the viewer can see, and each agent's connectors. The
 * per-agent reads share the MCP pages' cache keys (`mcpKeys.agent`), so the agent's MCP tab and the Town never ask
 * twice for the same answer. The town itself is rebuilt on each render: `buildTown` is linear and cheap, and the
 * React Compiler memoizes the page.
 */
import { useQueries } from '@tanstack/react-query'
import { apiData } from '@nasiko/data-access/client'
import { useAgentsDirectory } from '@nasiko/features/agents/api'
import { isHarness } from '@nasiko/features/agents/status'
import { mcpKeys, useConnectors } from '@nasiko/features/mcp/api'
import { agentConnectorsSchema, type AgentConnectors } from '@nasiko/features/mcp/types'
import { buildTown, type AgentConnectorInput, type Town } from './model'

export interface TownData {
  town: Town | null
  loading: boolean
  error: unknown
  /** Agents whose connectors could not be read (shown as unknown rather than as none). */
  failedAgents: ReadonlySet<string>
}

const agentConnectorsQuery = (agentId: string) => ({
  queryKey: mcpKeys.agent(agentId),
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    apiData<AgentConnectors>(`/api/mcp/agents/${encodeURIComponent(agentId)}/connectors`, {
      signal,
      schema: agentConnectorsSchema,
    }),
})

export function useTown(now: Date): TownData {
  const directory = useAgentsDirectory()
  const connectors = useConnectors()
  const agents = directory.data ?? []
  const perAgent = useQueries({
    queries: agents.map((a) => ({ ...agentConnectorsQuery(a.id), retry: false })),
  })

  const failedAgents = new Set(agents.filter((_, i) => perAgent[i]?.isError).map((a) => a.id))
  if (!directory.data || !connectors.data) {
    return {
      town: null,
      loading: directory.isPending || connectors.isPending,
      error: directory.error ?? connectors.error,
      failedAgents,
    }
  }
  const agentConnectors = new Map<string, readonly AgentConnectorInput[]>()
  agents.forEach((a, i) => {
    const read = perAgent[i]?.data
    if (read) agentConnectors.set(a.id, read.connectors)
  })
  const town = buildTown({
    agents: agents.map((a) => ({ ...a, harness: isHarness(a) })),
    connectors: [...connectors.data.created_by_you, ...connectors.data.shared_with_you],
    agentConnectors,
    now,
  })
  return { town, loading: false, error: null, failedAgents }
}
