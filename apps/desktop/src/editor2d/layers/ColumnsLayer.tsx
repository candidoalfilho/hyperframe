import { memo } from 'react'
import { columnFootprint, columnHalfExtents, columnSectionLabel, type Column, type Vec2 } from '@hyperframe/engine'

interface Props {
  columns: Column[]
  k: number
  showNames: boolean
  selectedId: string | null
  hoveredId: string | null
  /**
   * pilares inclinados (issue #37): projeção do eixo em planta, da base ao
   * topo. A seção é desenhada onde o eixo cruza o nível ativo (`columns`).
   */
  leans?: { id: string; base: Vec2; top: Vec2 }[]
}

/** pilares: seção real (retângulo, círculo ou L) centrada no centróide */
export default memo(function ColumnsLayer({ columns, k, showNames, selectedId, hoveredId, leans }: Props) {
  const withLabel = showNames && k >= 12
  return (
    <g>
      {leans?.map((l) => (
        <g key={`lean-${l.id}`} data-testid="column-lean" pointerEvents="none">
          <line
            x1={l.base.x * k}
            y1={-l.base.y * k}
            x2={l.top.x * k}
            y2={-l.top.y * k}
            stroke={l.id === selectedId ? 'var(--sel)' : 'var(--el-column-stroke)'}
            strokeWidth={1.2}
            strokeDasharray="5 3"
            opacity={0.85}
          />
          {/* base: círculo vazado; topo: ponto cheio */}
          <circle cx={l.base.x * k} cy={-l.base.y * k} r={3.5} fill="var(--bg)" stroke="var(--el-column-stroke)" strokeWidth={1.2} />
          <circle cx={l.top.x * k} cy={-l.top.y * k} r={2.6} fill="var(--el-column-stroke)" />
        </g>
      ))}
      {columns.map((c) => {
        const sel = c.id === selectedId
        const hov = c.id === hoveredId && !sel
        const fill = sel ? 'var(--el-column-sel)' : 'var(--el-column-fill)'
        const stroke = sel ? 'var(--sel)' : hov ? 'var(--blue)' : 'var(--el-column-stroke)'
        const sw = sel ? 2.5 : 1.5
        const { dx, dy } = columnHalfExtents(c)
        const isCircle = c.section.shape === 'circle'
        const pts = isCircle
          ? ''
          : columnFootprint(c)
              .map((p) => `${p.x * k},${-p.y * k}`)
              .join(' ')
        return (
          <g key={c.id}>
            {hov &&
              (isCircle ? (
                <circle
                  cx={c.pos.x * k}
                  cy={-c.pos.y * k}
                  r={dx * k + 3}
                  fill="none"
                  stroke="var(--blue)"
                  strokeWidth={5}
                  opacity={0.35}
                />
              ) : (
                <rect
                  x={c.pos.x * k - dx * k - 3}
                  y={-c.pos.y * k - dy * k - 3}
                  width={dx * 2 * k + 6}
                  height={dy * 2 * k + 6}
                  rx={2}
                  fill="none"
                  stroke="var(--blue)"
                  strokeWidth={5}
                  opacity={0.35}
                />
              ))}
            {isCircle ? (
              <circle
                cx={c.pos.x * k}
                cy={-c.pos.y * k}
                r={dx * k}
                fill={fill}
                stroke={stroke}
                strokeWidth={sw}
              />
            ) : (
              <polygon points={pts} fill={fill} stroke={stroke} strokeWidth={sw} />
            )}
            {withLabel && (
              <text
                x={c.pos.x * k}
                y={-c.pos.y * k + dy * k + 12}
                textAnchor="middle"
                fontSize={10}
                fill="var(--text-dim)"
              >
                {c.name} {columnSectionLabel(c.section)}
              </text>
            )}
          </g>
        )
      })}
    </g>
  )
})
