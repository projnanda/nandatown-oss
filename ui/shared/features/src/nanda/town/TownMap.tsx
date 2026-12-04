/**
 * The Town drawn as a small isometric town (issue #12, slice 1b): agents on the left, services on the right, and a
 * road across the avenue for every agent that uses a service. Every building is a button: selecting one lights its
 * roads, draws the rest back, and describes it in the card below; the map is one tab stop, and the arrow keys move
 * between buildings the way they point on screen. The Table view holds the same facts as text.
 *
 * Painter's order: ground, roads (under the buildings), buildings back to front, then on top the roads again in thin
 * dashes with a dot at each end (so a road running behind a building still shows where it lands), the names (each on
 * its own roof), the quarters' captions and the keyboard focus ring.
 */
import { useId, useRef, useState } from 'react'
import { useMediaQuery } from '@nasiko/ui/lib/useMediaQuery'
import { copy } from './copy'
import { HARNESSES, layoutTown, type Placed, type TownLayout } from './layout'
import { MapBuilding } from './MapBuilding'
import { MapDetails } from './MapDetails'
import { Captions, FocusRing, Ground, Labels, RoadsOver, RoadsUnder } from './MapLayers'
import { Traffic } from './Traffic'
import type { Town } from './model'
import { spokenNames } from './spoken'
import { TownLegend } from './TownLegend'
import { lightsFor, useMapSelection, type Lights } from './useMapSelection'

/** Longer names are cut (by character, so an emoji stays whole), with the full name in the Table view. */
const LABEL_MAX = 16
const short = (s: string) => {
  const chars = Array.from(s)
  return chars.length > LABEL_MAX ? `${chars.slice(0, LABEL_MAX - 1).join('')}…` : s
}

/** Below this width the drawing scrolls sideways instead of shrinking its names past reading (a laptop fits it). */
const MIN_WIDTH = 880

/** The order Home, End and the tab stop follow: agents, then the harnesses, then services, as the tables list them. */
function readingOrder(town: Town, buildings: readonly Placed[]): string[] {
  const placed = new Set(buildings.map((b) => b.key))
  return [
    ...town.agents.filter((a) => !a.harness).map((a) => `agent:${a.id}`),
    HARNESSES,
    ...town.services.map((s) => `service:${s.id}`),
  ].filter((key) => placed.has(key))
}

/** What each building shows: its drawn name, and whether it is new or unused. */
function useFacts(town: Town) {
  const agents = new Map(town.agents.map((a) => [a.id, a]))
  const services = new Map(town.services.map((s) => [s.id, s]))
  const harnesses = town.agents.filter((a) => a.harness).length
  // "Unused" is only known once every agent's read is in.
  const complete = town.pendingAgents === 0 && town.failedAgents === 0
  const label = (b: Placed) => {
    // A count is never cut; names are.
    if (b.kind === 'harnesses') return copy.map.harnesses(harnesses)
    return short((b.kind === 'agent' ? agents.get(b.id)?.label : services.get(b.id)?.label) ?? b.id)
  }
  const facts = (b: Placed) => {
    const s = b.kind === 'service' ? services.get(b.id) : undefined
    return {
      isNew: s ? s.isNew : b.kind === 'agent' && (agents.get(b.id)?.isNew ?? false),
      unused: !!s && complete && s.kind !== 'always-on' && s.agentIds.length === 0,
    }
  }
  return { label, facts, harnesses }
}

type Pick = ReturnType<typeof useMapSelection>

/** Every building as a button, back to front. */
function Buildings({
  town,
  buildings,
  lights,
  pick,
}: {
  town: Town
  buildings: readonly Placed[]
  lights: Lights
  pick: Pick
}) {
  const spoken = spokenNames(town, buildings)
  const { facts } = useFacts(town)
  return buildings.map((b) => (
    <MapBuilding
      key={b.key}
      placed={b}
      name={spoken.get(b.key) ?? b.id}
      {...facts(b)}
      dimmed={!!lights && !lights.buildings.has(b.key)}
      selected={pick.selected === b.key}
      tabbable={pick.current === b.key}
      onToggle={pick.toggle}
      onKey={pick.onKey}
      onFocus={pick.onFocus}
      onBlur={pick.onBlur}
    />
  ))
}

function Drawing({ town, layout, still }: { town: Town; layout: TownLayout; still: boolean }) {
  const svg = useRef<SVGSVGElement>(null)
  const helpId = useId()
  const pick = useMapSelection(readingOrder(town, layout.buildings), layout.buildings, svg)
  const lights = lightsFor(pick.selected, layout.roads, town)
  const { label, harnesses } = useFacts(town)
  const { x, y, w, h } = layout.viewBox
  return (
    <>
      <p id={helpId} className="sr-only">
        {copy.map.help}
      </p>
      <div role="region" aria-label={copy.map.region} className="overflow-x-auto rounded-md">
        <svg
          ref={svg}
          role="group"
          aria-label={copy.map.label(
            town.agents.length - harnesses,
            harnesses,
            town.services.length,
            layout.roads.length,
          )}
          aria-describedby={helpId}
          viewBox={`${x} ${y} ${w} ${h}`}
          className="group/map h-auto w-full"
          style={{ minWidth: Math.min(w, MIN_WIDTH) }}
        >
          <Ground layout={layout} />
          <RoadsUnder roads={layout.roads} lights={lights} />
          <Buildings town={town} buildings={layout.buildings} lights={lights} pick={pick} />
          <RoadsOver roads={layout.roads} lights={lights} />
          <Traffic
            roads={layout.roads}
            buildings={layout.buildings}
            town={town}
            lights={lights}
            still={still}
          />
          <Labels buildings={layout.buildings} name={label} lights={lights} onPick={pick.pick} />
          <Captions layout={layout} />
          <FocusRing building={layout.buildings.find((b) => b.key === pick.current)} />
        </svg>
      </div>
      <MapDetails town={town} selected={pick.selected} />
    </>
  )
}

export function TownMap({ town }: { town: Town }) {
  // Traffic holds still under reduced motion, or when the viewer pauses it (WCAG 2.2.2).
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)', false)
  const [paused, setPaused] = useState(false)
  return (
    <figure className="flex flex-col gap-3">
      <Drawing town={town} layout={layoutTown(town)} still={reduced || paused} />
      <TownLegend
        still={reduced || paused}
        pause={reduced ? null : { paused, toggle: () => setPaused((was) => !was) }}
      />
    </figure>
  )
}
