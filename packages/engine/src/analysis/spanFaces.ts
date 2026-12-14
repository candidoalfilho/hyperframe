/**
 * Faces dos apoios de um vão de viga (issue #38): distância do início e do fim
 * do vão de cálculo até a face do pilar (ou da viga) que o sustenta. O vão
 * livre — entre faces — é o que define a divisão dos estribos em faixas.
 */

import { columnPosAtLevel } from '../model/columnAxis'
import { columnHalfExtents } from '../model/columnSection'
import type { FloorPlan, Project, Vec2 } from '../model/types'
import type { BeamEndSupport } from './types'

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

export interface SpanFacesInput {
  project: Project
  /** planta da viga (ausente = sem vigas de apoio a procurar) */
  plan?: FloorPlan
  /** índice do nível em `project.levels` */
  levelIndex: number
  beamId: string
  /** extremos do trecho flexível do vão, em planta */
  start: Vec2
  end: Vec2
  /** nós dos extremos (o apoio é procurado neles; ausente = os próprios extremos) */
  nodeStart?: Vec2
  nodeEnd?: Vec2
}

/**
 * `a0` = do início do vão até a face do apoio da esquerda; `a1` = da face do
 * apoio da direita até o fim do vão. Zero quando não há apoio identificado
 * (ponta em balanço, mudança de seção) ou quando o vão de cálculo já começa
 * na face (trechos rígidos).
 */
export function spanFaceOffsets(input: SpanFacesInput): { a0: number; a1: number } {
  const r = spanSupports(input)
  return { a0: r.a0, a1: r.a1 }
}

/**
 * As faces (como em `spanFaceOffsets`) e o apoio de cada ponta do vão: nome,
 * largura na direção da viga e as distâncias da ponta às faces interna e
 * externa — o comprimento disponível para ancorar as barras (issue #25).
 */
export function spanSupports(input: SpanFacesInput): {
  a0: number
  a1: number
  start: BeamEndSupport | null
  end: BeamEndSupport | null
} {
  const { project, plan, start, end } = input
  const L = Math.hypot(end.x - start.x, end.y - start.y)
  if (L < 1e-6) return { a0: 0, a1: 0, start: null, end: null }
  const ux = (end.x - start.x) / L
  const uy = (end.y - start.y) / L
  const byElev = project.levels.map((l, i) => ({ l, i })).sort((a, b) => a.l.elevation - b.l.elevation)
  const rank = new Map(byElev.map((x, k) => [x.l.id, k]))
  const kHere = byElev.findIndex((x) => x.i === input.levelIndex)
  const hereId = project.levels[input.levelIndex]?.id

  /** apoio no ponto: posição do centro ao longo do vão e meia largura nessa direção */
  const supportAt = (p: Vec2): { t: number; half: number; kind: 'pilar' | 'viga'; name: string } | null => {
    let best: { t: number; half: number; d: number; kind: 'pilar'; name: string } | null = null
    for (const col of project.columns) {
      const kBase = rank.get(col.baseLevelId) ?? 0
      const kTop = rank.get(col.topLevelId) ?? byElev.length - 1
      if (kHere >= 0 && (kHere < kBase || kHere > kTop)) continue
      const he = columnHalfExtents(col)
      // pilar inclinado: onde o eixo cruza este nível (issue #37)
      const cpos = hereId ? columnPosAtLevel(col, project.levels, hereId) : col.pos
      const dx = Math.abs(p.x - cpos.x)
      const dy = Math.abs(p.y - cpos.y)
      if (dx > he.dx + 0.03 || dy > he.dy + 0.03) continue
      const d = Math.hypot(dx, dy)
      if (best && best.d <= d) continue
      best = {
        d,
        t: (cpos.x - start.x) * ux + (cpos.y - start.y) * uy,
        half: he.dx * Math.abs(ux) + he.dy * Math.abs(uy),
        kind: 'pilar',
        name: col.name,
      }
    }
    if (best) return best
    for (const other of plan?.beams ?? []) {
      if (other.id === input.beamId || other.path.length < 2) continue
      if (distToPath(other.path, p) <= other.section.bw / 2 + 0.03) {
        return {
          t: (p.x - start.x) * ux + (p.y - start.y) * uy,
          half: other.section.bw / 2,
          kind: 'viga',
          name: other.name,
        }
      }
    }
    return null
  }
  const s0 = supportAt(input.nodeStart ?? start)
  const s1 = supportAt(input.nodeEnd ?? end)
  const clamp = (v: number) => Math.min(Math.max(v, 0), 0.45 * L)
  const a0 = s0 ? clamp(s0.t + s0.half) : 0
  const a1 = s1 ? clamp(L - (s1.t - s1.half)) : 0
  return {
    a0,
    a1,
    start: s0
      ? { kind: s0.kind, name: s0.name, width: 2 * s0.half, face: a0, back: Math.max(s0.half - s0.t, 0) }
      : null,
    end: s1
      ? { kind: s1.kind, name: s1.name, width: 2 * s1.half, face: a1, back: Math.max(s1.t + s1.half - L, 0) }
      : null,
  }
}
