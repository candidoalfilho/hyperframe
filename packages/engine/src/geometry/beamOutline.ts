/**
 * Contorno das vigas em planta com os ENCONTROS FECHADOS (issue #32).
 *
 * Cada viga era desenhada sozinha, de eixo a eixo: no canto entre duas vigas
 * faltava o quadrado de fora e sobravam, dentro do nó, as faces de uma
 * atravessando a outra. Aqui as vigas são tratadas em conjunto:
 *
 *  1. a ponta que morre sobre o eixo de outra viga é prolongada até a face de
 *     fora dessa viga e cortada rente a ela (no encontro oblíquo o topo fica
 *     inclinado, acompanhando a face);
 *  2. de cada face e de cada topo some o trecho que cai DENTRO de outra viga
 *     ou de um pilar — sobra só o contorno do conjunto.
 *
 * Resultado: canto em L completo, T aberto para a viga que chega, cruzamento
 * limpo, e a viga parando na face do pilar. Coordenadas em metros.
 */

import type { Beam, Vec2 } from '../model/types'
import { pointInPolygon } from './geometry'

/** [x1, y1, x2, y2] */
export type OutlineSeg = [number, number, number, number]

/** distância abaixo da qual a ponta de uma viga está "sobre" outra, m */
const TOUCH = 0.02
/** folga para decidir se um trecho está dentro de outra peça, m */
const EPS = 1e-4

/** paralela à polilinha a uma distância d (esquerda > 0), com esquadria nos vértices */
export function offsetPolyline(pts: Vec2[], d: number): Vec2[] {
  if (pts.length < 2) return pts.map((p) => ({ ...p }))
  // normais unitárias por segmento (direção girada +90°)
  const ns: Vec2[] = []
  for (let i = 0; i + 1 < pts.length; i++) {
    const dx = pts[i + 1].x - pts[i].x
    const dy = pts[i + 1].y - pts[i].y
    const l = Math.hypot(dx, dy) || 1
    ns.push({ x: -dy / l, y: dx / l })
  }
  const out: Vec2[] = [{ x: pts[0].x + ns[0].x * d, y: pts[0].y + ns[0].y * d }]
  for (let i = 1; i + 1 < pts.length; i++) {
    const na = ns[i - 1]
    const nb = ns[i]
    let mx = na.x + nb.x
    let my = na.y + nb.y
    const ml = Math.hypot(mx, my)
    if (ml < 1e-9) {
      mx = na.x
      my = na.y
    } else {
      mx /= ml
      my /= ml
    }
    // fator de esquadria d/cos(θ/2), limitado p/ ângulos muito fechados
    const cos = Math.max(0.25, mx * na.x + my * na.y)
    out.push({ x: pts[i].x + (mx * d) / cos, y: pts[i].y + (my * d) / cos })
  }
  const nl = ns[ns.length - 1]
  const pl = pts[pts.length - 1]
  out.push({ x: pl.x + nl.x * d, y: pl.y + nl.y * d })
  return out
}

/**
 * Eixo REAL da seção da viga em planta: a linha de lançamento deslocada de
 * `beam.offset` (viga alinhada pela face do pilar, issue #42). Sem
 * deslocamento, o próprio traçado.
 */
export function beamAxisPath(beam: Pick<Beam, 'path' | 'offset'>): Vec2[] {
  const d = beam.offset ?? 0
  return Math.abs(d) < 1e-9 ? beam.path : offsetPolyline(beam.path, d)
}

/** caminho sem vértices repetidos; `seg[i]` = trecho original do vértice i */
function cleanPath(path: Vec2[]): { pts: Vec2[]; seg: number[] } {
  const pts: Vec2[] = []
  const seg: number[] = []
  for (let i = 0; i < path.length; i++) {
    const p = path[i]
    const last = pts[pts.length - 1]
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 1e-6) {
      pts.push(p)
      seg.push(Math.min(i, path.length - 2))
    }
  }
  return { pts, seg }
}

/** ponto mais próximo de `p` na polilinha: distância, o ponto e a direção do trecho */
function nearestOnPath(path: Vec2[], p: Vec2): { d: number; x: number; y: number; tx: number; ty: number } {
  let best = { d: Infinity, x: p.x, y: p.y, tx: 1, ty: 0 }
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i]
    const b = path[i + 1]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const L2 = dx * dx + dy * dy
    if (L2 < 1e-12) continue
    const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2))
    const d = Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t)
    if (d < best.d) {
      const L = Math.sqrt(L2)
      best = { d, x: a.x + dx * t, y: a.y + dy * t, tx: dx / L, ty: dy / L }
    }
  }
  return best
}

interface Piece {
  beamId: string
  poly: Vec2[]
  box: [number, number, number, number]
}

const boxOf = (poly: Vec2[]): [number, number, number, number] => {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const p of poly) {
    x0 = Math.min(x0, p.x)
    y0 = Math.min(y0, p.y)
    x1 = Math.max(x1, p.x)
    y1 = Math.max(y1, p.y)
  }
  return [x0, y0, x1, y1]
}

