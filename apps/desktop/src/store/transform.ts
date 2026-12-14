import {
  nextBeamName,
  nextColumnName,
  nextRegionName,
  nextRetainingWallName,
  nextSlabName,
  uid,
  type Dimension,
  type ElementRef,
  type FloorPlan,
  type Project,
  type Vec2,
} from '@hyperframe/engine'
import type { GeoRef } from './align'

/**
 * Copiar e rotacionar (issue #43) — funções puras sobre o projeto; o store
 * aplica o resultado em um único passo de desfazer. O mover já existia
 * (`moveInProject`, em align.ts).
 */

const has = (refs: GeoRef[], kind: GeoRef['kind'], id: string) =>
  refs.some((r) => r.kind === kind && r.id === id)

/** arredonda ao micrômetro: giro de 90° não deixa resíduo de ponto flutuante */
const r6 = (v: number) => Math.round(v * 1e6) / 1e6 + 0

/** gira `q` em torno de `c` (graus, anti-horário positivo) */
export function rotatePoint(q: Vec2, c: Vec2, deg: number): Vec2 {
  // múltiplos de 90° exatos: sem seno/cosseno
  const k = quarterTurns(deg)
  const dx = q.x - c.x
  const dy = q.y - c.y
  if (k !== null) {
    const [rx, ry] = k === 0 ? [dx, dy] : k === 1 ? [-dy, dx] : k === 2 ? [-dx, -dy] : [dy, -dx]
    return { x: r6(c.x + rx), y: r6(c.y + ry) }
  }
  const a = (deg * Math.PI) / 180
  const cs = Math.cos(a)
  const sn = Math.sin(a)
  return { x: r6(c.x + dx * cs - dy * sn), y: r6(c.y + dx * sn + dy * cs) }
}

/** nº de quartos de volta (0–3) se o ângulo é múltiplo de 90°; senão null */
export function quarterTurns(deg: number): 0 | 1 | 2 | 3 | null {
  const q = deg / 90
  if (Math.abs(q - Math.round(q)) > 1e-9) return null
  return ((((Math.round(q) % 4) + 4) % 4) as 0 | 1 | 2 | 3)
}

/** cota girada de k quartos de volta: h ↔ v, com o afastamento no lado certo */
function turnDimension(d: Dimension, k: 0 | 1 | 2 | 3): Pick<Dimension, 'dir' | 'offset'> {
  if (d.dir === 'aligned' || k === 0) return { dir: d.dir, offset: d.offset }
  // normal da linha de cota: h = +Y · v = −X. Girando a normal junto com a cota:
  //   h: +Y → −X (v, igual) → −Y (h, oposto) → +X (v, oposto)
  //   v: −X → −Y (h, oposto) → +X (v, oposto) → +Y (h, igual)
  const swap = k % 2 === 1
  const dir = swap ? (d.dir === 'h' ? 'v' : 'h') : d.dir
  const flip = d.dir === 'h' ? k === 2 || k === 3 : k === 1 || k === 2
  return { dir, offset: flip ? -d.offset : d.offset }
}

export type RotateResult =
  | { project: Project; /** pilares reposicionados sem girar a seção (ângulo fora de 90°) */ columnsNotTurned: number }
  | 'duplicate'
  | 'none'

/**
 * Gira um conjunto de elementos em torno de `center` (eixo vertical; graus,
 * anti-horário positivo). Como no mover, os vértices de elementos NÃO
 * selecionados que coincidem com os pontos girados acompanham — a estrutura
 * continua ligada. A seção do pilar só existe a 0/90/180/270°: em ângulo que
 * não é múltiplo de 90° o pilar muda de lugar e a seção fica como estava.
 */
