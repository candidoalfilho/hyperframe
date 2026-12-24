import { useMemo, useState } from 'react'
import { beamsCrossingSlab, dist, simplifyPolygon, slabScheme, type Slab, type Vec2 } from '@hyperframe/engine'
import { useStore } from '../store'
import { NumberField } from './NumberField'
import { fmt } from './format'

/** contorno da laje: apoio de cada borda e edição por vértices (issue #17) */
export default function SlabContourFields({ slab }: { slab: Slab }) {
  const plans = useStore((s) => s.project.plans)
  const setSlabPolygon = useStore((s) => s.setSlabPolygon)
  const splitSlab = useStore((s) => s.splitSlab)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState(false)
  const plan = useMemo(() => plans.find((p) => p.slabs.some((x) => x.id === slab.id)), [plans, slab.id])
  const poly = useMemo(() => simplifyPolygon(slab.polygon), [slab.polygon])
  const scheme = useMemo(() => (plan ? slabScheme(plan, slab) : null), [plan, slab])
  const crossing = useMemo(() => (plan ? beamsCrossingSlab(plan, slab) : []), [plan, slab])
  if (!plan || !scheme) return null

  const apply = (next: Vec2[]) => setError(!setSlabPolygon(slab.id, next))
  const setVertex = (i: number, axis: 'x' | 'y', v: number) =>
    apply(poly.map((p, j) => (j === i ? { ...p, [axis]: v } : p)))
  const nSup = scheme.supported.length

  return (
    <div className="field" data-testid="slab-contour" style={{ marginTop: 8 }}>
      <label className="label">Contorno e apoios</label>
      <div style={{ fontSize: 11.5, lineHeight: 1.5 }} data-testid="slab-supports">
        {nSup === 0
          ? 'Nenhuma borda sobre viga ou parede.'
          : `${nSup} de ${poly.length} bordas sobre viga ou parede.`}
        {scheme.cantilever && (
          <>
            {' '}
            <b>Em balanço: {fmt(scheme.cantilever.length, 2)} m</b>
            {scheme.cantilever.continuous
              ? ', com laje do outro lado do apoio.'
              : ', sem laje do outro lado: o momento torce a viga.'}
          </>
        )}
      </div>
      {crossing.length > 0 && (
        <div style={{ fontSize: 11.5, lineHeight: 1.5, color: 'var(--warn, #e0a030)', marginTop: 4 }}>
          {crossing.join(', ')} {crossing.length > 1 ? 'passam' : 'passa'} por dentro da laje e não{' '}
          {crossing.length > 1 ? 'contam' : 'conta'} como apoio.
          <button
            className="btn"
            style={{ height: 24, fontSize: 11, display: 'block', marginTop: 4 }}
            onClick={() => splitSlab(slab.id)}
          >
            Dividir nas vigas
          </button>
        </div>
      )}
      <button
        className="btn"
        style={{ height: 24, fontSize: 11, marginTop: 6 }}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? 'Fechar vértices' : `Editar vértices (${poly.length})`}
      </button>
      {open && (
        <div data-testid="slab-vertices" style={{ marginTop: 6 }}>
          {poly.map((p, i) => {
            const q = poly[(i + 1) % poly.length]
            return (
              <div key={i}>
                <div className="field-row" style={{ marginBottom: 2 }}>
                  <NumberField value={p.x} digits={2} min={-500} max={500} onCommit={(v) => setVertex(i, 'x', v)} />
                  <NumberField value={p.y} digits={2} min={-500} max={500} onCommit={(v) => setVertex(i, 'y', v)} />
                  <button
                    className="btn-icon"
                    style={{ width: 24, height: 26, flex: 'none' }}
                    title="Remover este vértice"
                    disabled={poly.length <= 3}
                    onClick={() => apply(poly.filter((_, j) => j !== i))}
                  >
                    −
                  </button>
                </div>
                <div className="faint" style={{ fontSize: 10.5, margin: '0 0 4px 4px' }}>
                  ↳ {fmt(dist(p, q), 2)} m · {scheme.supported.includes(i) ? 'sobre viga' : 'borda livre'}
                </div>
              </div>
            )
          })}
          <div className="faint" style={{ fontSize: 10.5 }}>
            x · y em m. Na planta, arraste as alças da laje selecionada; a do meio de uma borda cria um vértice.
          </div>
        </div>
      )}
      {error && (
        <div style={{ color: 'var(--err)', fontSize: 11.5, marginTop: 4 }}>
          Contorno inválido: os lados se cruzam ou a área é nula. Nada foi alterado.
        </div>
      )}
    </div>
  )
}
