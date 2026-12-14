import {
  columnHalfExtents,
  dist,
  polygonCentroid,
  projectOnSegment,
  segIntersection,
  type Beam,
  type Column,
  type Grid,
  type Vec2,
} from '@hyperframe/engine'

/**
 * Referências a objetos do editor 2D (snap) — issue #43. Cada modo pode ser
 * ligado e desligado; entre os ligados vale a ordem de prioridade abaixo e,
 * dentro do modo, o ponto mais próximo do cursor.
 *
 *  1. node          cruzamento de eixos da grelha e cargas pontuais
 *  2. column        centro de pilar
 *  3. endpoint      extremidade: vértice de viga, laje, região ou muro; canto de pilar
 *  4. intersection  cruzamento entre vigas, e de viga com eixo
 *  5. midpoint      meio de trecho de viga, de lado de laje ou de face de pilar
 *  6. gcenter       centro geométrico de laje ou região
 *  7. perpendicular pé da perpendicular do ponto anterior sobre viga ou eixo
 *  8. axis          sobre uma linha de eixo
 *  9. online        ponto mais próximo sobre uma viga
 * 10. extension     no prolongamento de um trecho de viga
 * 11. parallel      direção paralela a uma viga, a partir do ponto anterior
 */
export type SnapKind =
  | 'node'
  | 'column'
  | 'endpoint'
  | 'intersection'
  | 'midpoint'
  | 'gcenter'
  | 'perpendicular'
  | 'axis'
  | 'extension'
  | 'online'
  | 'parallel'

export const SNAP_KINDS: SnapKind[] = [
  'node',
  'column',
  'endpoint',
  'intersection',
  'midpoint',
  'gcenter',
  'perpendicular',
  'axis',
  'online',
  'extension',
  'parallel',
]

/** nome do modo na interface (e o termo equivalente dos programas de CAD) */
export const SNAP_LABEL: Record<SnapKind, { name: string; cad: string; hint: string }> = {
  node: { name: 'Nó', cad: 'Node', hint: 'cruzamento de eixos e carga pontual' },
  column: { name: 'Centro', cad: 'Center', hint: 'centro de pilar' },
  endpoint: { name: 'Extremidade', cad: 'Endpoint', hint: 'ponta e vértice de viga, laje e muro; canto de pilar' },
  intersection: { name: 'Interseção', cad: 'Intersection', hint: 'cruzamento entre vigas e de viga com eixo' },
  midpoint: { name: 'Ponto médio', cad: 'Midpoint', hint: 'meio de trecho de viga, lado de laje e face de pilar' },
  gcenter: { name: 'Centro geométrico', cad: 'Geometric Center', hint: 'centro de laje ou região' },
  perpendicular: { name: 'Perpendicular', cad: 'Perpendicular', hint: 'pé da perpendicular a partir do ponto anterior' },
  axis: { name: 'Sobre o eixo', cad: 'Nearest', hint: 'ponto sobre uma linha de eixo' },
  extension: { name: 'Extensão', cad: 'Extension', hint: 'prolongamento de um trecho de viga' },
  online: { name: 'Sobre a viga', cad: 'Nearest', hint: 'ponto mais próximo sobre uma viga' },
  parallel: { name: 'Paralela', cad: 'Parallel', hint: 'direção paralela a uma viga, a partir do ponto anterior' },
}

export type SnapModes = Record<SnapKind, boolean>

/**
 * Padrão: o que o editor sempre teve, mais interseção e perpendicular.
 * Extensão, paralela e centro geométrico vêm desligados — prendem o cursor em
 * mais lugares e atrapalham quem não precisa deles.
 */
export const DEFAULT_SNAP_MODES: SnapModes = {
  node: true,
  column: true,
  endpoint: true,
  intersection: true,
  midpoint: true,
  gcenter: false,
  perpendicular: true,
  axis: true,
  extension: false,
  online: true,
  parallel: false,
}

export interface SnapResult {
  point: Vec2
  kind: SnapKind
}

interface Seg {
  a: Vec2
  b: Vec2
}

export interface SnapData {
  xs: number[]
  ys: number[]
  intersections: Vec2[]
  columns: Vec2[]
  endpoints: Vec2[]
  midpoints: Vec2[]
  segments: Seg[]
  /** cruzamentos entre vigas e de viga com linha de eixo */
  crossings: Vec2[]
  /** centros geométricos de lajes e regiões */
  centroids: Vec2[]
}

/** polígonos e pontos da planta além de pilares e vigas */
export interface SnapExtras {
  polygons?: Vec2[][]
  /** polilinhas abertas (muros) */
  paths?: Vec2[][]
  /** pontos isolados (cargas pontuais) */
  points?: Vec2[]
}

/** arredonda para múltiplo de 0,05 m */
export function round05(v: number): number {
  return Math.round(v * 20) / 20
}

export function roundPoint05(p: Vec2): Vec2 {
  return { x: round05(p.x), y: round05(p.y) }
}

const same = (a: Vec2, b: Vec2) => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6

