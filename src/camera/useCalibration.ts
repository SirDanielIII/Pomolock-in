import {useEffect, useState} from 'react'
import {readCalibration} from './calibration.ts'
import type {Reference} from './pose.ts'

// The selected input may be "Default camera". Remember the physical ID we
// saw at calibration so the workspace can show its status without opening it.
type CameraChoice = {deviceId:string; cameraId:string}
export const initialCamera = await chrome.storage.local.get<Partial<{calibratedCamera:CameraChoice}>>('calibratedCamera')
  .then(({calibratedCamera: choice}) => typeof choice?.deviceId === 'string' && typeof choice.cameraId === 'string'
    ? choice : undefined, () => undefined)

export function useCalibration(deviceId: string, cameraId: string) {
  const key = 'cameraCalibration:' + cameraId
  const [saved, setSaved] = useState<{key:string; value?:Reference; error?:string}>()
  const [failure, setFailure] = useState<{key:string; message:string}>()

  useEffect(() => {
    let stale = false
    function receive(record: unknown) {
      const value = readCalibration(record)
      setSaved({key, value, error:record !== undefined && !value
        ? 'Saved calibration is unavailable. Using defaults until you calibrate again.' : undefined})
    }
    function changed(changes: Record<string, chrome.storage.StorageChange>) {
      if (!(key in changes)) return
      stale = true
      receive(changes[key].newValue)
      setFailure(undefined)
    }
    chrome.storage.local.onChanged.addListener(changed)
    void chrome.storage.local.get(key).then(result => {
      if (!stale) receive(result[key])
    }, () => {
      if (!stale) setSaved({key, error:'Couldn’t load calibration. Using defaults.'})
    })
    return () => {
      stale = true
      chrome.storage.local.onChanged.removeListener(changed)
    }
  }, [key])

  async function save(reference?: Reference) {
    setFailure(undefined)
    try {
      if (reference) {
        await chrome.storage.local.set({
          [key]: {version:1, ...reference},
          calibratedCamera: {deviceId, cameraId},
        })
      } else {
        const {calibratedCamera} = await chrome.storage.local.get<{calibratedCamera?:CameraChoice}>('calibratedCamera')
        await chrome.storage.local.remove(calibratedCamera?.cameraId === cameraId ? [key, 'calibratedCamera'] : key)
      }
      return true
    } catch {
      setFailure({key, message:reference ? 'Couldn’t save calibration. Please try again.' : 'Couldn’t reset calibration. Please try again.'})
      return false
    }
  }

  // A delayed lookup must never put a different camera's reference in use.
  const current = saved?.key === key ? saved : undefined
  return {baseline:current?.value, save, error:failure?.key === key ? failure.message : current?.error}
}
