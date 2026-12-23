import Icon from './Icon'

/** Out of a page inside a tab, at its top. */
export default function BackButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="link back" onClick={onClick}>
      <Icon name="left" />
      {label}
    </button>
  )
}
