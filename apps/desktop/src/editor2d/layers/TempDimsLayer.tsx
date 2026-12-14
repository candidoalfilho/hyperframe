import { memo } from 'react'
import { tempDimText, type TempDim } from '../tempDims'

/**
 * Cotas temporárias do elemento selecionado (issue #44): linha, traços nas
 * pontas e o valor numa etiqueta clicável — clicar abre o campo de edição.
 */

interface Props {
  dims: TempDim[]
  k: number
  /** cota em edição (a etiqueta some: o campo fica no lugar dela) */
  editingId: string | null
  /** sem edição: só mostra (prévia durante a inserção) */
  readOnly?: boolean
  onPick?: (id: string) => void
}

/** texto da etiqueta: o valor e, nas medidas de seção, a unidade */
export function tempDimLabel(d: Pick<TempDim, 'value' | 'unit'>): string {
  return `${tempDimText(d.value, d.unit)}${d.unit === 'cm' ? ' cm' : ''}`
}

/** largura da caixa da etiqueta, px */
const labelWidth = (label: string) => label.length * 6.6 + 10
const LABEL_H = 18

/** onde a etiqueta de uma cota fica, em px do sistema da planta (x·k, −y·k) */
export function tempDimLabelPos(d: TempDim, k: number): { x: number; y: number } {
  const ox = (d.normal?.x ?? 0) * (d.offsetPx ?? 0)
  const oy = -(d.normal?.y ?? 0) * (d.offsetPx ?? 0)
  const ax = d.a.x * k + ox
  const ay = -d.a.y * k + oy
  const bx = d.b.x * k + ox
  const by = -d.b.y * k + oy
  const len = Math.hypot(bx - ax, by - ay)
  const mid = { x: (ax + bx) / 2, y: (ay + by) / 2 }
  // cota curta demais para o texto caber em cima da linha
  if (len < 44 && len > 1e-6) {
    if (d.normal) {
      // cota afastada (seção do pilar): a etiqueta sai para fora, além da linha,
      // e escorrega para trás ao longo dela — fica na diagonal do pilar, fora
      // das linhas das cotas de posição (que passam pelo centro) e sem cobrir
      // a etiqueta da outra cota de seção
      const w = labelWidth(tempDimLabel(d))
      const out = Math.abs(d.normal.x) * (w / 2 + 4) + Math.abs(d.normal.y) * (LABEL_H / 2 + 4)
      const tx = (bx - ax) / len
      const ty = (by - ay) / len
      const back = Math.abs(tx) * (w / 2 + 8) + Math.abs(ty) * (LABEL_H / 2 + len / 2 + 4)
      return { x: mid.x + d.normal.x * out - tx * back, y: mid.y - d.normal.y * out - ty * back }
    }
    // cota sobre o elemento (largura da viga): a etiqueta vai para o lado
    const ux = (bx - ax) / len
    const uy = (by - ay) / len
    return { x: bx + ux * 26, y: by + uy * 14 }
  }
  return mid
}

export default memo(function TempDimsLayer({ dims, k, editingId, readOnly, onPick }: Props) {
  if (dims.length === 0) return null
  return (
    <g data-testid="temp-dims">
      {dims.map((d) => {
        const ox = (d.normal?.x ?? 0) * (d.offsetPx ?? 0)
        const oy = -(d.normal?.y ?? 0) * (d.offsetPx ?? 0)
        const ax = d.a.x * k + ox
        const ay = -d.a.y * k + oy
        const bx = d.b.x * k + ox
        const by = -d.b.y * k + oy
        const len = Math.hypot(bx - ax, by - ay) || 1
        // traço de ponta, perpendicular à linha
        const tx = (-(by - ay) / len) * 5
        const ty = ((bx - ax) / len) * 5
        const label = tempDimLabel(d)
        const w = labelWidth(label)
        const pos = tempDimLabelPos(d, k)
        return (
          <g key={d.id}>
            <g stroke="var(--sel)" strokeWidth={1} opacity={0.9} style={{ pointerEvents: 'none' }}>
              {/* linhas de chamada quando a cota está afastada do elemento */}
              {(ox !== 0 || oy !== 0) && (
                <>
                  <line x1={d.a.x * k} y1={-d.a.y * k} x2={ax} y2={ay} strokeDasharray="2 3" opacity={0.6} />
                  <line x1={d.b.x * k} y1={-d.b.y * k} x2={bx} y2={by} strokeDasharray="2 3" opacity={0.6} />
                </>
              )}
              <line x1={ax} y1={ay} x2={bx} y2={by} strokeDasharray="5 3" />
              <line x1={ax - tx} y1={ay - ty} x2={ax + tx} y2={ay + ty} />
              <line x1={bx - tx} y1={by - ty} x2={bx + tx} y2={by + ty} />
            </g>
            {editingId !== d.id && (
              <g
                data-testid={`tempdim-${d.id}`}
                data-value={d.value}
                style={{ pointerEvents: readOnly ? 'none' : 'all', cursor: readOnly ? undefined : 'text' }}
                // o clique é da cota: não muda a seleção nem começa um arrasto
                onPointerDown={(e) => {
                  if (readOnly) return
                  e.stopPropagation()
                }}
                onPointerUp={(e) => {
                  if (readOnly) return
                  e.stopPropagation()
                }}
                onDoubleClick={(e) => e.stopPropagation()}
                onClick={(e) => {
                  if (readOnly) return
                  e.stopPropagation()
                  onPick?.(d.id)
                }}
              >
                <title>{readOnly ? d.title : `${d.title} — clique para editar`}</title>
                <rect
                  x={pos.x - w / 2}
                  y={pos.y - LABEL_H / 2}
                  width={w}
                  height={LABEL_H}
                  rx={4}
                  fill="var(--bg-1)"
                  stroke="var(--sel)"
                  strokeWidth={readOnly ? 0.6 : 1}
                  opacity={0.96}
                />
                <text
                  x={pos.x}
                  y={pos.y}
                  dy="0.34em"
                  textAnchor="middle"
                  fontSize={11}
                  fontFamily="var(--mono)"
                  fill="var(--sel)"
                >
                  {label}
                </text>
              </g>
            )}
          </g>
        )
      })}
    </g>
  )
})
