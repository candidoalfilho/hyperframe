import { useMemo } from 'react'
import { comboDiagrams } from '@hyperframe/engine'
import { useStore } from '../store'
import { fmt } from '../panels/format'
import { NEG_COLOR_HEX, POS_COLOR_HEX } from './DiagramRibbons'
import { ribbonConvention, ribbonExtremes, ribbonUnit, type RibbonDiagram } from './diagramGeometry'

/**
 * Legenda do diagrama de esforços da vista 3D (issue #54): esforço e
 * combinação, cores por sinal, convenção de plotagem e o máximo do modelo.
 */
export default function DiagramLegend() {
  const results = useStore((s) => s.results)
  const comboId = useStore((s) => s.d3.activeComboId)
  const diagram = useStore((s) => s.d3.diagram)
  const isolate = useStore((s) => s.d3.isolateActiveLevel)
  const levelName = useStore((s) => s.project.levels.find((l) => l.id === s.activeLevelId)?.name ?? '')

  const activeIdx = useStore((s) => s.project.levels.findIndex((l) => l.id === s.activeLevelId))
  const onlyLevel = isolate && activeIdx >= 0 ? activeIdx : null

  const extremes = useMemo(() => {
    if (!results || !comboId || diagram === 'none') return null
    try {
      return ribbonExtremes(results.model, comboDiagrams(results, comboId), diagram, onlyLevel)
    } catch {
      return null
    }
  }, [results, comboId, diagram, onlyLevel])

  if (!results || !extremes || diagram === 'none') return null
  return (
    <DiagramLegendView
      diagram={diagram}
      comboLabel={results.combos.find((c) => c.id === comboId)?.label ?? ''}
      extremes={extremes}
      isolatedLevel={onlyLevel !== null ? levelName : null}
    />
  )
}

/** a legenda em si, sem o store (testável por renderização estática) */
export function DiagramLegendView({
  diagram,
  comboLabel,
  extremes,
  isolatedLevel,
}: {
  diagram: RibbonDiagram
  comboLabel: string
  extremes: { max: number; min: number }
  /** nome do pavimento quando "Isolar pavimento ativo" está ligado */
  isolatedLevel: string | null
}) {
  const unit = ribbonUnit(diagram)
  const digits = diagram === 'N' ? 1 : 2
  const swatch = (color: string) => (
    <span
      style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: color, marginRight: 6 }}
    />
  )
  return (
    <div
      data-testid="diagram-legend"
      style={{
        position: 'absolute',
        left: 10,
        bottom: 10,
        zIndex: 2,
        maxWidth: 300,
        padding: '8px 10px',
        background: 'var(--bg-1)',
        border: '1px solid var(--border)',
        borderRadius: 8,
        fontSize: 11,
        lineHeight: 1.45,
        color: 'var(--text)',
        pointerEvents: 'none',
      }}
    >
      <div style={{ fontWeight: 600, marginBottom: 4 }}>
        {diagram} ({unit}) — {comboLabel}
      </div>
      <div>
        {swatch(POS_COLOR_HEX)}positivo · máx. <span className="mono">{fmt(extremes.max, digits)}</span>
      </div>
      <div>
        {swatch(NEG_COLOR_HEX)}negativo · mín. <span className="mono">{fmt(extremes.min, digits)}</span>
      </div>
      <div className="faint" style={{ marginTop: 4 }}>
        {ribbonConvention(diagram)}
      </div>
      <div className="faint">
        {isolatedLevel !== null ? `Só as barras do pavimento ativo (${isolatedLevel}). ` : ''}Selecione uma viga ou um pilar para ver
        os valores máximo e mínimo.
      </div>
    </div>
  )
}
