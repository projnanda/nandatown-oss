/**
 * The Town as two tables (issue #12): the agents, with what each one does and the services it uses, and the services,
 * with the agents that use each one. They answer the landscape's questions in words, and are the accessible view of
 * the drawn town that follows.
 */
import { Link } from '@tanstack/react-router'
import { AgentLinkTo } from '@nasiko/features/agents/components/bits'
import { displayStatus, STATUS } from '@nasiko/features/agents/status'
import { Badge } from '@nasiko/ui/primitives/badge'
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@nasiko/ui/primitives/table'
import { copy } from './copy'
import type { Town, TownAgent, TownService } from './model'

const DATE = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' })

function Added({ at, isNew }: { at: string | null; isNew: boolean }) {
  const parsed = at ? new Date(at) : null
  const text = parsed && !Number.isNaN(parsed.getTime()) ? DATE.format(parsed) : copy.unknownDate
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      {text}
      {isNew ? (
        <Badge variant="info" title={copy.newHint}>
          {copy.newBadge}
        </Badge>
      ) : null}
    </span>
  )
}

function ServiceLink({ service }: { service: TownService }) {
  if (!service.known) return <span title={copy.services.unknown}>{service.label}</span>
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

function AgentServices({
  agent,
  services,
  failed,
}: {
  agent: TownAgent
  services: ReadonlyMap<string, TownService>
  failed: boolean
}) {
  if (!agent.servicesKnown) {
    return (
      <span className="text-muted-foreground">
        {failed ? copy.agents.servicesUnknown : copy.agents.servicesLoading}
      </span>
    )
  }
  if (agent.serviceIds.length === 0) {
    return <span className="text-muted-foreground">{copy.agents.noServices}</span>
  }
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1">
      {agent.serviceIds.map((id) => {
        const service = services.get(id)
        return service ? (
          <li key={id}>
            <ServiceLink service={service} />
          </li>
        ) : null
      })}
    </ul>
  )
}

export function AgentsTable({
  town,
  failedAgents,
}: {
  town: Town
  failedAgents: ReadonlySet<string>
}) {
  const services = new Map(town.services.map((s) => [s.id, s]))
  return (
    <section aria-labelledby="town-agents" className="flex flex-col gap-2">
      <h2 id="town-agents" className="text-base font-semibold">
        {copy.agents.heading}
      </h2>
      <Table>
        <TableCaption className="sr-only">{copy.agents.caption}</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>{copy.agents.columns.agent}</TableHead>
            <TableHead>{copy.agents.columns.does}</TableHead>
            <TableHead>{copy.agents.columns.status}</TableHead>
            <TableHead>{copy.agents.columns.services}</TableHead>
            <TableHead>{copy.agents.columns.added}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {town.agents.map((a) => (
            <TableRow key={a.id}>
              <TableCell className="font-medium">
                <AgentLinkTo id={a.id} className="underline-offset-4 hover:underline">
                  {a.label}
                </AgentLinkTo>
              </TableCell>
              <TableCell className="max-w-[28rem] whitespace-normal">
                {a.description ??
                  (a.skills.length > 0 ? a.skills.join(', ') : (
                    <span className="text-muted-foreground">{copy.agents.noDescription}</span>
                  ))}
              </TableCell>
              <TableCell>{STATUS[displayStatus(a.status, a.harness)].label}</TableCell>
              <TableCell className="whitespace-normal">
                <AgentServices agent={a} services={services} failed={failedAgents.has(a.id)} />
              </TableCell>
              <TableCell>
                <Added at={a.createdAt} isNew={a.isNew} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  )
}

export function ServicesTable({ town }: { town: Town }) {
  const agents = new Map(town.agents.map((a) => [a.id, a]))
  return (
    <section aria-labelledby="town-services" className="flex flex-col gap-2">
      <h2 id="town-services" className="text-base font-semibold">
        {copy.services.heading}
      </h2>
      <Table>
        <TableCaption className="sr-only">{copy.services.caption}</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>{copy.services.columns.service}</TableHead>
            <TableHead>{copy.services.columns.usedBy}</TableHead>
            <TableHead>{copy.services.columns.status}</TableHead>
            <TableHead>{copy.services.columns.added}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {town.services.map((s) => (
            <TableRow key={s.id}>
              <TableCell className="font-medium">
                <ServiceLink service={s} />
              </TableCell>
              <TableCell className="whitespace-normal">
                {s.agentIds.length === 0 ? (
                  <span className="text-muted-foreground">{copy.services.unused}</span>
                ) : (
                  <ul className="flex flex-wrap gap-x-3 gap-y-1">
                    {s.agentIds.map((id) => (
                      <li key={id}>
                        <AgentLinkTo id={id} className="underline-offset-4 hover:underline">
                          {agents.get(id)?.label ?? id}
                        </AgentLinkTo>
                      </li>
                    ))}
                  </ul>
                )}
              </TableCell>
              <TableCell>{s.active ? copy.services.active : copy.services.inactive}</TableCell>
              <TableCell>
                <Added at={s.createdAt} isNew={s.isNew} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  )
}
