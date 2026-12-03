import { useEffect, useState, type RefObject } from 'react'

/**
 * Whether `ref`'s box is narrower than its content, kept current on resize of either. The table primitive's own rule
 * (`shared/ui/src/primitives/table.tsx`), which it keeps private; the Town map's scroll box is a tab stop only while
 * it really scrolls.
 */
export function useOverflowsX(ref: RefObject<HTMLElement | null>): boolean {
  const [overflows, setOverflows] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const check = () => {
      setOverflows(el.scrollWidth > el.clientWidth)
    }
    check()
    if (typeof ResizeObserver !== 'function') return
    const ro = new ResizeObserver(check)
    ro.observe(el)
    if (el.firstElementChild) ro.observe(el.firstElementChild)
    return () => {
      ro.disconnect()
    }
  }, [ref])
  return overflows
}
