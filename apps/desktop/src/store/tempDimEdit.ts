import type { Project, Vec2 } from '@hyperframe/engine'
import { moveInProject, type GeoRef } from './align'
import type { TempDim } from '../editor2d/tempDims'

/**
 * Aplica ao projeto o valor digitado numa cota temporária (issue #44).
 * Funções puras: o store grava o resultado em um único passo de desfazer.
 */

/** limites de sanidade das dimensões digitadas, m (a norma é conferida no dimensionamento) */
const MIN_SECTION = 0.05
const MAX_SECTION = 5
const MIN_LENGTH = 0.05

const NEAR = 0.02
const near = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y) < NEAR
const r6 = (v: number) => Math.round(v * 1e6) / 1e6 + 0

/**
 * Desloca pontos de uma planta mantendo o modelo ligado: o pilar que está sob
 * um dos pontos anda junto (e, com ele, o que chega nele em todas as plantas);
 * nos pontos sem pilar, andam os vértices da planta que coincidem com eles.
 */
export function shiftPointsInProject(
  p: Project,
  planId: string,
  pts: Vec2[],
  delta: Vec2,
): Project | 'duplicate' {
  if (Math.abs(delta.x) < 1e-9 && Math.abs(delta.y) < 1e-9) return p
  const cols = p.columns.filter((c) => pts.some((q) => near(c.pos, q)))
  let next: Project = p
  if (cols.length > 0) {
    const r = moveInProject(p, cols.map((c): GeoRef => ({ kind: 'column', id: c.id })), delta)
    if (r === 'duplicate') return 'duplicate'
    next = r
  }
  const free = pts.filter((q) => !cols.some((c) => near(c.pos, q)))
  if (free.length === 0) return next
  const mv = (q: Vec2): Vec2 =>
    free.some((m) => near(q, m)) ? { x: r6(q.x + delta.x), y: r6(q.y + delta.y) } : q
  return {
    ...next,
    plans: next.plans.map((pl) =>
      pl.id !== planId
        ? pl
        : {
            ...pl,
            beams: pl.beams.map((b) => ({ ...b, path: b.path.map(mv) })),
            slabs: pl.slabs.map((x) => ({ ...x, polygon: x.polygon.map(mv) })),
            loadRegions: pl.loadRegions.map((r) => ({ ...r, polygon: r.polygon.map(mv) })),
            ...(pl.masonryWalls
              ? { masonryWalls: pl.masonryWalls.map((w) => ({ ...w, path: w.path.map(mv) })) }
              : {}),
          },
    ),
  }
}

/**
 * Qual ponta do trecho anda quando o comprimento muda: a de depois do trecho
 * (o início fica fixo) — a não ser que só o lado de depois esteja preso a
 * pilar; aí anda o lado livre, o de antes.
 */
export function lengthEditSide(p: Project, path: Vec2[], seg: number): 'end' | 'start' {
  const onColumn = (q: Vec2) => p.columns.some((c) => near(c.pos, q))
  const before = path.slice(0, seg + 1)
  const after = path.slice(seg + 1)
  return after.some(onColumn) && !before.some(onColumn) ? 'start' : 'end'
}

export type TempDimResult = Project | 'duplicate' | 'invalid' | 'same'

/**
 * Novo valor (m) para a cota `dim` do elemento `ref`. Devolve o projeto
 * alterado, ou por que não deu: valor fora dos limites, pilar cairia sobre
 * outro, ou nada a mudar.
 */
export function applyTempDim(
  p: Project,
  planId: string | null,
  ref: { kind: 'column' | 'beam'; id: string },
  dim: Pick<TempDim, 'value' | 'edit'>,
  value: number,
): TempDimResult {
  if (!Number.isFinite(value) || value <= 0) return 'invalid'
  if (Math.abs(value - dim.value) < 5e-7) return 'same'
  const e = dim.edit

  if (e.type === 'move') {
    // a referência fica parada: o elemento anda a diferença, no sentido dela
    const d = dim.value - value
    return moveInProject(p, [ref], { x: e.dir.x * d, y: e.dir.y * d })
  }

  if (e.type === 'column-section') {
    if (ref.kind !== 'column' || value < MIN_SECTION || value > MAX_SECTION) return 'invalid'
    const col = p.columns.find((c) => c.id === ref.id)
    if (!col) return 'invalid'
    const s = col.section
    if (e.key === 'd' ? s.shape !== 'circle' : s.shape === 'circle' || s.shape === 'L') return 'invalid'
    return {
      ...p,
      columns: p.columns.map((c) =>
        c.id === ref.id ? { ...c, section: { ...c.section, [e.key]: r6(value) } as typeof c.section } : c,
      ),
    }
  }

  const plan = p.plans.find((pl) => pl.id === planId)
  const beam = ref.kind === 'beam' ? plan?.beams.find((b) => b.id === ref.id) : undefined
  if (!plan || !beam) return 'invalid'

  if (e.type === 'beam-width') {
    if (value < MIN_SECTION || value > MAX_SECTION) return 'invalid'
    return {
      ...p,
      plans: p.plans.map((pl) =>
        pl.id !== plan.id
          ? pl
          : {
              ...pl,
              beams: pl.beams.map((b) => (b.id === beam.id ? { ...b, section: { ...b.section, bw: r6(value) } } : b)),
            },
      ),
    }
  }

  // comprimento do trecho
  const a = beam.path[e.seg]
  const b = beam.path[e.seg + 1]
  if (!a || !b || value < MIN_LENGTH) return 'invalid'
  const L = Math.hypot(b.x - a.x, b.y - a.y)
  if (L < 1e-9) return 'invalid'
  const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L }
  const side = lengthEditSide(p, beam.path, e.seg)
  const grow = value - L
  return side === 'end'
    ? shiftPointsInProject(p, plan.id, beam.path.slice(e.seg + 1), { x: u.x * grow, y: u.y * grow })
    : shiftPointsInProject(p, plan.id, beam.path.slice(0, e.seg + 1), { x: -u.x * grow, y: -u.y * grow })
}
