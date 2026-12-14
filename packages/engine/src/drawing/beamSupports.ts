/**
 * Apoios de uma viga, para o detalhe em elevação (pedido na issue #28): o que
 * há em cada divisa de vão — o pilar que a sustenta, a viga em que ela se
 * apoia, um pilar que nasce nela — com o nome e a largura na direção da viga.
 */

import { projectAtLevel } from '../model/columnAxis'
import type { AnalysisResults } from '../analysis/types'
import { beamSpanStations, frameAt, pathGeom } from '../design/rebar3d'
import { columnHalfExtents } from '../model/columnSection'
import type { Project, Vec2 } from '../model/types'

export interface BeamSupportMark {
  /**
   * 'pilar' sustenta a viga · 'viga' é a viga de apoio · 'pilar-nasce' é um
   * pilar que começa neste pavimento, sobre a viga (viga de transição)
   */
  kind: 'pilar' | 'viga' | 'pilar-nasce'
  /** P1, V3… */
  name: string
  /** largura do apoio na direção da viga, m */
  width: number
  /** altura da viga de apoio, m (só em 'viga') */
  depth?: number
}

/** distância de um ponto a uma polilinha */
function distToPath(path: Vec2[], p: Vec2): number {
  let best = Infinity
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i]
    const b = path[i + 1]
    const L2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2
    if (L2 < 1e-12) continue
    const t = Math.min(1, Math.max(0, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / L2))
    best = Math.min(best, Math.hypot(p.x - a.x - (b.x - a.x) * t, p.y - a.y - (b.y - a.y) * t))
  }
  return best
}

/**
 * Apoio em cada divisa de vão da viga, da esquerda para a direita: início do
 * 1º vão, divisas internas e fim do último (nº de vãos detalhados + 1 itens).
 * null = não há apoio ali (ponta em balanço, mudança de seção). Devolve
 * undefined quando os vãos não podem ser localizados no eixo da viga — o
 * desenho então usa a hachura genérica.
 */
export function beamSupportMarks(
  project: Project,
  results: AnalysisResults,
  beamId: string,
): (BeamSupportMark | null)[] | undefined {
  const plan = project.plans.find((pl) => pl.beams.some((b) => b.id === beamId))
  const beam = plan?.beams.find((b) => b.id === beamId)
  const spans = beamSpanStations(project, results).get(beamId)
  if (!plan || !beam || !spans || spans.size === 0) return undefined
  const g = pathGeom(beam.path)
  if (g.pts.length < 2) return undefined
  // os vãos do detalhamento, na ordem do desenho
  const detailed = results.detailing.beams
    .filter((d) => d.beamId === beamId)
    .map((d) => d.spanIndex)
    .sort((a, b) => a - b)
  const ordered = detailed.map((i) => spans.get(i))
  if (ordered.length === 0 || ordered.some((r) => !r)) return undefined
  const stations = [ordered[0]![0], ...ordered.map((r) => r![1])]

  // pavimento em que a viga é dimensionada: o 1º nível (de baixo) que usa a planta
  const byElev = project.levels.map((l, i) => ({ l, i })).sort((a, b) => a.l.elevation - b.l.elevation)
  const rank = new Map(byElev.map((x, k) => [x.l.id, k]))
  const here = byElev.find((x) => x.l.planId === plan.id)
  if (!here) return undefined
  const kHere = rank.get(here.l.id) ?? 0
  // pilar inclinado (issue #37): a posição em que ele cruza este nível
  const atLevel = projectAtLevel(project, here.l.id)
  // pilar com apoio no próprio nível (nasce na fundação, não na viga)
  const founded = (pos: Vec2): boolean =>
    results.model.nodes.some(
      (n) => n.support && n.levelIndex === here.i && Math.hypot(n.x - pos.x, n.y - pos.y) < 0.02,
    )

  return stations.map((s) => {
    const f = frameAt(g, s)
    const p = { x: f.x, y: f.y }
    // ---- pilar cuja seção contém o ponto (o mais próximo, se houver mais de um)
    let best: { mark: BeamSupportMark; d: number } | null = null
    for (const col of atLevel.columns) {
      const kBase = rank.get(col.baseLevelId) ?? 0
      const kTop = rank.get(col.topLevelId) ?? byElev.length - 1
      if (kHere < kBase || kHere > kTop) continue
      const he = columnHalfExtents(col)
      const dx = Math.abs(p.x - col.pos.x)
      const dy = Math.abs(p.y - col.pos.y)
      if (dx > he.dx + 0.03 || dy > he.dy + 0.03) continue
      const d = Math.hypot(dx, dy)
      if (best && best.d <= d) continue
      const below = kBase < kHere || founded(col.pos)
      best = {
        d,
        mark: {
          kind: below ? 'pilar' : 'pilar-nasce',
          name: col.name,
          // extensão da caixa do pilar na direção da viga
          width: 2 * (he.dx * Math.abs(f.tx) + he.dy * Math.abs(f.ty)),
        },
      }
    }
    if (best) return best.mark
    // ---- outra viga que passa pelo ponto: a viga de apoio
    for (const other of plan.beams) {
      if (other.id === beamId || other.path.length < 2) continue
      if (distToPath(other.path, p) <= other.section.bw / 2 + 0.03) {
        return { kind: 'viga' as const, name: other.name, width: other.section.bw, depth: other.section.h }
      }
    }
    return null
  })
}
