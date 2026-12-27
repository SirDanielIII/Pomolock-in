import {useEffect, useRef, useState} from 'react'
import {ArrowLeftRight, Check, LoaderCircle} from 'lucide-react'
import PlanningSettings from '../planning/PlanningSettings'
import {providerNames, suggestGoals, type Plan, type Provider} from '../planning/suggestGoals'
import {usePlanning} from '../planning/usePlanning'
import {canUseKey} from '../planning/credentials'
import type {Goal} from './model'

interface PlannerProps {
  draft: string
  minutes: number
  goals: Goal[]
  openPlanningSettings: () => void
  onAdd: (text: string) => Promise<boolean>
}

export default function Planner({openPlanningSettings, ...props}: PlannerProps) {
  const preferences = usePlanning()
  const [selectedId, setSelectedId] = useState<string>()
  if (!preferences) return <p role="status">Checking planning settings…</p>
  const {provider, geminiStorage, endpoint, endpointStorage} = preferences
  const needsEndpoint = provider === 'openai' && (!endpoint || (endpoint.requiresKey && !canUseKey(endpointStorage)))
  const needsSetup = needsEndpoint || (provider === 'api' && !canUseKey(geminiStorage))
  return <div className="goal-plan">
    <div className="plan-provider">
      <span>{providerNames[provider]}</span>
      <button aria-haspopup="dialog" onClick={openPlanningSettings}>
        <ArrowLeftRight size={14}/> Change provider
      </button>
    </div>
    {needsSetup ? <PlanningSettings/> :
      <Suggestions key={[provider, endpoint?.baseUrl, endpoint?.model].join('|')} provider={provider}
        endpoint={endpoint?.baseUrl} selectedId={selectedId} onSelect={setSelectedId} {...props}/>}
  </div>
}

type SuggestionsProps = Omit<PlannerProps, 'openPlanningSettings'> & {
  provider: Provider
  endpoint?: string
  selectedId?: string
  onSelect: (id: string) => void
}

function Suggestions({draft, minutes, goals, onAdd, provider, endpoint, selectedId, onSelect}: SuggestionsProps) {
  const [progress, setProgress] = useState<{title: string; detail: string}>()
  const [plan, setPlan] = useState<Plan>()
  const [index, setIndex] = useState(0)
  const [saving, setSaving] = useState(false)
  const request = useRef<AbortController | null>(null)

  useEffect(() => () => request.current?.abort(), [])

  function cancel() {
    request.current?.abort()
    setProgress(undefined)
  }

  async function suggest(input: string | string[]) {
    const controller = new AbortController()
    request.current = controller
    const title = Array.isArray(input) ? 'Generating next step…' : 'Generating steps…'
    function report(detail: string) {
      if (!controller.signal.aborted) setProgress({title, detail})
    }
    report('Preparing suggestions…')
    try {
      const result = await suggestGoals(input, minutes, controller.signal, report, provider)
      if (controller.signal.aborted) return
      setIndex(0)
      setPlan(result)
    } catch (error) {
      if (!controller.signal.aborted) throw error
    } finally {
      if (request.current === controller) {
        request.current = null
        setProgress(undefined)
      }
    }
  }

  if (plan && index < plan.steps.length) {
    const step = plan.steps[index]
    const advance = () => setIndex(index + 1)
    return <>
      {plan.notice && <small>{plan.notice}</small>}
      <small>{plan.source} · {index + 1} of {plan.steps.length}</small>
      <strong aria-live="polite">{step}</strong>
      <div className="plan-actions">
        <button className="primary" disabled={saving} onClick={async () => {
          setSaving(true)
          if (await onAdd(step)) advance()
          setSaving(false)
        }}>
          <Check size={15} /> Add suggestion
        </button>
        <button className="secondary" disabled={saving} onClick={advance}>Skip</button>
      </div>
    </>
  }

  const draftText = draft.trim()
  const selected = goals.find(goal => goal.id === selectedId)
    ?? (draftText ? undefined : goals.find(goal => !goal.completed))
  const target = selected?.text ?? draftText
  return <>
    <div role="status" aria-atomic="true" className="goal-progress">
      {progress && <>
        <LoaderCircle size={22} aria-hidden="true" />
        <span><strong>{progress.title}</strong><small>{progress.detail}</small></span>
      </>}
    </div>
    {progress ? <button className="secondary" onClick={cancel}>Cancel</button> : <>
      {draftText || goals.length ? <label className="plan-target">Goal to break down
        <select value={selected?.id ?? ''} title={target} onChange={event => onSelect(event.target.value)}>
          {draftText && <option value="">Draft · {draftText}</option>}
          {!target && <option value="" disabled>Choose a goal</option>}
          {goals.map(goal => <option key={goal.id} value={goal.id}>
            {goal.text}{goal.completed && ' (completed)'}
          </option>)}
        </select>
      </label> : <p>Type a goal above to break it into steps.</p>}
      <div className="plan-actions">
        <button className="primary" disabled={!target} onClick={() => suggest(target)}>Break down goal</button>
        <button className="secondary" disabled={!goals.length} onClick={() => suggest(goals.map(goal => goal.text))}>Suggest next step</button>
      </div>
      <small>{provider === 'openai'
        ? 'Your focus duration and selected goal or goal list go to ' + endpoint + '. The server may use external services.'
        : provider === 'api'
        ? 'Google receives your focus duration and either the selected goal for a breakdown or all listed goals for a next step.'
        : 'Goals stay on this device. Chrome may download the model on first use.'}</small>
    </>}
  </>
}
