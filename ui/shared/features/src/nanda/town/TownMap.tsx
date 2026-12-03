/**
 * The Town drawn as a small isometric town (issue #12, slice 1b): agents on the left, services on the right, and a
 * road across the avenue for every agent that uses a service. One named image for now; the Table view holds the same
 * facts as text, and the next slice makes the buildings selectable.
 *
 * Painter's order: ground, roads (under the buildings), buildings back to front, then on top the roads again in thin
 * dashes with a dot at each end (so a road running behind a building still shows where it lands), the names (each on
 * its own roof) and the quarters' captions.
 */
import { useRef } from 'react'
import { Building } from './Building'
import { copy } from './copy'
import { pts, type Pt } from './iso'
import { captionAt, labelAt, layoutTown, type Placed, type Road, type TownLayout } from './layout'
import type { Town } from './model'
import { TownLegend } from './TownLegend'
import { useOverflowsX } from './useOverflowsX'

/** Longer names are cut (by character, so an emoji stays whole), with the full name in the Table view. */
const LABEL_MAX = 16
const short = (s: string) => {
  const chars = Array.from(s)
  return chars.length > LABEL_MAX ? `${chars.slice(0, LABEL_MAX - 1).join('')}…` : s
}

/** Below this width the drawing scrolls sideways instead of shrinking its names past reading (a laptop fits it). */
const MIN_WIDTH = 880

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

function RoadsUnder({ roads }: { roads: readonly Road[] }) {
  return (
    <g
      fill="none"
      stroke="var(--muted-foreground)"
      strokeOpacity={0.6}
      strokeWidth={1.5}
      strokeLinecap="round"
    >
      {roads.map((r) => (
        <path key={r.key} data-road={r.key} d={r.d} />
      ))}
    </g>
  )
}

function RoadsOver({ roads }: { roads: readonly Road[] }) {
  return (
    <g>
      <g
        fill="none"
        stroke="var(--muted-foreground)"
        strokeOpacity={0.5}
        strokeWidth={0.75}
        strokeDasharray="3 3"
      >
        {roads.map((r) => (
          <path key={r.key} d={r.d} />
        ))}
      </g>
      <g style={{ fill: 'var(--muted-foreground)' }} stroke="var(--background)" strokeWidth={1}>
        {roads.flatMap((r) => [
          <circle key={`${r.key}:from`} data-road-end="" cx={r.from[0]} cy={r.from[1]} r={2.5} />,
          <circle key={`${r.key}:to`} data-road-end="" cx={r.to[0]} cy={r.to[1]} r={2.5} />,
        ])}
      </g>
    </g>
  )
}

function Labels({
  buildings,
  name,
}: {
  buildings: readonly Placed[]
  name: (b: Placed) => string
}) {
  return (
    <g
      textAnchor="middle"
      dominantBaseline="middle"
      className="fill-foreground text-[11px]"
      stroke="var(--background)"
      strokeWidth={3}
      paintOrder="stroke"
    >
      {buildings.map((b) => {
        const [x, y] = labelAt(b)
        return (
          <text key={b.key} x={x} y={y}>
            {name(b)}
          </text>
        )
      })}
    </g>
  )
}

function Captions({ layout }: { layout: TownLayout }) {
  const caption = (plot: Pt[], text: string) => {
    const at = captionAt(plot)
    return at ? (
      <text
        x={at[0]}
        y={at[1]}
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

export function TownMap({ town }: { town: Town }) {
  const scroller = useRef<HTMLDivElement>(null)
  const scrolls = useOverflowsX(scroller)
  const layout = layoutTown(town)
  const agents = new Map(town.agents.map((a) => [a.id, a]))
  const services = new Map(town.services.map((s) => [s.id, s]))
  const harnesses = town.agents.filter((a) => a.harness).length
  // "Unused" is only known once every agent's read is in.
  const complete = town.pendingAgents === 0 && town.failedAgents === 0
  const { x, y, w, h } = layout.viewBox

  const name = (b: Placed) => {
    // A count is never cut; names are.
    if (b.kind === 'harnesses') return copy.map.harnesses(harnesses)
    return short((b.kind === 'agent' ? agents.get(b.id)?.label : services.get(b.id)?.label) ?? b.id)
  }
  const building = (b: Placed) => {
    if (b.kind === 'service') {
      const s = services.get(b.id)
      const unused = !!s && complete && s.kind !== 'always-on' && s.agentIds.length === 0
      return <Building key={b.key} placed={b} isNew={s?.isNew ?? false} unused={unused} />
    }
    const isNew = b.kind === 'agent' && (agents.get(b.id)?.isNew ?? false)
    return <Building key={b.key} placed={b} isNew={isNew} unused={false} />
  }

  return (
    <figure className="flex flex-col gap-3">
      <div
        ref={scroller}
        role="region"
        aria-label={copy.map.region}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a tab stop only while it scrolls, so keyboard users can scroll it (as the table primitive does)
        tabIndex={scrolls ? 0 : undefined}
        className="overflow-x-auto rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
      >
        <svg
          role="img"
          aria-label={copy.map.label(
            town.agents.length - harnesses,
            harnesses,
            town.services.length,
            layout.roads.length,
          )}
          viewBox={`${x} ${y} ${w} ${h}`}
          className="h-auto w-full"
          style={{ minWidth: Math.min(w, MIN_WIDTH) }}
        >
          <Ground layout={layout} />
          <RoadsUnder roads={layout.roads} />
          {layout.buildings.map(building)}
          <RoadsOver roads={layout.roads} />
          <Labels buildings={layout.buildings} name={name} />
          <Captions layout={layout} />
        </svg>
      </div>
      <TownLegend />
    </figure>
  )
}
