import {useRef, useState} from 'react'
import {GripVertical, ListChecks, Plus, Sparkles, Trash2, X} from 'lucide-react'
import {useLocalValue} from '../shared/storage'
import {useTabState} from '../shared/useTabState'
import {MAX_GOAL_LENGTH, saveGoal, EMPTY_GOALS, type GoalAction} from './model'
import Planner from './Planner'
import './goals.css'

const goalDragType = 'application/x-pomolock-goal'

export default function Goals({minutes, openPlanningSettings}: { minutes: number; openPlanningSettings: () => void }) {
    const goals = useLocalValue('goals', EMPTY_GOALS)
    const [draft, setDraft] = useTabState('goalDraft', '')
    const [editing, setEditing] = useTabState<{ id: string; original: string; value: string } | undefined>('goalEdit', undefined)
    const [planning, setPlanning] = useTabState('planner', false)
    const [dropTarget, setDropTarget] = useState<string>()
    const [error, setError] = useState('')
    const adding = useRef<HTMLInputElement>(null)
    const completed = goals.filter(goal => goal.completed).length

    async function save(action: GoalAction) {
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
                    <ListChecks size={20}/> Goals
                    {goals.length > 0 && <span className="goals-count">{completed}/{goals.length}</span>}
                </h2>
                <button className="goals-ai" aria-expanded={planning} onClick={() => setPlanning(!planning)}>
                    {planning ? <X size={15}/> : <Sparkles size={15}/>} {planning ? 'Close planner' : 'Plan with AI'}
                </button>
            </div>

            <form className="goals-add" onSubmit={async event => {
                event.preventDefault()
                if (!draft.trim()) return
                if (await save({type: 'add', text: draft})) {
                    setDraft(value => value === draft ? '' : value)
                    adding.current?.focus()
                }
            }}>
                <input ref={adding} aria-label="New goal" placeholder="Add a goal…" maxLength={MAX_GOAL_LENGTH}
                       value={draft} onChange={event => setDraft(event.target.value)}/>
                <button className="primary" aria-label="Add goal" title="Add goal" disabled={!draft.trim()}>
                    <Plus size={19}/>
                </button>
            </form>
            {error && <p role="alert">{error}</p>}
            {planning && <Planner draft={draft} minutes={minutes} goals={goals} openPlanningSettings={openPlanningSettings}
                                  onAdd={text => save({type: 'add', text})}/>}

            {!goals.length && !planning && <div className="goals-empty">
                <svg width="98" height="72" viewBox="0 0 98 72" fill="none" shapeRendering="geometricPrecision" aria-hidden="true">
                    <ellipse cx="49" cy="65" rx="32" ry="4" fill="var(--soft)"/>
                    <rect x="34" y="10" width="42" height="52" rx="6" fill="var(--mint)" transform="rotate(11 55 36)"/>
                    <g transform="rotate(-8 43 35)" fill="currentColor">
                        <g stroke="currentColor" strokeWidth="1.7">
                            <rect x="23" y="9" width="42" height="52" rx="6" fill="var(--field)"/>
                            <rect x="36" y="6" width="16" height="7" rx="3" fill="var(--mint)"/>
                        </g>
                        {[23, 35].map(y => <g key={y} transform={`translate(31 ${y})`}>
                            <path d="M-.7.7A1 1 0 0 1 .7-.7L2 .6 6.3-3.7A1 1 0 0 1 7.7-2.3L2.7 2.7Q2 3.4 1.3 2.7Z"/>
                            <rect x="11" y="-1" width="16" height="2" rx="1"/>
                        </g>)}
                        <g opacity=".5">
                            <rect x="31" y="44" width="6" height="6" rx="1" fill="none" stroke="currentColor" strokeWidth="1.6"/>
                            <rect x="42" y="46" width="10" height="2" rx="1"/>
                        </g>
                    </g>
                    <path d="M76 5Q77 12 84 13Q77 14 76 21Q75 14 68 13Q75 12 76 5ZM13 34Q14 38 18 39Q14 40 13 44Q12 40 8 39Q12 38 13 34Z"
                          fill="#efb554" stroke="#efb554" strokeLinejoin="round"/>
                </svg>
                <strong>Start with One Small Goal</strong>
                <p>What can you finish in {minutes} {minutes === 1 ? 'minute' : 'minutes'}?</p>
            </div>}

            <ul className="goals-list">
                {goals.map(({id, text, completed}, index) => (
                    <li key={id} className={dropTarget === id ? 'goal-target' : ''}
                        onDragOver={event => {
                            if (!event.dataTransfer.types.includes(goalDragType)) return
                            event.preventDefault()
                            setDropTarget(id)
                        }}
                        onDrop={event => {
                            event.preventDefault()
                            setDropTarget(undefined)
                            const from = event.dataTransfer.getData(goalDragType)
                            if (from) void save({type: 'move', id: from, to: id})
                        }}>
                        <button className="icon-button goal-drag" draggable aria-label={`Reorder ${text}`}
                                title="Drag or use the up and down arrow keys"
                                aria-keyshortcuts="ArrowUp ArrowDown"
                                onDragStart={event => {
                                    event.dataTransfer.setData(goalDragType, id)
                                    event.dataTransfer.effectAllowed = 'move'
                                }}
                                onDragEnd={() => setDropTarget(undefined)}
                                onKeyDown={event => {
                                    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
                                    event.preventDefault()
                                    const target = goals[index + (event.key === 'ArrowUp' ? -1 : 1)]
                                    if (target) void save({type: 'move', id, to: target.id})
                                }}>
                            <GripVertical size={16}/>
                        </button>
                        <input aria-label={text} type="checkbox" checked={completed}
                               onChange={() => save({type: 'toggle', id})}/>
                        {editing?.id === id ? (
                            <input type="text" aria-label="Edit goal" defaultValue={editing.value} maxLength={MAX_GOAL_LENGTH}
                                   onChange={event => setEditing({...editing, value: event.target.value})}
                                   autoFocus onFocus={event => event.target.select()}
                                   onBlur={event => {
                                       // An untouched editor must not undo a rename from another tab.
                                       const value = event.target.value.trim()
                                       if (value && value !== editing.original) void save({type: 'edit', id, text: value})
                                       setEditing(undefined)
                                   }}
                                   onKeyDown={event => {
                                       if (event.key === 'Escape') event.currentTarget.value = editing.original
                                       if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur()
                                   }}/>
                        ) : (
                            <button className="goal-text" title="Edit goal" aria-label={`Edit ${text}`} onClick={() => setEditing({id, original: text, value: text})}>
                                {text}
                            </button>
                        )}
                        <button className="icon-button goal-delete" title="Delete goal" aria-label={`Delete ${text}`}
                                onClick={() => save({type: 'delete', id})}>
                            <Trash2 size={15}/>
                        </button>
                    </li>
                ))}
            </ul>
        </section>
    )
}
