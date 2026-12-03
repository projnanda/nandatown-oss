import { z } from 'zod/mini'
import { opt } from '@nasiko/ui/lib/search'

/**
 * URL state for the Town: the view, the map when absent. A junk value falls back to the map instead of throwing, so a
 * stale link still opens the page.
 */
export const townSearchSchema = z.object({
  view: opt(z.enum(['table'])),
})
export type TownSearch = z.infer<typeof townSearchSchema>
export type TownView = 'map' | 'table'