function distToBoundary(poly: Vec2[], x: number, y: number): number {
  let best = Infinity
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const L2 = dx * dx + dy * dy
    const t = L2 < 1e-18 ? 0 : Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / L2))
    best = Math.min(best, Math.hypot(x - a.x - dx * t, y - a.y - dy * t))
  }
  return best
}

/** meio-plano (X − q)·n ≤ c */
interface HalfPlane {
  qx: number
  qy: number
  nx: number
  ny: number
  c: number
}

/** polígono cortado pelo meio-plano (Sutherland–Hodgman) */
function clipHalfPlane(poly: Vec2[], h: HalfPlane): Vec2[] {
  const side = (p: Vec2) => (p.x - h.qx) * h.nx + (p.y - h.qy) * h.ny - h.c
  const out: Vec2[] = []
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    const sa = side(a)
    const sb = side(b)
    if (sa <= 1e-9) out.push(a)
    if ((sa < -1e-9 && sb > 1e-9) || (sa > 1e-9 && sb < -1e-9)) {
      const t = sa / (sa - sb)
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
    }
  }
  return out
}

/** partes de [a, b] que NÃO estão dentro de nenhum dos polígonos (em parâmetros 0..1) */
function visibleParts(ax: number, ay: number, bx: number, by: number, clippers: Piece[]): [number, number][] {
  const dx = bx - ax
  const dy = by - ay
  const len = Math.hypot(dx, dy)
  if (len < 1e-9) return []
  const sx0 = Math.min(ax, bx) - EPS
  const sy0 = Math.min(ay, by) - EPS
  const sx1 = Math.max(ax, bx) + EPS
  const sy1 = Math.max(ay, by) + EPS
  let hidden: [number, number][] = []
  for (const c of clippers) {
    if (c.box[0] > sx1 || c.box[2] < sx0 || c.box[1] > sy1 || c.box[3] < sy0) continue
    // onde o segmento cruza o contorno do polígono
    const ts = [0, 1]
    for (let i = 0; i < c.poly.length; i++) {
      const p = c.poly[i]
      const q = c.poly[(i + 1) % c.poly.length]
      const ex = q.x - p.x
      const ey = q.y - p.y
      const den = dx * ey - dy * ex
      if (Math.abs(den) < 1e-12) continue // paralelos (ou sobre a borda): não cortam
      const t = ((p.x - ax) * ey - (p.y - ay) * ex) / den
      const u = ((p.x - ax) * dy - (p.y - ay) * dx) / den
      if (t > 1e-9 && t < 1 - 1e-9 && u >= -1e-9 && u <= 1 + 1e-9) ts.push(t)
    }
    ts.sort((m, n) => m - n)
    for (let i = 0; i + 1 < ts.length; i++) {
      const t0 = ts[i]
      const t1 = ts[i + 1]
      if (t1 - t0 < 1e-9) continue
      const mx = ax + dx * (t0 + t1) * 0.5
      const my = ay + dy * (t0 + t1) * 0.5
      // dentro de verdade: trecho sobre a borda de outra peça continua visível
      if (pointInPolygon({ x: mx, y: my }, c.poly) && distToBoundary(c.poly, mx, my) > EPS) hidden.push([t0, t1])
    }
  }
  if (hidden.length === 0) return [[0, 1]]
  hidden.sort((m, n) => m[0] - n[0])
  const merged: [number, number][] = []
  for (const h of hidden) {
    const last = merged[merged.length - 1]
    if (last && h[0] <= last[1] + 1e-9) last[1] = Math.max(last[1], h[1])
    else merged.push([h[0], h[1]])
  }
  hidden = merged
  const out: [number, number][] = []
  let cur = 0
  for (const [h0, h1] of hidden) {
    if (h0 - cur > 1e-9) out.push([cur, h0])
    cur = Math.max(cur, h1)
  }
  if (1 - cur > 1e-9) out.push([cur, 1])
  // descarta sobras menores que meio milímetro
  return out.filter(([t0, t1]) => (t1 - t0) * len > 5e-4)
}

/**
 * Contorno visível de cada viga da planta. `obstacles` são contornos que
 * escondem as vigas (as seções dos pilares do pavimento).
 */
