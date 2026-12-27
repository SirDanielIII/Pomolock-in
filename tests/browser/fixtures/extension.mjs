import assert from 'node:assert/strict'
import {mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {chromium} from 'playwright'

const dist = resolve('dist')

// waitForFunction treats a Promise as truthy before the Chrome API resolves.
// Poll the actual result of the asynchronous check instead.
export async function waitForExtension(page, check, {timeout = 8000, polling = 100} = {}) {
    const deadline = Date.now() + timeout
    do {
        const result = await page.evaluate(check)
        if (result) return result
        await wait(polling)
    } while (Date.now() < deadline)
    assert.fail('Timed out waiting for extension state: ' + check)
}

// Each test owns an isolated Chromium profile. Only restart tests need it to
// outlive the first browser process.
export async function launchExtension(t, {args = [], timeout = 8_000, persistent = false, ...options} = {}) {
    const profile = persistent ? await mkdtemp(join(tmpdir(), 'pomolock-test-')) : ''
    const errors = []
    let context
    t.after(async () => {
        try {
            await context?.close()
        } finally {
            if (profile) await rm(profile, {recursive: true, maxRetries: 4})
        }
        assert.deepEqual(errors, [])
    })

    async function launch() {
        context = await chromium.launchPersistentContext(profile, {
            channel: 'chromium', headless: true, ...options,
            args: ['--disable-extensions-except=' + dist, '--load-extension=' + dist, ...args],
        })
        context.setDefaultTimeout(timeout)
        context.on('page', page => page.on('pageerror', error => errors.push(error.message)))
        const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker')

        async function open(file, setup) {
            const page = await context.newPage()
            await setup?.(page)
            await page.goto(new URL(file, worker.url()).href)
            return page
        }

        return {context, worker, open, errors}
    }

    const browser = await launch()
    return {
        ...browser, async restart() {
            await context.close()
            return launch()
        }
    }
}
