export type Goal = { id: string; text: string; completed: boolean; addedOrder?: number }
export const EMPTY_GOALS: Goal[] = []
export const MAX_GOAL_LENGTH = 300

export type GoalAction =
    | { type: 'add'; text: string }
    | { type: 'edit'; id: string; text: string }
    | { type: 'delete' | 'toggle'; id: string }
    | { type: 'move'; id: string; to: string }

export function oldestOpenGoals(goals: Goal[]) {
    return goals.filter(goal => !goal.completed)
        .sort((a, b) => (a.addedOrder ?? 0) - (b.addedOrder ?? 0))
}

export function updateGoals(goals: Goal[], action: GoalAction): Goal[] {
    switch (action.type) {
        case 'add':
        case 'edit': {
            const text = action.text.trim()
            if (!text || text.length > MAX_GOAL_LENGTH) return goals
            if (action.type === 'add') {
                const addedOrder = goals.reduce((last, goal) => Math.max(last, goal.addedOrder ?? 0), goals.length) + 1
                return [...goals, {id: crypto.randomUUID(), text, completed: false, addedOrder}]
            }
            return goals.map(goal => goal.id === action.id ? {...goal, text} : goal)
        }
        case 'delete':
            return goals.filter(goal => goal.id !== action.id)
        case 'toggle':
            return goals.map(goal => goal.id === action.id ? {...goal, completed: !goal.completed} : goal)
        case 'move': {
            const from = goals.findIndex(goal => goal.id === action.id)
            const to = goals.findIndex(goal => goal.id === action.to)
            if (from === -1 || to === -1 || from === to) return goals
            // Older versions stored only display order. Preserve it before the first move.
            const ordered = goals.map((goal, index) => goal.addedOrder === undefined
                ? {...goal, addedOrder: index + 1} : goal)
            const [moved] = ordered.splice(from, 1)
            ordered.splice(to, 0, moved)
            return ordered
        }
    }
}

const goalsLock = 'pomolock-goals'

async function readGoals() {
    const {goals = []} = await chrome.storage.local.get<{ goals?: Goal[] }>('goals')
    return goals
}

// A planner click can arrive before an edit committed on blur reaches React.
export function readSavedGoals() {
    return navigator.locks.request(goalsLock, {mode: 'shared'}, readGoals)
}

// Serialize read-modify-write across workspace tabs, including edits committed on blur.
export function saveGoal(action: GoalAction) {
    return navigator.locks.request(goalsLock, async () => {
        const goals = await readGoals()
        const next = updateGoals(goals, action)
        if (next !== goals) await chrome.storage.local.set({goals: next})
    })
}
