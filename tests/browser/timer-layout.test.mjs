import assert from 'node:assert/strict'
import test from 'node:test'
import {launchExtension} from './fixtures/extension.mjs'

test('hour digits stay centered without moving the round label in either view', async t => {
  const {open} = await launchExtension(t)
  const views = await Promise.all([
    ['index.html', 376], ['workspace.html', 1280], ['workspace.html', 360],
  ].map(([file, width]) => open(file, page => page.setViewportSize({width, height:800}))))

  async function measure(time) {
    return Promise.all(views.map(async page => {
      await page.getByRole('timer').filter({hasText:time}).waitFor()
      const {phase, digits, round, rowCenter} = await page.locator('.landscape').evaluate(async panel => {
        await document.fonts.ready
        function center(rect) {
          return rect.left + rect.width / 2
        }
        const timer = panel.querySelector('[role=timer]')
        const row = timer.getBoundingClientRect()
        const range = document.createRange()
        range.selectNodeContents(timer)
        return {
          phase: center(panel.querySelector('.phase').getBoundingClientRect()),
          digits: center(range.getBoundingClientRect()),
          rowCenter: row.top + row.height / 2,
          round: panel.querySelector('.round').getBoundingClientRect().toJSON(),
        }
      })
      // Negative letter spacing can shift the text range by half a tracking unit.
      assert.ok(Math.abs(digits - phase) < 2.5)
      assert.ok(Math.abs(round.left + round.width / 2 - phase) < 0.5)
      return {roundTop:round.top, rowCenter}
    }))
  }

  const initial = await measure(/^40:00$/)
  await views[0].getByRole('button', {name:'60 / 15'}).click()
  assert.deepEqual(await measure(/^01:00:00$/), initial)
  await views[0].getByRole('button', {name:'Start focus'}).click()
  assert.deepEqual(await measure(/^59:\d{2}$/), initial)
})
