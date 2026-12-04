/**
 * Traffic on the Town map: dots travelling along the roads of each agent handling a request right now, in the running
 * agents' colour (DESIGN.md: colour follows the entity). Two dots per road, half a lap apart. Under reduced motion they
 * stand still, one at each road's middle, so the fact stays without the movement. Drawn over the buildings, like the
 * dashed roads, and hidden from screen readers: each agent's name says "active now".
 */
import { useMediaQuery } from '@nasiko/ui/lib/useMediaQuery'
import type { Road } from './layout'
import type { Town } from './model'
import { TONES } from './tones'
import { DRAWN_BACK } from './tuning'
import type { Lights } from './useMapSelection'

/** One lap of a road, in seconds. */
const LAP_S = 2.4
const DOT_R = 4

export function Traffic({
  roads,
  town,
  lights,
}: {
  roads: readonly Road[]
  town: Town
  lights: Lights
}) {
  const still = useMediaQuery('(prefers-reduced-motion: reduce)', false)
  const active = new Set(town.agents.filter((a) => a.active).map((a) => a.id))
  const busy = roads.filter((r) => active.has(r.agentId))
  if (!busy.length) return null
  return (
    <g
      pointerEvents="none"
      aria-hidden="true"
      style={{ fill: TONES.running.edge }}
      stroke="var(--background)"
      strokeWidth={1}
    >
      {busy.map((r) => (
        <g
          key={r.key}
          data-traffic={r.key}
          opacity={lights && !lights.roads.has(r.key) ? DRAWN_BACK.road : undefined}
        >
          {still ? (
            <circle cx={r.mid[0]} cy={r.mid[1]} r={DOT_R} />
          ) : (
            [0, LAP_S / 2].map((delay) => (
              <circle key={delay} r={DOT_R}>
                <animateMotion
                  dur={`${LAP_S}s`}
                  begin={`${delay}s`}
                  repeatCount="indefinite"
                  path={r.d}
                />
              </circle>
            ))
          )}
        </g>
      ))}
    </g>
  )
}
