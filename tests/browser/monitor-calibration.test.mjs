import assert from 'node:assert/strict'
import test from 'node:test'
import {launchExtension} from './extension.mjs'
import {usePortrait} from './portrait.mjs'

test('two calibrated monitor directions only apply in Relaxed and can be cleared', async t => {
  const {open} = await launchExtension(t, {
    args:['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'], timeout:15_000,
  })
  const page = await open('workspace.html')
  await usePortrait(page, true)
  const button = name => page.getByRole('button', {name, exact:true})
  const click = name => button(name).click()
  const status = name => page.locator('.camera-status').getByText(name, {exact:true}).waitFor()
  const look = index => page.evaluate(index => { window.pose = index }, index)
  const monitors = count => page.getByText(count + '/2 extra monitors', {exact:true}).waitFor()

  await click('Start preview')
  await click('Calibrate')
  await status('Facing screen')
  await click('Tune eyes')
  await click('Cancel calibration')
  await status('Facing screen')
  assert.equal(await button('Add monitor').count(), 0)
  assert.equal(await page.getByText('Eyes tuned', {exact:true}).count(), 0)

  await click('Relaxed')
  await monitors(0)
  assert.equal(await button('Tune eyes').count(), 0)
  // The same simulated person faces the two side displays in turn.
  for (const [index, count] of [[2, 1], [3, 2]]) {
    await click('Add monitor')
    await look(index)
    await monitors(count)
    await status('Facing screen')
  }
  assert.equal(await button('Add monitor').count(), 0)

  // Return to center to avoid reading a stale label from the previous turn.
  for (const [index, mode] of [[3, 'Balanced'], [2, 'Strict']]) {
    await click(mode)
    await status('Looking sideways')
    await look(0)
    await status('Facing screen')
    await look(index)
    await status('Looking sideways')
    await button('Tune eyes').waitFor()
    assert.equal(await button('Add monitor').count(), 0)
    assert.equal(await button('Clear monitors').count(), 0)
    await click('Relaxed')
    await monitors(2)
    await status('Facing screen')
  }
  await click('Clear monitors')
  await monitors(0)
  await button('Add monitor').waitFor()
  assert.equal(await button('Clear monitors').count(), 0)
  await click('Stop preview')
})
