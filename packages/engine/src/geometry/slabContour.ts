import type { FloorPlan, Slab, Vec2 } from '../model/types'
import { detectFaces } from './faces'
import {
  bbox,
  dist,
  pointInPolygon,
  polygonArea,
  projectOnSegment,
  segIntersection,
  signedArea,
  type Segment,
} from './geometry'
import { simplifyPolygon } from './slabEdges'

/**
 * LAJE POR CONTORNO LIVRE (issue #17). O contorno é desenhado sem depender das
 * vigas; onde ele passa por cima delas, é dividido em painéis: cada um fica com
 * as vigas nas bordas, que é o que o cálculo precisa para saber onde há apoio
 * e onde há balanço. Um beiral que contorna um canto de viga é cortado no
 * prolongamento da viga, para que cada trecho tenha a sua linha de apoio.
 */

/** painel mais estreito que isto é sobra (contorno traçado na face da viga), m */
const SLIVER = 0.12

/** contorno fechado sem lados que se cruzam, com ≥ 3 vértices e área */
export function isValidContour(poly: Vec2[]): boolean {
  const p = simplifyPolygon(poly)
  const n = p.length
  if (n < 3 || polygonArea(p) < 0.01) return false
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue
      if (segIntersection(p[i], p[(i + 1) % n], p[j], p[(j + 1) % n])) return false
      // vértice tocando outro lado também parte o contorno em dois
      if (
        projectOnSegment(p[i], p[j], p[(j + 1) % n]).d < 1e-3 ||
        projectOnSegment(p[j], p[i], p[(i + 1) % n]).d < 1e-3
      )
        return false
    }
  }
  return true
}

/** um ponto com folga dentro do polígono (o melhor entre os triângulos de vértices) */
export function interiorPoint(poly: Vec2[]): Vec2 {
  const n = poly.length
  let best = poly[0]
  let bestD = -1
  const consider = (q: Vec2) => {
    if (!pointInPolygon(q, poly)) return
    let d = Infinity
    for (let e = 0; e < n; e++) d = Math.min(d, projectOnSegment(q, poly[e], poly[(e + 1) % n]).d)
    if (d > bestD) {
      bestD = d
      best = q
    }
  }
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++)
      for (let k = j + 1; k < n; k++)
        consider({ x: (poly[i].x + poly[j].x + poly[k].x) / 3, y: (poly[i].y + poly[j].y + poly[k].y) / 3 })
  return best
}

const edgesOf = (poly: Vec2[]): Segment[] => poly.map((a, i) => ({ a, b: poly[(i + 1) % poly.length] }))
const beamSegments = (plan: FloorPlan): Segment[] => [
  ...plan.beams.flatMap((b) => b.path.slice(0, -1).map((a, i) => ({ a, b: b.path[i + 1] }))),
  ...(plan.masonryWalls ?? []).flatMap((w) => w.path.slice(0, -1).map((a, i) => ({ a, b: w.path[i + 1] }))),
]
const onSegments = (p: Vec2, segs: Segment[]): boolean =>
  segs.some((s) => projectOnSegment(p, s.a, s.b).d < 2e-3)

/**
 * Borda traçada na FACE da viga (ou perto dela) vai para o eixo, que é onde o
 * cálculo põe o apoio — a mesma convenção das lajes criadas por clique.
 */
export function contourToBeamAxes(plan: FloorPlan, contourRaw: Vec2[]): Vec2[] {
  const poly = simplifyPolygon(contourRaw)
  const n = poly.length
  if (n < 3) return poly
  const axes = [
    ...plan.beams.flatMap((b) =>
      b.path.slice(0, -1).map((a, i) => ({ a, b: b.path[i + 1], half: b.section.bw / 2 })),
    ),
    ...(plan.masonryWalls ?? []).flatMap((w) =>
      w.path.slice(0, -1).map((a, i) => ({ a, b: w.path[i + 1], half: w.thickness / 2 })),
    ),
  ]
  let moved = false
  const lines = edgesOf(poly).map((e) => {
    const L = dist(e.a, e.b)
    const u = { x: (e.b.x - e.a.x) / L, y: (e.b.y - e.a.y) / L }
    let best: { a: Vec2; b: Vec2 } | null = null
    let bestD = Infinity
    for (const x of axes) {
      const l = dist(x.a, x.b)
      if (l < 1e-3) continue
      const v = { x: (x.b.x - x.a.x) / l, y: (x.b.y - x.a.y) / l }
      if (Math.abs(u.x * v.y - u.y * v.x) > 0.01) continue
      const off = Math.abs((e.a.x - x.a.x) * v.y - (e.a.y - x.a.y) * v.x)
      if (off < 1e-3 || off > x.half + 0.02 || off >= bestD) continue
      const t = (p: Vec2) => (p.x - x.a.x) * v.x + (p.y - x.a.y) * v.y
      const over = Math.min(l, Math.max(t(e.a), t(e.b))) - Math.max(0, Math.min(t(e.a), t(e.b)))
      if (over < 0.3 * Math.min(L, l)) continue
      bestD = off
      best = { a: x.a, b: x.b }
    }
    if (!best) return e
    moved = true
    return best
  })
  if (!moved) return poly
  const out: Vec2[] = []
  for (let i = 0; i < n; i++) {
    const p = lines[(i - 1 + n) % n]
    const q = lines[i]
    const r = { x: p.b.x - p.a.x, y: p.b.y - p.a.y }
    const s = { x: q.b.x - q.a.x, y: q.b.y - q.a.y }
    const den = r.x * s.y - r.y * s.x
    if (Math.abs(den) < 1e-6 * Math.hypot(r.x, r.y) * Math.hypot(s.x, s.y)) return poly
    const t = ((q.a.x - p.a.x) * s.y - (q.a.y - p.a.y) * s.x) / den
    const v = { x: p.a.x + r.x * t, y: p.a.y + r.y * t }
    // canto muito agudo: a interseção fugiria; mantém o que foi desenhado
    if (dist(v, poly[i]) > 0.6) return poly
    out.push(v)
  }
  return isValidContour(out) ? out : poly
}

