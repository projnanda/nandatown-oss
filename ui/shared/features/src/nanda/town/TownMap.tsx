/**
 * The Town drawn as a small isometric town (issue #12, slice 1b): agents on the left, services on the right, and a
 * road across the avenue for every agent that uses a service. Every building is a button: selecting one lights its
 * roads, draws the rest back, and describes it in the card below; the map is one tab stop, and the arrow keys move
 * between buildings. The Table view holds the same facts as text.
 *
 * Painter's order: ground, roads (under the buildings), buildings back to front, then on top the roads again in thin
 * dashes with a dot at each end (so a road running behind a building still shows where it lands), the names (each on
 * its own roof) and the quarters' captions.
 */
import { useId, useRef } from 'react'
import { copy } from './copy'
import { HARNESSES, layoutTown, type Placed } from './layout'
import { MapBuilding } from './MapBuilding'
import { MapDetails } from './MapDetails'
import { Captions, Ground, Labels, RoadsOver, RoadsUnder } from './MapLayers'
import type { Town } from './model'
import { spokenNames } from './spoken'
import { TownLegend } from './TownLegend'
import { lightsFor, useMapSelection } from './useMapSelection'
import { useOverflowsX } from './useOverflowsX'

/** Longer names are cut (by character, so an emoji stays whole), with the full name in the Table view. */
const LABEL_MAX = 16
const short = (s: string) => {
  const chars = Array.from(s)
  return chars.length > LABEL_MAX ? `${chars.slice(0, LABEL_MAX - 1).join('')}…` : s
}

/** Below this width the drawing scrolls sideways instead of shrinking its names past reading (a laptop fits it). */
const MIN_WIDTH = 880

/** The order the arrow keys walk: agents, then the harnesses, then services, as the tables list them. */
function readingOrder(town: Town, buildings: readonly Placed[]): string[] {
  const placed = new Set(buildings.map((b) => b.key))
  return [
    ...town.agents.filter((a) => !a.harness).map((a) => `agent:${a.id}`),
    HARNESSES,
    ...town.services.map((s) => `service:${s.id}`),
  ].filter((key) => placed.has(key))
}

export function TownMap({ town }: { town: Town }) {
  const scroller = useRef<HTMLDivElement>(null)
  const scrolls = useOverflowsX(scroller)
  const helpId = useId()
  const layout = layoutTown(town)
  const pick = useMapSelection(readingOrder(town, layout.buildings))
  const lights = lightsFor(pick.selected, layout.roads)
  const spoken = spokenNames(town, layout.buildings)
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
    const s = b.kind === 'service' ? services.get(b.id) : undefined
    const isNew = s ? s.isNew : b.kind === 'agent' && (agents.get(b.id)?.isNew ?? false)
    const unused = !!s && complete && s.kind !== 'always-on' && s.agentIds.length === 0
    return (
      <MapBuilding
        key={b.key}
        placed={b}
        name={spoken.get(b.key) ?? b.id}
        isNew={isNew}
        unused={unused}
        dimmed={!!lights && !lights.buildings.has(b.key)}
        selected={pick.selected === b.key}
        tabbable={pick.current === b.key}
        onToggle={() => pick.toggle(b.key)}
        onKey={(event) => pick.onKey(event, b.key)}
        onFocus={() => pick.focus(b.key)}
        register={pick.register(b.key)}
      />
    )
  }

  return (
    <figure className="flex flex-col gap-3">
      <p id={helpId} className="sr-only">
        {copy.map.help}
      </p>
      <div
        ref={scroller}
        role="region"
        aria-label={copy.map.region}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a tab stop only while it scrolls, so keyboard users can scroll it (as the table primitive does)
        tabIndex={scrolls ? 0 : undefined}
        className="overflow-x-auto rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
      >
        <svg
          role="group"
          aria-label={copy.map.label(
            town.agents.length - harnesses,
            harnesses,
            town.services.length,
            layout.roads.length,
          )}
          aria-describedby={helpId}
          viewBox={`${x} ${y} ${w} ${h}`}
          className="h-auto w-full"
          style={{ minWidth: Math.min(w, MIN_WIDTH) }}
        >
          <Ground layout={layout} />
          <RoadsUnder roads={layout.roads} lights={lights} />
          {layout.buildings.map(building)}
          <RoadsOver roads={layout.roads} lights={lights} />
          <Labels buildings={layout.buildings} name={name} lights={lights} />
          <Captions layout={layout} />
        </svg>
      </div>
      <MapDetails town={town} selected={pick.selected} />
      <TownLegend />
    </figure>
  )
}
