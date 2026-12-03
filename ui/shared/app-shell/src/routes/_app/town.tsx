import { createFileRoute } from '@tanstack/react-router'
import { TownPage } from '@nasiko/features/nanda/town/TownPage'
import { townSearchSchema, type TownSearch } from '@nasiko/features/nanda/town/search'
import { useSetSearch } from '@nasiko/ui/lib/search'

// The NANDA Town (issue #12): the agent landscape. A NANDA-owned route, added beside the core's; see
// docs/NANDA_PORT.md, "Where the code lives".
export const Route = createFileRoute('/_app/town')({
  validateSearch: townSearchSchema,
  component: TownRoute,
})

function TownRoute() {
  // Switching between the map and the tables replaces history, like the router page's tabs.
  const setSearch = useSetSearch<TownSearch>(Route.fullPath, true)
  return <TownPage search={Route.useSearch()} setSearch={setSearch} />
}
