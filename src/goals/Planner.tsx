import {useState} from 'react'
import {ArrowLeftRight, Check, LoaderCircle} from 'lucide-react'
import {ProviderSettings} from '../planning/settings/PlanningSettings'
import {providerNames, suggestGoals, type Plan, type Provider} from '../planning/suggestGoals'
import {usePlanning, usePlanningRequest} from '../planning/usePlanning'
import {canUseKey} from '../planning/credentials'
import {NanoDetails} from '../planning/settings/NanoSettings'
import {useTabState} from '../shared/useTabState'
import {readSavedGoals, type Goal} from './model'

interface PlannerProps {
    draft: string
    minutes: number
    goals: Goal[]
    openPlanningSettings: () => void
    onAdd: (text: string) => Promise<boolean>
}

export default function Planner({openPlanningSettings, ...props}: PlannerProps) {
    const preferences = usePlanning()
    const [selectedId, setSelectedId] = useTabState('goalTarget', '')
    if (!preferences) return <p role="status">Checking planning settings…</p>
    const {provider, geminiStorage, endpoint, endpointStorage} = preferences
    const needsEndpoint = provider === 'openai' && (!endpoint || (endpoint.requiresKey && !canUseKey(endpointStorage)))
    const needsSetup = !provider || needsEndpoint || (provider === 'api' && !canUseKey(geminiStorage))
    return <div className="goal-plan">
        <div className="plan-provider">
            <span>{provider ? providerNames[provider] : 'Choose a Provider'}</span>
            <button aria-haspopup="dialog" onClick={openPlanningSettings}>
                <ArrowLeftRight size={14}/> Change provider
            </button>
        </div>
        {needsSetup ? <ProviderSettings preferences={preferences}/> :
            <Suggestions key={[provider, endpoint?.baseUrl, endpoint?.model].join('|')} provider={provider}
                         selectedId={selectedId} onSelect={setSelectedId} {...props}/>}
    </div>
}

type SuggestionsProps = Omit<PlannerProps, 'openPlanningSettings'> & {
    provider: Provider
    selectedId: string
    onSelect: (id: string) => void
}

function Suggestions({draft, minutes, goals, onAdd, provider, selectedId, onSelect}: SuggestionsProps) {
    const [progress, setProgress] = useState<{ title: string; detail: string }>()
    const [plan, setPlan] = useTabState<Plan | undefined>('suggestions', undefined)
    const [fallback, setFallback] = useState<{ input: string | string[]; minutes: number; plan: Plan }>()
    const [index, setIndex] = useTabState('suggestionIndex', 0)
    const [saving, setSaving] = useState(false)
    const request = usePlanningRequest()
    const draftText = draft.trim()
    const unfinished = goals.filter(goal => !goal.completed)
    const selected = unfinished.find(goal => goal.id === selectedId)
        ?? (draftText ? undefined : unfinished[0])
    const target = selected?.text ?? draftText

    async function planningInput(next: boolean) {
        if (!next && !selected) return draftText
        const saved = await readSavedGoals()
        if (next) return saved.map(goal => goal.text)
        return saved.find(goal => goal.id === selected?.id && !goal.completed)?.text
    }

    function cancel() {
        request.cancel()
        setProgress(undefined)
    }

    async function suggest(action: 'breakdown' | 'next' | 'retry') {
        const retry = action === 'retry' ? fallback : undefined
        const next = retry ? Array.isArray(retry.input) : action === 'next'
        const duration = retry?.minutes ?? minutes
        setFallback(undefined)
        setPlan(undefined)
        const signal = request.start()
        const title = next ? 'Generating Next Step…' : 'Generating Steps…'

        function report(detail: string) {
            if (!signal.aborted) setProgress({title, detail})
        }

        report('Preparing suggestions…')
        try {
            const input = retry?.input ?? await planningInput(next)
            if (signal.aborted) return
            if (!input?.length) {
                setPlan({steps: [], notice: next ? 'Add a goal to get a next step.' : 'That goal is no longer open. Choose another goal.'})
                return
            }
            const result = await suggestGoals(input, duration, signal, report, retry ? 'nano' : provider,
                !!retry && retry.plan.offerNano !== 'available')
            if (signal.aborted) return
            setIndex(0)
            if (result.offerNano) setFallback({input, minutes: duration, plan: result})
            else setPlan(result)
        } catch {
            if (!signal.aborted) setPlan({steps: [], notice: 'Couldn’t make a plan. Try again or change providers.'})
        } finally {
            if (!signal.aborted) setProgress(undefined)
        }
    }

    if (fallback?.plan.offerNano) {
        const state = fallback.plan.offerNano
        const download = state !== 'available'
        return <>
            {fallback.plan.notice && <small role="status">{fallback.plan.notice}</small>}
            <strong>Use Gemini Nano for This Request?</strong>
            <NanoDetails state={state}/>
            <div className="plan-actions">
                <button className="primary" onClick={() => suggest('retry')}>
                    {download ? 'Download and use Gemini Nano' : 'Use Gemini Nano'}
                </button>
                <button className="secondary" onClick={() => setFallback(undefined)}>Cancel</button>
            </div>
        </>
    }

    if (plan && index < plan.steps.length) {
        const step = plan.steps[index]
        const advance = () => setIndex(index + 1)
        return <>
            <small>{plan.source} · {index + 1} of {plan.steps.length}</small>
            <strong aria-live="polite">{step}</strong>
            <div className="plan-actions">
                <button className="primary" disabled={saving} onClick={async () => {
                    setSaving(true)
                    if (await onAdd(step)) advance()
                    setSaving(false)
                }}>
                    <Check size={15}/> Add suggestion
                </button>
                <button className="secondary" disabled={saving} onClick={advance}>Skip</button>
            </div>
        </>
    }

    return <>
        {plan?.notice && <p role="alert">{plan.notice}</p>}
        <div role="status" aria-atomic="true" className="goal-progress">
            {progress && <>
                <LoaderCircle className="ai-spinner" size={22} aria-hidden="true"/>
                <span><strong>{progress.title}</strong><small>{progress.detail}</small></span>
            </>}
        </div>
        {progress ? <button className="secondary" onClick={cancel}>Cancel</button> : <>
            {target ? <label className="plan-target">Goal to Break Down
                <select value={selected?.id ?? ''} title={target} onChange={event => onSelect(event.target.value)}>
                    {draftText && <option value="">[Draft] {draftText}</option>}
                    {unfinished.map(goal => <option key={goal.id} value={goal.id}>{goal.text}</option>)}
                </select>
            </label> : <p>Type a goal above to break it into steps.</p>}
            <div className="plan-actions">
                <button className="primary" disabled={!target} onClick={() => suggest('breakdown')}>Break down goal</button>
                <button className="secondary" disabled={!goals.length} onClick={() => suggest('next')}>Suggest next step</button>
            </div>
            <small>{provider === 'openai'
                ? 'Your server receives your focus time and selected goal or goal list. It may use external services.'
                : provider === 'api'
                    ? 'Google receives your focus duration and either the selected goal for a breakdown or all listed goals for a next step.'
                    : 'Goals stay on this device.'}</small>
        </>}
    </>
}
