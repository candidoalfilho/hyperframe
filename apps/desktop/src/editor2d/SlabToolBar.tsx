import { useStore, type SlabToolMode } from '../store'

const MODES: { id: SlabToolMode; label: string; hint: string }[] = [
  { id: 'beams', label: 'Dentro das vigas', hint: 'clique dentro de um contorno fechado de vigas' },
  { id: 'rect', label: 'Retângulo', hint: 'clique dois cantos opostos' },
  { id: 'poly', label: 'Contorno livre', hint: 'clique os vértices · Enter ou duplo-clique fecha · Esc cancela' },
]

/** faixa da ferramenta Laje: como o contorno é definido (issue #17) */
export default function SlabToolBar() {
  const mode = useStore((s) => s.defaults.slabMode ?? 'beams')
  const setDefaults = useStore((s) => s.setDefaults)
  return (
    <div
      data-testid="slab-toolbar"
      onPointerDown={(e) => e.stopPropagation()}
      style={{
        position: 'absolute',
        top: 10,
        left: 60,
        right: 60,
        margin: '0 auto',
        width: 'fit-content',
        zIndex: 4,
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        flexWrap: 'wrap',
        justifyContent: 'center',
        background: 'var(--bg-2)',
        border: '1px solid var(--accent)',
        borderRadius: 8,
        padding: '6px 12px',
        fontSize: 12.5,
        boxShadow: 'var(--shadow)',
      }}
    >
      <b style={{ color: 'var(--accent)' }}>Laje</b>
      {MODES.map((m) => (
        <button
          key={m.id}
          className="btn"
          aria-pressed={mode === m.id}
          title={m.hint}
          style={{
            height: 24,
            fontSize: 11.5,
            ...(mode === m.id
              ? { background: 'var(--accent)', color: 'var(--accent-fg)', borderColor: 'var(--accent)' }
              : {}),
          }}
          onClick={(e) => {
            setDefaults({ slabMode: m.id })
            // o foco volta à planta: Enter fecha o contorno, não aperta o botão
            e.currentTarget.blur()
          }}
        >
          {m.label}
        </button>
      ))}
      <span style={{ color: 'var(--text-dim)' }}>{MODES.find((m) => m.id === mode)!.hint}</span>
    </div>
  )
}