export function rotateInProject(p: Project, refs: GeoRef[], center: Vec2, deg: number): RotateResult {
  const turns = quarterTurns(deg)
  if (turns === 0 || refs.length === 0) return 'none'
  const f = (q: Vec2) => rotatePoint(q, center, deg)
  const movedCols = p.columns.filter((c) => has(refs, 'column', c.id))
  // pilar não pode cair sobre outro que fica parado
  const collide = movedCols.some((c) => {
    const n = f(c.pos)
    return p.columns.some(
      (o) => !has(refs, 'column', o.id) && Math.hypot(o.pos.x - n.x, o.pos.y - n.y) < 0.05,
    )
  })
  if (collide) return 'duplicate'
  const globalPts = movedCols.map((c) => c.pos)
  let touched = movedCols.length > 0
  const plans = p.plans.map((pl) => {
    const selBeams = pl.beams.filter((b) => has(refs, 'beam', b.id))
    const selSlabs = pl.slabs.filter((x) => has(refs, 'slab', x.id))
    const selRegions = pl.loadRegions.filter((r) => has(refs, 'loadRegion', r.id))
    const selWalls = (pl.masonryWalls ?? []).filter((w) => has(refs, 'mwall', w.id))
    const pts = [
      ...globalPts,
      ...selBeams.flatMap((b) => b.path),
      ...selSlabs.flatMap((x) => x.polygon),
      ...selRegions.flatMap((r) => r.polygon),
      ...selWalls.flatMap((w) => w.path),
    ]
    const anyLoad = pl.slabLoads?.some((l) => has(refs, 'slabLoad', l.id)) ?? false
    const anyDim = pl.dimensions?.some((d) => has(refs, 'dimension', d.id)) ?? false
    if (pts.length === 0 && !anyLoad && !anyDim) return pl
    touched = true
    const near = (q: Vec2) => pts.some((m) => Math.hypot(q.x - m.x, q.y - m.y) < 0.02)
    const mv = (q: Vec2) => (near(q) ? f(q) : q)
    return {
      ...pl,
      beams: pl.beams.map((b) => ({ ...b, path: b.path.map(mv) })),
      slabs: pl.slabs.map((x) => {
        const polygon = x.polygon.map(mv)
        // nervuras numa direção só: um quarto de volta troca x ↔ y
        const dirs = x.ribbed?.dirs
        if (turns !== null && turns % 2 === 1 && has(refs, 'slab', x.id) && x.ribbed && dirs && dirs !== 'xy') {
          return { ...x, polygon, ribbed: { ...x.ribbed, dirs: dirs === 'x' ? ('y' as const) : ('x' as const) } }
        }
        return { ...x, polygon }
      }),
      loadRegions: pl.loadRegions.map((r) => ({ ...r, polygon: r.polygon.map(mv) })),
      ...(pl.masonryWalls
        ? { masonryWalls: pl.masonryWalls.map((w) => ({ ...w, path: w.path.map(mv) })) }
        : {}),
      ...(pl.slabLoads
        ? {
            slabLoads: pl.slabLoads.map((l) =>
              has(refs, 'slabLoad', l.id)
                ? { ...l, a: f(l.a), ...(l.b ? { b: f(l.b) } : {}), ...(l.polygon ? { polygon: l.polygon.map(f) } : {}) }
                : l,
            ),
          }
        : {}),
      // cotas: os pontos livres giram; os presos seguem a referência deles
      ...(pl.dimensions
        ? {
            dimensions: pl.dimensions.map((d) =>
              has(refs, 'dimension', d.id)
                ? {
                    ...d,
                    ...(turns !== null ? turnDimension(d, turns) : {}),
                    points: d.points.map((pt) => (pt.ref ? pt : { ...pt, p: f(pt.p) })),
                  }
                : d,
            ),
          }
        : {}),
    }
  })
  const selWalls = (p.retainingWalls ?? []).filter((w) => has(refs, 'retainingWall', w.id))
  if (selWalls.length > 0) touched = true
  if (!touched) return 'none'
  const quarter = turns ?? 0
  return {
    project: {
      ...p,
      columns: p.columns.map((c) =>
        has(refs, 'column', c.id)
          ? {
              ...c,
              pos: f(c.pos),
              // pilar inclinado: o afastamento do topo gira junto (issue #37)
              ...(c.topOffset
                ? {
                    topOffset: (() => {
                      const a = f(c.pos)
                      const b = f({ x: c.pos.x + c.topOffset.x, y: c.pos.y + c.topOffset.y })
                      return { x: b.x - a.x, y: b.y - a.y }
                    })(),
                  }
                : {}),
              rotationDeg: (((c.rotationDeg + quarter * 90) % 360) as 0 | 90 | 180 | 270),
            }
          : c,
      ),
      plans,
      ...(p.retainingWalls
        ? {
            retainingWalls: p.retainingWalls.map((w) =>
              has(refs, 'retainingWall', w.id) ? { ...w, path: w.path.map(f) } : w,
            ),
          }
        : {}),
    },
    columnsNotTurned: turns === null ? movedCols.length : 0,
  }
}

export type CopyResult = { project: Project; created: ElementRef[] } | 'duplicate' | 'none'

/** próximo nome livre com o prefixo (CP1, CP2…) */
function freeName(used: Set<string>, prefix: string): string {
  let n = 1
  while (used.has(`${prefix}${n}`)) n++
  used.add(`${prefix}${n}`)
  return `${prefix}${n}`
}

/**
 * Copia os elementos selecionados, uma vez para cada deslocamento de `deltas`
 * (várias cópias de uma vez). Os originais ficam; as cópias ganham nome e
 * identificador novos. A carga de parede acompanha a viga copiada. Devolve
 * 'duplicate' se a cópia de um pilar cair sobre um pilar que já existe.
 */
