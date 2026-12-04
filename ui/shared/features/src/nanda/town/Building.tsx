/**
 * One building on the Town map: an agent's house (a pyramid roof), a coding harness's low workshop, or a service's
 * block (taller when it is always on), each in its kind's colours, with a flag when it is new. Drawn from a placed
 * footprint; the faces are split by a card-coloured hairline so the shape reads in dark mode too. A service no agent
 * uses is faint and outlined in dashes, so it is told apart by more than colour; its flag stays at full strength.
 */
import { up, pts, ground, type Pt } from './iso'
import { FOOT, peakOf, type Placed } from './layout'
import { FLAG_HEIGHT, SHAPE } from './shapes'
import { faces, TONES, type Tone } from './tones'
import { DRAWN_BACK } from './tuning'

const SEAM = { stroke: 'var(--card)', strokeWidth: 0.75, strokeLinejoin: 'round' } as const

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

/** A flag on a pole from the building's highest point: "new", in the info colour of the table's New badge. */
function Flag({ from }: { from: Pt }) {
  const [x, y] = from
  const top = y - FLAG_HEIGHT
  return (
    <g data-new="">
      <line x1={x} y1={y} x2={x} y2={top} stroke="var(--foreground)" strokeWidth={1.25} />
      <polygon
        points={pts([
          [x, top],
          [x + 11, top + 3.5],
          [x, top + 7],
        ])}
        style={{ fill: 'var(--info)' }}
      />
    </g>
  )
}

/** The roof's outline in dashes: an unused service, told apart by shape as well as faintness. */
function Dashed({ corners, wall }: { corners: Pt[]; wall: number }) {
  return (
    <polygon
      points={pts(corners.map((p) => up(p, wall)))}
      fill="none"
      stroke="var(--muted-foreground)"
      strokeWidth={1}
      strokeDasharray="3 2"
    />
  )
}

export function Building({
  placed,
  isNew,
  unused,
  dimmed = false,
}: {
  placed: Placed
  isNew: boolean
  /** A service no agent uses (known only once every read is in). */
  unused: boolean
  /** Not part of the current selection: drawn back so the selection stands out. */
  dimmed?: boolean
}) {
  const { tone } = placed
  const corners = ground(placed.i, placed.j, FOOT, FOOT)
  const { wall, roof } = SHAPE[tone]
  return (
    <g
      data-building={placed.key}
      data-tone={tone}
      data-unused={unused ? '' : undefined}
      data-dimmed={dimmed ? '' : undefined}
      opacity={dimmed ? DRAWN_BACK.building : 1}
    >
      <g opacity={unused ? 0.45 : 1}>
        <Box corners={corners} wall={wall} tone={tone} />
        {roof > 0 ? <Roof corners={corners} wall={wall} rise={roof} tone={tone} /> : null}
      </g>
      {unused ? <Dashed corners={corners} wall={wall} /> : null}
      {isNew ? <Flag from={peakOf(placed)} /> : null}
    </g>
  )
}
