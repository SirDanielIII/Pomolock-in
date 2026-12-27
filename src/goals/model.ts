export type Goal = { id: string; text: string; completed: boolean }
export const EMPTY_GOALS: Goal[] = []
export const MAX_GOAL_LENGTH = 300

export type GoalAction =
  | { type: 'add'; text: string }
  | { type: 'edit'; id: string; text: string }
  | { type: 'delete' | 'toggle'; id: string }
  | { type: 'move'; id: string; to: string }

export function updateGoals(goals: Goal[], action: GoalAction): Goal[] {
  switch (action.type) {
    case 'add':
    case 'edit': {
      const text = action.text.trim()
      if (!text || text.length > MAX_GOAL_LENGTH) return goals
      if (action.type === 'add') {
        return [...goals, { id: crypto.randomUUID(), text, completed: false }]
      }
      return goals.map(goal => goal.id === action.id ? { ...goal, text } : goal)
    }
    case 'delete':
      return goals.filter(goal => goal.id !== action.id)
    case 'toggle':
      return goals.map(goal => goal.id === action.id ? { ...goal, completed: !goal.completed } : goal)
    case 'move': {
      const from = goals.findIndex(goal => goal.id === action.id)
      const to = goals.findIndex(goal => goal.id === action.to)
      if (from === -1 || to === -1 || from === to) return goals
      const ordered = [...goals]
      const [moved] = ordered.splice(from, 1)
      ordered.splice(to, 0, moved)
      return ordered
    }
  }
}

// Serialize read-modify-write across workspace tabs, including edits committed on blur.
export function saveGoal(action: GoalAction) {
  return navigator.locks.request('pomolock-goals', async () => {
    const { goals = [] } = await chrome.storage.local.get<{ goals?: Goal[] }>('goals')
    const next = updateGoals(goals, action)
    if (next !== goals) await chrome.storage.local.set({ goals: next })
  })
}