export function buildSnapData(
  grid: Grid,
  columns: Column[],
  beams: Beam[],
  extras: SnapExtras = {},
): SnapData {
  const xs = grid.xAxes.map((a) => a.pos)
  const ys = grid.yAxes.map((a) => a.pos)
  const intersections: Vec2[] = []
  for (const x of xs) for (const y of ys) intersections.push({ x, y })
  for (const p of extras.points ?? []) intersections.push(p)

  const endpoints: Vec2[] = []
  const midpoints: Vec2[] = []
  const segments: Seg[] = []
  for (const b of beams) {
    for (const p of b.path) endpoints.push(p)
    for (let i = 0; i + 1 < b.path.length; i++) {
      const a = b.path[i]
      const c = b.path[i + 1]
      midpoints.push({ x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 })
      segments.push({ a, b: c })
    }
  }
  // lajes e regiões: vértices, meio de cada lado e centro geométrico
  const centroids: Vec2[] = []
  for (const poly of extras.polygons ?? []) {
    if (poly.length < 3) continue
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]
      const c = poly[(i + 1) % poly.length]
      endpoints.push(a)
      midpoints.push({ x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 })
    }
    centroids.push(polygonCentroid(poly))
  }
  for (const path of extras.paths ?? []) {
    for (const p of path) endpoints.push(p)
    for (let i = 0; i + 1 < path.length; i++) {
      midpoints.push({ x: (path[i].x + path[i + 1].x) / 2, y: (path[i].y + path[i + 1].y) / 2 })
    }
  }
  // faces (meio de cada lado) e cantos da seção dos pilares: a viga pode ser
  // lançada na face — a análise liga ao nó do pilar o que cai dentro da seção
  const columnFaces: Vec2[] = []
  const columnCorners: Vec2[] = []
  for (const c of columns) {
    const { dx, dy } = columnHalfExtents(c)
    columnFaces.push(
      { x: c.pos.x - dx, y: c.pos.y },
      { x: c.pos.x + dx, y: c.pos.y },
      { x: c.pos.x, y: c.pos.y - dy },
      { x: c.pos.x, y: c.pos.y + dy },
    )
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      columnCorners.push({ x: c.pos.x + sx * dx, y: c.pos.y + sy * dy })
    }
  }
  // cruzamentos: viga × viga (fora dos vértices comuns) e viga × linha de eixo
  const crossings: Vec2[] = []
  const pushCross = (p: Vec2 | null) => {
    if (p && !crossings.some((q) => same(p, q))) crossings.push(p)
  }
  for (let i = 0; i < segments.length; i++) {
    for (let j = i + 1; j < segments.length; j++) {
      const s = segments[i]
      const t = segments[j]
      const p = segIntersection(s.a, s.b, t.a, t.b)
      // vértice comum das duas vigas já é extremidade
      const shared = !!p && (same(p, s.a) || same(p, s.b)) && (same(p, t.a) || same(p, t.b))
      if (p && !shared) pushCross(p)
    }
  }
  for (const s of segments) {
    const dx = s.b.x - s.a.x
    const dy = s.b.y - s.a.y
    for (const x of xs) {
      if (Math.abs(dx) < 1e-9) continue
      const t = (x - s.a.x) / dx
      if (t > 1e-6 && t < 1 - 1e-6) pushCross({ x, y: s.a.y + dy * t })
    }
    for (const y of ys) {
      if (Math.abs(dy) < 1e-9) continue
      const t = (y - s.a.y) / dy
      if (t > 1e-6 && t < 1 - 1e-6) pushCross({ x: s.a.x + dx * t, y })
    }
  }
  return {
    xs,
    ys,
    intersections,
    columns: columns.map((c) => c.pos),
    endpoints: [...endpoints, ...columnCorners],
    midpoints: [...midpoints, ...columnFaces],
    segments,
    crossings,
    centroids,
  }
}

function nearestPoint(raw: Vec2, pts: Vec2[], tol: number): Vec2 | null {
  let best: Vec2 | null = null
  let bestD = tol
  for (const p of pts) {
    const d = dist(raw, p)
    if (d <= bestD) {
      best = p
      bestD = d
    }
  }
  return best
}

export interface SnapOptions {
  /** modos ligados; ausente = padrão */
  modes?: SnapModes
  /** ponto anterior do gesto (último da polilinha, ponto-base): perpendicular e paralela partem dele */
  from?: Vec2 | null
}

/** direção paralela: desvio máximo entre o cursor e a direção da viga */
const PARALLEL_MAX_RAD = (4 * Math.PI) / 180

