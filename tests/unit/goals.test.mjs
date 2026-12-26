import test from 'node:test'
import assert from 'node:assert/strict'
import { MAX_GOAL_LENGTH, saveGoal, updateGoals } from '../../src/goals/model.ts'

test('adds unique goals, edits without losing completion, rejects empty or overlong text and deletes by ID', () => {
  const add = { type: 'add', text: '  Study  ' }
  const goals = updateGoals(updateGoals([], add), add)
  const [{ id }, other] = goals
  assert.notEqual(id, other.id)
  assert.equal(goals[0].text, 'Study')
  assert.equal(goals[0].completed, false)
  const checked = updateGoals(goals, { type: 'toggle', id })
  const edited = updateGoals(checked, { type: 'edit', id, text: 'Study physics ' })
  assert.deepEqual(edited[0], { id, text: 'Study physics', completed: true })
  assert.deepEqual(updateGoals(edited, { type: 'edit', id, text: '   ' }), edited)
  assert.deepEqual(updateGoals(edited, { type: 'add', text: 'x'.repeat(MAX_GOAL_LENGTH + 1) }), edited)
  assert.deepEqual(updateGoals(edited, { type: 'delete', id }), [other])
})

test('reorders in either direction and ignores a stale drop target', () => {
  const goals = ['A', 'B', 'C'].map(id => ({ text: id, id, completed: false }))
  const move = (items, id, to) => updateGoals(items, { type: 'move', id, to })
  const moved = move(goals, 'A', 'C')
  assert.deepEqual(moved.map(goal => goal.id), ['B', 'C', 'A'])
  assert.deepEqual(move(moved, 'A', 'B'), goals)
  assert.deepEqual(move(moved, 'A', 'deleted'), moved)
})

test('simultaneous saves to local storage preserve both changes', async t => {
  let goals = []
  globalThis.chrome = {
    storage: {
      local: {
        get: async () => ({ goals }),
        async set(data) {
          await new Promise(resolve => setImmediate(resolve))
          goals = data.goals
        },
      },
    },
  }
  t.after(() => { delete globalThis.chrome })
  await Promise.all(['A', 'B'].map(text => saveGoal({ type: 'add', text })))
  assert.deepEqual(goals.map(goal => goal.text), ['A', 'B'])
  await Promise.all([
    saveGoal({ type: 'edit', id: goals[0].id, text: 'Edited' }),
    saveGoal({ type: 'toggle', id: goals[0].id }),
  ])
  assert.equal(goals[0].text, 'Edited')
  assert.equal(goals[0].completed, true)
})
