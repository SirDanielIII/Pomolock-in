import assert from 'node:assert/strict'
import test from 'node:test'
import {finishEarly, startCalibration} from './calibrate.mjs'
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
  const monitors = page.getByText('3 screens calibrated', {exact:true})

  await click('Start preview')
  await click('Relaxed')
  const dialog = await startCalibration(page, 3)
  // The same simulated person faces the two side displays in turn.
  for (const index of [2, 3]) {
    await dialog.getByRole('heading', {name:'Face screen ' + index}).waitFor()
    await look(index)
    await dialog.getByRole('heading', {name:'Back to center'}).waitFor()
    await look(0)
  }
  await finishEarly(dialog)
  await monitors.waitFor()
  await status('Facing screen')
  assert.equal(await button('Add monitor').count(), 0)

  // Return to center to avoid reading a stale label from the previous turn.
  for (const [index, mode] of [[3, 'Balanced'], [2, 'Strict']]) {
    await click(mode)
    await status('Facing screen')
    await look(index)
    await status('Looking sideways')
    assert.equal(await button('Tune eyes').count(), 0)
    assert.equal(await button('Clear monitors').count(), 0)
    await click('Relaxed')
    await monitors.waitFor()
    await status('Facing screen')
    await look(0)
  }
  await click('Stop preview')
  await page.reload()
  await monitors.waitFor()
  await click('Clear monitors')
  await page.getByText('1 screen calibrated', {exact:true}).waitFor()
  await page.reload()
  await page.getByText('1 screen calibrated', {exact:true}).waitFor()
  assert.equal(await button('Clear monitors').count(), 0)
  assert.equal(await page.locator('video').count(), 0)
})
