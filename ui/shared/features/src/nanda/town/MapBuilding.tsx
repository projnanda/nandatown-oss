/**
 * A building on the Town map as a button: it toggles the selection on click, Enter or Space, moves focus with the
 * arrow keys (the map is one tab stop), and outlines itself when selected, along its own silhouette. The keyboard
 * focus ring is drawn above everything by the map (`FocusRing`), so no nearer building or name covers it. Handlers take
 * the building's key, so they stay the same between renders and an unchanged building is not drawn again.
 */
import type { FocusEvent, KeyboardEvent } from 'react'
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
  onBlur,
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
  onToggle: (key: string) => void
  onKey: (event: KeyboardEvent, key: string) => void
  onFocus: (key: string) => void
  onBlur: (event: FocusEvent<Element>) => void
}) {
  const { key } = placed
  return (
    <g
      data-button={key}
      role="button"
      aria-label={name}
      aria-pressed={selected}
      tabIndex={tabbable ? 0 : -1}
      onClick={() => onToggle(key)}
      onKeyDown={(event) => onKey(event, key)}
      onFocus={() => onFocus(key)}
      onBlur={onBlur}
      className="cursor-pointer focus:outline-none"
    >
      <Building placed={placed} isNew={isNew} unused={unused} dimmed={dimmed} />
      {selected ? (
        // The selection is a dark outline, not the pale --accent fill, which would vanish as a stroke on --muted ground.
        <polygon
          points={pts(outlineOf(placed))}
          fill="none"
          stroke="var(--foreground)"
          strokeWidth={2}
          strokeLinejoin="round"
        />
      ) : null}
    </g>
  )
}
