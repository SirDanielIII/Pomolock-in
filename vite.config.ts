import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'
import {copyFileSync, mkdirSync} from 'node:fs'

export default defineConfig({
    plugins: [
        react(),
        {
            name: 'extension-assets',
            writeBundle({dir}) {
                // Keep the detector offline. Vite collects license texts separately.
                const vision = 'node_modules/@mediapipe/tasks-vision'
                mkdirSync(`${dir}/wasm`, {recursive: true})
                for (const file of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) {
                    copyFileSync(`${vision}/wasm/${file}`, `${dir}/wasm/${file}`)
                }
                copyFileSync(`${vision}/NOTICE`, `${dir}/wasm/NOTICE`)
            },
        },
    ],
    build: {
        target: 'chrome120',
        license: {fileName: 'THIRD-PARTY-NOTICES.md'},
        rolldownOptions: {
            input: {
                index: 'index.html',
                workspace: 'workspace.html',
                detector: 'detector.html',
                reminder: 'reminder.html',
                audio: 'audio.html',
                background: 'src/background/index.ts',
            },
            output: {entryFileNames: '[name].js'},
        },
    },
})
