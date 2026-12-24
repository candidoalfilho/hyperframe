import {
  MIN_STOCK_LENGTH,
  REBAR_CHOICES,
  REBAR_DEFAULTS,
  STIRRUP_CHOICES,
  STOCK_BAR_LENGTH,
  phiRangeText,
  type RebarElement,
  type RebarSettings,
} from '@hyperframe/engine'
import { useStore } from '../store'
import { OptionalNumberField } from './NumberField'
import { fmt } from './format'

/** Preferências de armadura do projeto (issue #63): bitolas, estribos e comprimento de barra */

const ROWS: { el: RebarElement; label: string }[] = [
  { el: 'beams', label: 'Vigas' },
  { el: 'columns', label: 'Pilares' },
  { el: 'slabs', label: 'Lajes e escadas' },
  { el: 'foundations', label: 'Fundações' },
]

const mm = (phi: number) => fmt(phi * 1000, phi * 1000 === Math.round(phi * 1000) ? 0 : 1)

/** faixa padrão mostrada quando nada foi escolhido (nas fundações varia com o tipo) */
const defaultsOf = (el: RebarElement): readonly number[] =>
  el === 'foundations' ? [0.01, 0.0125, 0.016, 0.02, 0.025] : REBAR_DEFAULTS[el]

/** faixa nova ao trocar um dos limites; o outro acompanha se a ordem inverter */
export function nextRange(
  el: RebarElement,
  cur: { min: number; max: number } | undefined,
  side: 'min' | 'max',
  value: number,
): { min: number; max: number } {
  const def = defaultsOf(el)
  const r = { min: cur?.min ?? def[0], max: cur?.max ?? def[def.length - 1], [side]: value }
  if (r.min > r.max) r[side === 'min' ? 'max' : 'min'] = value
  return r
}

export default function RebarSettingsFields() {
  const rebar = useStore((s) => s.project.settings.rebar)
  const updateSettings = useStore((s) => s.updateSettings)
  const patch = (p: Partial<RebarSettings>) => {
    const next = { ...rebar, ...p }
    for (const k of Object.keys(next) as (keyof RebarSettings)[]) if (next[k] === undefined) delete next[k]
    updateSettings({ rebar: Object.keys(next).length > 0 ? next : undefined })
  }

  const limit = (el: RebarElement, label: string, side: 'min' | 'max') => {
    const r = rebar?.[el]
    return (
      <select
        className="select"
        aria-label={`${label}: ${side === 'min' ? 'menor' : 'maior'} bitola`}
        value={r ? String(r[side]) : ''}
        onChange={(e) => patch({ [el]: e.target.value === '' ? undefined : nextRange(el, r, side, Number(e.target.value)) })}
      >
        <option value="">Padrão</option>
        {REBAR_CHOICES[el].map((phi) => (
          <option key={phi} value={String(phi)}>
            {side === 'min' ? 'de' : 'até'} {mm(phi)} mm
          </option>
        ))}
      </select>
    )
  }
  const stirrup = (key: 'beamStirrup' | 'columnStirrup', label: string) => (
    <div className="field">
      <label className="label">{label}</label>
      <select
        className="select"
        aria-label={label}
        style={{ width: '100%' }}
        value={rebar?.[key] !== undefined ? String(rebar[key]) : ''}
        onChange={(e) => patch({ [key]: e.target.value === '' ? undefined : Number(e.target.value) })}
      >
        <option value="">Automática</option>
        {STIRRUP_CHOICES.map((phi) => (
          <option key={phi} value={String(phi)}>
            {mm(phi)} mm
          </option>
        ))}
      </select>
    </div>
  )

  return (
    <>
      <label className="label">Bitolas longitudinais</label>
      {ROWS.map(({ el, label }) => (
        <div key={el} style={{ display: 'grid', gridTemplateColumns: '110px 1fr 1fr', gap: 8, alignItems: 'center', marginBottom: 6 }}>
          <span style={{ fontSize: 12.5 }}>{label}</span>
          {limit(el, label, 'min')}
          {limit(el, label, 'max')}
        </div>
      ))}
      <div className="faint" style={{ fontSize: 11, margin: '2px 0 10px', lineHeight: 1.45 }}>
        Padrão do programa: vigas {phiRangeText(defaultsOf('beams'))}, pilares {phiRangeText(defaultsOf('columns'))}, lajes{' '}
        {phiRangeText(defaultsOf('slabs'))}, fundações a partir de 10 mm. Se a faixa não resolver uma peça, ela aparece com aviso nos
        resultados. Reservatórios, radier e muros de arrimo seguem os próprios critérios.
      </div>
      <div className="field-row">
        {stirrup('beamStirrup', 'Estribo das vigas')}
        {stirrup('columnStirrup', 'Estribo dos pilares')}
      </div>
      <div className="faint" style={{ fontSize: 11, marginTop: -4, marginBottom: 10, lineHeight: 1.45 }}>
        Os limites da norma continuam valendo: nas vigas, no máximo bw/10 (§18.3.3.2); nos pilares, no mínimo φ/4 da barra
        longitudinal (§18.4.3).
      </div>
      <div className="field-row">
        <div className="field">
          <label className="label">Comprimento máximo da barra (m)</label>
          <OptionalNumberField
            value={rebar?.maxBarLength}
            digits={2}
            min={MIN_STOCK_LENGTH}
            max={STOCK_BAR_LENGTH}
            placeholder={`${STOCK_BAR_LENGTH}`}
            style={{ width: '100%' }}
            onCommit={(v) => patch({ maxBarLength: v })}
          />
        </div>
        <div className="field">
          <label className="label">Comprimento mínimo da barra (m)</label>
          <OptionalNumberField
            value={rebar?.minBarLength}
            digits={2}
            min={0.5}
            max={rebar?.maxBarLength ?? STOCK_BAR_LENGTH}
            placeholder="sem mínimo"
            style={{ width: '100%' }}
            onCommit={(v) => patch({ minBarLength: v })}
          />
        </div>
      </div>
      <div className="faint" style={{ fontSize: 11, marginTop: -4, marginBottom: 10, lineHeight: 1.45 }}>
        Acima do máximo, a barra é emendada por traspasse (§9.5.2). Abaixo do mínimo, a positiva da viga vira uma barra contínua com a
        do vão vizinho, quando as duas têm a mesma quantidade, bitola e altura de viga e o
        total cabe no máximo. Nos pilares, a barra continua sendo de um lance por pavimento.
      </div>
    </>
  )
}
