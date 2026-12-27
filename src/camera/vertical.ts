import type {Pose, Reference} from './pose.ts'

type Direction = 'up' | 'down'

export function hasIrises(p: Pose) {
  return Number.isFinite(p.leftIrisY) && Number.isFinite(p.rightIrisY)
}

// The blendshape is already the lower score from the two eyes. Give the
// matching iris movement (in iris diameters) similar weight. A single noisy
// iris cannot increase the score on its own.
export function verticalChange(p: Pose, base: Pose, dir: Direction, irises = hasIrises(p) && hasIrises(base)) {
  const score = p[dir] - base[dir]
  if (!irises) return score
  const sign = dir === 'up' ? -1 : 1
  const shift = Math.min(sign * (p.leftIrisY - base.leftIrisY), sign * (p.rightIrisY - base.rightIrisY))
  return score + 2 * Math.max(0, shift)
}

// Edges can be almost indistinguishable from neutral, especially with a
// small display. The off-screen sample must be distinct from BOTH.
export function verticalRange(base: Pose, dir: Direction, edge: Pose, away: Pose) {
  const irises = hasIrises(base) && hasIrises(edge) && hasIrises(away)
  const safe = Math.max(0, verticalChange(edge, base, dir, irises))
  const outside = verticalChange(away, base, dir, irises)
  if (outside >= .065 && outside - safe >= .035 && away[dir] >= edge[dir] - .025) {
    return {safe, outside, irises}
  }
}

export function headSteady(pose: Pose, base: Pose) {
  return Math.abs(pose.pitch - base.pitch) <= 12 && Math.abs(pose.yaw - base.yaw) <= 12
}

function entryFraction(strict: boolean) {
  return strict ? .4 : .5
}

// Recognize a shallower keyboard glance only when the paired score and
// each iris independently moved past the bottom dot. Side glances distort
// iris height, so leave them and poorly separated samples to the usual rule.
function towardKeyboard(pose: Pose, base: Pose, bottom: Pose, down: Pose, strict: boolean) {
  if (pose.left > bottom.left + .1 || pose.right > bottom.right + .1) return false
  const fraction = strict ? .3 : .35
  const moved = (key: 'down' | 'leftIrisY' | 'rightIrisY', minimum: number) => {
    const edge = Math.max(base[key], bottom[key])
    const span = down[key] - edge
    return span >= minimum && pose[key] - edge >= fraction * span
  }
  return moved('down', .035) && moved('leftIrisY', .02) && moved('rightIrisY', .02)
}

// Only after a confirmed upward look. Express evidence relative to this
// camera's measured top (0) and above-screen gaze (1), not absolute iris Y.
// Returning to the display needs less confirmation than an ambiguous dip.
export function upwardReturn(pose: Pose, base: Reference, strict: boolean) {
  const {top, up} = base.eyes ?? {}
  if (!top || !up || !headSteady(pose, base)) return
  const range = verticalRange(base, 'up', top, up)
  if (!range) return
  const change = verticalChange(pose, base, 'up', range.irises)
  const progress = (change - range.safe) / (range.outside - range.safe)
  if (!Number.isFinite(progress) || progress >= entryFraction(strict)) return
  return progress <= .1 ? 'screen' : 'borderline'
}

export function tunedVertical(pose: Pose, base: Reference, strict: boolean, previous?: string) {
  if (!base.eyes || !headSteady(pose, base)) return
  const {top, up, bottom, down} = base.eyes
  let safe = false
  for (const dir of ['up', 'down'] as const) {
    const edge = dir === 'up' ? top : bottom
    const away = dir === 'up' ? up : down
    const range = edge && away && verticalRange(base, dir, edge, away)
    const change = verticalChange(pose, base, dir, range?.irises)
    if (!range || !Number.isFinite(change)) {
      // A partial profile must not suppress the other direction's fallback.
      if (!Number.isFinite(change) || change > .04) return
      continue
    }
    const label = dir === 'up' ? 'Looking up' : 'Looking down'
    const fraction = previous === label ? .25 : entryFraction(strict)
    if (change >= range.safe + fraction * (range.outside - range.safe)) return label
    if (dir === 'down' && bottom && range.irises && towardKeyboard(pose, base, bottom, down, strict)) return label
    safe = true
  }
  if (safe) return 'Facing screen'
}
