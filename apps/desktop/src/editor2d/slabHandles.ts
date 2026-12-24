import { dist, simplifyPolygon, type Slab, type Vec2 } from '@hyperframe/engine'
import { hitTest, type HitContext } from './hittest'

/** alça do contorno: um vértice, ou o meio de uma borda (arrastar insere um vértice) */
export interface SlabHandle {
  pos: Vec2
  /** contorno a editar, já com o vértice inserido quando `insert` */
  polygon: Vec2[]
  /** vértice que se move */
  index: number
  insert: boolean
}

/**
 * Alças da laje selecionada. Onde há pilar, viga ou carga embaixo não há alça:
 * ali o clique e o arrasto continuam sendo do elemento.
 */
export function slabHandles(slab: Slab | null, ctx: HitContext, k: number): SlabHandle[] {
  if (!slab) return []
  const poly = simplifyPolygon(slab.polygon)
  const free = (p: Vec2) => {
    const hit = hitTest(p, ctx)
    return !hit || hit.kind === 'slab'
  }
  const out: SlabHandle[] = []
  poly.forEach((p, i) => {
    if (free(p)) out.push({ pos: p, polygon: poly, index: i, insert: false })
    const q = poly[(i + 1) % poly.length]
    const m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }
    if (dist(p, q) * k > 50 && free(m))
      out.push({ pos: m, polygon: [...poly.slice(0, i + 1), m, ...poly.slice(i + 1)], index: i + 1, insert: true })
  })
  return out
}
