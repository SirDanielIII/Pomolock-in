import type {Pose} from './pose.ts'

function usable(pose: Pose) {
    return !!pose && Number.isFinite(pose.yaw) && Number.isFinite(pose.pitch) &&
        [pose.x, pose.y, pose.left, pose.right].every(value => value >= 0 && value <= 1)
}

// The first reference is the main screen. Require a distinct head turn or
// tilt, so a glance with just the eyes cannot create a new allowed direction.
export function isDistinctMonitor(pose: Pose, existing: Pose[]): boolean {
    return usable(pose) && existing.length > 0 && existing.every(screen =>
        usable(screen) && (Math.abs(pose.yaw - screen.yaw) >= 16 || Math.abs(pose.pitch - screen.pitch) >= 16))
}

// Compare signed angles to each learned screen separately. Looking past one
// screen or turning just as far in the other direction still counts as away.
export function matchesMonitor(pose: Pose, monitor: Pose): boolean {
    return usable(pose) && usable(monitor) &&
        Math.abs(pose.yaw - monitor.yaw) <= 10 && Math.abs(pose.pitch - monitor.pitch) <= 11 &&
        Math.abs(pose.x - monitor.x) <= .12 && Math.abs(pose.y - monitor.y) <= .12 &&
        Math.abs(pose.left - monitor.left) <= .24 && Math.abs(pose.right - monitor.right) <= .24
}