/** pedaços de um segmento dentro do contorno (sem os que correm sobre a borda) */
function clipInside(s: Segment, contour: Vec2[]): Segment[] {
  const L = dist(s.a, s.b)
  if (L < 1e-3) return []
  const cuts = [0, 1]
  for (const e of edgesOf(contour)) {
    const q = segIntersection(s.a, s.b, e.a, e.b)
    if (q) cuts.push(projectOnSegment(q, s.a, s.b).t)
    for (const v of [e.a, e.b]) {
      const pr = projectOnSegment(v, s.a, s.b)
      if (pr.d < 1e-3) cuts.push(pr.t)
    }
  }
  cuts.sort((a, b) => a - b)
  const at = (t: number) => ({ x: s.a.x + (s.b.x - s.a.x) * t, y: s.a.y + (s.b.y - s.a.y) * t })
  const out: Segment[] = []
  for (let i = 0; i + 1 < cuts.length; i++) {
    if ((cuts[i + 1] - cuts[i]) * L < 1e-3) continue
    const m = at((cuts[i] + cuts[i + 1]) / 2)
    if (pointInPolygon(m, contour) && !onSegments(m, edgesOf(contour)))
      out.push({ a: at(cuts[i]), b: at(cuts[i + 1]) })
  }
  return out
}

/** segmento de `from` na direção `u` até o primeiro obstáculo */
function shoot(from: Vec2, u: Vec2, segs: Segment[]): Segment | null {
  const far = { x: from.x + u.x * 1e4, y: from.y + u.y * 1e4 }
  let best: Vec2 | null = null
  let bestD = Infinity
  for (const s of segs) {
    const q = segIntersection(from, far, s.a, s.b)
    if (!q) continue
    const d = dist(from, q)
    if (d > 5e-3 && d < bestD) {
      bestD = d
      best = q
    }
  }
  return best ? { a: from, b: best } : null
}

/**
 * Divide o contorno nas vigas (e paredes estruturais) que passam por dentro
 * dele. `existing` = lajes já lançadas: as áreas delas são descontadas.
 */
