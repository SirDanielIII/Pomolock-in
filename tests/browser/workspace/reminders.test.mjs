import assert from 'node:assert/strict'
import test from 'node:test'
import {launchExtension} from '../fixtures/extension.mjs'

async function setup(t) {
    const {context, open} = await launchExtension(t)
    const page = await open('workspace.html')
    await page.evaluate(() => chrome.storage.local.set({muted: true}))
    const send = action => page.evaluate(action => chrome.runtime.sendMessage({action}), action)
    const popup = async () => {
        const reminder = await context.waitForEvent('page')
        await reminder.waitForURL('**/reminder.html')
        assert.equal(await reminder.evaluate(async () => (await chrome.windows.getCurrent()).type), 'popup')
        return reminder
    }
    return {page, context, send, popup}
}

test('automatic phase reminders reuse one popup, including when muted, and manual controls clear it', async t => {
    const {page, context, send, popup} = await setup(t)
    await page.evaluate(() => chrome.runtime.sendMessage({action: 'configure', workDuration: 2, breakDuration: 2, loops: 1}))
    const opening = popup()
    await send('start')
    const reminder = await opening
    await reminder.getByRole('heading', {name: 'Time for a Break'}).waitFor()
    await reminder.getByRole('heading', {name: 'Session Complete'}).waitFor()
    assert.equal(context.pages().filter(p => p.url().endsWith('/reminder.html')).length, 1)
    const closed = reminder.waitForEvent('close')
    await send('start')
    await closed
    await send('skip')
    await send('stop')
    assert.equal(context.pages().filter(p => p.url().endsWith('/reminder.html')).length, 0)
})

test('camera reminders, site pauses and goal mismatches show a dismissible window with workspace access', async t => {
    const {page, context, send, popup} = await setup(t)
    await context.route(/^https?:/, route => route.fulfill({contentType: 'text/html', body: '<title>Sports</title>'}))
    await page.getByLabel('New goal').fill('Study history')
    await page.getByRole('button', {name: 'Add goal'}).click()
    await page.getByText('Manage Sites').click()
    await page.getByRole('button', {name: 'Streaming', exact: true}).click()
    await page.getByRole('checkbox', {name: /Remind me when/}).check()
    await page.getByRole('textbox', {name: 'Always Allow'}).fill('music.youtube.com')
    await page.getByRole('switch', {name: 'Site Reminders'}).click()
    await send('start')
    await page.getByRole('button', {name: 'Settings'}).click()
    await page.getByRole('button', {name: 'Reminders', exact: true}).click()
    const away = popup()
    await send('away')
    const alert = await away
    await alert.getByRole('heading', {name: 'Still There?'}).waitFor()
    // Closing on keydown destroys the popup before a keyup can be delivered.
    await Promise.all([alert.waitForEvent('close'), alert.keyboard.down('Escape')])
    await page.getByRole('button', {name: 'Reminders', pressed: true}).waitFor()
    await page.getByRole('button', {name: 'Close settings'}).click()
    await page.locator('.guard details[open]').waitFor()

    const site = await context.newPage()
    const check = popup()
    await site.goto('https://example.org/')
    const goal = await check
    await goal.getByText('Quick Focus Check').waitFor()
    assert.equal(site.isClosed(), false)
    assert.equal((await send('get')).timer.timerRunning, true)
    await Promise.all([goal.waitForEvent('close'), goal.getByText('Dismiss').click()])
    await site.bringToFront()
    await site.goto('https://music.youtube.com/')
    assert.equal((await send('get')).timer.timerRunning, true)
    const pause = popup()
    // An absolute DNS name must match the preset with or without its final dot.
    await Promise.all([site.waitForEvent('close'), site.goto('https://www.twitch.tv./', {waitUntil: 'commit'})])
    const paused = await pause
    await paused.getByRole('heading', {name: 'Focus Paused'}).waitFor()
    const {timer} = await send('get')
    assert.equal(timer.timerRunning, false)
    assert.equal(timer.stats.distractions, 1)
    await Promise.all([paused.waitForEvent('close'), paused.getByText('Open workspace').click()])
    assert.equal(context.pages().filter(tab => tab.url() === page.url()).length, 1)
    assert.ok(await page.evaluate(async () => (await chrome.tabs.getCurrent()).active))
})
