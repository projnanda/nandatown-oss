/**
 * The Town map's layers other than the buildings: the ground, the roads (once under the buildings, once over them in
 * thin dashes with a dot at each end), the names and the quarters' captions. A selection lights its own roads and
 * draws everything it does not connect back. The layers drawn over the buildings ignore the pointer, so a click on a
 * name or a dashed road reaches the building beneath.
 */
import { copy } from './copy'
import { pts, type Pt } from './iso'
import { captionAt, labelAt, type Placed, type Road, type TownLayout } from './layout'

/** What a selection lights: its roads, and the buildings it keeps bright. Null: nothing selected. */
export type Lights = { roads: ReadonlySet<string>; buildings: ReadonlySet<string> } | null

const BACK = 0.12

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
            strokeOpacity={lights ? (on ? 0.9 : BACK) : undefined}
          />
        )
      })}
    </g>
  )
}

export function RoadsOver({ roads, lights }: { roads: readonly Road[]; lights: Lights }) {
  const faded = (r: Road) => (lights && !lights.roads.has(r.key) ? BACK : undefined)
  return (
    <g pointerEvents="none">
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
        {roads.flatMap((r) => [
          <circle
            key={`${r.key}:from`}
            data-road-end=""
            cx={r.from[0]}
            cy={r.from[1]}
            r={2.5}
            opacity={faded(r)}
          />,
          <circle
            key={`${r.key}:to`}
            data-road-end=""
            cx={r.to[0]}
            cy={r.to[1]}
            r={2.5}
            opacity={faded(r)}
          />,
        ])}
      </g>
    </g>
  )
}

export function Labels({
  buildings,
  name,
  lights,
}: {
  buildings: readonly Placed[]
  name: (b: Placed) => string
  lights: Lights
}) {
  return (
    <g
      pointerEvents="none"
      textAnchor="middle"
      dominantBaseline="middle"
      className="fill-foreground text-[11px]"
      stroke="var(--background)"
      strokeWidth={3}
      paintOrder="stroke"
    >
      {buildings.map((b) => {
        const [x, y] = labelAt(b)
        const back = lights && !lights.buildings.has(b.key)
        return (
          <text key={b.key} x={x} y={y} opacity={back ? 0.35 : undefined}>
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
    <g pointerEvents="none">
      {caption(layout.plots.agents, copy.map.agents)}
      {caption(layout.plots.services, copy.map.services)}
    </g>
  )
}
