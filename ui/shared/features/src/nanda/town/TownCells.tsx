/**
 * The Town tables' cells: when something was added, a service's name and kind, the services an agent uses, and the
 * agents that use a service, each saying plainly what is not known yet instead of implying "none".
 */
import { Link } from '@tanstack/react-router'
import { AgentLinkTo } from '@nasiko/features/agents/components/bits'
import { Badge } from '@nasiko/ui/primitives/badge'
import { copy } from './copy'
import type { Town, TownAgent, TownService } from './model'

const DATE = new Intl.DateTimeFormat(undefined, {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
})

const Muted = ({ children }: { children: string }) => (
  <span className="text-muted-foreground">{children}</span>
)

export function Added({ at, isNew }: { at: string | null; isNew: boolean }) {
  const parsed = at ? new Date(at) : null
  const known = parsed !== null && !Number.isNaN(parsed.getTime())
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      {known ? (
        DATE.format(parsed)
      ) : (
        <>
          <span aria-hidden>{copy.unknownDate}</span>
          <span className="sr-only">{copy.unknownDateLabel}</span>
        </>
      )}
      {isNew ? (
        <Badge variant="info" title={copy.newHint}>
          {copy.newBadge}
          <span className="sr-only">{`, ${copy.newHint}`}</span>
        </Badge>
      ) : null}
    </span>
  )
}

/** The service's name: a link to its MCP page when the viewer's catalog has it (apps have no page). */
export function ServiceName({ service }: { service: TownService }) {
  if (service.kind === 'app' || !service.inCatalog) return <>{service.label}</>
  return (
    <Link
      to="/mcp/$connectorId"
      params={{ connectorId: service.id }}
      search={{}}
      className="underline-offset-4 hover:underline"
    >
      {service.label}
    </Link>
  )
}

/** The name with its kind beneath, and why it has no page when the viewer cannot open it. */
export function ServiceTitle({
  service,
  catalogLoaded,
}: {
  service: TownService
  catalogLoaded: boolean
}) {
  const hidden = catalogLoaded && service.kind === 'server' && !service.inCatalog
  return (
    <span className="flex flex-col">
      <ServiceName service={service} />
      <span className="text-xs font-normal text-muted-foreground">
        <span>{copy.kind[service.kind]}</span>
        {hidden ? (
          <>
            <span aria-hidden> · </span>
            <span>{copy.services.notShared}</span>
          </>
        ) : null}
      </span>
    </span>
  )
}

function List({ children }: { children: React.ReactNode }) {
  return <ul className="flex flex-wrap gap-x-3 gap-y-1">{children}</ul>
}

export function AgentServices({
  agent,
  services,
  hasAlwaysOn,
}: {
  agent: TownAgent
  services: ReadonlyMap<string, TownService>
  hasAlwaysOn: boolean
}) {
  switch (agent.services) {
    case 'harness':
      return <Muted>{copy.agents.harness}</Muted>
    case 'pending':
      return <Muted>{copy.agents.servicesLoading}</Muted>
    case 'failed':
      return <Muted>{copy.agents.servicesUnknown}</Muted>
    case 'listed':
      break
  }
  if (agent.serviceIds.length === 0) {
    return <Muted>{hasAlwaysOn ? copy.agents.onlyAlwaysOn : copy.agents.noServices}</Muted>
  }
  return (
    <List>
      {agent.serviceIds.flatMap((id) => {
        const service = services.get(id)
        return service
          ? [
              <li key={id}>
                <ServiceName service={service} />
              </li>,
            ]
          : []
      })}
    </List>
  )
}

export function UsedBy({
  service,
  town,
  labels,
}: {
  service: TownService
  town: Town
  labels: ReadonlyMap<string, string>
}) {
  if (service.kind === 'always-on') return <>{copy.services.everyAgent}</>
  if (service.agentIds.length > 0) {
    return (
      <List>
        {service.agentIds.map((id) => (
          <li key={id}>
            <AgentLinkTo id={id}>{labels.get(id) ?? id}</AgentLinkTo>
          </li>
        ))}
      </List>
    )
  }
  if (town.pendingAgents > 0) return <Muted>{copy.services.usedByPending}</Muted>
  if (town.failedAgents > 0) return <Muted>{copy.services.usedByFailed}</Muted>
  return <Muted>{copy.services.unused}</Muted>
}
