// Only return to the window that was active at dial time. Never switch tabs,
// restore minimized windows or keep pulling focus during a conversation.
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (sender.id !== chrome.runtime.id || !sender.frameId || sender.origin !== 'https://applications.zoom.us' ||
      !sender.tab?.active || msg !== 'outbound-ringing') return
  const { id, windowId } = sender.tab
  void (async () => {
    const win = await chrome.windows.get(windowId)
    if (win.focused || win.state === 'minimized') return
    const tab = await chrome.tabs.get(id)
    if (!tab.active || tab.windowId !== windowId) return
    const last = await chrome.windows.getLastFocused()
    if (last.id === windowId && !last.focused) await chrome.windows.update(windowId, { focused: true })
  })().catch(() => {}) // A closed tab must never interfere with the phone.
})
