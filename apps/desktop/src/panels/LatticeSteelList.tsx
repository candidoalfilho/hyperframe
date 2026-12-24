import {
  buildLatticeLayouts,
  coverFor,
  type AnalysisResults,
  type LatticeLayout,
  type Project,
} from '@hyperframe/engine'
import { fmt } from './format'
import { REBAR_COLOR } from '../viewer3d/rebarGeometry'

/**
 * Lajes treliçadas: lista de armaduras separada pela função (issue #34) —
 * armação da treliça, positiva adicional, negativas, distribuição e nervuras
 * de travamento, com a direção de cada uma em relação às vigotas e onde ela
 * fica na seção. É o mesmo detalhamento da prancha e da vista 3D.
 */

export interface LatticePlanList {
  planName: string
  /** pavimentos que usam esta planta */
  levels: string[]
  layouts: LatticeLayout[]
}

/** um detalhamento por planta de forma (os pavimentos que a repetem são iguais) */
export function latticePlanLists(project: Project, results: AnalysisResults): LatticePlanList[] {
  const cover = coverFor(project.settings.caa).slab
  const out: LatticePlanList[] = []
  for (const plan of project.plans) {
    if (!plan.slabs.some((s) => s.ribbed?.lattice)) continue
    const levels = project.levels.filter((l) => l.planId === plan.id).map((l) => l.name)
    if (levels.length === 0) continue
    const layouts = buildLatticeLayouts(plan, results.slabDesign, cover, levels[0])
    if (layouts.length > 0) out.push({ planName: plan.name, levels, layouts })
  }
  return out
}

/** mesmas cores da vista 3D */
const ROLE_COLOR: Record<LatticeLayout['items'][number]['role'], string> = {
  trelica: REBAR_COLOR['laje-trelica'],
  positiva: REBAR_COLOR['laje-positiva'],
  negativa: REBAR_COLOR['laje-negativa'],
  distribuicao: REBAR_COLOR['laje-distribuicao'],
  travamento: REBAR_COLOR['laje-travamento'],
}

/** os textos longos quebram linha: o peso (última coluna) não pode sair da tela */
const WRAP = { whiteSpace: 'normal', minWidth: 180 } as const

export function LatticeSteelListView({ lists }: { lists: LatticePlanList[] }) {
  if (lists.length === 0) return null
  return (
    <div data-testid="lattice-steel-list">
      <h4 style={{ margin: '18px 0 4px' }}>Lajes treliçadas — armaduras por função</h4>
      <div className="faint" style={{ fontSize: 11, marginBottom: 8, lineHeight: 1.5 }}>
        Direção em relação às vigotas. As mesmas posições (N) aparecem na prancha Armação de lajes e na vista
        3D, em Armaduras → Lajes treliçadas.
      </div>
      {lists.map((pl) => {
        const total = pl.layouts.reduce((a, l) => a + l.totalKg, 0)
        return (
          <div key={pl.planName} style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 12, marginBottom: 4 }}>
              <strong>{pl.planName}</strong>{' '}
              <span className="faint">
                — {pl.levels.length === 1 ? pl.levels[0] : `${pl.levels.length} pavimentos`} · {fmt(total, 1)} kg por
                pavimento
              </span>
            </div>
            <table className="table">
              <thead>
                <tr>
                  <th>Laje</th>
                  <th>N</th>
                  <th>Função</th>
                  <th>Direção</th>
                  <th>Armadura</th>
                  <th>Posição na seção</th>
                  <th style={{ textAlign: 'right' }}>Peso (kg)</th>
                </tr>
              </thead>
              <tbody>
                {pl.layouts.flatMap((l) => [
                  ...l.items.map((it, i) => (
                    <tr key={`${l.slabId}:${it.pos}`}>
                      {i === 0 && (
                        <td rowSpan={l.items.length + l.negatives.filter((n) => n.sharedWith).length + 1}>
                          <strong>{l.name}</strong>
                          <div className="faint" style={{ fontSize: 11 }}>
                            {l.designation}
                            <br />
                            {l.truss}
                          </div>
                        </td>
                      )}
                      <td className="mono">N{it.pos}</td>
                      <td>
                        <span
                          style={{
                            display: 'inline-block',
                            width: 8,
                            height: 8,
                            borderRadius: 2,
                            marginRight: 6,
                            background: ROLE_COLOR[it.role],
                          }}
                        />
                        {it.label}
                      </td>
                      <td>{it.orientation}</td>
                      <td style={WRAP}>{it.spec.replace(/φ/g, 'Ø ')}</td>
                      <td className="faint" style={WRAP}>
                        {it.where}
                      </td>
                      <td className="mono" style={{ textAlign: 'right' }}>
                        {fmt(it.massKg, 1)}
                      </td>
                    </tr>
                  )),
                  ...l.negatives
                    .filter((n) => n.sharedWith)
                    .map((n) => (
                      <tr key={`${l.slabId}:sh:${n.end}`}>
                        <td className="mono">—</td>
                        <td>Negativa — apoio {n.end === 'inicio' ? 'inicial' : 'final'}</td>
                        <td>longitudinal</td>
                        <td colSpan={2} className="faint" style={WRAP}>
                          {n.bars.length > 0 ? 'no trecho comum, ' : ''}está na {n.sharedWith}: a barra cavalga o apoio comum
                        </td>
                        <td className="mono" style={{ textAlign: 'right' }}>
                          —
                        </td>
                      </tr>
                    )),
                  <tr key={`${l.slabId}:total`}>
                    <td colSpan={5} className="faint" style={{ textAlign: 'right' }}>
                      total do painel ({fmt(l.area, 2)} m²) · {fmt(l.kgPerM2, 1)} kg/m²
                    </td>
                    <td className="mono" style={{ textAlign: 'right' }}>
                      <strong>{fmt(l.totalKg, 1)}</strong>
                    </td>
                  </tr>,
                ])}
              </tbody>
            </table>
          </div>
        )
      })}
    </div>
  )
}
