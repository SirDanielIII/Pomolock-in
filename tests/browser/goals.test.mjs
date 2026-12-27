import assert from 'node:assert/strict'
import test from 'node:test'
import {launchExtension} from './fixtures/extension.mjs'

test('popup shows five unfinished goals in creation order and scrolls only the list for more', async t => {
  const {open} = await launchExtension(t)
  const popup = await open('index.html', page => page.setViewportSize({width:376, height:600}))
  const page = await open('workspace.html')
  const draft = page.getByLabel('New goal')
  const goals = popup.getByRole('group', {name:'Unfinished goals'})
  async function checkPopup() {
    const {height, radius, fits} = await popup.locator('.popup').evaluate(el => ({
      height: el.getBoundingClientRect().height,
      radius: getComputedStyle(el).borderRadius,
      fits: el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth &&
        document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth,
    }))
    assert.equal(radius, '0px')
    assert.ok(fits && height <= 600)
    return height
  }
  async function checkRows(expected, visible) {
    const layout = await goals.evaluate(el => {
      const {top, bottom} = el.getBoundingClientRect()
      const rows = [...el.querySelectorAll('.current-goal')]
      const fullyVisible = rows.filter(row => {
        const box = row.getBoundingClientRect()
        return box.top >= top && box.bottom <= bottom
      })
      return {
        all: rows.map(row => row.textContent),
        visible: fullyVisible.map(row => row.textContent),
        scrolls: el.scrollHeight > el.clientHeight,
        horizontalOverflow: el.scrollWidth > el.clientWidth,
      }
    })
    assert.deepEqual(layout, {all:expected, visible, scrolls:expected.length > 5, horizontalOverflow:false})
    await checkPopup()
  }
  const emptyHeight = await checkPopup()
  assert.ok(await goals.isHidden())
  const titles = ['Oldest', 'B', 'C', 'D'.repeat(300), 'E', 'F', 'Newest']
  for (const [index, title] of titles.entries()) {
    await draft.fill(title)
    await draft.press('Enter')
    await goals.getByRole('checkbox', {name:title, exact:true}).waitFor({state:'attached'})
    const added = titles.slice(0, index + 1)
    await checkRows(added, added.slice(0, 5))
  }
  await page.getByRole('button', {name:'Reorder Oldest'}).press('ArrowDown')
  await page.locator('.goals-list li').first().getByText('B', {exact:true}).waitFor()
  await popup.reload()
  await popup.bringToFront()
  await checkRows(titles, titles.slice(0, 5))
  await popup.setViewportSize({width:376, height:510})
  await checkRows(titles, titles.slice(0, 5))
  await popup.setViewportSize({width:376, height:600})
  const workspace = await popup.getByRole('button', {name:'Open workspace'}).boundingBox()
  assert.ok((await goals.boundingBox()).y >= workspace.y + workspace.height)
  await goals.hover()
  await popup.mouse.wheel(0, 600)
  await popup.waitForFunction(() => {
    const list = document.querySelector('.popup-goals')
    return list.scrollTop > 0 && list.scrollTop + list.clientHeight >= list.scrollHeight - 1
  })
  await checkRows(titles, titles.slice(-5))
  assert.deepEqual(await popup.getByRole('button', {name:'Open workspace'}).boundingBox(), workspace)
  for (let i = titles.length - 1; i >= 0; i--) {
    const title = titles[i]
    const checkbox = goals.getByRole('checkbox', {name:title, exact:true})
    await checkbox.click()
    await checkbox.waitFor({state:'detached'})
    await page.getByText(`${titles.length - i}/${titles.length}`, {exact:true}).waitFor()
    if (i) await checkRows(titles.slice(0, i), titles.slice(Math.max(i - 5, 0), i))
  }
  assert.ok(await goals.isHidden())
  assert.equal(await checkPopup(), emptyHeight)
})

