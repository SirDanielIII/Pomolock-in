import test from 'node:test'
import assert from 'node:assert/strict'
import { MAX_GOAL_LENGTH, oldestOpenGoals, saveGoal, updateGoals } from '../../src/goals/model.ts'

test('adds unique goals, edits without losing completion, rejects empty or overlong text and deletes by ID', () => {
  const add = { type: 'add', text: '  Study  ' }
  const goals = updateGoals(updateGoals([], add), add)
  const [{ id }, other] = goals
  assert.notEqual(id, other.id)
  assert.equal(goals[0].text, 'Study')
  assert.equal(goals[0].completed, false)
  const checked = updateGoals(goals, { type: 'toggle', id })
  const edited = updateGoals(checked, { type: 'edit', id, text: 'Study physics ' })
  assert.deepEqual(edited[0], { ...goals[0], text: 'Study physics', completed: true })
  assert.deepEqual(updateGoals(edited, { type: 'edit', id, text: '   ' }), edited)
  assert.deepEqual(updateGoals(edited, { type: 'add', text: 'x'.repeat(MAX_GOAL_LENGTH + 1) }), edited)
  assert.deepEqual(updateGoals(edited, { type: 'delete', id }), [other])
})

test('reorders in either direction and ignores a stale drop target', () => {
  const goals = ['A', 'B', 'C'].map((id, i) => ({ text: id, id, completed: false, addedOrder: i + 1 }))
  const move = (items, id, to) => updateGoals(items, { type: 'move', id, to })
  const moved = move(goals, 'A', 'C')
  assert.deepEqual(moved.map(goal => goal.id), ['B', 'C', 'A'])
  assert.deepEqual(move(moved, 'A', 'B'), goals)
  assert.deepEqual(move(moved, 'A', 'deleted'), moved)
})

test('all unfinished goals retain creation order across moves, edits, deletions and upgrades', () => {
  let goals = ['A', 'B', 'C'].map(id => ({ text:id, id, completed:false }))
  const apply = action => { goals = updateGoals(goals, action) }
  const oldest = () => oldestOpenGoals(goals).map(goal => goal.text)
  apply({type:'add', text:'D'})
  const newest = goals.at(-1).id
  apply({type:'move', id:newest, to:'A'})
  assert.deepEqual(oldest(), ['A','B','C','D'])
  assert.equal(goals[0].id, newest)
  apply({type:'toggle', id:'A'})
  apply({type:'edit', id:'C', text:'Edited'})
  assert.deepEqual(oldest(), ['B','Edited','D'])
  apply({type:'delete', id:'B'})
  apply({type:'add', text:'E'})
  apply({type:'move', id:goals.at(-1).id, to:newest})
  assert.deepEqual(oldest(), ['Edited','D','E'])
  apply({type:'toggle', id:'A'})
  for (const text of ['F','G','H']) apply({type:'add', text})
  assert.deepEqual(oldest(), ['A','Edited','D','E','F','G','H'])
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
