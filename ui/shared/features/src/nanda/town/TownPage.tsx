/**
 * The Town (issue #12): a company's agent landscape — what runs as agents, which services (MCP connectors) they use,
 * and what is new. This first slice shows it as two tables; the drawn town builds on the same model.
 */
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { PageHeader } from '@nasiko/ui/composites/page-header'
import { PageLoader } from '@nasiko/ui/composites/page-loader'
import { StateCard } from '@nasiko/ui/composites/state-card'
import { buttonVariants } from '@nasiko/ui/primitives/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@nasiko/ui/primitives/empty'
import { useTown } from './api'
import { copy } from './copy'
import { AgentsTable, ServicesTable } from './TownTables'

function EmptyTown() {
  return (
    <Empty className="border">
      <EmptyHeader>
        <EmptyTitle>{copy.empty.title}</EmptyTitle>
        <EmptyDescription>{copy.empty.hint}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Link to="/agents" className={buttonVariants({ variant: 'outline' })}>
          {copy.empty.action}
        </Link>
      </EmptyContent>
    </Empty>
  )
}

export function TownPage() {
  // One "now" per visit, so what counts as new does not shift while the page is open.
  const [now] = useState(() => new Date())
  const { town, loading, error, failedAgents } = useTown(now)

  let body
  if (town) {
    body =
      town.agents.length === 0 && town.services.length === 0 ? (
        <EmptyTown />
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {copy.summary(
              town.agents.length,
              town.newAgents,
              town.services.length,
              town.newServices,
              town.links,
            )}
          </p>
          <AgentsTable town={town} failedAgents={failedAgents} />
          <ServicesTable town={town} />
        </>
      )
  } else if (loading) {
    body = <PageLoader label={copy.loading} />
  } else if (error) {
    body = <StateCard tone="error" title={copy.error} />
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={copy.title} description={copy.description} />
      {body}
    </div>
  )
}
