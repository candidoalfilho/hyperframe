import type { Project, Vec2 } from '../model/types'
import { columnElevations, columnIsInclined } from '../model/columnAxis'
import { columnHalfExtents } from '../model/columnSection'
import { beamAxisPath } from '../geometry/beamOutline'
import { beamVertexDz } from '../model/beamAxis'

/**
 * Vista de elevação (issue #55, entrega 1): a estrutura inteira projetada num
 * plano vertical, sem perspectiva, vista de fora por um dos quatro lados.
 *
 * Convenção: +Y da planta é o NORTE e +X o LESTE. "Elevação Norte" é a face
 * norte do edifício — o observador está ao norte, olhando para o sul.
 * Na vista, `u` cresce da esquerda para a direita de quem olha e `z` é a cota.
 */

export type ElevationSide = 'N' | 'S' | 'E' | 'W'

export const ELEVATION_SIDES: ElevationSide[] = ['N', 'S', 'E', 'W']

export const ELEVATION_LABEL: Record<ElevationSide, string> = {
  N: 'Norte',
  S: 'Sul',
  E: 'Leste',
  W: 'Oeste',
}

/** para onde o observador olha em cada vista */
export const ELEVATION_LOOKING: Record<ElevationSide, string> = {
  N: 'sul',
  S: 'norte',
  E: 'oeste',
  W: 'leste',
}

export interface ElevationPoint {
  u: number
  z: number
}

export interface ElevationShape {
  kind: 'column' | 'beam' | 'slab'
  /** id do elemento de modelagem (o mesmo em todos os pavimentos da planta) */
  id: string
  name: string
  /** nível a que a peça pertence: o da viga ou da laje; no pilar, o do topo */
  levelIndex: number
  /** contorno na vista, m */
  polygon: ElevationPoint[]
  /** distância do observador ao elemento, m (menor = mais perto) */
  depth: number
}

export interface ElevationLevel {
  id: string
  name: string
  index: number
  /** cota do nível, m */
  elevation: number
  /** altura até o nível de baixo, m (null no primeiro) */
  storyHeight: number | null
  planName: string | null
}

export interface ElevationViewModel {
  side: ElevationSide
  /** do mais distante para o mais próximo (ordem de desenho) */
  shapes: ElevationShape[]
  /** de baixo para cima */
  levels: ElevationLevel[]
  /** limites do que há para ver, m */
  bounds: { uMin: number; uMax: number; zMin: number; zMax: number }
}

/** coordenada horizontal de um ponto da planta na vista */
export function elevationU(side: ElevationSide, p: Vec2): number {
  switch (side) {
    case 'S':
      return p.x
    case 'N':
      return -p.x
    case 'E':
      return p.y
    case 'W':
      return -p.y
  }
}

/** coordenada da planta que mede a profundidade: cresce AFASTANDO do observador */
function away(side: ElevationSide, p: Vec2): number {
  switch (side) {
    case 'S':
      return p.y
    case 'N':
      return -p.y
    case 'E':
      return -p.x
    case 'W':
      return p.x
  }
}

