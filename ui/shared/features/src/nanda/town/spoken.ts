/**
 * What each building on the Town map says to a screen reader: what it is, then what it connects. The same facts the
 * tables give in words, so the map is usable without seeing it. Pure.
 */
import { displayStatus, STATUS } from '@nasiko/features/agents/status'
import { copy } from './copy'
import type { Placed } from './layout'
import type { Town, TownAgent, TownService } from './model'

const { names } = copy

function uses(a: TownAgent): string {
  if (a.services === 'pending') return names.usesPending
  if (a.services === 'failed') return names.usesFailed
  return names.uses(a.serviceIds.length)
}

/** Who uses a service, as far as the reads say: still checking while some are pending, "at least" if some failed. */
function usedBy(s: TownService, town: Town): string {
  if (s.kind === 'always-on') return names.usedByEvery
  const n = s.agentIds.length
  if (town.pendingAgents > 0) return n ? names.usedBySoFar(n) : names.usedByUnknown
  if (town.failedAgents > 0) return n ? names.usedByAtLeast(n) : names.usedByUnknown
  return n ? names.usedBy(n) : names.usedByNone
}

/** A spoken name for each placed building, by key. */
export function spokenNames(town: Town, buildings: readonly Placed[]): Map<string, string> {
  const agents = new Map(town.agents.map((a) => [a.id, a]))
  const services = new Map(town.services.map((s) => [s.id, s]))
  const harnesses = town.agents.filter((a) => a.harness).length
  return new Map(
    buildings.flatMap((b): [string, string][] => {
      if (b.kind === 'harnesses') return [[b.key, names.harnesses(harnesses)]]
      if (b.kind === 'agent') {
        const a = agents.get(b.id)
        if (!a) return []
        const status = STATUS[displayStatus(a.status, a.harness)].label
        return [[b.key, names.agent(a.label, status, a.isNew, a.active, uses(a))]]
      }
      const s = services.get(b.id)
      if (!s) return []
      return [[b.key, names.service(s.label, names.kind[s.kind], s.isNew, usedBy(s, town))]]
    }),
  )
}
