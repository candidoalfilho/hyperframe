import { ELEVATION_LABEL, ELEVATION_LOOKING, ELEVATION_SIDES, type ElevationSide } from '@hyperframe/engine'
import { useStore } from '../store'
import Editor2D from './Editor2D'
import ElevationView from './ElevationView'

/** letra do botão: L de Leste e O de Oeste, como na rosa dos ventos em português */
const SHORT: Record<ElevationSide, string> = { N: 'N', S: 'S', E: 'L', W: 'O' }

/**
 * Metade "planta" da área de trabalho: a planta do pavimento ou uma das quatro
 * vistas de elevação (issue #55), escolhida no seletor de orientação.
 */
export default function PlanArea() {
  const elevation = useStore((s) => s.elevation)
  const setElevation = useStore((s) => s.setElevation)
  const item = (active: boolean, label: string, title: string, onClick: () => void, testId: string) => (
    <button
      key={testId}
      type="button"
      title={title}
      data-testid={testId}
      aria-pressed={active}
      onClick={(e) => {
        onClick()
        e.currentTarget.blur()
      }}
      style={{
        padding: '3px 9px',
        fontSize: 11.5,
        fontWeight: 600,
        border: 'none',
        borderRadius: 5,
        cursor: 'pointer',
        background: active ? 'var(--accent)' : 'transparent',
        color: active ? 'var(--accent-fg)' : 'var(--text-dim)',
      }}
    >
      {label}
    </button>
  )
  return (
    <div style={{ position: 'absolute', inset: 0 }}>
      {elevation ? <ElevationView side={elevation} /> : <Editor2D />}
      <div
        data-testid="view-orientation"
        style={{
          position: 'absolute',
          top: 8,
          left: 10,
          zIndex: 5,
          display: 'flex',
          gap: 2,
          padding: 2,
          borderRadius: 7,
          background: 'var(--bg-2)',
          border: '1px solid var(--border)',
        }}
      >
        {item(elevation === null, 'Planta', 'Planta do pavimento ativo', () => setElevation(null), 'orient-plan')}
        {ELEVATION_SIDES.map((s) =>
          item(
            elevation === s,
            SHORT[s],
            `Elevação ${ELEVATION_LABEL[s]} — olhando para o ${ELEVATION_LOOKING[s]}`,
            () => setElevation(s),
            `orient-${s}`,
          ),
        )}
      </div>
    </div>
  )
}
