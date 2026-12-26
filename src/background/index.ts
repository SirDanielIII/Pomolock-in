import { playCue } from './audio.ts'
import { showReminder } from './reminders.ts'
import { registerSiteGuard } from './sites.ts'
import { registerTimer } from './timer.ts'

const dispatch = registerTimer(playCue, showReminder)
registerSiteGuard(dispatch)
