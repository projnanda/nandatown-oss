/**
 * The Town map's key: every colour and mark it draws, in words (DESIGN.md: never a value by colour alone).
 */
import { Swatch } from '@nasiko/ui/composites/chart-marks'
import { Button } from '@nasiko/ui/primitives/button'
import { copy } from './copy'
import { TONES, type Tone } from './tones'

const Item = ({ children }: { children: React.ReactNode }) => (
  <li className="flex items-center gap-1.5">{children}</li>
)

/** The New flag, as drawn on a roof. */
const FlagMark = () => (
  <svg aria-hidden viewBox="0 0 10 12" className="h-3 w-2.5">
    <line x1={1} y1={0} x2={1} y2={12} stroke="var(--foreground)" strokeWidth={1.25} />
    <polygon points="1,0 10,3 1,6" style={{ fill: 'var(--info)' }} />
  </svg>
)

/** Whether traffic moves, and the viewer's pause control (absent under reduced motion, where it never moves). */
export function TownLegend({
  still,
  pause,
}: {
  still: boolean
  pause: { paused: boolean; toggle: () => void } | null
}) {
  const { items } = copy.legend
  const tone = (t: Tone, text: string) => (
    <Item key={t}>
      <Swatch series={TONES[t]} />
      {text}
    </Item>
  )
  return (
    <ul
      aria-label={copy.legend.label}
      className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"
    >
      {tone('running', items.running)}
      {tone('idle', items.idle)}
      {tone('harness', items.harness)}
      {tone('server', items.server)}
      {tone('app', items.app)}
      {tone('always-on', items.alwaysOn)}
      <Item>
        <span
          aria-hidden
          className="size-2.5 shrink-0 rounded-xs border border-dashed border-muted-foreground opacity-60"
        />
        {items.unused}
      </Item>
      <Item>
        <Swatch
          series={{ fill: 'var(--muted-foreground)', edge: 'var(--muted-foreground)' }}
          line
        />
        {items.road}
      </Item>
      <Item>
        <span
          aria-hidden
          className="size-2 shrink-0 rounded-full"
          style={{ background: TONES.running.edge }}
        />
        {still ? copy.legend.traffic.still : copy.legend.traffic.moving}
        {pause ? (
          <Button
            variant="ghost"
            size="sm"
            aria-pressed={pause.paused}
            onClick={pause.toggle}
            className="h-6 px-2 text-xs"
          >
            {copy.legend.pause}
          </Button>
        ) : null}
      </Item>
      <Item>
        <FlagMark />
        {items.flag}
      </Item>
    </ul>
  )
}