export function beamPlanOutlines(beams: Beam[], obstacles: Vec2[][] = []): Map<string, OutlineSeg[]> {
  // `pts` é o eixo real da seção (com o deslocamento da viga); `launch` é a
  // linha de lançamento, que decide QUEM encontra quem — duas vigas que se
  // tocam no lançamento continuam se encontrando depois de alinhadas pela face
  const cleaned = beams
    .map((b) => {
      const c = cleanPath(b.path)
      const d = b.offset ?? 0
      return { b, seg: c.seg, launch: c.pts, pts: Math.abs(d) < 1e-9 || c.pts.length < 2 ? c.pts : offsetPolyline(c.pts, d) }
    })
    .filter((x) => x.pts.length >= 2)

  // ---- 1. pontas prolongadas até a face de fora da viga em que morrem
  /**
   * Quanto prolongar a ponta `end` (que sai na direção t) e por onde cortá-la:
   * o prolongamento leva o topo inteiro para além da face de fora da outra
   * viga, e o meio-plano dessa face apara o que passou.
   */
  const extension = (
    self: (typeof cleaned)[number],
    end: Vec2,
    launchEnd: Vec2,
    tx: number,
    ty: number,
    halfSelf: number,
  ): { ext: number; cuts: HalfPlane[] } => {
    let ext = 0
    const cuts: HalfPlane[] = []
    for (const o of cleaned) {
      if (o.b.id === self.b.id) continue
      if (nearestOnPath(o.launch, launchEnd).d > TOUCH) continue
      const n = nearestOnPath(o.pts, end)
      const sin = Math.abs(tx * n.ty - ty * n.tx)
      // quase paralelas: continuação da mesma linha, nada a prolongar
      if (sin < 0.3) continue
      const cos = Math.abs(tx * n.tx + ty * n.ty)
      const halfO = Math.max(o.b.section.bw, ...(o.b.segmentSections ?? []).map((s) => s?.bw ?? 0)) / 2
      // normal da outra viga apontando para onde esta ponta sai
      const sign = -n.ty * tx + n.tx * ty >= 0 ? 1 : -1
      const nx = -n.ty * sign
      const ny = n.tx * sign
      // quanto a ponta já passou do eixo real da outra viga (negativo: ficou aquém)
      const past = (end.x - n.x) * nx + (end.y - n.y) * ny
      ext = Math.max(ext, Math.min(Math.max(halfO - past + halfSelf * cos, 0) / sin, 4 * halfO + 2 * halfSelf + Math.abs(past)))
      cuts.push({ qx: n.x, qy: n.y, nx, ny, c: halfO })
    }
    return { ext, cuts }
  }

  const pieces: Piece[] = []
  const byBeam = new Map<string, Piece[]>()
  for (const c of cleaned) {
    const { b, pts, seg, launch } = c
    const n = pts.length
    const dir = (i: number, j: number) => {
      const L = Math.hypot(pts[j].x - pts[i].x, pts[j].y - pts[i].y) || 1
      return { x: (pts[j].x - pts[i].x) / L, y: (pts[j].y - pts[i].y) / L }
    }
    const t0 = dir(0, 1)
    const t1 = dir(n - 2, n - 1)
    const halfOf = (i: number) => (b.segmentSections?.[seg[i]] ?? b.section).bw / 2
    const e0 = extension(c, pts[0], launch[0], -t0.x, -t0.y, halfOf(0))
    const e1 = extension(c, pts[n - 1], launch[launch.length - 1], t1.x, t1.y, halfOf(n - 2))
    const ext = pts.map((p) => ({ ...p }))
    ext[0] = { x: pts[0].x - t0.x * e0.ext, y: pts[0].y - t0.y * e0.ext }
    ext[n - 1] = { x: pts[n - 1].x + t1.x * e1.ext, y: pts[n - 1].y + t1.y * e1.ext }

    const mine: Piece[] = []
    /** `first`/`last`: a peça contém a ponta inicial/final da viga (e leva os cortes dela) */
    const add = (path: Vec2[], half: number, first: boolean, last: boolean) => {
      let poly = [...offsetPolyline(path, half), ...offsetPolyline(path, -half).reverse()]
      for (const h of [...(first ? e0.cuts : []), ...(last ? e1.cuts : [])]) poly = clipHalfPlane(poly, h)
      if (poly.length >= 3) mine.push({ beamId: b.id, poly, box: boxOf(poly) })
    }
    const varied = (b.segmentSections ?? []).some((s) => s != null)
    if (!varied) add(ext, b.section.bw / 2, true, true)
    else {
      // seção por trecho: uma peça por trecho (a mudança de seção fica marcada)
      for (let i = 0; i + 1 < n; i++) add([ext[i], ext[i + 1]], halfOf(i), i === 0, i === n - 2)
    }
    byBeam.set(b.id, mine)
    pieces.push(...mine)
  }
  const blocks: Piece[] = obstacles.filter((p) => p.length >= 3).map((poly) => ({ beamId: '', poly, box: boxOf(poly) }))

  // ---- 2. de cada lado do contorno, só o que não está dentro de outra peça
  const out = new Map<string, OutlineSeg[]>()
  for (const [beamId, mine] of byBeam) {
    const segs: OutlineSeg[] = []
    for (const piece of mine) {
      const clippers = [...pieces.filter((p) => p !== piece), ...blocks]
      for (let i = 0; i < piece.poly.length; i++) {
        const a = piece.poly[i]
        const q = piece.poly[(i + 1) % piece.poly.length]
        for (const [u0, u1] of visibleParts(a.x, a.y, q.x, q.y, clippers)) {
          segs.push([
            a.x + (q.x - a.x) * u0,
            a.y + (q.y - a.y) * u0,
            a.x + (q.x - a.x) * u1,
            a.y + (q.y - a.y) * u1,
          ])
        }
      }
    }
    out.set(beamId, segs)
  }
  return out
}
