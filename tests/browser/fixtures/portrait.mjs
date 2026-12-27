import {readFile} from 'node:fs/promises'
import {join} from 'node:path'

// NASA's public-domain astronaut portrait from scikit-image and four 3D poses.
// https://scikit-image.org/docs/stable/api/skimage.data.html#skimage.data.astronaut
// https://raw.githubusercontent.com/scikit-image/scikit-image/v0.24.0/skimage/data/astronaut.png
export const poses = join(import.meta.dirname, 'poses.webp')
export const portrait = join(import.meta.dirname, 'astronaut.png')

export async function usePortrait(page, rotate = false) {
    const file = rotate ? poses : portrait
    const src = 'data:image/' + (rotate ? 'webp' : 'png') + ';base64,' + await readFile(file, 'base64')
    await page.evaluate(async ({src, rotate}) => {
        const image = new Image()
        image.src = src
        await image.decode()
        window.cameraFrames = rotate
            ? await Promise.all([0, 1, 2, 3].map(i => createImageBitmap(image, 224 * i, 0, 224, 224)))
            : [await createImageBitmap(image, 84, 10, 288, 216)]
    }, {src, rotate})
    await installCameraStream(page)
}

export async function installCameraStream(page) {
    await page.evaluate(() => {
        window.pose = 0
        window.defaultCamera = 'portrait'
        navigator.mediaDevices.getUserMedia = async ({video}) => {
            const canvas = document.createElement('canvas')
            canvas.width = window.cameraFrames[0].width
            canvas.height = window.cameraFrames[0].height
            const frames = canvas.getContext('2d')
            const stream = canvas.captureStream(8)
            const [track] = stream.getVideoTracks()
            // Canvas capture assigns a fresh ID to each stream, unlike a real camera.
            const deviceId = video.deviceId?.exact ?? window.defaultCamera
            track.getSettings = () => ({deviceId})
            const loop = setInterval(() => {
                if (track.readyState === 'ended') clearInterval(loop)
                else frames.drawImage(window.cameraFrames[window.pose], 0, 0)
            }, 125)
            return stream
        }
    })
}
