import { useState, type CSSProperties } from 'react'
import { OCCUPANCY_OPTIONS, type FireParams, type OccupancyGroup, type TRRF } from '@hyperframe/engine'
import { OptionalNumberField } from './NumberField'
import { fmt } from './format'

/**
 * Configuração do TRRF (issue #31): automático (tabela), manual (informado
 * pelo engenheiro, por edificação ou por grupo de elementos) ou edificação
 * isenta — com a norma, o dispositivo e a justificativa que vão ao memorial.
 */

export type FireMode = 'automatico' | 'manual' | 'isento'

const TRRF_VALUES: TRRF[] = [30, 60, 90, 120, 180]

/** normas e regulamentações mais usadas (o campo aceita qualquer texto) */
export const FIRE_REGULATIONS = [
  'ABNT NBR 14432:2001',
  'IT 08 — CBPMESP (SP)',
  'NPT 008 — CBM/PR',
  'NT 08 — CBMMS',
  'IN 14 — CBMSC',
  'IT 06 — CBMMG',
  'NT 08 — CBMGO',
]

export function fireModeOf(fire: Pick<FireParams, 'exempt' | 'trrf'>): FireMode {
  return fire.exempt ? 'isento' : fire.trrf === 'auto' ? 'automatico' : 'manual'
}

/**
 * Troca o critério. Para o manual, o TRRF começa preenchido com a sugestão da
 * tabela; a isenção guarda o TRRF que estava, para quando for desfeita.
 */
export function withFireMode(fire: FireParams, mode: FireMode, trrfSuggested: TRRF): FireParams {
  if (mode === 'isento') return { ...fire, exempt: true }
  if (mode === 'automatico') return { ...fire, exempt: false, trrf: 'auto' }
  return { ...fire, exempt: false, trrf: fire.trrf === 'auto' ? trrfSuggested : fire.trrf }
}

/** o que falta registrar para a decisão ficar documentada (vazio = nada) */
export function fireRecordGaps(fire: FireParams, trrfSuggested: number): string[] {
  const mode = fireModeOf(fire)
  const has = (t?: string) => !!t && t.trim() !== ''
  const out: string[] = []
  if (mode === 'isento') {
    if (!has(fire.regulation) && !has(fire.basisItem)) out.push('a norma ou regulamentação e o item que fundamentam a isenção')
    if (!has(fire.justification)) out.push('a justificativa da isenção')
  }
  if (mode === 'manual') {
    const lowest = Math.min(
      fire.trrf as number,
      fire.byKind?.viga ?? Infinity,
      fire.byKind?.pilar ?? Infinity,
      fire.byKind?.laje ?? Infinity,
    )
    if (lowest < trrfSuggested && !has(fire.justification)) out.push('a justificativa do TRRF menor que o da tabela')
  }
  return out
}

/** campo de texto que só grava ao sair (não refaz o projeto a cada tecla) */
function CommitText({
  value,
  onCommit,
  placeholder,
  disabled,
  list,
  ariaLabel,
  multiline,
}: {
  value: string
  onCommit: (v: string) => void
  placeholder?: string
  disabled?: boolean
  list?: string
  ariaLabel: string
  multiline?: boolean
}) {
  const [text, setText] = useState<string | null>(null)
  const commit = () => {
    if (text !== null && text !== value) onCommit(text)
    setText(null)
  }
  const common = {
    className: 'input',
    'aria-label': ariaLabel,
    placeholder,
    disabled,
    value: text ?? value,
    onBlur: commit,
  }
  const style: CSSProperties = { width: '100%' }
  return multiline ? (
    <textarea {...common} rows={3} style={{ ...style, height: 'auto', padding: '6px 8px', resize: 'vertical', lineHeight: 1.4 }} onChange={(e) => setText(e.target.value)} />
  ) : (
    <input {...common} list={list} style={style} onChange={(e) => setText(e.target.value)} />
  )
}

