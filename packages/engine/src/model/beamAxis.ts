import type { Beam, Vec2 } from './types'

/**
 * Eixo da viga no espaço (issue #37). A viga é lançada em planta (`path`) e
 * cada vértice pode ter um desnível em relação ao pavimento (`dz`, positivo
 * para cima). Entre dois vértices o eixo é uma reta: o desnível varia
 * linearmente com a distância em planta. Sem `dz` a viga é plana e tudo aqui
 * devolve zero.
 */

/** abaixo disto o desnível é tratado como zero (1 mm) */
export const BEAM_DZ_EPS = 1e-3

/** desnível do vértice `i` (m); ausente = 0 */
export function beamVertexDz(beam: Pick<Beam, 'dz'>, i: number): number {
  const v = beam.dz?.[i]
  return typeof v === 'number' && Number.isFinite(v) && Math.abs(v) > BEAM_DZ_EPS ? v : 0
}

/** a viga tem algum vértice fora do plano do pavimento? */
export function beamIsInclined(beam: Pick<Beam, 'dz' | 'path'>): boolean {
  if (!beam.dz) return false
  for (let i = 0; i < beam.path.length; i++) if (beamVertexDz(beam, i) !== 0) return true
  return false
}

/** desnível no trecho `si`, na fração `t` (0 = vértice si, 1 = vértice si+1) */
export function beamDzAt(beam: Pick<Beam, 'dz'>, si: number, t: number): number {
  const z0 = beamVertexDz(beam, si)
  const z1 = beamVertexDz(beam, si + 1)
  return z0 + (z1 - z0) * Math.min(1, Math.max(0, t))
}

export interface BeamSegmentAxis {
  /** índice do trecho (vértices si e si+1) */
  index: number
  a: Vec2
  b: Vec2
  dzA: number
  dzB: number
  /** comprimento em planta e comprimento real, m */
  planLength: number
  length: number
  /** ângulo com a horizontal, graus (positivo = sobe de a para b) */
  angleDeg: number
  inclined: boolean
}

/** geometria de cada trecho da viga */
export function beamSegments(beam: Pick<Beam, 'dz' | 'path'>): BeamSegmentAxis[] {
  const out: BeamSegmentAxis[] = []
  for (let i = 0; i + 1 < beam.path.length; i++) {
    const a = beam.path[i]
    const b = beam.path[i + 1]
    const dzA = beamVertexDz(beam, i)
    const dzB = beamVertexDz(beam, i + 1)
    const planLength = Math.hypot(b.x - a.x, b.y - a.y)
    const rise = dzB - dzA
    out.push({
      index: i,
      a,
      b,
      dzA,
      dzB,
      planLength,
      length: Math.hypot(planLength, rise),
      angleDeg: (Math.atan2(rise, planLength) * 180) / Math.PI,
      inclined: Math.abs(rise) > BEAM_DZ_EPS,
    })
  }
  return out
}

export interface BeamAxisInfo {
  inclined: boolean
  planLength: number
  /** comprimento real (soma dos trechos), m */
  length: number
  /** maior inclinação entre os trechos, graus (em módulo) */
  maxAngleDeg: number
  /** menor e maior desnível dos vértices, m */
  dzMin: number
  dzMax: number
}

export function beamAxisInfo(beam: Pick<Beam, 'dz' | 'path'>): BeamAxisInfo {
  const segs = beamSegments(beam)
  const dzs = beam.path.map((_, i) => beamVertexDz(beam, i))
  return {
    inclined: beamIsInclined(beam),
    planLength: segs.reduce((s, x) => s + x.planLength, 0),
    length: segs.reduce((s, x) => s + x.length, 0),
    maxAngleDeg: segs.reduce((m, x) => Math.max(m, Math.abs(x.angleDeg)), 0),
    dzMin: dzs.length ? Math.min(...dzs) : 0,
    dzMax: dzs.length ? Math.max(...dzs) : 0,
  }
}

/**
 * Normaliza `dz` para o tamanho de `path`: completa com zeros, zera valores
 * inválidos e devolve `undefined` quando a viga fica plana (o campo some).
 */
export function normalizeBeamDz(path: Vec2[], dz: (number | null | undefined)[] | undefined): number[] | undefined {
  if (!dz) return undefined
  const out = path.map((_, i) => {
    const v = dz[i]
    return typeof v === 'number' && Number.isFinite(v) && Math.abs(v) > BEAM_DZ_EPS ? v : 0
  })
  return out.some((v) => v !== 0) ? out : undefined
}

/**
 * Desníveis para um traçado NOVO da mesma viga (vértices inseridos, removidos
 * ou invertidos): cada vértice novo recebe o desnível do ponto mais próximo
 * do eixo antigo. Devolve `undefined` quando a viga fica plana.
 */
export function remapBeamDz(
  oldPath: Vec2[],
  oldDz: (number | null | undefined)[] | undefined,
  newPath: Vec2[],
): number[] | undefined {
  const base = normalizeBeamDz(oldPath, oldDz)
  if (!base || oldPath.length < 2) return undefined
  const out = newPath.map((q) => {
    let best = Infinity
    let dz = 0
    for (let i = 0; i + 1 < oldPath.length; i++) {
      const a = oldPath[i]
      const b = oldPath[i + 1]
      const L2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2
      const t = L2 < 1e-12 ? 0 : Math.min(1, Math.max(0, ((q.x - a.x) * (b.x - a.x) + (q.y - a.y) * (b.y - a.y)) / L2))
      const d = Math.hypot(q.x - (a.x + (b.x - a.x) * t), q.y - (a.y + (b.y - a.y) * t))
      if (d < best - 1e-9) {
        best = d
        dz = base[i] + (base[i + 1] - base[i]) * t
      }
    }
    return dz
  })
  return normalizeBeamDz(newPath, out)
}
