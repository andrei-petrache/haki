import { useI18n } from './i18n/context'

/**
 * "Haki estimate" next to values Haki computed itself (a catalog source
 * flagged estimated): not measured, so the user should know (decisions.md).
 */
export function EstimateTag() {
  const { t } = useI18n()
  return <span className="estimate-tag">{t('estimate.tag')}</span>
}

/** What the tag means and what to do when a label says otherwise. */
export function EstimateNote() {
  const { t } = useI18n()
  return <p className="muted small estimate-note">{t('estimate.note')}</p>
}