export function splitContour(plan: FloorPlan, contourRaw: Vec2[], existing: Slab[] = []): Vec2[][] {
  let contour = contourToBeamAxes(plan, contourRaw)
  if (signedArea(contour) < 0) contour = [...contour].reverse()
  const border = edgesOf(contour)
  const inner = beamSegments(plan).flatMap((s) => clipInside(s, contour))
  const taken = existing.flatMap((s) => edgesOf(s.polygon)).flatMap((s) => clipInside(s, contour))
  const lines = [...inner, ...taken]
  const cuts: Segment[] = []

  // direção do prolongamento nos cantos: a do lado maior do conjunto de vigas,
  // para os beirais dos lados compridos ficarem inteiros
  const bb = lines.length > 0 ? bbox(lines.flatMap((s) => [s.a, s.b])) : null
  const alongX = !bb || bb.max.x - bb.min.x >= bb.max.y - bb.min.y

  // vigas soltas dentro do contorno (o beiral dá a volta na casa): liga cada
  // conjunto à borda; sem isso a face externa não enxerga o vão no meio
  for (let guard = 0; guard < 100; guard++) {
    const all = [...lines, ...cuts]
    const linked: Segment[] = []
    let pool = all
    let front = border
    while (front.length > 0) {
      const next = pool.filter((s) =>
        front.some(
          (f) =>
            segIntersection(s.a, s.b, f.a, f.b) !== null ||
            projectOnSegment(s.a, f.a, f.b).d < 2e-3 ||
            projectOnSegment(s.b, f.a, f.b).d < 2e-3 ||
            projectOnSegment(f.a, s.a, s.b).d < 2e-3 ||
            projectOnSegment(f.b, s.a, s.b).d < 2e-3,
        ),
      )
      linked.push(...next)
      pool = pool.filter((s) => !next.includes(s))
      front = next
    }
    if (pool.length === 0) break
    // o ponto extremo do conjunto solto, prolongado na direção escolhida
    const pts = pool.flatMap((s) => [s.a, s.b])
    const key = (p: Vec2) => (alongX ? p.y * 1e4 - p.x : p.x * 1e4 - p.y)
    const p0 = pts.reduce((m, p) => (key(p) > key(m) ? p : m))
    const cut = shoot(p0, alongX ? { x: -1, y: 0 } : { x: 0, y: -1 }, [...border, ...all])
    if (!cut) break
    cuts.push(cut)
  }

  const facesNow = () =>
    detectFaces([...border, ...lines, ...cuts])
      .map((f) => ({ raw: f, clean: simplifyPolygon(f) }))
      .filter((f) => {
        const q = interiorPoint(f.clean)
        return pointInPolygon(q, contour) && !existing.some((s) => pointInPolygon(q, s.polygon))
      })

  // canto de viga que entra no painel (ângulo > 180°): prolonga uma das vigas
  for (let guard = 0; guard < 200; guard++) {
    let cut: Segment | null = null
    for (const { raw: f } of facesNow()) {
      const n = f.length
      for (let i = 0; i < n && !cut; i++) {
        const a = f[(i - 1 + n) % n]
        const b = f[i]
        const c = f[(i + 1) % n]
        const turn = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
        if (turn > -1e-6 * dist(a, b) * dist(b, c) - 1e-9) continue
        // só canto formado por vigas: o recorte desenhado no contorno é da laje
        if (onSegments(b, border)) continue
        const dirs = [
          { x: b.x - a.x, y: b.y - a.y },
          { x: b.x - c.x, y: b.y - c.y },
        ]
          .map((d) => ({ x: d.x / (Math.hypot(d.x, d.y) || 1), y: d.y / (Math.hypot(d.x, d.y) || 1) }))
          .sort((p, q) => (alongX ? Math.abs(q.x) - Math.abs(p.x) : Math.abs(q.y) - Math.abs(p.y)))
        cut = shoot(b, dirs[0], [...border, ...lines, ...cuts])
      }
      if (cut) break
    }
    if (!cut) break
    cuts.push(cut)
  }

  return facesNow()
    .map((f) => f.clean)
    .filter((p) => {
      const longest = Math.max(...edgesOf(p).map((s) => dist(s.a, s.b)))
      return polygonArea(p) / longest >= SLIVER
    })
}

/** duas lajes ocupam a mesma área? (dividir uma borda não conta) */
export function slabsOverlap(a: Slab, b: Slab): boolean {
  const pa = simplifyPolygon(a.polygon)
  const pb = simplifyPolygon(b.polygon)
  if (pa.length < 3 || pb.length < 3) return false
  const ba = bbox(pa)
  const bb = bbox(pb)
  if (ba.max.x <= bb.min.x || bb.max.x <= ba.min.x || ba.max.y <= bb.min.y || bb.max.y <= ba.min.y) return false
  const deep = (poly: Vec2[], other: Vec2[]) =>
    edgesOf(poly)
      .flatMap((e) => clipInside(e, other))
      .some((s) => {
        const m = { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 }
        return dist(s.a, s.b) > 0.05 && Math.min(...edgesOf(other).map((e) => projectOnSegment(m, e.a, e.b).d)) > 0.05
      })
  return (
    pointInPolygon(interiorPoint(pa), pb) || pointInPolygon(interiorPoint(pb), pa) || deep(pa, pb) || deep(pb, pa)
  )
}

/** vigas que passam por dentro da laje (não na borda): ela precisa ser dividida */
export function beamsCrossingSlab(plan: FloorPlan, slab: Slab): string[] {
  const poly = simplifyPolygon(slab.polygon)
  return plan.beams
    .filter((b) =>
      b.path
        .slice(0, -1)
        .some((a, i) =>
          clipInside({ a, b: b.path[i + 1] }, poly).some((s) => {
            const m = { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 }
            return dist(s.a, s.b) > 0.3 && !edgesOf(poly).some((e) => projectOnSegment(m, e.a, e.b).d < SLIVER)
          }),
        ),
    )
    .map((b) => b.name)
}
