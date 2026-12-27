import assert from 'node:assert/strict'
import {launchExtension} from './extension.mjs'

export const fakeKey = 'fake-test-key-for-intercepted-requests-only'
export const cloudStep = 'Sketch a map of the solar system'
export const nextStep = 'Label the inner planets'
export const sample = 'Outline the solar eclipse presentation\nDraw the Moon'
export const nanoStep = 'Read one page about Saturn'

export function completion(text) {
    return {candidates: [{finishReason: 'STOP', content: {parts: [{text}]}}]}
}

export async function openPlanner(t, status = 200) {
    const {context, open, errors} = await launchExtension(t, {
        args: ['--host-resolver-rules=MAP generativelanguage.googleapis.com ~NOTFOUND'],
    })
    const requests = []
    const checks = []
    // Never send even synthetic goals or credentials to an external service.
    await context.route(/^https?:\/\//, route => {
        const request = route.request()
        const url = new URL(request.url())
        if (url.origin !== 'https://generativelanguage.googleapis.com') {
            errors.push('Unexpected request to ' + url.origin)
            return route.abort()
        }
        const prompt = request.postDataJSON().contents[0].parts[0].text
        const call = {url, method: request.method(), headers: request.headers(), body: request.postData()}
        if (prompt.includes('solar eclipses')) {
            checks.push(call)
            return route.fulfill({json: completion(sample)})
        }
        requests.push(call)
        const text = prompt.startsWith('Suggest one new task') ? nextStep : cloudStep + '\nLook up orbital periods'
        return route.fulfill({
            status,
            json: status === 200
                ? completion(text)
                : {error: {message: 'synthetic API failure'}},
        })
    })
    const page = await open('workspace.html', page => page.addInitScript(({step, sample}) => {
        window.nanoStarts = 0
        Object.defineProperty(window, 'LanguageModel', {
            value: {
                availability: async () => 'available',
                create: async () => {
                    window.nanoStarts++
                    return {
                        prompt: async prompt => prompt.includes('solar eclipses') ? sample : step, destroy() {
                        }
                    }
                },
            }
        })
    }, {step: nanoStep, sample}))
    const click = name => page.getByRole('button', {name, exact: true}).click()
    const draft = page.getByLabel('New goal', {exact: true})
    await draft.fill('Unrelated example task')
    await click('Add goal')
    await page.getByRole('button', {name: 'Edit Unrelated example task'}).waitFor()
    await draft.fill('Study astronomy')
    await click('Plan with AI')
    const key = page.getByLabel('Gemini API Key', {exact: true})
    await key.waitFor()
    assert.equal(await key.getAttribute('type'), 'password')
    assert.equal(requests.length, 0)
    assert.equal(checks.length, 0)
    const saveKey = async () => {
        await key.fill(fakeKey)
        await page.getByText('Gemini API passed the planning check.').waitFor()
        assert.equal(checks.length, 1)
        assert.equal(checks[0].headers['x-goog-api-key'], fakeKey)
        assert.doesNotMatch(checks[0].body, /Study astronomy|Unrelated example task/)
        await click('Save key')
        await page.getByRole('button', {name: 'Break down goal'}).waitFor()
        assert.equal(requests.length, 0)
        assert.equal(await page.evaluate(async () => (await chrome.storage.session.get('geminiKey')).geminiKey), fakeKey)
        for (const area of ['sync', 'local']) {
            const persisted = await page.evaluate(name => chrome.storage[name].get(null), area)
            assert.ok(!JSON.stringify(persisted).includes(fakeKey))
        }
    }
    const settings = async () => {
        await click('Settings')
        await click('AI Planning')
    }
    return {page, click, requests, saveKey, settings}
}
