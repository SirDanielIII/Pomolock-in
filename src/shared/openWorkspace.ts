export async function openWorkspace() {
    const url = chrome.runtime.getURL('workspace.html')
    const [existing] = await chrome.tabs.query({url})
    if (existing?.id) {
        await chrome.tabs.update(existing.id, {active: true})
        await chrome.windows.update(existing.windowId, {focused: true})
    } else {
        // A reminder can be the active window. Open the workspace in a normal browser window.
        const normal = await chrome.windows.getLastFocused({windowTypes: ['normal']}).catch(() => null)
        if (normal) await chrome.tabs.create({url, windowId: normal.id})
        else await chrome.windows.create({url, type: 'normal'})
    }
}
