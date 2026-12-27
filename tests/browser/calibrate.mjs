export async function startCalibration(page, screens) {
  await page.getByRole('button', {name:'Calibrate', exact:true}).click()
  const dialog = page.getByRole('dialog', {name:'Webcam calibration'})
  if (screens) await dialog.getByRole('radio', {name:screens + ' screens', exact:true}).check()
  await dialog.getByRole('button', {name:'Start calibration'}).click()
  return dialog
}

export async function finishEarly(dialog) {
  await dialog.getByRole('button', {name:'Finish early'}).click()
  await dialog.getByRole('button', {name:'Use calibration'}).click()
  await dialog.waitFor({state:'hidden'})
}

// Use only the neutral pose for tests that exercise the default tracking thresholds.
export async function calibrateMainScreen(page) {
  await finishEarly(await startCalibration(page))
  await page.locator('.calibration-result').waitFor()
}
