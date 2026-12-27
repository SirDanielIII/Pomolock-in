import {useEffect, useRef, useState} from 'react'

// Only a user toggle should highlight the panel, not restoring saved settings.
export function usePanelHighlight() {
    const [highlight, setHighlight] = useState(false)
    const timeout = useRef<number | undefined>(undefined)
    useEffect(() => () => clearTimeout(timeout.current), [])

    function showHighlight() {
        clearTimeout(timeout.current)
        setHighlight(true)
        timeout.current = window.setTimeout(() => setHighlight(false), 2000)
    }

    return [highlight, showHighlight] as const
}