export default function FireSettings({
  fire,
  trrfSuggested,
  heightClass,
  buildingHeight,
  stories,
  estimatedArea,
  onChange,
}: {
  fire: FireParams
  /** TRRF da tabela para a ocupação e a altura atuais */
  trrfSuggested: TRRF
  heightClass: string
  buildingHeight: number
  stories: number
  /** área somada das lajes, m² */
  estimatedArea: number
  onChange: (fire: FireParams) => void
}) {
  const mode = fireModeOf(fire)
  const dis = !fire.enabled
  const gaps = fireRecordGaps(fire, trrfSuggested)
  const setKind = (kind: 'viga' | 'pilar' | 'laje', v: string) => {
    const byKind = { ...fire.byKind }
    if (v === '') delete byKind[kind]
    else byKind[kind] = Number(v) as TRRF
    onChange({ ...fire, byKind: Object.keys(byKind).length > 0 ? byKind : undefined })
  }
  const radio = { display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 12.5, padding: '3px 0', cursor: dis ? 'default' : 'pointer' } as const

  return (
    <div style={{ opacity: dis ? 0.5 : 1 }} data-testid="fire-settings">
      <div className="field-row">
        <div className="field">
          <label className="label">Ocupação</label>
          <select
            className="select"
            aria-label="Ocupação"
            style={{ width: '100%' }}
            disabled={dis}
            value={fire.occupancy}
            onChange={(e) => onChange({ ...fire, occupancy: e.target.value as OccupancyGroup })}
          >
            {OCCUPANCY_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="label">Norma / regulamentação adotada</label>
          <CommitText
            ariaLabel="Norma ou regulamentação adotada"
            value={fire.regulation ?? ''}
            placeholder="ABNT NBR 14432:2001"
            list="fire-regulations"
            disabled={dis}
            onCommit={(v) => onChange({ ...fire, regulation: v.trim() || undefined })}
          />
          <datalist id="fire-regulations">
            {FIRE_REGULATIONS.map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
        </div>
      </div>

      <div className="field-row">
        <div className="field">
          <label className="label">Área construída (m²) — vazio = soma das lajes</label>
          <OptionalNumberField
            value={fire.builtArea}
            digits={0}
            min={1}
            disabled={dis}
            placeholder={`estimada: ${fmt(estimatedArea, 0)} m²`}
            style={{ width: '100%' }}
            onCommit={(v) => onChange({ ...fire, builtArea: v })}
          />
        </div>
        <div className="field">
          <label className="label">Carga de incêndio específica (MJ/m²)</label>
          <OptionalNumberField
            value={fire.fireLoad}
            digits={0}
            min={1}
            disabled={dis}
            placeholder="não informada"
            style={{ width: '100%' }}
            onCommit={(v) => onChange({ ...fire, fireLoad: v })}
          />
        </div>
      </div>
      <div className="faint" style={{ fontSize: 11, margin: '-4px 0 10px' }}>
        Dados da edificação que vão ao memorial: altura {fmt(buildingHeight, 2)} m — classe {heightClass} ·{' '}
        {stories} {stories === 1 ? 'pavimento' : 'pavimentos'} com estrutura.
      </div>

      <div className="label" style={{ marginBottom: 4 }}>
        Critério do TRRF
      </div>
      <label style={radio}>
        <input type="radio" name="fire-mode" disabled={dis} checked={mode === 'automatico'} onChange={() => onChange(withFireMode(fire, 'automatico', trrfSuggested))} />
        <span>
          <b>Automático</b> — tabela de TRRF por ocupação e altura: hoje <b>{trrfSuggested} min</b>
        </span>
      </label>
      <label style={radio}>
        <input type="radio" name="fire-mode" disabled={dis} checked={mode === 'manual'} onChange={() => onChange(withFireMode(fire, 'manual', trrfSuggested))} />
        <span>
          <b>Manual</b> — o engenheiro informa o TRRF (reduções previstas na regulamentação, tempo
          equivalente, exigência do projeto de segurança)
        </span>
      </label>
      <label style={radio}>
        <input type="radio" name="fire-mode" disabled={dis} checked={mode === 'isento'} onChange={() => onChange(withFireMode(fire, 'isento', trrfSuggested))} />
        <span>
          <b>Edificação isenta de TRRF</b> — enquadrada em hipótese de isenção da norma ou da
          regulamentação do Corpo de Bombeiros; declarada pelo responsável técnico
        </span>
      </label>

      {mode === 'manual' && (
        <div className="field-row" style={{ marginTop: 8 }}>
          <div className="field">
            <label className="label">TRRF da edificação</label>
            <select
              className="select"
              aria-label="TRRF da edificação"
              style={{ width: '100%' }}
              disabled={dis}
              value={String(fire.trrf)}
              onChange={(e) => onChange({ ...fire, trrf: Number(e.target.value) as TRRF })}
            >
              {TRRF_VALUES.map((t) => (
                <option key={t} value={t}>
                  {t} min{t === trrfSuggested ? ' — o da tabela' : ''}
                </option>
              ))}
            </select>
          </div>
          {(
            [
              ['viga', 'Vigas'],
              ['pilar', 'Pilares'],
              ['laje', 'Lajes'],
            ] as const
          ).map(([kind, label]) => (
            <div className="field" key={kind}>
              <label className="label">{label}</label>
              <select
                className="select"
                aria-label={`TRRF — ${label}`}
                style={{ width: '100%' }}
                disabled={dis}
                value={fire.byKind?.[kind] !== undefined ? String(fire.byKind[kind]) : ''}
                onChange={(e) => setKind(kind, e.target.value)}
              >
                <option value="">o da edificação</option>
                {TRRF_VALUES.map((t) => (
                  <option key={t} value={t}>
                    {t} min
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      )}

      {mode !== 'automatico' && (
        <div style={{ marginTop: 8 }}>
          <div className="field">
            <label className="label">
              {mode === 'isento' ? 'Item que fundamenta a isenção' : 'Item que fundamenta o TRRF informado (se houver)'}
            </label>
            <CommitText
              ariaLabel="Item normativo"
              value={fire.basisItem ?? ''}
              placeholder={mode === 'isento' ? 'ex.: Anexo A, item A.2.3.1' : 'ex.: item A.2.4 — edificação térrea com chuveiros automáticos'}
              disabled={dis}
              onCommit={(v) => onChange({ ...fire, basisItem: v.trim() || undefined })}
            />
          </div>
          <div className="field">
            <label className="label">Justificativa técnica (vai ao memorial)</label>
            <CommitText
              ariaLabel="Justificativa técnica"
              multiline
              value={fire.justification ?? ''}
              placeholder={
                mode === 'isento'
                  ? 'Condições de enquadramento: ocupação, área, pavimentos, carga de incêndio, saídas de emergência…'
                  : 'Motivo do TRRF adotado'
              }
              disabled={dis}
              onCommit={(v) => onChange({ ...fire, justification: v.trim() || undefined })}
            />
          </div>
        </div>
      )}

      {gaps.length > 0 && !dis && (
        <div style={{ color: 'var(--warn)', fontSize: 11.5, margin: '4px 0 8px' }} data-testid="fire-gaps">
          Falta registrar {gaps.join(' e ')}. O memorial sai com essa lacuna apontada.
        </div>
      )}

      <div className="faint" style={{ fontSize: 11, margin: '6px 0 10px', lineHeight: 1.45 }}>
        {mode === 'isento'
          ? 'O programa não decide a isenção: registra a sua declaração. As hipóteses variam de estado para estado (área total, classe de altura, carga de incêndio, ocupação) e em geral não alcançam subsolos, escadas de segurança e elementos de compartimentação. Com a isenção, os elementos saem como "isento" — não são verificados nem reprovados.'
          : 'A tabela é uma sugestão. Confirme a divisão de ocupação, as reduções e as exigências da regulamentação do Corpo de Bombeiros do estado.'}
      </div>
    </div>
  )
}