export function copyInProject(p: Project, refs: GeoRef[], deltas: Vec2[]): CopyResult {
  const steps = deltas.filter((d) => Math.abs(d.x) > 1e-9 || Math.abs(d.y) > 1e-9)
  if (steps.length === 0 || refs.length === 0) return 'none'
  let cur = p
  const created: ElementRef[] = []
  for (const delta of steps) {
    const shift = (q: Vec2) => ({ x: r6(q.x + delta.x), y: r6(q.y + delta.y) })
    // ---- pilares (valem em todos os pavimentos) ----
    for (const c of p.columns) {
      if (!has(refs, 'column', c.id)) continue
      const pos = shift(c.pos)
      if (cur.columns.some((o) => Math.hypot(o.pos.x - pos.x, o.pos.y - pos.y) < 0.05)) return 'duplicate'
      const copy = { ...c, id: uid('col'), name: nextColumnName(cur), pos }
      cur = { ...cur, columns: [...cur.columns, copy] }
      created.push({ kind: 'column', id: copy.id })
    }
    // ---- elementos de planta ----
    for (const src of p.plans) {
      const pick = <T extends { id: string }>(list: T[] | undefined, kind: GeoRef['kind']) =>
        (list ?? []).filter((x) => has(refs, kind, x.id))
      const beams = pick(src.beams, 'beam')
      const slabs = pick(src.slabs, 'slab')
      const regions = pick(src.loadRegions, 'loadRegion')
      const loads = pick(src.slabLoads, 'slabLoad')
      const dims = pick(src.dimensions, 'dimension')
      const walls = pick(src.masonryWalls, 'mwall')
      if (beams.length + slabs.length + regions.length + loads.length + dims.length + walls.length === 0)
        continue
      const withPlan = (fn: (pl: FloorPlan) => FloorPlan) => {
        cur = { ...cur, plans: cur.plans.map((pl) => (pl.id === src.id ? fn(pl) : pl)) }
      }
      for (const b of beams) {
        const id = uid('bm')
        const name = nextBeamName(cur, src.id)
        const wallLoads = src.wallLoads
          .filter((w) => w.beamId === b.id)
          .map((w) => ({ ...w, id: uid('wl'), beamId: id }))
        withPlan((pl) => ({
          ...pl,
          beams: [...pl.beams, { ...b, id, name, path: b.path.map(shift) }],
          wallLoads: [...pl.wallLoads, ...wallLoads],
        }))
        created.push({ kind: 'beam', id })
      }
      for (const s of slabs) {
        const id = uid('sl')
        const name = nextSlabName(cur, src.id)
        withPlan((pl) => ({ ...pl, slabs: [...pl.slabs, { ...s, id, name, polygon: s.polygon.map(shift) }] }))
        created.push({ kind: 'slab', id })
      }
      for (const r of regions) {
        const id = uid('rg')
        const name = nextRegionName(cur, src.id, r.kind)
        withPlan((pl) => ({
          ...pl,
          loadRegions: [...pl.loadRegions, { ...r, id, name, polygon: r.polygon.map(shift) }],
        }))
        created.push({ kind: 'loadRegion', id })
      }
      for (const l of loads) {
        const id = uid('sl')
        const plan = cur.plans.find((pl) => pl.id === src.id)!
        const used = new Set((plan.slabLoads ?? []).map((x) => x.name))
        const name = freeName(used, l.kind === 'area' ? 'CA' : l.kind === 'line' ? 'CL' : 'CP')
        withPlan((pl) => ({
          ...pl,
          slabLoads: [
            ...(pl.slabLoads ?? []),
            {
              ...l,
              id,
              name,
              a: shift(l.a),
              ...(l.b ? { b: shift(l.b) } : {}),
              ...(l.polygon ? { polygon: l.polygon.map(shift) } : {}),
            },
          ],
        }))
        created.push({ kind: 'slabLoad', id })
      }
      for (const d of dims) {
        const id = uid('dim')
        const plan = cur.plans.find((pl) => pl.id === src.id)!
        const used = new Set((plan.dimensions ?? []).map((x) => x.name))
        let n = (plan.dimensions?.length ?? 0) + 1
        while (used.has(`Cota ${n}`)) n++
        // a cópia nasce solta (pontos livres): não há referência para o lugar novo
        withPlan((pl) => ({
          ...pl,
          dimensions: [
            ...(pl.dimensions ?? []),
            { ...d, id, name: `Cota ${n}`, points: d.points.map((pt) => ({ p: shift(pt.p) })) },
          ],
        }))
        created.push({ kind: 'dimension', id })
      }
      for (const w of walls) {
        const id = uid('mw')
        const plan = cur.plans.find((pl) => pl.id === src.id)!
        const used = new Set((plan.masonryWalls ?? []).map((x) => x.name))
        const name = freeName(used, 'PAR')
        withPlan((pl) => ({
          ...pl,
          masonryWalls: [...(pl.masonryWalls ?? []), { ...w, id, name, path: w.path.map(shift) }],
        }))
      }
    }
    // ---- muros de arrimo (do projeto) ----
    for (const w of p.retainingWalls ?? []) {
      if (!has(refs, 'retainingWall', w.id)) continue
      const copy = { ...w, id: uid('rw'), name: nextRetainingWallName(cur), path: w.path.map(shift) }
      cur = { ...cur, retainingWalls: [...(cur.retainingWalls ?? []), copy] }
      created.push({ kind: 'retainingWall', id: copy.id })
    }
  }
  return created.length > 0 ? { project: cur, created } : 'none'
}

/** deslocamentos de `count` cópias em fila: δ, 2δ, 3δ… */
export function copySteps(delta: Vec2, count: number): Vec2[] {
  const n = Math.max(1, Math.min(50, Math.round(count)))
  return Array.from({ length: n }, (_, i) => ({ x: r6(delta.x * (i + 1)), y: r6(delta.y * (i + 1)) }))
}
