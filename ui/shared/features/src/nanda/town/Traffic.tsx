/**
 * Traffic on the Town map: dots travelling along the roads of each agent handling a request right now, in the running
 * agents' colour (DESIGN.md: colour follows the entity), and a busy mark at each such agent's door, roads or not. Two
 * dots per road, the second already half a lap along. When the motion is reduced or paused (WCAG 2.2.2) the dots
 * stand still, one at each road's middle, so the fact stays without the movement; past MAX_MOVING_ROADS, roads hold
 * still dots too, so a busy town stays light to draw. Drawn over the buildings and hidden from screen readers: each
 * agent's name says "active now".
 */
import { agentDoor, type Placed, type Road } from './layout'
import type { Town } from './model'
import { TONES } from './tones'
import { DRAWN_BACK, MAX_MOVING_ROADS, TRAFFIC_LAP_S } from './tuning'
import type { Lights } from './useMapSelection'

const DOT_R = 4

function Dots({ road, still }: { road: Road; still: boolean }) {
  if (still) return <circle cx={road.mid[0]} cy={road.mid[1]} r={DOT_R} />
  // A negative begin starts the dot part-way round, so it is on the road from the first frame.
  return [0, TRAFFIC_LAP_S / 2].map((lead) => (
    <circle key={lead} r={DOT_R}>
      <animateMotion
        dur={`${TRAFFIC_LAP_S}s`}
        begin={lead ? `-${lead}s` : '0s'}
        repeatCount="indefinite"
        path={road.d}
      />
    </circle>
  ))
}

export function Traffic({
  roads,
  buildings,
  town,
  lights,
  still,
}: {
  roads: readonly Road[]
  buildings: readonly Placed[]
  town: Town
  lights: Lights
  /** Reduced motion, or paused by the viewer. */
  still: boolean
}) {
  const active = new Set(town.agents.filter((a) => a.active).map((a) => a.id))
  if (!active.size) return null
  const busy = roads.filter((r) => active.has(r.agentId))
  const doors = buildings.filter((b) => b.kind === 'agent' && active.has(b.id))
  const back = (lit: boolean) => (lights && !lit ? DRAWN_BACK.road : undefined)
  return (
    <g
      pointerEvents="none"
      aria-hidden="true"
      style={{ fill: TONES.running.edge }}
      stroke="var(--background)"
      strokeWidth={1}
    >
      {busy.map((r, k) => (
        <g key={r.key} data-traffic={r.key} opacity={back(lights?.roads.has(r.key) ?? false)}>
          <Dots road={r} still={still || k >= MAX_MOVING_ROADS} />
        </g>
      ))}
      {doors.map((b) => {
        const [x, y] = agentDoor(b)
        return (
          <circle
            key={b.key}
            data-busy={b.key}
            cx={x}
            cy={y}
            r={DOT_R}
            opacity={back(lights?.buildings.has(b.key) ?? false)}
          />
        )
      })}
    </g>
  )
}
