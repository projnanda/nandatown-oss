/**
 * The card under the Town map: what the selected building is and what it connects to, with links to its page and to
 * each building it connects. It reuses the tables' cells, so the map and the tables always say the same thing. Not a
 * live region: the pressed building's name already says what it connects, and a live card would read out every
 * change as reads stream in.
 */
import { AgentLinkTo } from '@nasiko/features/agents/components/bits'
import { displayStatus, STATUS } from '@nasiko/features/agents/status'
import { copy } from './copy'
import { HARNESSES } from './layout'
import type { Town, TownAgent, TownService } from './model'
import { Added, AgentServices, ServiceName, UsedBy } from './TownCells'

function Fact({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1">
      <dt className="text-muted-foreground">{term}</dt>
      <dd>{children}</dd>
    </div>
  )
}

function AgentCard({ agent, town }: { agent: TownAgent; town: Town }) {
  const services = new Map(town.services.map((s) => [s.id, s]))
  const status = STATUS[displayStatus(agent.status, agent.harness)].label
  const does = agent.description ?? (agent.skills.length ? agent.skills.join(', ') : null)
  return (
    <>
      <h2 className="text-base font-semibold">
        <AgentLinkTo id={agent.id}>{agent.label}</AgentLinkTo>
      </h2>
      <p className="text-muted-foreground">
        {[copy.details.agent, status, ...(agent.active ? [copy.details.activeNow] : [])].join(
          ' · ',
        )}
      </p>
      {does ? <p>{does}</p> : null}
      <dl className="flex flex-col gap-1">
        <Fact term={copy.details.uses}>
          <AgentServices
            agent={agent}
            services={services}
            hasAlwaysOn={town.services.some((s) => s.kind === 'always-on')}
          />
        </Fact>
        <Fact term={copy.details.added}>
          <Added at={agent.createdAt} isNew={agent.isNew} />
        </Fact>
      </dl>
    </>
  )
}

function ServiceCard({ service, town }: { service: TownService; town: Town }) {
  const labels = new Map(town.agents.map((a) => [a.id, a.label]))
  return (
    <>
      <h2 className="text-base font-semibold">
        <ServiceName service={service} />
      </h2>
      <p className="text-muted-foreground">{copy.kind[service.kind]}</p>
      <dl className="flex flex-col gap-1">
        <Fact term={copy.details.usedBy}>
          <UsedBy service={service} town={town} labels={labels} />
        </Fact>
        <Fact term={copy.details.added}>
          <Added at={service.createdAt} isNew={service.isNew} />
        </Fact>
      </dl>
    </>
  )
}

function Body({ town, selected }: { town: Town; selected: string | null }) {
  if (selected === HARNESSES) {
    const n = town.agents.filter((a) => a.harness).length
    return (
      <>
        <h2 className="text-base font-semibold">{copy.map.harnesses(n)}</h2>
        <p>{copy.details.harnesses(n)}</p>
      </>
    )
  }
  const agent = selected?.startsWith('agent:')
    ? town.agents.find((a) => `agent:${a.id}` === selected)
    : undefined
  if (agent) return <AgentCard agent={agent} town={town} />
  const service = selected?.startsWith('service:')
    ? town.services.find((s) => `service:${s.id}` === selected)
    : undefined
  if (service) return <ServiceCard service={service} town={town} />
  // The map's description already reads the help to a screen reader; it hears that nothing is selected.
  return (
    <>
      <p className="sr-only">{copy.details.nothing}</p>
      <p aria-hidden="true" className="text-muted-foreground">
        {copy.map.help}
      </p>
    </>
  )
}

export function MapDetails({ town, selected }: { town: Town; selected: string | null }) {
  return (
    <section
      aria-label={copy.details.label}
      className="flex flex-col gap-2 rounded-lg border bg-card p-4 text-sm"
    >
      <Body town={town} selected={selected} />
    </section>
  )
}
