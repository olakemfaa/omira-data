// The "Install app" button: in the top bar, in More on phones and on the sign-in page. Gone once the app is installed.
import { useState } from 'react'
import { Download, MonitorDown, Share, SquarePlus, EllipsisVertical } from 'lucide-react'
import { canInstall, install, useInstall } from './install.ts'
import { Button, Dialog } from './ui.tsx'
import { toast } from './lib.ts'

const android = () => /Android/i.test(navigator.userAgent), firefox = () => /Firefox\//.test(navigator.userAgent)

/** What to press on this device when the browser cannot open its own install window. */
export function InstallSteps({ onClose }: { onClose: () => void }) {
  const s = useInstall()
  const L: [typeof Share, string][] = s.iphone
    ? [[Share, 'Open omiradata.com in Safari and press the Share button at the bottom.'], [SquarePlus, 'Scroll down and choose Add to Home Screen.'], [Download, 'Press Add. OMIRA DATA appears on your home screen like any other app.']]
    : android()
      ? [[EllipsisVertical, 'Open omiradata.com in Chrome and press the three dots at the top right.'], [Download, 'Choose Install app or Add to Home screen.'], [SquarePlus, 'Press Install. OMIRA DATA appears with your other apps.']]
      : [[MonitorDown, firefox() ? 'Open omiradata.com in Chrome or Edge. Firefox cannot install apps.' : 'Look at the end of the address bar for the install icon, a small screen with an arrow.'], [Download, 'Press it and choose Install. In Edge it may be under the three dots, Apps, Install this site as an app.'], [SquarePlus, 'OMIRA DATA opens in its own window and gets its own icon in the dock, taskbar or Start menu.']]
  return <Dialog title="Install OMIRA DATA" text="Use it like an app: its own icon, its own window, and pop-up notifications." onClose={onClose} foot={<Button kind="main" onClick={onClose}>Got it</Button>}><ol className="install-steps">{L.map(([I, t], i) => <li key={i}><span><I size={18} /></span><p><b>Step {i + 1}</b>{t}</p></li>)}</ol></Dialog>
}

/** Opens the browser's own install window, or calls `help` when there is none. */
export const installApp = async (help: () => void) => { if (!canInstall()) return help(); if (await install()) toast('OMIRA DATA is installed') }
export function InstallButton({ look = 'top' }: { look?: 'top' | 'tile' | 'link' }) {
  const s = useInstall(), [help, setHelp] = useState(false)
  if (s.installed) return null
  const go = () => void installApp(() => setHelp(true))
  const b = look === 'tile' ? <button className="more-tile install-tile" onClick={go}><i><Download size={20} /></i><span>Install app</span></button>
    : look === 'link' ? <button type="button" className="install-link" onClick={go}><Download size={17} />Install the OMIRA DATA app on this device</button>
    : <button className="install-top" onClick={go} title="Install OMIRA DATA on this device"><Download size={18} /><span>Install app</span></button>
  return <>{b}{help && <InstallSteps onClose={() => setHelp(false)} />}</>
}
