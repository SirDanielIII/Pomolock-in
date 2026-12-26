import {useRef, useState} from 'react'
import {GripVertical, ListChecks, Plus, Sparkles, Trash2, X} from 'lucide-react'
import {useLocalValue} from '../shared/useLocalValue'
import {MAX_GOAL_LENGTH, saveGoal, EMPTY_GOALS} from './model'
import Planner from './Planner'
import './goals.css'

export default function Goals({ minutes }: { minutes: number }) {
  const goals = useLocalValue('goals', EMPTY_GOALS)
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState<string>()
  const [planning, setPlanning] = useState(false)
  const [dropTarget, setDropTarget] = useState<string>()
  const [error, setError] = useState('')
  const adding = useRef<HTMLInputElement>(null)
  const completed = goals.filter(goal => goal.completed).length

  async function save(action: Parameters<typeof saveGoal>[0]) {
    try {
      await saveGoal(action)
      setError('')
      return true
    } catch {
      setError('Couldn’t save that change. Please try again.')
      return false
    }
  }

  return (
    <section className="panel goals" aria-labelledby="goals-heading">
      <div className="goals-header">
        <h2 className="panel-heading" id="goals-heading">
          <ListChecks size={20} /> Goals
          {goals.length > 0 && <span className="goals-count">{completed}/{goals.length}</span>}
        </h2>
        <button className="goals-ai" aria-expanded={planning} onClick={() => setPlanning(!planning)}>
          {planning ? <X size={15} /> : <Sparkles size={15} />} {planning ? 'Close planner' : 'Plan with AI'}
        </button>
      </div>

      <form className="goals-add" onSubmit={async event => {
        event.preventDefault()
        if (!draft.trim()) return
        if (await save({ type: 'add', text: draft })) {
          setDraft(value => value === draft ? '' : value)
          adding.current?.focus()
        }
      }}>
        <input ref={adding} aria-label="New goal" placeholder="Add a goal…" maxLength={MAX_GOAL_LENGTH}
          value={draft} onChange={event => setDraft(event.target.value)} />
        <button className="primary" aria-label="Add goal" title="Add goal" disabled={!draft.trim()}>
          <Plus size={19} />
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {planning && <Planner draft={draft} minutes={minutes} goals={goals} onAdd={text => save({ type: 'add', text })} />}

      {!goals.length && !planning && <div className="goals-empty">
        <svg width="98" height="72" viewBox="0 0 98 72" fill="none" aria-hidden="true">
          <ellipse cx="49" cy="65" rx="32" ry="4" fill="var(--soft)" />
          <rect x="34" y="10" width="42" height="52" rx="6" fill="var(--mint)" transform="rotate(11 55 36)" />
          <g transform="rotate(-8 43 35)" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <rect x="23" y="9" width="42" height="52" rx="6" fill="white" />
            <rect x="36" y="6" width="16" height="7" rx="3" fill="var(--mint)" />
            <path d="M31 23l2 2 5-5m-7 15 2 2 5-5m5-9h14m-14 12h14" />
            <path d="M43 47h8m-20-3h6v6h-6z" opacity=".45" />
          </g>
          <path d="M76 4q0 9-8 9 8 0 8 9 0-9 8-9-8 0-8-9M13 33q0 6-6 6 6 0 6 6 0-6 6-6-6 0-6-6" fill="#efb554" />
        </svg>
        <strong>Start with one small goal</strong>
        <p>What can you finish in {minutes} {minutes === 1 ? 'minute' : 'minutes'}?</p>
      </div>}

      <ul className="goals-list">
        {goals.map(({ id, text, completed }, index) => (
          <li key={id} className={dropTarget === id ? 'goal-target' : ''}
            onDragOver={event => {
              if (!event.dataTransfer.types.includes('application/x-pomolock-goal')) return
              event.preventDefault()
              setDropTarget(id)
            }}
            onDrop={event => {
              event.preventDefault()
              setDropTarget(undefined)
              const from = event.dataTransfer.getData('application/x-pomolock-goal')
              if (from) void save({ type: 'move', id: from, to: id })
            }}>
            <button className="icon-button goal-drag" draggable aria-label={`Reorder ${text}`}
              title="Drag or use the up and down arrow keys"
              aria-keyshortcuts="ArrowUp ArrowDown"
              onDragStart={event => {
                event.dataTransfer.setData('application/x-pomolock-goal', id)
                event.dataTransfer.effectAllowed = 'move'
              }}
              onDragEnd={() => setDropTarget(undefined)}
              onKeyDown={event => {
                if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
                event.preventDefault()
                const target = goals[index + (event.key === 'ArrowUp' ? -1 : 1)]
                if (target) void save({ type: 'move', id, to: target.id })
              }}>
              <GripVertical size={16} />
            </button>
            <input aria-label={text} type="checkbox" checked={completed}
              onChange={() => save({ type: 'toggle', id })} />
            {editing === id ? (
              <input type="text" aria-label="Edit goal" defaultValue={text} maxLength={MAX_GOAL_LENGTH}
                autoFocus onFocus={event => event.target.select()}
                onBlur={event => {
                  if (event.target.value !== text) void save({ type: 'edit', id, text: event.target.value })
                  setEditing(undefined)
                }}
                onKeyDown={event => {
                  if (event.key === 'Escape') event.currentTarget.value = text
                  if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur()
                }} />
            ) : (
              <button className="goal-text" title="Edit goal" aria-label={`Edit ${text}`} onClick={() => setEditing(id)}>
                {text}
              </button>
            )}
            <button className="icon-button goal-delete" title="Delete goal" aria-label={`Delete ${text}`}
              onClick={() => save({ type: 'delete', id })}>
              <Trash2 size={15} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
