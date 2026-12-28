import { useZoomLine } from './zoomphone.ts'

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

/** Zoom gives no way to hang up from another page, so this small browser add-on presses its buttons for the caller. */
export function CallControlsSetup() {
  const line = useZoomLine()
  if (line.controls || !/Chrome\//.test(navigator.userAgent) || /Android|Mobile/i.test(navigator.userAgent)) return null
  return <details className="soft" style={{fontSize:'0.9em'}}>
    <summary style={{cursor:'pointer'}}>Hang up and use the keypad without the Zoom panel</summary>
    <div className="stack tight" style={{marginTop:8}}>
      <p>Add Omira Call Controls to Chrome or Edge once on each computer. Until then, Hang up opens the Zoom panel.</p>
      <a className="link" href="/omira-call-controls.zip" download>Download Omira Call Controls</a>
      <ol style={{paddingLeft:20}}>
        <li>Right-click the zip, choose Extract All, and keep the new folder. Chrome needs it.</li>
        <li>Open chrome://extensions, or edge://extensions in Edge, and turn on Developer mode.</li>
        <li>Choose Load unpacked and pick the folder that has manifest.json in it.</li>
        <li>Refresh this page when you are not on a call.</li>
      </ol>
      <small>It works only on the Zoom phone inside Omira. It stores nothing and sends nothing.</small>
    </div>
  </details>
}
