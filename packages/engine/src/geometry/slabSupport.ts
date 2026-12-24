import type { FloorPlan, Slab, Vec2 } from '../model/types'
import { dist, projectOnSegment } from './geometry'
import { edgeContinuous, isRectangular, oneWayTributaryAreas, simplifyPolygon } from './slabEdges'

/**
 * ESQUEMA DE APOIO da laje: que bordas têm viga (ou parede estrutural) e, por
 * direção, se a faixa vence um vão (dois apoios), está em BALANÇO (um apoio)
 * ou não tem apoio. O contorno é geometria; apoio é só onde existe elemento
 * que o sustente (NBR 6118 §14.7 — as condições de contorno são as reais).
 */

/**
 * distância máxima da borda ao eixo da viga, m. O contorno simplificado pode
 * se afastar até 2 cm do original (vértices quase colineares descartados).
 */
const EDGE_TOL = 0.025

export type StripSupport = 'vao' | 'balanco' | 'livre'

/** bordas do contorno com viga ou parede estrutural (≥ 2 de 3 amostras sobre o eixo) */
export function supportedSlabEdges(plan: FloorPlan, polygon: Vec2[]): number[] {
  const nearPath = (p: Vec2, path: Vec2[]): boolean => {
    for (let i = 0; i + 1 < path.length; i++) {
      if (projectOnSegment(p, path[i], path[i + 1]).d <= EDGE_TOL) return true
    }
    return false
  }
  const near = (p: Vec2): boolean =>
    plan.beams.some((b) => nearPath(p, b.path)) ||
    (plan.masonryWalls ?? []).some((w) => nearPath(p, w.path))
  const out: number[] = []
  for (let e = 0; e < polygon.length; e++) {
    const a = polygon[e]
    const b = polygon[(e + 1) % polygon.length]
    const hits = [0.25, 0.5, 0.75].filter((t) =>
      near({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }),
    )
    if (hits.length >= 2) out.push(e)
  }
  return out
}

/** fração da borda a–b que tem viga ou parede embaixo */
function supportedFraction(plan: FloorPlan, a: Vec2, b: Vec2): number {
  const L = dist(a, b)
  if (L < 1e-6) return 1
  const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L }
  const t = (p: Vec2) => (p.x - a.x) * u.x + (p.y - a.y) * u.y
  const off = (p: Vec2) => Math.abs((p.x - a.x) * u.y - (p.y - a.y) * u.x)
  const parts: [number, number][] = []
  for (const w of [...plan.beams.map((x) => x.path), ...(plan.masonryWalls ?? []).map((x) => x.path)]) {
    for (let i = 0; i + 1 < w.length; i++) {
      if (off(w[i]) > EDGE_TOL || off(w[i + 1]) > EDGE_TOL) continue
      const lo = Math.max(0, Math.min(t(w[i]), t(w[i + 1])))
      const hi = Math.min(L, Math.max(t(w[i]), t(w[i + 1])))
      if (hi > lo) parts.push([lo, hi])
    }
  }
  parts.sort((p, q) => p[0] - q[0])
  let covered = 0
  let end = 0
  for (const [lo, hi] of parts) {
    if (hi <= end) continue
    covered += hi - Math.max(lo, end)
    end = hi
  }
  // viga quase paralela, fora da tolerância numa ponta: a borda conta inteira
  return covered < 1e-6 || L - covered < 2 * EDGE_TOL ? 1 : covered / L
}

/** laje que trabalha predominantemente em balanço */
export interface SlabCantilever {
  /** borda de apoio, m */
  a: Vec2
  b: Vec2
  /** comprimento do balanço, do eixo do apoio à extremidade livre, m */
  length: number
  /** há laje do outro lado do apoio para equilibrar o momento? */
  continuous: boolean
  /**
   * comprimento da borda ÷ trecho dela com viga (≥ 1): no beiral que passa do
   * canto da viga, a carga da ponta também desce no trecho apoiado
   */
  loadFactor: number
  /** só esta borda tem apoio (nenhuma outra ajuda) */
  pure: boolean
}

export interface SlabScheme {
  /** contorno simplificado; as bordas abaixo são índices dele */
  polygon: Vec2[]
  rectangular: boolean
  supported: number[]
  /** faixas das direções A (∥ 1ª borda) e B — só p/ contorno retangular */
  a: StripSupport | null
  b: StripSupport | null
  cantilever: SlabCantilever | null
  /** borda sem viga dividida com outra laje (painel partido sem apoio na divisa) */
  sharedFreeEdge: boolean
}

