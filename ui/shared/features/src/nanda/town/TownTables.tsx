/**
 * The Town as two tables (issue #12): the agents, with what each one does and the services it uses, and the services,
 * with their kind and the agents that use each one. They answer the landscape's questions in words, and are the
 * accessible view of the drawn town that follows.
 */
import { useId } from 'react'
import { AgentLinkTo } from '@nasiko/features/agents/components/bits'
import { displayStatus, STATUS } from '@nasiko/features/agents/status'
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
import type { Town, TownAgent } from './model'
import { Added, AgentServices, ServiceTitle, UsedBy } from './TownCells'

function Does({ agent }: { agent: TownAgent }) {
  if (agent.description) return <>{agent.description}</>
  if (agent.skills.length > 0) return <>{agent.skills.join(', ')}</>
  return <span className="text-muted-foreground">{copy.agents.noDescription}</span>
}

export function AgentsTable({ town }: { town: Town }) {
  const heading = useId()
  const services = new Map(town.services.map((s) => [s.id, s]))
  const hasAlwaysOn = town.services.some((s) => s.kind === 'always-on')
  const { columns } = copy.agents
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-2">
      <h2 id={heading} className="text-base font-semibold">
        {copy.agents.heading}
      </h2>
      <Table scrollLabel={copy.agents.heading}>
        <TableCaption className="sr-only">{copy.agents.caption}</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>{columns.agent}</TableHead>
            <TableHead>{columns.does}</TableHead>
            <TableHead>{columns.status}</TableHead>
            <TableHead>{columns.services}</TableHead>
            <TableHead>{columns.added}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {town.agents.map((a) => (
            <TableRow key={a.id}>
              <TableHead scope="row" className="font-medium">
                <AgentLinkTo id={a.id}>{a.label}</AgentLinkTo>
              </TableHead>
              <TableCell className="max-w-[28rem] whitespace-normal">
                <Does agent={a} />
              </TableCell>
              <TableCell>
                {[
                  STATUS[displayStatus(a.status, a.harness)].label,
                  ...(a.active ? [copy.agents.activeNow] : []),
                ].join(' · ')}
              </TableCell>
              <TableCell className="whitespace-normal">
                <AgentServices agent={a} services={services} hasAlwaysOn={hasAlwaysOn} />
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

export function ServicesTable({ town, catalogLoaded }: { town: Town; catalogLoaded: boolean }) {
  const heading = useId()
  const labels = new Map(town.agents.map((a) => [a.id, a.label]))
  const { columns } = copy.services
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-2">
      <h2 id={heading} className="text-base font-semibold">
        {copy.services.heading}
      </h2>
      <Table scrollLabel={copy.services.heading}>
        <TableCaption className="sr-only">{copy.services.caption}</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>{columns.service}</TableHead>
            <TableHead>{columns.usedBy}</TableHead>
            <TableHead>{columns.added}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {town.services.map((s) => (
            <TableRow key={s.id}>
              <TableHead scope="row" className="font-medium">
                <ServiceTitle service={s} catalogLoaded={catalogLoaded} />
              </TableHead>
              <TableCell className="whitespace-normal">
                <UsedBy service={s} town={town} labels={labels} />
              </TableCell>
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
