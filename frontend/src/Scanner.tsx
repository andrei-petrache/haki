import { useEffect, useEffectEvent, useRef, useState } from 'react'
import Icon from './Icon'
import { describeError } from './api'
import { useI18n } from './i18n/context'

/** The browser's own barcode reader (Chrome on Android); TypeScript does not know it yet. */
type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> }
type DetectorClass = new (options: { formats: string[] }) => Detector
const BarcodeReader = (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector

/**
 * A package's barcode, from the camera where the browser can read one, or
 * typed. The picture stays on the device: only the digits are looked up.
 * onCode throws when there is nothing to log, and what it says shows here.
 */
export default function Scanner({ onCode, onClose }: { onCode: (code: string) => Promise<void>; onClose: () => void }) {
  const { t } = useI18n()
  const dialog = useRef<HTMLDialogElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  // Being looked up, or refused: the camera does not ask for it again
  const asked = useRef<string | null>(null)
  const [camera, setCamera] = useState<'none' | 'starting' | 'on' | 'refused'>(
    BarcodeReader && navigator.mediaDevices ? 'starting' : 'none',
  )
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function look(code: string) {
    if (busy) return
    asked.current = code
    setBusy(true)
    setError(null)
    try {
      await onCode(code)
    } catch (err) {
      setError(describeError(err))
      setBusy(false)
    }
  }
  const seen = useEffectEvent((code: string) => {
    if (code === asked.current || busy) return
    navigator.vibrate?.(60)
    void look(code)
  })

  useEffect(() => {
    const box = dialog.current
    box?.showModal()
    return () => box?.close()
  }, [])

  useEffect(() => {
    if (!BarcodeReader || !navigator.mediaDevices) return
    let gone = false
    let stream: MediaStream | null = null
    let timer = 0
    const reader = new BarcodeReader({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] })
    const read = async () => {
      const picture = video.current
      if (gone || !picture) return
      if (picture.readyState >= 2) {
        const [found] = await reader.detect(picture).catch(() => [])
        if (!gone && found) seen(found.rawValue)
      }
      if (!gone) timer = window.setTimeout(() => void read(), 150)
    }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } }).then(
      (got) => {
        if (gone || !video.current) return got.getTracks().forEach((track) => track.stop())
        stream = got
        video.current.srcObject = got
        void video.current.play().catch(() => {})
        setCamera('on')
        void read()
      },
      () => {
        if (!gone) setCamera('refused')
      },
    )
    return () => {
      gone = true
      window.clearTimeout(timer)
      stream?.getTracks().forEach((track) => track.stop())
    }
  }, [])

  return (
    <dialog ref={dialog} className="scanner" aria-label={t('scan.title')} onCancel={onClose}>
      <div className="scanner-head">
        <h2>{t('scan.title')}</h2>
        <button type="button" className="icon" aria-label={t('scan.close')} onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      {(camera === 'starting' || camera === 'on') && (
        <div className="scanner-view">
          <video ref={video} muted playsInline />
          <span aria-hidden="true" />
        </div>
      )}
      <p className="muted">
        {t(camera === 'none' ? 'scan.noCamera' : camera === 'refused' ? 'scan.refused' : 'scan.aim')}
      </p>
      <div role="status">
        {busy && <p>{t('catalog.searching')}</p>}
        {error && <p className="error">{error}</p>}
      </div>
      <form
        className="scanner-typed"
        onSubmit={(event) => {
          event.preventDefault()
          void look(typed.trim())
        }}
      >
        <label>
          {t('scan.typed')}
          <input inputMode="numeric" autoComplete="off" maxLength={14} value={typed} onChange={(event) => setTyped(event.target.value)} />
        </label>
        <button type="submit" disabled={busy || typed.trim().length < 8}>
          {t('scan.find')}
        </button>
      </form>
    </dialog>
  )
}
