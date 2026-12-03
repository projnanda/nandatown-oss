/**
 * The Town map's colours: one chart series per kind of building, so a colour always means the same kind (DESIGN.md:
 * colour follows the entity), and never alone: every building is named, the legend says what each colour is, and the
 * Table view holds the same facts in words.
 */
import { displayStatus } from '@nasiko/features/agents/status'
import { OTHER_SERIES, seriesAt, type Series } from '@nasiko/ui/lib/chart'
import type { TownAgent, TownService } from './model'

export type Tone = 'running' | 'idle' | 'harness' | 'server' | 'app' | 'always-on'

export const TONES: Record<Tone, Series> = {
  running: seriesAt(0),
  server: seriesAt(1),
  harness: seriesAt(2),
  app: seriesAt(3),
  'always-on': seriesAt(4),
  idle: OTHER_SERIES,
}

export function agentTone(a: TownAgent): Tone {
  const status = displayStatus(a.status, a.harness)
  if (status === 'harness') return 'harness'
  return status === 'running' ? 'running' : 'idle'
}

export const serviceTone = (s: TownService): Tone => s.kind

/** The three visible faces of a box in one series: lit top, mid left, shaded right (in dark mode edge = fill). */
export const faces = (s: Series) => ({
  top: s.fill,
  left: `color-mix(in oklab, ${s.fill}, ${s.edge})`,
  right: s.edge,
})
