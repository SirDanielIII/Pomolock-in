import assert from 'node:assert/strict'
import test from 'node:test'
import {openCamera, finishEarly, startCalibration} from './fixtures/camera.mjs'
import {usePortrait} from './fixtures/portrait.mjs'

test('two calibrated monitor directions only apply in Relaxed and can be cleared', async t => {
  const {page, button, click, status, look} = await openCamera(t)
  await usePortrait(page, true)
  const monitors = page.getByText('3 screens calibrated', {exact:true})

  await click('Start preview')
  await click('Relaxed')
  const dialog = await startCalibration(page, 3)
  // The same simulated person faces the two side displays in turn.
  for (const index of [2, 3]) {
    await dialog.getByRole('heading', {name:'Face Screen ' + index}).waitFor()
    await look(index)
    await dialog.getByRole('heading', {name:'Back to Center'}).waitFor()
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
    assert.equal(await button('Forget extra screens').count(), 0)
    await click('Relaxed')
    await monitors.waitFor()
    await status('Facing screen')
    await look(0)
  }
  await click('Stop preview')
  await page.reload()
  await monitors.waitFor()
  const calibration = () => page.evaluate(async () =>
    (await chrome.storage.local.get('cameraCalibration:portrait'))['cameraCalibration:portrait'])
  const before = await calibration()
  assert.equal(before.monitors.length, 2)
  await click('Forget extra screens')
  await page.getByText('1 screen calibrated', {exact:true}).waitFor()
  await page.reload()
  await page.getByText('1 screen calibrated', {exact:true}).waitFor()
  assert.deepEqual(await calibration(), {...before, monitors:[]})
  assert.equal(await button('Forget extra screens').count(), 0)
  await click('Reset calibration')
  await button('Calibrate').waitFor()
  assert.equal(await calibration(), undefined)
  assert.equal(await page.locator('video').count(), 0)
})
