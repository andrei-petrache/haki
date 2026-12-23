import type { WeightUnit } from './units'

export default function ProgressPage({ token, unit }: { token: string; unit: WeightUnit }) {
  return <p>{token.length > 0 && unit}</p>
}
