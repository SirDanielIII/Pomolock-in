import {useEffect, useRef, useState} from 'react'
import {Check, LoaderCircle} from 'lucide-react'
import PlanningSettings from '../planning/PlanningSettings'
import {suggestGoals, type Plan, type Provider} from '../planning/suggestGoals'
import {usePlanning} from '../planning/usePlanning'
import type {Goal} from './model'

interface PlannerProps {
  draft: string
  minutes: number
  goals: Goal[]
  onAdd: (text: string) => Promise<boolean>
}

export default function Planner(props: PlannerProps) {
  const preferences = usePlanning()
  if (!preferences) return <p role="status">Checking planning settings…</p>
  const {provider, hasKey, endpoint, hasEndpointKey} = preferences
  const needsEndpoint = provider === 'openai' && (!endpoint || (endpoint.requiresKey && !hasEndpointKey))
  if (needsEndpoint || (provider === 'api' && !hasKey)) {
    return <div className="goal-plan"><PlanningSettings/></div>
  }
  return <Suggestions key={[provider, endpoint?.baseUrl, endpoint?.model].join('|')} provider={provider}
    endpoint={endpoint?.baseUrl} {...props}/>
}

function Suggestions({ draft, minutes, goals, onAdd, provider, endpoint }: PlannerProps & {provider:Provider; endpoint?:string}) {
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
    return <div className="goal-plan">
      {plan.notice && <small>{plan.notice}</small>}
      <small>{plan.source} · {index + 1} of {plan.steps.length}</small>
      <strong aria-live="polite">{step}</strong>
      <div>
        <button className="primary" disabled={saving} onClick={async () => {
          setSaving(true)
          if (await onAdd(step)) advance()
          setSaving(false)
        }}>
          <Check size={15} /> Add suggestion
        </button>
        <button className="secondary" disabled={saving} onClick={advance}>Skip</button>
      </div>
    </div>
  }

  const target = draft.trim() || goals.find(goal => !goal.completed)?.text
  return <div className={progress ? 'goal-plan goal-generating' : 'goal-plan'}>
    <div role="status" aria-atomic="true" className="goal-progress">
      {progress && <>
        <LoaderCircle size={22} aria-hidden="true" />
        <span><strong>{progress.title}</strong><small>{progress.detail}</small></span>
      </>}
    </div>
    {progress ? <button className="secondary" onClick={cancel}>Cancel</button> : <>
      <p>{target ? <>Break down “{target}” or get the next step for your list.</> : 'Type a goal above to break it into steps.'}</p>
      <div>
        <button className="secondary" disabled={!target} onClick={() => target && suggest(target)}>Break down goal</button>
        <button className="secondary" disabled={!goals.length} onClick={() => suggest(goals.map(goal => goal.text))}>Suggest next step</button>
      </div>
      <small>{provider === 'openai'
        ? 'Your focus duration and selected goal or goal list go to ' + endpoint + '. The server may use external services.'
        : provider === 'api'
        ? 'Gemini API · Google receives your focus duration and either the selected goal for a breakdown or all listed goals for a next step.'
        : 'Gemini Nano · Goals stay on this device. Chrome may download the model on first use.'}</small>
    </>}
  </div>
}
