/**
 * A building on the Town map as a button: it toggles the selection on click, Enter or Space, moves focus with the
 * arrow keys (the map is one tab stop), and outlines itself when selected or keyboard-focused, along its own
 * silhouette rather than a box.
 */
import type { KeyboardEvent } from 'react'
import { Building } from './Building'
import { pts } from './iso'
import { outlineOf, type Placed } from './layout'

export function MapBuilding({
  placed,
  name,
  isNew,
  unused,
  dimmed,
  selected,
  tabbable,
  onToggle,
  onKey,
  onFocus,
  register,
}: {
  placed: Placed
  /** What it says to a screen reader (`spokenNames`). */
  name: string
  isNew: boolean
  unused: boolean
  dimmed: boolean
  selected: boolean
  /** The one building in the tab order. */
  tabbable: boolean
  onToggle: () => void
  onKey: (event: KeyboardEvent) => void
  onFocus: () => void
  register: (el: SVGGElement | null) => void
}) {
  const outline = pts(outlineOf(placed))
  return (
    <g
      ref={register}
      role="button"
      aria-label={name}
      aria-pressed={selected}
      tabIndex={tabbable ? 0 : -1}
      onClick={onToggle}
      onKeyDown={onKey}
      onFocus={onFocus}
      className="group cursor-pointer focus:outline-none"
    >
      <Building placed={placed} isNew={isNew} unused={unused} dimmed={dimmed} />
      {selected ? (
        <polygon
          points={outline}
          fill="none"
          stroke="var(--foreground)"
          strokeWidth={2}
          strokeLinejoin="round"
        />
      ) : null}
      <polygon
        points={outline}
        fill="none"
        stroke="var(--ring)"
        strokeWidth={2}
        strokeDasharray="4 2"
        className="invisible group-focus-visible:visible"
      />
    </g>
  )
}
