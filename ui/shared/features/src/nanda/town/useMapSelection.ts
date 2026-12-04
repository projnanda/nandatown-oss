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

/** The map's building elements carry `data-button` with their key; found on demand, so nothing is kept per element. */
const buttonFor = (svg: SVGSVGElement | null, key: string | null) =>
  [...(svg?.querySelectorAll<SVGGElement>('[data-button]') ?? [])].find(
    (el) => el.dataset.button === key,
  )

/**
 * `order` is every building's key in reading order (agents, harnesses, services), for Home and End and the tab stop;
 * the arrows move by where buildings stand on screen.
 */
export function useMapSelection(
  order: readonly string[],
  buildings: readonly Placed[],
  svg: RefObject<SVGSVGElement | null>,
) {
  const [picked, setPicked] = useState<string | null>(null)
  const [active, setActive] = useState<string | null>(null)
  // The building that last had focus, kept until focus moves elsewhere on purpose (not when the building goes away).
  const held = useRef<string | null>(null)

  const selected = picked && order.includes(picked) ? picked : null
  const current = active && order.includes(active) ? active : (order[0] ?? null)

  // A building that had focus was removed or moved (reads streaming in, a refetch): give focus back to the map.
  useLayoutEffect(() => {
    if (!held.current || document.activeElement !== document.body) return
    const target = buttonFor(svg.current, held.current) ?? buttonFor(svg.current, current)
    target?.focus()
  })

  const moveTo = (key: string) => {
    setActive(key)
    buttonFor(svg.current, key)?.focus()
  }
  const toggle = (key: string) => {
    setActive(key)
    setPicked((was) => (was === key ? null : key))
  }

  const onKey = (event: KeyboardEvent, key: string) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      if (!event.repeat) toggle(key)
      return
    }
    if (event.key === 'Escape') {
      if (!selected) return
      event.preventDefault()
      setPicked(null)
      return
    }
    const dir = ARROWS[event.key]
    const next = dir
      ? step(buildings, key, dir)
      : event.key === 'Home'
        ? order[0]
        : event.key === 'End'
          ? order.at(-1)
          : undefined
    if (next === undefined) return
    event.preventDefault()
    if (next) moveTo(next)
  }

  const onFocus = (key: string) => {
    held.current = key
    setActive(key)
  }
  /** Focus left the building on purpose (it is still on the page): stop holding it. */
  const onBlur = (event: { currentTarget: Element; relatedTarget: Element | null }) => {
    const leftTheMap = !svg.current?.contains(event.relatedTarget)
    if (event.currentTarget.isConnected && leftTheMap) held.current = null
  }

  return { selected, current, toggle, onKey, onFocus, onBlur }
}
