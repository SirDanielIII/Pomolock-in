import assert from 'node:assert/strict'
import test from 'node:test'
import {launchExtension} from '../fixtures/extension.mjs'

test('unavailable Nano leaves planning unconfigured and never saves a provider', async t => {
    const {open} = await launchExtension(t)
    const page = await open('workspace.html', page =>
        page.addInitScript(() => Object.defineProperty(window, 'LanguageModel', {value: undefined})))
    const button = name => page.getByRole('button', {name, exact: true})
    await button('Plan with AI').click()
    await button('Use Gemini Nano').click()
    const panel = page.getByRole('region', {name: /^Goals/})
    await panel.getByText(/Nano isn’t available in this browser/).waitFor()
    assert.ok(await button('Save preference').isHidden())
    assert.ok(await button('Break down goal').isHidden())
    assert.deepEqual(await page.evaluate(() => chrome.storage.local.get('aiProvider')), {})
})

test('workspace saves goals, supports both reorder controls and reviews Nano suggestions', async t => {
    const {context, open, errors} = await launchExtension(t, {timeout: 10_000})
    await context.route(/^https?:\/\//, route => {
        errors.push('Unexpected network request in offline mode')
        return route.abort()
    })
    // Keep this deterministic on machines with Gemini Nano installed or available to download.
    const page = await open('workspace.html', page => page.addInitScript(() => {
        window.planInputs = []
        Object.defineProperty(window, 'LanguageModel', {
            value: {
                availability: async () => 'available',
                create: async () => ({
                    async prompt(text) {
                        if (text.includes('solar eclipses')) {
                            window.planInputs.push(text)
                            return 'Outline the eclipse presentation\nDraw the Moon'
                        }
                        const input = JSON.parse(text.split('\n').at(-1))
                        window.planInputs.push(input)
                        if (Array.isArray(input)) return 'Quiz yourself on the equations'
                        return 'Review your notes\nBalance three equations'
                    },
                    destroy() {
                    },
                }),
            }
        })
    }))

    const panel = page.getByRole('region', {name: /^Goals/})
    const button = name => panel.getByRole('button', {name, exact: true})
    const draft = panel.getByRole('textbox', {name: 'New goal'})
    const edit = panel.getByRole('textbox', {name: 'Edit goal'})
    const rows = panel.locator('.goals-list').getByRole('listitem')

    async function checkOrder(...expected) {
        await rows.nth(expected.length - 1).getByText(expected.at(-1), {exact: true}).waitFor()
        assert.deepEqual(await rows.allTextContents(), expected)
    }

    await draft.fill('   ')
    assert.equal(await button('Add goal').isDisabled(), true)
    await draft.fill('Read')
    await draft.press('Enter')
    await button('Edit Read').waitFor()
    await draft.fill('Draft')
    await button('Add goal').click()
    await checkOrder('Read', 'Draft')
    await button('Edit Read').click()
    await edit.fill('Research')
    await edit.press('Enter')
    await button('Edit Research').click()
    await edit.fill('Discard this change')
    await edit.press('Escape')
    await button('Edit Research').waitFor()
    // The checkbox updates after Chrome saves the goal.
    await panel.getByRole('checkbox', {name: 'Research'}).click()
    await panel.getByText('1/2', {exact: true}).waitFor()
    assert.equal(await panel.getByRole('checkbox', {name: 'Research'}).isChecked(), true)

    await button('Reorder Research').press('ArrowDown')
    await checkOrder('Draft', 'Research')
    await button('Reorder Research').dragTo(button('Edit Draft'))
    await checkOrder('Research', 'Draft')
    await page.reload()
    await checkOrder('Research', 'Draft')
    assert.equal(await panel.getByRole('checkbox', {name: 'Research'}).isChecked(), true)
    await button('Delete Draft').click()
    await button('Edit Draft').waitFor({state: 'detached'})
    await checkOrder('Research')

    await button('Plan with AI').click()
    await button('Use Gemini Nano').click()
    await button('Save preference').click()
    const picker = panel.getByRole('combobox', {name: 'Goal to Break Down'})
    await button('Break down goal').waitFor()
    assert.equal(await page.evaluate(async () => (await chrome.storage.local.get('aiProvider')).aiProvider), 'nano')
    assert.ok(await button('Break down goal').isDisabled())
    assert.ok(await picker.isHidden())
    await draft.fill('Study chemistry')
    assert.deepEqual(await picker.locator('option').allTextContents(), ['[Draft] Study chemistry'])
    assert.ok(await button('Break down goal').isEnabled())
    await button('Break down goal').click()
    await panel.getByText('Review your notes', {exact: true}).waitFor()
    await button('Skip').click()
    const accepted = 'Balance three equations'
    await panel.getByText(accepted, {exact: true}).waitFor()
    await button('Add suggestion').click()
    await checkOrder('Research', accepted)
    await button('Close planner').click()
    await button('Plan with AI').click()
    await button('Suggest next step').click()
    const next = 'Quiz yourself on the equations'
    await panel.getByText(next, {exact: true}).waitFor()
    const [sample, ...requests] = await page.evaluate(() => window.planInputs)
    assert.match(sample, /solar eclipses/)
    assert.deepEqual(requests, ['Study chemistry', ['Research', accepted]])
    await button('Add suggestion').click()
    await checkOrder('Research', accepted, next)
    await page.reload()
    await checkOrder('Research', accepted, next)
})
