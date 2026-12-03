/**
 * The Town (issue #12): a company's agent landscape — what runs as agents, which services (MCP connectors) they use,
 * and what is new. Shown as a map (the default) or as two tables, both drawn from the same model; the view is in the
 * URL (`?view=table`), so a link opens the one it names.
 */
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { PageHeader } from '@nasiko/ui/composites/page-header'
import { PageLoader } from '@nasiko/ui/composites/page-loader'
import { StateCard } from '@nasiko/ui/composites/state-card'
import { Button, buttonVariants } from '@nasiko/ui/primitives/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@nasiko/ui/primitives/empty'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@nasiko/ui/primitives/tabs'
import { useTown } from './api'
import { copy } from './copy'
import type { Town } from './model'
import type { TownSearch, TownView } from './search'
import { TownMap } from './TownMap'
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

const RetryButton = ({ onClick }: { onClick: () => void }) => (
  <Button variant="outline" size="sm" onClick={onClick}>
    {copy.retry}
  </Button>
)

function Summary({ town, retry }: { town: Town; retry: () => void }) {
  return (
    <div className="flex flex-col gap-1 text-sm text-muted-foreground">
      <p>
        {copy.summary(
          town.agents.length,
          town.newAgents,
          town.services.length,
          town.newServices,
          town.links,
        )}
      </p>
      {town.pendingAgents > 0 ? <p>{copy.progress.pending(town.pendingAgents)}</p> : null}
      {town.failedAgents > 0 ? (
        <p className="flex flex-wrap items-center gap-2">
          {copy.progress.failed(town.failedAgents)}
          <RetryButton onClick={retry} />
        </p>
      ) : null}
    </div>
  )
}

function Views({
  town,
  catalogMissing,
  view,
  onView,
}: {
  town: Town
  catalogMissing: boolean
  view: TownView
  onView: (view: TownView) => void
}) {
  return (
    <Tabs value={view} onValueChange={(v) => onView(v === 'table' ? 'table' : 'map')}>
      <TabsList aria-label={copy.views.label}>
        <TabsTrigger value="map">{copy.views.map}</TabsTrigger>
        <TabsTrigger value="table">{copy.views.table}</TabsTrigger>
      </TabsList>
      <TabsContent value="map">
        <TownMap town={town} />
      </TabsContent>
      <TabsContent value="table" className="flex flex-col gap-6">
        <AgentsTable town={town} />
        <ServicesTable town={town} catalogLoaded={!catalogMissing} />
      </TabsContent>
    </Tabs>
  )
}

export function TownPage({
  search,
  setSearch,
}: {
  search: TownSearch
  setSearch: (patch: Partial<TownSearch>) => void
}) {
  // One "now" per visit, so what counts as new does not shift while the page is open.
  const [now] = useState(() => new Date())
  const { town, loading, catalogMissing, retry } = useTown(now)

  let body
  if (loading) {
    body = <PageLoader label={copy.loading} />
  } else if (!town) {
    body = <StateCard tone="error" title={copy.error} action={<RetryButton onClick={retry} />} />
  } else if (town.agents.length === 0 && town.services.length === 0 && !catalogMissing) {
    body = <EmptyTown />
  } else {
    body = (
      <>
        {catalogMissing ? (
          <StateCard
            tone="warning"
            title={copy.catalogMissing.title}
            action={<RetryButton onClick={retry} />}
          >
            {copy.catalogMissing.body}
          </StateCard>
        ) : null}
        <Summary town={town} retry={retry} />
        <Views
          town={town}
          catalogMissing={catalogMissing}
          view={search.view ?? 'map'}
          onView={(v) => setSearch({ view: v === 'table' ? 'table' : undefined })}
        />
      </>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={copy.title} description={copy.description} />
      {body}
    </div>
  )
}
