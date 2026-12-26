export function DialerHelper() {
  if (!/Windows/i.test(navigator.userAgent)) return null
  return <details className="soft" style={{fontSize:'0.9em'}}>
    <summary style={{cursor:'pointer'}}>Keep Omira in front on Windows</summary>
    <div className="stack tight" style={{marginTop:8}}>
      <p>Install once for your Windows account. The helper returns you to Omira if Zoom takes over during a dial. Keep Zoom signed in for audio.</p>
      <a className="link" href="/omira-dialer-helper.zip" download>Download Windows helper</a>
      <p>Extract all files, then run Install.cmd. In the tray menu, choose “Run a no-call check”. You can pause it or choose “Start when I sign in” there.</p>
      <small>Chrome or Edge on 64-bit Windows. The helper only manages windows. Phone controls depend on your connection.</small>
    </div>
  </details>
}
