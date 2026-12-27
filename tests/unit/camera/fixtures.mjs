import assert from 'node:assert/strict'
import {createSample} from '../../../src/camera/tracking/reference.ts'

export const missing = {faceLandmarks: [], facialTransformationMatrixes: [], faceBlendshapes: []}

/** @type {import('../../../src/camera/tracking/tracker.ts').Sensitivity[]} */
export const sensitivities = ['relaxed', 'balanced', 'strict']

// Unequal scores keep tests sensitive to the weaker eye.
export const down = {eyeLookDownLeft: .7, eyeLookDownRight: .65}
export const closed = {eyeBlinkLeft: .85, eyeBlinkRight: .9}
export const left = {eyeLookOutLeft: .5, eyeLookInRight: .6}
export const right = {eyeLookInLeft: .6, eyeLookOutRight: .5}

export function landmark(x, y) {
    return {x, y, z: 0, visibility: 1}
}

/**
 * Paired scores model both eyes. Use eyes to override individual blendshapes.
 * @returns {import('@mediapipe/tasks-vision').FaceLandmarkerResult}
 */
export function face({x = .5, y = .5, yaw = 0, pitch = 0, up, down, left, right, blink, eyes, gap} = {}) {
    const a = yaw * Math.PI / 180
    const b = pitch * Math.PI / 180
    const {cos, sin} = Math
    const data = [
        cos(a), 0, -sin(a), 0,
        sin(a) * sin(b), cos(b), sin(b) * cos(a), 0,
        sin(a) * cos(b), -sin(b), cos(a) * cos(b), 0,
        0, 0, -30, 1,
    ]
    const scores = {
        eyeLookUpLeft: up, eyeLookUpRight: up, eyeLookDownLeft: down, eyeLookDownRight: down,
        eyeLookOutLeft: left, eyeLookInRight: left, eyeLookInLeft: right, eyeLookOutRight: right,
        eyeBlinkLeft: blink, eyeBlinkRight: blink, ...eyes,
    }
    const categories = Object.entries(scores).filter(([, score]) => score !== undefined)
        .map(([categoryName, score], index) => ({categoryName, score, index, displayName: categoryName}))
    const points = [landmark(.5, .5), landmark(x, y)]
    // Leave landmarks absent for score-only cameras. Gap is in eye widths.
    if (gap !== undefined) {
        for (const [start, end, top, bottom] of [[362, 263, [385, 386, 387], [380, 374, 373]], [33, 133, [158, 159, 160], [153, 145, 144]]]) {
            points[start] = landmark(.3, .5)
            points[end] = landmark(.5, .5)
            for (const i of top) points[i] = landmark(.4, .5 - gap / 10)
            for (const i of bottom) points[i] = landmark(.4, .5 + gap / 10)
        }
    }
    return {
        faceLandmarks: [points],
        facialTransformationMatrixes: [{data, rows: 4, columns: 4}],
        faceBlendshapes: [{categories, headIndex: 0, headName: 'blendshapes'}],
    }
}

export function setIris(points, center, x, y, radius) {
    points[center] = landmark(x, y)
    points[center + 2] = landmark(x, y - radius)
    points[center + 4] = landmark(x, y + radius)
}

// The guide gives users 1.6 seconds to move before it samples their pose.
export function captureSample(target, baseline, frame, {closed, before = frame} = {}) {
    const sample = createSample(target, baseline, closed)
    for (let ms = 0; ms < 4000; ms += 200) {
        const result = sample(ms < 1600 ? before : frame, ms)
        assert.equal(result.done, undefined)
        if (target !== 'monitor') assert.match(result.message, /^Eyes /)
    }
    const result = sample(frame, 4000)
    assert.ok(result.done)
    return result
}