export function slabScheme(plan: FloorPlan, slab: Slab): SlabScheme {
  const polygon = simplifyPolygon(slab.polygon)
  const n = polygon.length
  const rectangular = isRectangular(slab.polygon)
  const supported = supportedSlabEdges(plan, polygon)
  const has = (e: number) => supported.includes(e)
  const others = plan.slabs.filter((s) => s.id !== slab.id)
  const cont = (e: number) => edgeContinuous(polygon[e], polygon[(e + 1) % n], others)
  const strip = (e1: number, e2: number): StripSupport => {
    const k = (has(e1) ? 1 : 0) + (has(e2) ? 1 : 0)
    return k === 2 ? 'vao' : k === 1 ? 'balanco' : 'livre'
  }
  const pure = supported.length === 1
  const cantFrom = (e: number, length: number): SlabCantilever => ({
    a: polygon[e],
    b: polygon[(e + 1) % n],
    length,
    continuous: cont(e),
    loadFactor: 1 / Math.max(supportedFraction(plan, polygon[e], polygon[(e + 1) % n]), 0.1),
    pure,
  })
  let a: StripSupport | null = null
  let b: StripSupport | null = null
  let cantilever: SlabCantilever | null = null
  if (rectangular) {
    a = strip(1, 3)
    b = strip(0, 2)
    const lA = dist(polygon[0], polygon[1])
    const lB = dist(polygon[1], polygon[2])
    const cA = a === 'balanco' ? cantFrom(has(1) ? 1 : 3, lA) : null
    const cB = b === 'balanco' ? cantFrom(has(0) ? 0 : 2, lB) : null
    if (cA && cB) {
      // canto: a direção com continuidade e, no empate, o balanço menor
      cantilever = cA.continuous !== cB.continuous ? (cA.continuous ? cA : cB) : lA <= lB ? cA : cB
    } else if (cA || cB) {
      const c = (cA ?? cB)!
      const other = cA ? b : a
      const lOther = cA ? lB : lA
      // três bordas apoiadas: só é balanço se o outro vão passa do dobro dele
      if (other === 'livre' || (c.continuous && lOther > 2 * c.length)) cantilever = c
    }
  } else if (pure) {
    const e = supported[0]
    const p = polygon[e]
    const q = polygon[(e + 1) % n]
    const l = dist(p, q) || 1
    const length = Math.max(
      ...polygon.map((v) => Math.abs((v.x - p.x) * (q.y - p.y) - (v.y - p.y) * (q.x - p.x)) / l),
    )
    cantilever = cantFrom(e, length)
  }
  return {
    polygon,
    rectangular,
    supported,
    a,
    b,
    cantilever,
    sharedFreeEdge: polygon.some((_, e) => !has(e) && cont(e)),
  }
}

/** dois segmentos na mesma reta (2 cm) e com trecho em comum? */
function sameLine(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const l = dist(a, b)
  if (l < 1e-6) return false
  const ux = (b.x - a.x) / l
  const uy = (b.y - a.y) / l
  const off = (p: Vec2) => Math.abs((p.x - a.x) * uy - (p.y - a.y) * ux)
  if (off(c) > 0.02 || off(d) > 0.02) return false
  const t = (p: Vec2) => (p.x - a.x) * ux + (p.y - a.y) * uy
  return Math.min(l, Math.max(t(c), t(d))) - Math.max(0, Math.min(t(c), t(d))) > 0.02
}

/**
 * Lajes vizinhas capazes de ENGASTAR a laje na borda a–b. A que está em
 * balanço a partir desta mesma borda não engasta ninguém: o momento que ela
 * entrega é só o do próprio balanço, e contar com wl²/8 do vão vizinho
 * reduziria a armadura positiva dele contra a segurança.
 */
export function restrainingSlabs(plan: FloorPlan, slab: Slab): (a: Vec2, b: Vec2) => Slab[] {
  const others = plan.slabs
    .filter((s) => s.id !== slab.id)
    .map((s) => {
      const sch = slabScheme(plan, s)
      const p = sch.polygon
      const from: [Vec2, Vec2][] = []
      if (sch.rectangular) {
        for (const e of sch.supported)
          if (!sch.supported.includes((e + 2) % 4)) from.push([p[e], p[(e + 1) % 4]])
      } else if (sch.cantilever) from.push([sch.cantilever.a, sch.cantilever.b])
      return { s, from }
    })
  return (a, b) => others.filter((o) => !o.from.some(([c, d]) => sameLine(a, b, c, d))).map((o) => o.s)
}

/**
 * Laje de nervuras/vigotas em uma direção: fração das pontas de nervura que
 * chegam a uma borda SEM apoio (0 = todas apoiadas nas duas pontas).
 */
export function unsupportedRibEnds(scheme: SlabScheme, axis: 'x' | 'y'): number {
  const shares = oneWayTributaryAreas(scheme.polygon, axis)
  const total = shares.reduce((s, v) => s + v, 0)
  if (total < 1e-12) return 0
  return shares.reduce((s, v, e) => s + (scheme.supported.includes(e) ? 0 : v), 0) / total
}
