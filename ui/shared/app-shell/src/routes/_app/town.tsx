import { createFileRoute } from '@tanstack/react-router'
import { TownPage } from '@nasiko/features/nanda/town/TownPage'

// The NANDA Town (issue #12): the agent landscape. A NANDA-owned route, added beside the core's; see
// docs/NANDA_PORT.md, "Where the code lives".
export const Route = createFileRoute('/_app/town')({
  component: TownPage,
})
