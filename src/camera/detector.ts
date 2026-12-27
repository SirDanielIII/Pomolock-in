import {FaceLandmarker, FilesetResolver} from '@mediapipe/tasks-vision'

// This module runs only in detector.html. Its CSP limits MediaPipe, including
// its built-in logging client, to assets packaged with the extension.
async function createDetector() {
    const files = await FilesetResolver.forVisionTasks(chrome.runtime.getURL('wasm'))
    return FaceLandmarker.createFromOptions(files, {
        baseOptions: {modelAssetPath: chrome.runtime.getURL('models/face_landmarker.task')},
        runningMode: 'VIDEO',
        numFaces: 1,
        outputFacialTransformationMatrixes: true,
        outputFaceBlendshapes: true,
    })
}

export type DetectorWindow = Window & { createDetector: typeof createDetector }
Object.assign(window, {createDetector})