/** melhor referência dentro da tolerância (m). Modos em ordem de prioridade; no modo, o mais próximo. */
export function computeSnap(
  raw: Vec2,
  data: SnapData,
  tol: number,
  opts: SnapOptions = {},
): SnapResult | null {
  const on = opts.modes ?? DEFAULT_SNAP_MODES
  const from = opts.from ?? null

  if (on.node) {
    const p = nearestPoint(raw, data.intersections, tol)
    if (p) return { point: p, kind: 'node' }
  }
  if (on.column) {
    const p = nearestPoint(raw, data.columns, tol)
    if (p) return { point: p, kind: 'column' }
  }
  if (on.endpoint) {
    const p = nearestPoint(raw, data.endpoints, tol)
    if (p) return { point: p, kind: 'endpoint' }
  }
  if (on.intersection) {
    const p = nearestPoint(raw, data.crossings ?? [], tol)
    if (p) return { point: p, kind: 'intersection' }
  }
  if (on.midpoint) {
    const p = nearestPoint(raw, data.midpoints, tol)
    if (p) return { point: p, kind: 'midpoint' }
  }
  if (on.gcenter) {
    const p = nearestPoint(raw, data.centroids ?? [], tol)
    if (p) return { point: p, kind: 'gcenter' }
  }

  // pé da perpendicular do ponto anterior: sobre trecho de viga ou linha de eixo
  if (on.perpendicular && from) {
    let best: Vec2 | null = null
    let bestD = tol
    const tryFoot = (foot: Vec2) => {
      // o próprio ponto anterior não serve (comprimento nulo)
      if (dist(foot, from) < 1e-6) return
      const d = dist(raw, foot)
      if (d <= bestD) {
        best = foot
        bestD = d
      }
    }
    for (const s of data.segments) {
      const { t } = projectOnSegment(from, s.a, s.b)
      if (t <= 1e-9 || t >= 1 - 1e-9) continue
      tryFoot({ x: s.a.x + (s.b.x - s.a.x) * t, y: s.a.y + (s.b.y - s.a.y) * t })
    }
    for (const x of data.xs) tryFoot({ x, y: from.y })
    for (const y of data.ys) tryFoot({ x: from.x, y })
    if (best) return { point: best, kind: 'perpendicular' }
  }

  // projeção sobre linhas de eixo (coordenada livre arredondada a 0,05 m)
  if (on.axis) {
    let axis: Vec2 | null = null
    let axisD = tol
    for (const x of data.xs) {
      const d = Math.abs(raw.x - x)
      if (d <= axisD) {
        axis = { x, y: round05(raw.y) }
        axisD = d
      }
    }
    for (const y of data.ys) {
      const d = Math.abs(raw.y - y)
      if (d <= axisD) {
        axis = { x: round05(raw.x), y }
        axisD = d
      }
    }
    if (axis) return { point: axis, kind: 'axis' }
  }

  // projeção sobre trechos de viga
  if (on.online) {
    let onl: Vec2 | null = null
    let onlD = tol
    for (const s of data.segments) {
      const { t, d } = projectOnSegment(raw, s.a, s.b)
      if (d <= onlD) {
        onl = { x: s.a.x + (s.b.x - s.a.x) * t, y: s.a.y + (s.b.y - s.a.y) * t }
        onlD = d
      }
    }
    if (onl) return { point: onl, kind: 'online' }
  }

  // prolongamento de um trecho de viga, além das pontas (até 3 m)
  if (on.extension) {
    let ext: Vec2 | null = null
    let extD = tol
    for (const s of data.segments) {
      const dx = s.b.x - s.a.x
      const dy = s.b.y - s.a.y
      const L = Math.hypot(dx, dy)
      if (L < 1e-9) continue
      const u = ((raw.x - s.a.x) * dx + (raw.y - s.a.y) * dy) / L
      if (u >= 0 && u <= L) continue // dentro do trecho: é "sobre a viga"
      if (u < -3 || u > L + 3) continue
      const p = { x: s.a.x + (dx / L) * u, y: s.a.y + (dy / L) * u }
      const d = dist(raw, p)
      if (d <= extD) {
        ext = p
        extD = d
      }
    }
    if (ext) return { point: ext, kind: 'extension' }
  }

  // direção paralela a uma viga inclinada, a partir do ponto anterior
  // (as direções X e Y já são dadas pela trava ortogonal)
  if (on.parallel && from) {
    const vx = raw.x - from.x
    const vy = raw.y - from.y
    const len = Math.hypot(vx, vy)
    if (len > Math.max(tol, 0.1)) {
      let best: Vec2 | null = null
      let bestDev = PARALLEL_MAX_RAD
      const seen: Vec2[] = []
      for (const s of data.segments) {
        const dx = s.b.x - s.a.x
        const dy = s.b.y - s.a.y
        const L = Math.hypot(dx, dy)
        if (L < 1e-9) continue
        const ux = dx / L
        const uy = dy / L
        if (Math.abs(ux) < 1e-6 || Math.abs(uy) < 1e-6) continue // ortogonal
        if (seen.some((q) => Math.abs(q.x * uy - q.y * ux) < 1e-6)) continue
        seen.push({ x: ux, y: uy })
        const along = vx * ux + vy * uy
        const dev = Math.abs(Math.atan2(Math.abs(vx * uy - vy * ux), Math.abs(along)))
        if (dev <= bestDev) {
          bestDev = dev
          best = { x: from.x + ux * along, y: from.y + uy * along }
        }
      }
      if (best) return { point: best, kind: 'parallel' }
    }
  }

  return null
}
