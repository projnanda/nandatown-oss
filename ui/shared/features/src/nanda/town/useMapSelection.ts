/**
 * Choosing a building on the Town map: which one is selected, which one holds the map's single tab stop (roving
 * focus), the keys that move between them, and what a selection lights up.
 */
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import type { Placed, Road } from './layout'
import type { Town } from './model'
import { step, type Direction } from './navigation'

/** The roads a selection lights and the buildings it keeps bright; null: nothing selected. */
export type Lights = { roads: ReadonlySet<string>; buildings: ReadonlySet<string> } | null

/**
 * What a selection lights: its own roads, the buildings at their other ends, and itself. An always-on service has no
 * roads but serves every deployed agent, so those stay bright with it, and it stays bright with each of them.
 */
export function lightsFor(selected: string | null, roads: readonly Road[], town: Town): Lights {
  if (!selected) return null
  const alwaysOn = town.services.filter((s) => s.kind === 'always-on').map((s) => `service:${s.id}`)
  const deployed = town.agents.filter((a) => !a.harness).map((a) => `agent:${a.id}`)
  const lit = roads.filter(
    (r) => selected === `agent:${r.agentId}` || selected === `service:${r.serviceId}`,
  )
  const served = alwaysOn.includes(selected) ? deployed : []
  const serving = deployed.includes(selected) ? alwaysOn : []
  return {
    roads: new Set(lit.map((r) => r.key)),
    buildings: new Set([
      selected,
      ...lit.flatMap((r) => [`agent:${r.agentId}`, `service:${r.serviceId}`]),
      ...served,
      ...serving,
    ]),
  }
}

const ARROWS: Record<string, Direction> = {
  ArrowRight: 'right',
  ArrowLeft: 'left',
  ArrowUp: 'up',
  ArrowDown: 'down',
}

/**
 * Where a key moves focus from `key`: arrows by where buildings stand on screen, Home and End by reading order.
 * Undefined for a key that does not move focus; null for one that would, but there is nowhere to go.
 */
export function keyTarget(
  pressed: string,
  key: string,
  order: readonly string[],
  buildings: readonly Placed[],
): string | null | undefined {
  const dir = ARROWS[pressed]
  if (dir) return step(buildings, key, dir)
  if (pressed === 'Home') return order[0] ?? null
  if (pressed === 'End') return order.at(-1) ?? null
  return undefined
}

/** The map's building elements carry `data-button` with their key; found on demand, so nothing is kept per element. */
const buttonFor = (svg: SVGSVGElement | null, key: string | null) =>
  [...(svg?.querySelectorAll<SVGGElement>('[data-button]') ?? [])].find(
    (el) => el.dataset.button === key,
  )

/**
 * Keeps keyboard focus in the map when the focused building is removed (a refetch, reads streaming in): focus falls
 * to the page, so it is given to the map's tab stop. A building React only moves keeps its focus by itself. Focus the
 * user moves elsewhere is let go, and left alone.
 */
function useFocusRestore(svg: RefObject<SVGSVGElement | null>, current: string | null) {
  const held = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (!held.current || document.activeElement !== document.body) return
    const target = buttonFor(svg.current, held.current) ?? buttonFor(svg.current, current)
    target?.focus()
  })
  const hold = (key: string) => {
    held.current = key
  }
  /** Focus left the building on purpose (it is still on the page, and focus went outside the map). */
  const release = (event: { currentTarget: Element; relatedTarget: Element | null }) => {
    const leftTheMap = !svg.current?.contains(event.relatedTarget)
    if (event.currentTarget.isConnected && leftTheMap) held.current = null
  }
  return { hold, release }
}

/** `order` is every building's key in reading order (agents, harnesses, services): Home, End and the tab stop. */
export function useMapSelection(
  order: readonly string[],
  buildings: readonly Placed[],
  svg: RefObject<SVGSVGElement | null>,
) {
  const [picked, setPicked] = useState<string | null>(null)
  const [active, setActive] = useState<string | null>(null)
  const selected = picked && order.includes(picked) ? picked : null
  const current = active && order.includes(active) ? active : (order[0] ?? null)
  const focus = useFocusRestore(svg, current)

  const moveTo = (key: string) => {
    setActive(key)
    buttonFor(svg.current, key)?.focus({ preventScroll: true })
  }
  const toggle = (key: string) => {
    setActive(key)
    setPicked((was) => (was === key ? null : key))
  }
  /** A click on a name: select its building and give it focus, so the arrows carry on from there. */
  const pick = (key: string) => {
    toggle(key)
    moveTo(key)
  }

  const onKey = (event: KeyboardEvent, key: string) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      if (!event.repeat) toggle(key)
    } else if (event.key === 'Escape' && selected) {
      event.preventDefault()
      setPicked(null)
    } else {
      const next = keyTarget(event.key, key, order, buildings)
      if (next === undefined) return
      event.preventDefault()
      if (next) moveTo(next)
    }
  }
  const onFocus = (key: string) => {
    focus.hold(key)
    setActive(key)
  }

  return { selected, current, toggle, pick, onKey, onFocus, onBlur: focus.release }
}
