import {headSteady, type Pose, type Reference, type SideTarget} from './pose.ts'
import {hasIrises} from './vertical.ts'

export function sideFor(target: SideTarget) {
    return target.endsWith('Left') ? 'left' : 'right'
}

function rowCenter(base: Reference, target: SideTarget) {
    if (target.startsWith('top')) return base.eyes?.top
    if (target.startsWith('bottom')) return base.eyes?.bottom
    return base
}

export function validSide(pose: Pose, base: Reference, target: SideTarget) {
    const side = sideFor(target)
    const opposite = side === 'left' ? 'right' : 'left'
    const center = rowCenter(base, target)
    return !!center && headSteady(pose, base) && (!hasIrises(center) || hasIrises(pose)) &&
        pose[side] > Math.max(base[side], center[side], pose[opposite]) + .1 &&
        pose.down < center.down + .12 && pose.closed < center.closed + .25
}

const rows = {
    left: ['topLeft', 'middleLeft', 'bottomLeft'],
    right: ['topRight', 'middleRight', 'bottomRight'],
} as const

// Interpolate from the middle of each row to its measured edge. Each iris
// can move differently on a diagonal, so keep their vertical offsets separate.
function rowOffset(pose: Pose, base: Reference, target: SideTarget) {
    const center = rowCenter(base, target)
    const edge = base.eyes?.[target]
    const side = sideFor(target)
    if (!center || !edge || pose.closed > edge.closed + .12) return
    const span = edge[side] - center[side]
    if (span <= .1) return
    const scoreExcess = pose[side] - edge[side] - (center === base ? .04 : .08)
    // Sideways scores can plateau. The dots sit 5% inside the window, so
    // allow a little more than 1/9 of the measured center-to-edge travel.
    const sign = side === 'left' ? 1 : -1
    const travel = sign * ((edge.irisX ?? NaN) - (center.irisX ?? NaN))
    const beyond = sign * ((pose.irisX ?? NaN) - (edge.irisX ?? NaN))
    const margin = travel > 0 ? Math.min(.035, Math.max(.015, .15 * travel)) : .035
    const irisExcess = Number.isFinite(beyond) ? beyond - margin : 0
    const t = Math.min(1, Math.max(0, (pose[side] - center[side]) / span))
    const offset = (key: 'up' | 'down' | 'leftIrisY' | 'rightIrisY') =>
        pose[key] - (center[key] + t * (edge[key] - center[key]))
    const left = offset('leftIrisY'), right = offset('rightIrisY')
    const corner = center !== base && t > .8 && travel > 0 && Math.abs(beyond) <= margin &&
        Math.abs(left) <= .025 && Math.abs(right) <= .025
    return {left, right, height: offset('down') - offset('up') + left + right, scoreExcess, irisExcess, corner}
}

export function onScreenEdge(pose: Pose, base: Reference, vertical: 'Facing screen' | 'Looking down' = 'Facing screen') {
    if (!base.eyes || !headSteady(pose, base) || !hasIrises(pose)) return false
    const side = pose.left > pose.right ? 'left' : 'right'
    // Looking diagonally down can lower the lids farther than reading
    // bottom center. Only a close match to the measured corner can override it.
    if (vertical === 'Looking down') {
        const bottom = rowOffset(pose, base, rows[side][2])
        return !!bottom?.corner && bottom.scoreExcess <= 0 && Math.abs(bottom.height) <= .035
    }
    let previous: ReturnType<typeof rowOffset>
    for (const target of rows[side]) {
        const row = rowOffset(pose, base, target)
        if (row && row.scoreExcess <= 0 && row.irisExcess <= 0 && Math.abs(row.height) <= (row.corner ? .085 : .065) &&
            Math.abs(row.left) <= .05 && Math.abs(row.right) <= .05) return true
        // The lateral boundary can slope between adjacent rows. Compare both
        // irises and both outward limits at the same height, never across a gap.
        if (row && previous && previous.height > 0 && row.height < 0) {
            const t = previous.height / (previous.height - row.height)
            const lerp = (a: number, b: number) => a + t * (b - a)
            if (lerp(previous.scoreExcess, row.scoreExcess) <= 0 && lerp(previous.irisExcess, row.irisExcess) <= 0 &&
                Math.abs(lerp(previous.left, row.left)) <= .05 && Math.abs(lerp(previous.right, row.right)) <= .05) return true
        }
        previous = row
    }
    return false
}
