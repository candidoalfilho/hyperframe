import type { BarAnchorage, BarEndAnchorage, BeamDetailSpan, HookKind } from '@hyperframe/engine'
import { HOOK_KINDS, HOOK_LABEL, anchorageVerdict } from '@hyperframe/engine'
import { useStore } from '../store'
import { NumberField } from '../panels/NumberField'

/**
 * Ancoragem das pontas das barras de viga nos apoios (issue #25): tipo (reta
 * ou gancho a 90°, 135°, 180°), comprimento a partir da face do apoio e ponta
 * reta do gancho, com o exigido e o que cabe ao lado. Usado no editor de
 * armaduras e no cartão da barra escolhida no 3D.
 */

export type AnchorSlot = 'positive' | 'negLeft' | 'negRight'

export interface AnchorTarget {
  side: 'start' | 'end'
  anchor: BarEndAnchorage
  /** onde o ajuste fica guardado no projeto */
  spanIndex: number
  slot: AnchorSlot
  field: 'anchorStart' | 'anchorEnd'
}

/**
 * As pontas ancoradas da barra de um vão e a posição do projeto que guarda o
 * ajuste de cada uma. Positiva: as duas pontas, no próprio vão. Negativa: só
 * as pontas que chegam ao apoio de extremidade da viga — o ajuste mora no
 * 'neg. esq.' do 1º vão (início) e no 'neg. dir.' do último (fim), mesmo
 * quando a barra é corrida e está registrada em outro apoio.
 */
export function anchorTargets(spans: BeamDetailSpan[], spanIndex: number, slot: AnchorSlot): AnchorTarget[] {
  const ordered = [...spans].sort((a, b) => a.spanIndex - b.spanIndex)
  const span = ordered.find((s) => s.spanIndex === spanIndex)
  if (!span || ordered.length === 0) return []
  const out: AnchorTarget[] = []
  if (slot === 'positive') {
    if (span.positive.n <= 0) return []
    if (span.positive.anchorStart)
      out.push({ side: 'start', anchor: span.positive.anchorStart, spanIndex, slot, field: 'anchorStart' })
    if (span.positive.anchorEnd)
      out.push({ side: 'end', anchor: span.positive.anchorEnd, spanIndex, slot, field: 'anchorEnd' })
    return out
  }
  const bar = span[slot]
  if (!bar || bar.shared) return []
  if (bar.anchorStart)
    out.push({ side: 'start', anchor: bar.anchorStart, spanIndex: ordered[0].spanIndex, slot: 'negLeft', field: 'anchorStart' })
  if (bar.anchorEnd)
    out.push({
      side: 'end',
      anchor: bar.anchorEnd,
      spanIndex: ordered[ordered.length - 1].spanIndex,
      slot: 'negRight',
      field: 'anchorEnd',
    })
  return out
}

const cmTxt = (v: number): string => {
  const x = Math.round(v * 1000) / 10
  return (Number.isInteger(x) ? String(x) : x.toFixed(1)).replace('.', ',')
}

/** o que a norma pede e o que cabe, em uma linha curta */
export function anchorSummary(a: BarEndAnchorage): string {
  if (a.support === 'livre') return 'ponta livre (balanço)'
  if (a.support === 'intermediario') return `mín. 10φ = ${cmTxt(a.required)} cm além da face`
  const room = a.available !== undefined ? ` · cabem ${cmTxt(a.available)} cm` : ''
  return `exigido ${cmTxt(a.required)} cm${room}`
}

/**
 * A ponta atende? Mesma regra da lista de verificações (`anchorageVerdict`),
 * mais a ponta reta mínima do gancho. `note` completa o resumo da linha.
 */
export function anchorStatus(a: BarEndAnchorage, top: boolean): { ok: boolean; note: string } {
  const v = anchorageVerdict(a, top)
  const tailShort = a.kind !== 'reta' && a.tail + 0.0005 < a.tailMin
  const notes: string[] = []
  if (!v.fits) notes.push('passa do apoio')
  else if (v.byLeg) notes.push('completa na perna da dobra')
  else if (!v.ok) notes.push('não atende')
  if (tailShort) notes.push(`ponta menor que ${cmTxt(a.tailMin)} cm`)
  return { ok: v.ok && !tailShort, note: notes.length ? ` — ${notes.join('; ')}` : '' }
}

const muted = { fontSize: 11 } as const
const cell = { display: 'inline-flex', alignItems: 'center', gap: 4 } as const

