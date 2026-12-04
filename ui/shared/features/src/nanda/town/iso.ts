/**
 * The Town map's isometric grid: tile coordinates (i, j) to SVG points. One tile is 48 × 24 px, the overview village's
 * grid, so the two drawings read alike; the Town keeps its own copy because the village's modules are not public.
 * i runs down-right on screen and j down-left, so screen x is (i - j) and screen y is (i + j). Pure: no JSX.
 */

/** Half a tile's width and height in px. */
export const HW = 24
export const HH = 12

export type Pt = readonly [number, number]

/** A tile corner (i, j) as a point on screen. */
export const P = (i: number, j: number): Pt => [(i - j) * HW, (i + j) * HH]

/** The same point lifted `h` px. */
export const up = (p: Pt, h: number): Pt => [p[0], p[1] - h]

/** The points of a polygon, for an SVG `points` attribute. */
export const pts = (a: readonly Pt[]) =>
  a.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')

/** The ground corners of the box from (i, j), `ni` tiles along i and `nj` along j: back, right, front, left. */
export const ground = (i: number, j: number, ni: number, nj: number): Pt[] => [
  P(i, j),
  P(i + ni, j),
  P(i + ni, j + nj),
  P(i, j + nj),
]

/** The convex hull of points (Andrew's monotone chain), for a building's outline on screen. */
export function hull(points: readonly Pt[]): Pt[] {
  const sorted = points.toSorted((a, b) => a[0] - b[0] || a[1] - b[1])
  const cross = (o: Pt, a: Pt, b: Pt) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  // Keep a point only while the turn to it from the last two kept points is counter-clockwise.
  const half = (list: readonly Pt[]) =>
    list.reduce<Pt[]>((kept, p) => {
      let end = kept.length
      while (end >= 2) {
        const a = kept[end - 2]
        const b = kept[end - 1]
        if (!a || !b || cross(a, b, p) > 0) break
        end -= 1
      }
      return [...kept.slice(0, end), p]
    }, [])
  const lower = half(sorted)
  const upper = half(sorted.toReversed())
  return [...lower.slice(0, -1), ...upper.slice(0, -1)]
}
