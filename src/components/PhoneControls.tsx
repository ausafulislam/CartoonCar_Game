import { useEffect, useRef } from 'react'
import { ChevronRight, Smartphone, Wifi, X } from 'lucide-react'
import type { PhoneDriver, PhoneStatus } from '../lib/phone'

interface Props {
  driver: PhoneDriver
  status: PhoneStatus
  onClose: () => void
}

export function PhoneButton({ status, onOpen }: { status: PhoneStatus; onOpen: () => void }) {
  const paired = status === 'paired'
  const away = status === 'away'
  return (
    <button type="button" className="side-big-btn phone-entry" onClick={onOpen} aria-label="Phone wheel" aria-haspopup="dialog">
      <Smartphone size={30} />
      <span className="side-big-text" aria-live="polite">
        <span className="side-big-title">{paired || away ? 'P1 PHONE' : 'Phone wheel'}</span>
        <span className="side-big-sub">
          {paired ? 'Connected' : away ? 'Reconnecting…' : status === 'failed' ? 'Try again' : 'Play on the same Wi-Fi'}
        </span>
      </span>
      {paired ? <Wifi size={22} /> : <ChevronRight size={22} />}
    </button>
  )
}

export function PhoneControls({ driver, status, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const invite = status === 'scan' && driver.invite
  const seated = status === 'paired' || status === 'away'
  const close = () => {
    if (!seated) driver.disconnect()
    onClose()
  }
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])

  return (
    <dialog className="modal-card wheel-dialog" ref={dialog} aria-label="Phone wheel" onCancel={close}>
      <div className="modal-ribbon">
        Phone wheel
        <button className="modal-close" type="button" onClick={close} aria-label="Close"><X size={19} /></button>
      </div>
      <div className="modal-body">
        <h2 className="intro-name" role="status">
          {seated ? 'P1 PHONE' : invite ? 'Scan to drive' : status === 'opening' ? 'Connecting…'
            : status === 'failed' ? 'Could not connect' : 'Drive with two thumbs'}
        </h2>
        {invite ? (
          <>
            <img className="wheel-qr" alt="Scan to join as P1" src={'data:image/svg+xml,' + encodeURIComponent(invite.svg)} />
            {invite.code && <strong>{invite.code}</strong>}
            <p className="modal-text">On the same Wi-Fi, scan with your phone camera. Open the link in your browser and tap Play or Skip.</p>
            <a href={invite.url} target="_blank" rel="noreferrer">Open controller</a>
          </>
        ) : seated ? (
          <p className="modal-text">{status === 'away'
            ? 'Reconnecting… Return to the same phone tab. Your seat is reserved for up to 5 minutes. You can keep driving with the keyboard.'
            : 'Connected. Drag the wheel and hold GAS or BRAKE. Tap PAUSE for restart and home.'}</p>
        ) : (
          <p className="modal-text">
            {status === 'failed' && 'Check the local server and close any other pairing tab. '}
            Connect starts a Controller+ server on this computer. Use trusted Wi-Fi only. Anyone with the QR can take the free seat. Scores stay here.
          </p>
        )}
        <div className="result-actions">
          {(status === 'idle' || status === 'failed') && (
            <button type="button" className="big-btn green" onClick={() => driver.connect()}>
              <Wifi size={20} /> {status === 'failed' ? 'Retry' : 'Connect'}
            </button>
          )}
          {seated && (
            <button type="button" className="big-btn red" onClick={() => { driver.disconnect(); onClose() }}>Disconnect</button>
          )}
          <button type="button" className="big-btn neutral" onClick={close}>{seated ? 'Back' : 'Cancel'}</button>
        </div>
      </div>
    </dialog>
  )
}
