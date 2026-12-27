import {useLayoutEffect} from 'react'
import {useLocalValue} from './storage'
import '@fontsource-variable/dm-sans'
import './base.css'

// Read the preference before the first render so a saved light theme doesn't flash dark.
const initialTheme = await chrome.storage.local.get('theme')
    .then(({theme}) => theme === 'light' ? 'light' : 'dark', () => 'dark')

export function useTheme() {
    const theme = useLocalValue('theme', initialTheme) === 'light' ? 'light' : 'dark'
    useLayoutEffect(() => {
        document.documentElement.dataset.theme = theme
    }, [theme])
    return theme
}