/** uma ponta: tipo, comprimento a partir da face e ponta reta do gancho */
export function AnchorRowView({
  label,
  testId,
  anchor,
  top,
  override,
  disabled,
  onChange,
}: {
  label: string
  testId?: string
  anchor: BarEndAnchorage
  /** barra superior (negativa): a perna da dobra pode completar a ancoragem */
  top?: boolean
  /** o ajuste guardado no projeto (ausente = solução do programa) */
  override?: BarAnchorage
  disabled?: boolean
  onChange: (next: BarAnchorage | undefined) => void
}) {
  const hook = anchor.kind !== 'reta'
  const where = anchor.supportName ? ` · ${anchor.supportName}` : ''
  const status = anchorStatus(anchor, !!top)
  return (
    <div
      data-testid={testId}
      data-kind={anchor.kind}
      data-manual={override ? '1' : '0'}
      data-ok={status.ok ? '1' : '0'}
      style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '1px 0 1px 12px' }}
    >
      <span className="muted" style={{ ...muted, minWidth: 96 }}>
        anc. {label}
        {where}
      </span>
      <select
        aria-label={`Ancoragem — ${label}`}
        disabled={disabled}
        value={override ? anchor.kind : 'auto'}
        style={{ height: 20, fontSize: 11 }}
        onChange={(e) => {
          const v = e.target.value
          onChange(v === 'auto' ? undefined : { kind: v as HookKind })
        }}
      >
        <option value="auto">do programa ({HOOK_LABEL[anchor.kind]})</option>
        {HOOK_KINDS.map((k) => (
          <option key={k} value={k}>
            {HOOK_LABEL[k]}
          </option>
        ))}
      </select>
      <span style={cell} title="Comprimento da barra dentro do apoio: da face interna do apoio até a ponta da barra">
        <span className="muted" style={muted}>
          ℓ
        </span>
        <NumberField
          value={Math.round(anchor.embed * 1000) / 10}
          digits={1}
          min={-50}
          max={500}
          disabled={disabled}
          style={{ width: 46 }}
          onCommit={(v) => onChange({ kind: anchor.kind, embed: v / 100, tail: override?.tail })}
        />
        <span className="muted" style={muted}>
          cm
        </span>
      </span>
      {hook && (
        <span style={cell} title={`Ponta reta do gancho, depois da dobra (mínimo ${cmTxt(anchor.tailMin)} cm, §9.4.2.3)`}>
          <span className="muted" style={muted}>
            ponta
          </span>
          <NumberField
            value={Math.round(anchor.tail * 1000) / 10}
            digits={1}
            min={0}
            max={300}
            disabled={disabled}
            style={{ width: 46 }}
            onCommit={(v) => onChange({ kind: anchor.kind, embed: override?.embed, tail: v / 100 })}
          />
          <span className="muted" style={muted}>
            cm
          </span>
        </span>
      )}
      <span
        className={status.ok ? 'faint' : undefined}
        style={{ fontSize: 10.5, color: status.ok ? undefined : 'var(--danger, #f87171)' }}
      >
        {anchorSummary(anchor)}
        {status.note}
      </span>
    </div>
  )
}

/** as pontas ancoradas de uma barra do vão, ligadas ao projeto */
export function BarAnchors({
  beamId,
  spanIndex,
  slot,
  disabled,
  title,
}: {
  beamId: string
  spanIndex: number
  slot: AnchorSlot
  disabled?: boolean
  /** com título, as linhas vêm num bloco separado (cartão do 3D) */
  title?: string
}) {
  const results = useStore((s) => s.results)
  const overrides = useStore((s) => s.project.rebarOverrides)
  const off = useStore((s) => !!s.project.rebarOverridesOff)
  const set = useStore((s) => s.setRebarOverride)
  if (!results) return null
  const spans = results.detailing.beams.filter((b) => b.beamId === beamId)
  const targets = anchorTargets(spans, spanIndex, slot)
  if (targets.length === 0) return null
  const sideTxt = (t: AnchorTarget) =>
    slot === 'positive' ? (t.side === 'start' ? 'esq.' : 'dir.') : t.side === 'start' ? 'no início' : 'no fim'
  const rows = (
    <>
      {targets.map((t) => {
        const ov = overrides?.find((o) => o.beamId === beamId && o.spanIndex === t.spanIndex && o.slot === t.slot)
        return (
          <AnchorRowView
            key={t.side}
            testId={`anchor-${slot}-${spanIndex}-${t.side}`}
            label={sideTxt(t)}
            anchor={t.anchor}
            top={slot !== 'positive'}
            override={off ? undefined : ov?.[t.field]}
            disabled={disabled || off}
            onChange={(next) => set({ beamId, spanIndex: t.spanIndex, slot: t.slot, [t.field]: next })}
          />
        )
      })}
    </>
  )
  if (!title) return rows
  return (
    <div data-testid="rebar-card-anchors" style={{ marginTop: 6, borderTop: '1px solid var(--border)', paddingTop: 6 }}>
      <div className="muted" style={{ fontSize: 11, fontWeight: 600 }}>
        {title}
      </div>
      {rows}
    </div>
  )
}
