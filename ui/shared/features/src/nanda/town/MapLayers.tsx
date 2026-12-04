/**
 * The Town map's layers other than the buildings: the ground, the roads (once under the buildings, once over them in
 * thin dashes with a dot at each end), the names, the quarters' captions and the keyboard focus ring. A selection
 * lights its own roads and draws everything it does not connect back. Names and captions are hidden from screen
 * readers (each building's button already says its name); a click on a name selects its own building, since a long
 * name overhangs its neighbours.
 */
import { copy } from './copy'
import { pts, type Pt } from './iso'
import { captionAt, labelAt, outlineOf, type Placed, type Road, type TownLayout } from './layout'
import { DRAWN_BACK } from './tuning'
import type { Lights } from './useMapSelection'

export function Ground({ layout }: { layout: TownLayout }) {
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

export function RoadsUnder({ roads, lights }: { roads: readonly Road[]; lights: Lights }) {
  return (
    <g
      fill="none"
      stroke="var(--muted-foreground)"
      strokeOpacity={0.6}
      strokeWidth={1.5}
      strokeLinecap="round"
    >
      {roads.map((r) => {
        const on = lights?.roads.has(r.key) ?? false
        return (
          <path
            key={r.key}
            data-road={r.key}
            data-lit={on ? '' : undefined}
            d={r.d}
            style={on ? { stroke: 'var(--foreground)' } : undefined}
            strokeWidth={on ? 2.25 : undefined}
            strokeOpacity={lights ? (on ? 0.9 : DRAWN_BACK.road) : undefined}
          />
        )
      })}
    </g>
  )
}

export function RoadsOver({ roads, lights }: { roads: readonly Road[]; lights: Lights }) {
  const faded = (r: Road) => (lights && !lights.roads.has(r.key) ? DRAWN_BACK.road : undefined)
  const end = (r: Road, at: Pt, side: string) => (
    <circle
      key={`${r.key}:${side}`}
      data-road-end={`${r.key}:${side}`}
      cx={at[0]}
      cy={at[1]}
      r={2.5}
      opacity={faded(r)}
    />
  )
  return (
    <g pointerEvents="none" aria-hidden="true">
      <g
        fill="none"
        stroke="var(--muted-foreground)"
        strokeOpacity={0.5}
        strokeWidth={0.75}
        strokeDasharray="3 3"
      >
        {roads.map((r) => (
          <path key={r.key} d={r.d} strokeOpacity={faded(r)} />
        ))}
      </g>
      <g style={{ fill: 'var(--muted-foreground)' }} stroke="var(--background)" strokeWidth={1}>
        {roads.flatMap((r) => [end(r, r.from, 'from'), end(r, r.to, 'to')])}
      </g>
    </g>
  )
}

export function Labels({
  buildings,
  name,
  lights,
  onPick,
}: {
  buildings: readonly Placed[]
  name: (b: Placed) => string
  lights: Lights
  /** A click on a name: select its own building. */
  onPick: (key: string) => void
}) {
  return (
    // A pointer shortcut only, hidden from screen readers: each name's building is the button, with its own keys.
    <g
      aria-hidden="true"
      onClick={(event) => {
        const key = (event.target as Element).closest('[data-for]')?.getAttribute('data-for')
        if (key) onPick(key)
      }}
      textAnchor="middle"
      dominantBaseline="middle"
      className="cursor-pointer fill-foreground text-[11px]"
      stroke="var(--background)"
      strokeWidth={3}
      paintOrder="stroke"
    >
      {buildings.map((b) => {
        const [x, y] = labelAt(b)
        const back = lights && !lights.buildings.has(b.key)
        return (
          <text
            key={b.key}
            data-for={b.key}
            x={x}
            y={y}
            opacity={back ? DRAWN_BACK.name : undefined}
          >
            {name(b)}
          </text>
        )
      })}
    </g>
  )
}

export function Captions({ layout }: { layout: TownLayout }) {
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
    <g pointerEvents="none" aria-hidden="true">
      {caption(layout.plots.agents, copy.map.agents)}
      {caption(layout.plots.services, copy.map.services)}
    </g>
  )
}

/** `points` pushed `by` px further from their middle: an outline drawn just outside the shape. */
function grow(points: readonly Pt[], by: number): Pt[] {
  const cx = points.reduce((sum, [x]) => sum + x, 0) / points.length
  const cy = points.reduce((sum, [, y]) => sum + y, 0) / points.length
  return points.map(([x, y]) => {
    const d = Math.hypot(x - cx, y - cy) || 1
    return [x + ((x - cx) / d) * by, y + ((y - cy) / d) * by]
  })
}

/**
 * The keyboard focus ring: the focus colour 4 px outside the building that holds the tab stop, over a thin gap in the
 * background colour, drawn above every building and name. Shown only while something in the map has keyboard focus
 * (the map is the `group/map`).
 */
export function FocusRing({ building }: { building: Placed | undefined }) {
  if (!building) return null
  const ring = pts(grow(outlineOf(building), 4))
  return (
    <g
      pointerEvents="none"
      aria-hidden="true"
      fill="none"
      strokeLinejoin="round"
      className="invisible group-has-[:focus-visible]/map:visible"
    >
      <polygon points={ring} stroke="var(--background)" strokeWidth={3} />
      <polygon points={ring} stroke="var(--ring)" strokeWidth={2} />
    </g>
  )
}
