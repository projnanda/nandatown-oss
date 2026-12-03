/**
 * One building on the Town map: an agent's house (a pyramid roof), a coding harness's low workshop, or a service's
 * block (taller when it is always on), each in its kind's colours, with a flag when it is new. Drawn from a placed
 * footprint; the faces are split by a card-coloured hairline so the shape reads in dark mode too.
 */
import { up, pts, ground, P, type Pt } from './iso'
import { FOOT, type Placed } from './layout'
import { faces, TONES, type Tone } from './tones'

const SEAM = { stroke: 'var(--card)', strokeWidth: 0.75, strokeLinejoin: 'round' } as const

/** Wall heights and roof rise, in px. */
const SHAPE: Record<Tone, { wall: number; roof: number }> = {
  running: { wall: 24, roof: 18 },
  idle: { wall: 24, roof: 18 },
  harness: { wall: 18, roof: 0 },
  server: { wall: 40, roof: 0 },
  app: { wall: 30, roof: 0 },
  'always-on': { wall: 56, roof: 0 },
}

function Box({ corners, wall, tone }: { corners: Pt[]; wall: number; tone: Tone }) {
  const [back, right, front, left] = corners as [Pt, Pt, Pt, Pt]
  const f = faces(TONES[tone])
  const lift = (p: Pt) => up(p, wall)
  return (
    <>
      <polygon
        points={pts([left, front, lift(front), lift(left)])}
        style={{ fill: f.left }}
        {...SEAM}
      />
      <polygon
        points={pts([front, right, lift(right), lift(front)])}
        style={{ fill: f.right }}
        {...SEAM}
      />
      <polygon
        points={pts([back, right, front, left].map(lift))}
        style={{ fill: f.top }}
        {...SEAM}
      />
    </>
  )
}

function Roof({
  corners,
  wall,
  rise,
  tone,
}: {
  corners: Pt[]
  wall: number
  rise: number
  tone: Tone
}) {
  const [, right, front, left] = (corners as [Pt, Pt, Pt, Pt]).map((p) => up(p, wall)) as [
    Pt,
    Pt,
    Pt,
    Pt,
  ]
  const f = faces(TONES[tone])
  return (
    <>
      <polygon
        points={pts([left, front, apexOf(corners, wall, rise)])}
        style={{ fill: f.left }}
        {...SEAM}
      />
      <polygon
        points={pts([front, right, apexOf(corners, wall, rise)])}
        style={{ fill: f.right }}
        {...SEAM}
      />
    </>
  )
}

const apexOf = (corners: Pt[], wall: number, rise: number): Pt => {
  const [back, , front] = corners as [Pt, Pt, Pt, Pt]
  return up([(back[0] + front[0]) / 2, (back[1] + front[1]) / 2], wall + rise)
}

/** A flag on a pole from the building's highest point: "new". */
function Flag({ from }: { from: Pt }) {
  const [x, y] = from
  return (
    <g data-new="">
      <line x1={x} y1={y} x2={x} y2={y - 18} stroke="var(--foreground)" strokeWidth={1.25} />
      <polygon
        points={pts([
          [x, y - 18],
          [x + 11, y - 14.5],
          [x, y - 11],
        ])}
        style={{ fill: 'var(--primary)' }}
      />
    </g>
  )
}

export function Building({
  placed,
  tone,
  isNew,
  faded,
}: {
  placed: Placed
  tone: Tone
  isNew: boolean
  /** A service no agent uses: drawn faint. */
  faded: boolean
}) {
  const corners = ground(placed.i, placed.j, FOOT, FOOT)
  const { wall, roof } = SHAPE[tone]
  const peak =
    roof > 0 ? apexOf(corners, wall, roof) : up(P(placed.i + FOOT / 2, placed.j + FOOT / 2), wall)
  return (
    <g data-building={placed.key} data-tone={tone} opacity={faded ? 0.45 : 1}>
      <Box corners={corners} wall={wall} tone={tone} />
      {roof > 0 ? <Roof corners={corners} wall={wall} rise={roof} tone={tone} /> : null}
      {isNew ? <Flag from={peak} /> : null}
    </g>
  )
}
