import {useCallback, useEffect, useReducer, useState} from 'react'
import {watchStorage} from '../shared/storage.ts'
import {useTabState} from '../shared/useTabState'
import {disconnectedMessage} from './capture.ts'
import {readCalibration} from './tracking/calibration.ts'
import type {Reference} from './tracking/pose.ts'

// The selected input may be "Default camera". Remember the physical ID we
// saw at calibration so the workspace can show its status without opening it.
type CameraChoice = { deviceId: string; cameraId: string }
const initialCamera = await chrome.storage.local.get<{ calibratedCamera?: CameraChoice }>('calibratedCamera')
    .then(({calibratedCamera: choice}) => typeof choice?.deviceId === 'string' && typeof choice.cameraId === 'string'
        ? choice : undefined, () => undefined)

export function useCameraSource(onError: (message: string) => void) {
    const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
    const [deviceId, setDeviceId] = useTabState('cameraDevice', initialCamera?.deviceId ?? '')
    const [defaultCamera, setDefaultCamera] = useState(initialCamera?.deviceId ? undefined : initialCamera?.cameraId)
    const [listError, setListError] = useState(false)
    const [revision, refresh] = useReducer((value: number) => value + 1, 0)

    useEffect(() => {
        navigator.mediaDevices?.addEventListener('devicechange', refresh)
        return () => navigator.mediaDevices?.removeEventListener('devicechange', refresh)
    }, [])

    useEffect(() => {
        // Enumeration never requests permission. Chrome can withhold IDs and names until capture.
        let stale = false
        navigator.mediaDevices?.enumerateDevices().then(list => {
            if (stale) return
            const available = list.filter(item => item.kind === 'videoinput' && item.deviceId)
            setDevices(available)
            setListError(false)
            if (deviceId && !available.some(item => item.deviceId === deviceId) &&
                !list.some(item => item.kind === 'videoinput' && !item.deviceId)) {
                // Never fall back to capturing another device without an explicit restart.
                onError(disconnectedMessage)
                setDeviceId('')
            }
        }, () => {
            if (!stale) setListError(true)
        })
        return () => {
            stale = true
        }
    }, [deviceId, onError, revision, setDeviceId])

    const onReady = useCallback((id: string) => {
        // The live track is authoritative if the system default has changed.
        if (!deviceId) setDefaultCamera(id)
        refresh()
    }, [deviceId])
    const cameraId = deviceId || (defaultCamera ?? devices[0]?.deviceId ?? '')
    const calibration = useCalibration(deviceId, cameraId)
    return {deviceId, setDeviceId, devices, listError, refresh, onReady, ...calibration}
}

function useCalibration(deviceId: string, cameraId: string) {
    const key = 'cameraCalibration:' + cameraId
    const [saved, setSaved] = useState<{ key: string; value?: Reference; error?: string }>()
    const [failure, setFailure] = useState<{ key: string; message: string }>()

    useEffect(() => watchStorage(chrome.storage.local, key, (record, changed) => {
        const value = readCalibration(record)
        setSaved({
            key, value, error: record !== undefined && !value
                ? 'Saved calibration is unavailable. Using defaults until you calibrate again.' : undefined
        })
        if (changed) setFailure(undefined)
    }, () => setSaved({key, error: 'Couldn’t load calibration. Using defaults.'})), [key])

    async function save(reference?: Reference) {
        setFailure(undefined)
        try {
            if (reference) {
                await chrome.storage.local.set({
                    [key]: {version: 1, ...reference},
                    calibratedCamera: {deviceId, cameraId},
                })
            } else {
                const {calibratedCamera} = await chrome.storage.local.get<{ calibratedCamera?: CameraChoice }>('calibratedCamera')
                await chrome.storage.local.remove(calibratedCamera?.cameraId === cameraId ? [key, 'calibratedCamera'] : key)
            }
            return true
        } catch {
            setFailure({key, message: reference ? 'Couldn’t save calibration. Please try again.' : 'Couldn’t reset calibration. Please try again.'})
            return false
        }
    }

    // A delayed lookup must never put a different camera's reference in use.
    const current = saved?.key === key ? saved : undefined
    return {baseline: current?.value, save, calibrationError: failure?.key === key ? failure.message : current?.error}
}
