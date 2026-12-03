/**
 * The Town drawn as a small isometric town (issue #12, slice 1b): agents on the left, services on the right, and a
 * road across the avenue for every agent that uses a service. One named image for now; the Table view holds the same
 * facts as text, and the next slice makes the buildings selectable.
 */
import { Swatch } from '@nasiko/ui/composites/chart-marks'
import { Building } from './Building'
import { copy } from './copy'
import { pts, type Pt } from './iso'
import { labelAt, layoutTown, type Placed, type TownLayout } from './layout'
import type { Town } from './model'
import { agentTone, serviceTone, TONES, type Tone } from './tones'

/** Longer names are cut, with the full name in the Table view. */
const LABEL_MAX = 24
const short = (s: string) => (s.length > LABEL_MAX ? `${s.slice(0, LABEL_MAX - 1)}…` : s)

/** Above a quarter's back corner, clear of the tallest building standing there. */
const CAPTION_RISE = 72

function Ground({ layout }: { layout: TownLayout }) {
  const plot = (corners: Pt[]) =>
    corners.length ? (
      <polygon points={pts(corners)} style={{ fill: 'var(--muted)' }} stroke="var(--border)" />
    ) : null
  return (
    <g>
      {plot(layout.plots.agents)}
      {plot(layout.plots.services)}
    </g>
  )
}

/** The quarters' names, drawn over everything so no building hides them. */
function Captions({ layout }: { layout: TownLayout }) {
  const caption = (corners: Pt[], text: string) => {
    const top = corners[0]
    return top ? (
      <text
        x={top[0]}
        y={top[1] - CAPTION_RISE}
        textAnchor="middle"
        className="fill-muted-foreground text-xs font-medium"
      >
        {text}
      </text>
    ) : null
  }
  return (
    <g>
      {caption(layout.plots.agents, copy.map.agents)}
      {caption(layout.plots.services, copy.map.services)}
    </g>
  )
}

function Legend() {
  const { items } = copy.legend
  const tone = (t: Tone, text: string) => (
    <li key={t} className="flex items-center gap-1.5">
      <Swatch series={TONES[t]} />
      {text}
    </li>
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
      <li className="flex items-center gap-1.5">
        <Swatch
          series={{ fill: 'var(--muted-foreground)', edge: 'var(--muted-foreground)' }}
          line
        />
        {items.road}
      </li>
      <li className="flex items-center gap-1.5">
        <svg aria-hidden viewBox="0 0 10 12" className="h-3 w-2.5">
          <line x1={1} y1={0} x2={1} y2={12} stroke="var(--foreground)" strokeWidth={1.25} />
          <polygon points="1,0 10,3 1,6" style={{ fill: 'var(--primary)' }} />
        </svg>
        {items.flag}
      </li>
    </ul>
  )
}

export function TownMap({ town }: { town: Town }) {
  const layout = layoutTown(town)
  const agents = new Map(town.agents.map((a) => [a.id, a]))
  const services = new Map(town.services.map((s) => [s.id, s]))
  const complete = town.pendingAgents === 0 && town.failedAgents === 0
  const harnesses = town.agents.filter((a) => a.harness).length
  const { x, y, w, h } = layout.viewBox

  const name = (b: Placed) => {
    if (b.kind === 'harnesses') return copy.map.harnesses(harnesses)
    return (b.kind === 'agent' ? agents.get(b.id)?.label : services.get(b.id)?.label) ?? b.id
  }
  const building = (b: Placed) => {
    if (b.kind === 'harnesses')
      return <Building key={b.key} placed={b} tone="harness" isNew={false} faded={false} />
    if (b.kind === 'agent') {
      const a = agents.get(b.id)
      return a ? (
        <Building key={b.key} placed={b} tone={agentTone(a)} isNew={a.isNew} faded={false} />
      ) : null
    }
    const s = services.get(b.id)
    if (!s) return null
    const unused = complete && s.kind !== 'always-on' && s.agentIds.length === 0
    return <Building key={b.key} placed={b} tone={serviceTone(s)} isNew={s.isNew} faded={unused} />
  }

  return (
    <figure className="flex flex-col gap-3">
      <svg
        role="img"
        aria-label={copy.map.label(
          town.agents.length - harnesses,
          harnesses,
          town.services.length,
          layout.roads.length,
        )}
        viewBox={`${x} ${y} ${w} ${h}`}
        className="h-auto max-h-[70vh] w-full"
      >
        <Ground layout={layout} />
        <g
          fill="none"
          stroke="var(--muted-foreground)"
          strokeOpacity={0.6}
          strokeWidth={1.5}
          strokeLinecap="round"
        >
          {layout.roads.map((r) => (
            <path key={r.key} data-road={r.key} d={r.d} />
          ))}
        </g>
        {layout.buildings.map(building)}
        <g
          textAnchor="middle"
          className="fill-foreground text-[11px]"
          stroke="var(--background)"
          strokeWidth={3}
          paintOrder="stroke"
        >
          {layout.buildings.map((b) => {
            const [lx, ly] = labelAt(b)
            return (
              <text key={b.key} x={lx} y={ly}>
                {short(name(b))}
              </text>
            )
          })}
        </g>
        <Captions layout={layout} />
      </svg>
      <Legend />
    </figure>
  )
}
