/**
 * Choosing a building on the Town map: which one is selected, which one holds the map's single tab stop (roving
 * focus), the keys that move between them, and what a selection lights up.
 */
import { useRef, useState, type KeyboardEvent } from 'react'
import type { Road } from './layout'

/** The roads a selection lights and the buildings it keeps bright (itself and what it connects); null: no selection. */
export function lightsFor(selected: string | null, roads: readonly Road[]) {
  if (!selected) return null
  const lit = roads.filter(
    (r) => selected === `agent:${r.agentId}` || selected === `service:${r.serviceId}`,
  )
  const bright = new Set([
    selected,
    ...lit.flatMap((r) => [`agent:${r.agentId}`, `service:${r.serviceId}`]),
  ])
  return { roads: new Set(lit.map((r) => r.key)), buildings: bright }
}

/** Where a key moves focus from position `at` in a list of `n`, or null when it does not move it. */
function moveTo(key: string, at: number, n: number): number | null {
  const moves: Record<string, number> = {
    ArrowRight: at + 1,
    ArrowDown: at + 1,
    ArrowLeft: at - 1,
    ArrowUp: at - 1,
    Home: 0,
    End: n - 1,
  }
  const to = moves[key]
  return to === undefined ? null : Math.min(n - 1, Math.max(0, to))
}

/** `order` is every building's key in reading order: agents, the harnesses, then services. */
export function useMapSelection(order: readonly string[]) {
  const [picked, setPicked] = useState<string | null>(null)
  const [active, setActive] = useState<string | null>(null)
  const buttons = useRef(new Map<string, SVGGElement>())

  const selected = picked && order.includes(picked) ? picked : null
  // The one building in the tab order: the last one moved to, else the first.
  const current = active && order.includes(active) ? active : (order[0] ?? null)

  const toggle = (key: string) => {
    setActive(key)
    setPicked((was) => (was === key ? null : key))
  }

  const onKey = (event: KeyboardEvent, key: string) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      toggle(key)
      return
    }
    if (event.key === 'Escape') {
      setPicked(null)
      return
    }
    const to = moveTo(event.key, order.indexOf(key), order.length)
    const next = to === null ? undefined : order[to]
    if (next === undefined) return
    event.preventDefault()
    setActive(next)
    buttons.current.get(next)?.focus()
  }

  /** A ref callback that keeps each building's element, so the arrow keys can move focus to it. */
  const register = (key: string) => (el: SVGGElement | null) => {
    if (el) buttons.current.set(key, el)
    else buttons.current.delete(key)
  }

  return { selected, current, toggle, onKey, register, focus: setActive }
}