test('unavailable Nano leaves planning unconfigured without offering templates', async t => {
  const {open} = await launchExtension(t)
  const page = await open('workspace.html', page =>
    page.addInitScript(() => Object.defineProperty(window, 'LanguageModel', {value:undefined})))
  const button = name => page.getByRole('button', {name, exact:true})
  await button('Plan with AI').click()
  await button('Use Gemini Nano').click()
  const panel = page.getByRole('region', {name:/^Goals/})
  await panel.getByText(/Nano isn’t available in this browser/).waitFor()
  assert.doesNotMatch(await panel.innerText(), /template/i)
  assert.ok(await button('Save preference').isHidden())
  assert.ok(await button('Break down goal').isHidden())
  assert.deepEqual(await page.evaluate(() => chrome.storage.local.get('aiProvider')), {})
})

test('workspace saves goals, supports both reorder controls and reviews Nano suggestions', async t => {
  const {context, open, errors} = await launchExtension(t, {timeout:10_000})
  await context.route(/^https?:\/\//, route => {
    errors.push('Unexpected network request in offline mode')
    return route.abort()
  })
  // Keep this deterministic on machines with Gemini Nano installed or available to download.
  const page = await open('workspace.html', page => page.addInitScript(() => {
    window.planInputs = []
    Object.defineProperty(window, 'LanguageModel', {value:{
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
        destroy() {},
      }),
    }})
  }))

  const panel = page.getByRole('region', { name: /^Goals/ })
  const button = name => panel.getByRole('button', { name, exact: true })
  const draft = panel.getByRole('textbox', { name: 'New goal' })
  const edit = panel.getByRole('textbox', { name: 'Edit goal' })
  const rows = panel.locator('.goals-list').getByRole('listitem')
  async function checkOrder(...expected) {
    await rows.nth(expected.length - 1).getByText(expected.at(-1), { exact: true }).waitFor()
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
  // The checked state updates asynchronously after chrome.storage.local confirms the write.
  await panel.getByRole('checkbox', { name: 'Research' }).click()
  await panel.getByText('1/2', { exact: true }).waitFor()
  assert.equal(await panel.getByRole('checkbox', { name: 'Research' }).isChecked(), true)

  await button('Reorder Research').press('ArrowDown')
  await checkOrder('Draft', 'Research')
  await button('Reorder Research').dragTo(button('Edit Draft'))
  await checkOrder('Research', 'Draft')
  await page.reload()
  await checkOrder('Research', 'Draft')
  assert.equal(await panel.getByRole('checkbox', { name: 'Research' }).isChecked(), true)
  await button('Delete Draft').click()
  await button('Edit Draft').waitFor({ state: 'detached' })
  await checkOrder('Research')

  await button('Plan with AI').click()
  await button('Use Gemini Nano').click()
  await button('Save preference').click()
  const picker = panel.getByRole('combobox', {name: 'Goal to break down'})
  await button('Break down goal').waitFor()
  assert.equal(await page.evaluate(async () => (await chrome.storage.local.get('aiProvider')).aiProvider), 'nano')
  assert.ok(await button('Break down goal').isDisabled())
  assert.ok(await picker.isHidden())
  await draft.fill('Study chemistry')
  assert.deepEqual(await picker.locator('option').allTextContents(), ['[Draft] Study chemistry'])
  assert.ok(await button('Break down goal').isEnabled())
  await button('Break down goal').click()
  await panel.getByText('Review your notes', {exact:true}).waitFor()
  await button('Skip').click()
  const accepted = 'Balance three equations'
  await panel.getByText(accepted, {exact:true}).waitFor()
  await button('Add suggestion').click()
  await checkOrder('Research', accepted)
  await button('Close planner').click()
  await button('Plan with AI').click()
  await button('Suggest next step').click()
  const next = 'Quiz yourself on the equations'
  await panel.getByText(next, {exact:true}).waitFor()
  const [sample, ...requests] = await page.evaluate(() => window.planInputs)
  assert.match(sample, /solar eclipses/)
  assert.deepEqual(requests, ['Study chemistry', ['Research', accepted]])
  await button('Add suggestion').click()
  await checkOrder('Research', accepted, next)
  await page.reload()
  await checkOrder('Research', accepted, next)
})