export function buildElevationView(project: Project, side: ElevationSide): ElevationViewModel {
  const levels = [...project.levels].sort((a, b) => a.elevation - b.elevation)
  const raw: (Omit<ElevationShape, 'depth'> & { away: number })[] = []
  const isNS = side === 'N' || side === 'S'

  // ---- pilares: da base ao topo, com a largura que a seção mostra nesta vista ----
  for (const col of project.columns) {
    const { zBase, zTop } = columnElevations(col, levels)
    if (zTop - zBase < 1e-6) continue
    const he = columnHalfExtents(col)
    const half = isNS ? he.dx : he.dy
    const top = columnIsInclined(col)
      ? { x: col.pos.x + col.topOffset!.x, y: col.pos.y + col.topOffset!.y }
      : col.pos
    const u0 = elevationU(side, col.pos)
    const u1 = elevationU(side, top)
    const topIndex = levels.findIndex((l) => l.id === col.topLevelId)
    raw.push({
      kind: 'column',
      id: col.id,
      name: col.name,
      levelIndex: topIndex >= 0 ? topIndex : levels.length - 1,
      polygon: [
        { u: u0 - half, z: zBase },
        { u: u0 + half, z: zBase },
        { u: u1 + half, z: zTop },
        { u: u1 - half, z: zTop },
      ],
      away: Math.min(away(side, col.pos), away(side, top)),
    })
  }

  levels.forEach((level, li) => {
    if (!level.planId) return
    const plan = project.plans.find((p) => p.id === level.planId)
    if (!plan) return
    const z = level.elevation

    // ---- vigas: face de cima no pavimento (ou no desnível), altura para baixo ----
    for (const beam of plan.beams) {
      const axis = beamAxisPath(beam)
      for (let i = 0; i + 1 < axis.length; i++) {
        const a = axis[i]
        const b = axis[i + 1]
        const planLen = Math.hypot(b.x - a.x, b.y - a.y)
        if (planLen < 1e-6) continue
        const sec = beam.segmentSections?.[i] ?? beam.section
        const zA = z + beamVertexDz(beam, i)
        const zB = z + beamVertexDz(beam, i + 1)
        const uA = elevationU(side, a)
        const uB = elevationU(side, b)
        // altura da seção medida na vertical: h / cos θ na viga inclinada
        const hv = sec.h * Math.hypot(1, (zB - zA) / planLen)
        // largura que a seção mostra quando a viga é vista de topo ou de viés
        const across = Math.abs(isNS ? b.y - a.y : b.x - a.x) / planLen
        const halfW = (sec.bw / 2) * across
        const [uL, zL, uR, zR] = uA <= uB ? [uA, zA, uB, zB] : [uB, zB, uA, zA]
        raw.push({
          kind: 'beam',
          id: beam.id,
          name: beam.name,
          levelIndex: li,
          polygon: [
            { u: uL - halfW, z: zL - hv },
            { u: uR + halfW, z: zR - hv },
            { u: uR + halfW, z: zR },
            { u: uL - halfW, z: zL },
          ],
          away: Math.min(away(side, a), away(side, b)),
        })
      }
    }

    // ---- lajes: faixa da espessura, na largura que o contorno ocupa na vista ----
    for (const slab of plan.slabs) {
      if (slab.polygon.length < 3) continue
      const us = slab.polygon.map((q) => elevationU(side, q))
      const uMin = Math.min(...us)
      const uMax = Math.max(...us)
      raw.push({
        kind: 'slab',
        id: slab.id,
        name: slab.name,
        levelIndex: li,
        polygon: [
          { u: uMin, z: z - slab.thickness },
          { u: uMax, z: z - slab.thickness },
          { u: uMax, z },
          { u: uMin, z },
        ],
        away: Math.min(...slab.polygon.map((q) => away(side, q))),
      })
    }
  })

  // profundidade a partir do elemento mais próximo do observador
  const front = raw.length > 0 ? Math.min(...raw.map((s) => s.away)) : 0
  const order = { slab: 0, beam: 1, column: 2 } as const
  const shapes: ElevationShape[] = raw
    .map(({ away: aw, ...s }) => ({ ...s, depth: aw - front }))
    // do fundo para a frente; no mesmo plano, laje → viga → pilar
    .sort((p, q) => q.depth - p.depth || order[p.kind] - order[q.kind])

  const allU = shapes.flatMap((s) => s.polygon.map((q) => q.u))
  const allZ = [...shapes.flatMap((s) => s.polygon.map((q) => q.z)), ...levels.map((l) => l.elevation)]
  return {
    side,
    shapes,
    levels: levels.map((l, i) => ({
      id: l.id,
      name: l.name,
      index: i,
      elevation: l.elevation,
      storyHeight: i > 0 ? l.elevation - levels[i - 1].elevation : null,
      planName: l.planId ? (project.plans.find((p) => p.id === l.planId)?.name ?? null) : null,
    })),
    bounds: {
      uMin: allU.length ? Math.min(...allU) : 0,
      uMax: allU.length ? Math.max(...allU) : 1,
      zMin: allZ.length ? Math.min(...allZ) : 0,
      zMax: allZ.length ? Math.max(...allZ) : 1,
    },
  }
}
