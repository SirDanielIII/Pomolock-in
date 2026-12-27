import { playCue } from './audio.ts'
import { showReminder } from './reminders.ts'
import { registerSiteGuard } from './sites.ts'
import { registerTimer } from './timer.ts'
import { initializeCredentials } from '../planning/credentials.ts'

void initializeCredentials().catch(() => console.warn('Could not initialize API key storage.'))
const dispatch = registerTimer(playCue, showReminder)
registerSiteGuard(dispatch)
