import assert from 'node:assert/strict'
import test from 'node:test'
import {setImmediate as flush} from 'node:timers/promises'
import {watchCamera, watchFace} from '../../../src/camera/capture.ts'
import {face} from './fixtures.mjs'

function setup(t, {permission, model, deviceId = ''} = {}) {
    const track = new EventTarget()
    track.stop = t.mock.fn()
    track.getSettings = () => ({deviceId})
    const stream = /** @type {MediaStream} */ ({getTracks: () => [track], getVideoTracks: () => [track]})
    const getUserMedia = t.mock.fn(async () => permission ?? stream)
    navigator.mediaDevices = /** @type {MediaDevices} */ ({getUserMedia})
    t.after(() => {
        delete navigator.mediaDevices
    })
    const video = /** @type {HTMLVideoElement} */ ({play: async () => undefined, readyState: 4, currentTime: 1})
    const detector = {detectForVideo: () => face(), close: t.mock.fn()}
    const createDetector = t.mock.fn(async () => model ?? detector)
    const onFrame = t.mock.fn()
    let stopFace

    function onReady() {
        stopFace = watchFace(video, {onFrame, onError, createDetector})
    }

    const onError = t.mock.fn(() => stop())
    const stopCamera = watchCamera(video, {deviceId, onReady, onError})

    function stop() {
        stopCamera()
        stopFace?.()
    }

    t.after(stop)
    return {video, track, stream, detector, createDetector, getUserMedia, onFrame, onError, stop}
}

test('camera samples video only and releases both stream and model on pause', async t => {
    const {video, stream, track, detector, getUserMedia, onFrame, onError, stop} = setup(t, {deviceId: 'external'})
    await flush()
    assert.equal(getUserMedia.mock.calls[0].arguments[0].audio, false)
    assert.deepEqual(getUserMedia.mock.calls[0].arguments[0].video.deviceId, {exact: 'external'})
    assert.equal(video.srcObject, stream)
    assert.deepEqual(onFrame.mock.calls[0].arguments[0], face())
    stop()
    stop()
    assert.equal(video.srcObject, null)
    assert.equal(track.stop.mock.callCount(), 1)
    assert.equal(detector.close.mock.callCount(), 1)
    assert.equal(onError.mock.callCount(), 0)
})

test('permission granted after pause immediately releases the late camera stream', async t => {
    const permission = Promise.withResolvers()
    const {stop, stream, track, createDetector, video} = setup(t, {permission: permission.promise})
    await flush()
    stop()
    permission.resolve(stream)
    await flush()
    assert.equal(track.stop.mock.callCount(), 1)
    assert.equal(video.srcObject, null)
    assert.equal(createDetector.mock.callCount(), 0)
})

test('a model resolving after a break starts is closed without processing frames', async t => {
    const model = Promise.withResolvers()
    const {stop, track, detector, onFrame} = setup(t, {model: model.promise})
    await flush()
    stop()
    assert.equal(track.stop.mock.callCount(), 1)
    model.resolve(detector)
    await flush()
    assert.equal(detector.close.mock.callCount(), 1)
    assert.equal(onFrame.mock.callCount(), 0)
})

test('model load failure releases the camera', async t => {
    const model = Promise.withResolvers()
    const {track, onError} = setup(t, {model: model.promise})
    await flush()
    model.reject(new Error('WASM unavailable'))
    await flush()
    assert.equal(track.stop.mock.callCount(), 1)
    assert.equal(onError.mock.callCount(), 1)
})

test('unplugging the camera clears its preview and closes the detector', async t => {
    const {track, detector, video, onError} = setup(t)
    await flush()
    track.dispatchEvent(new Event('ended'))
    assert.equal(video.srcObject, null)
    assert.equal(detector.close.mock.callCount(), 1)
    assert.match(onError.mock.calls[0].arguments[0], /disconnected/)
})
