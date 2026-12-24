import type { FloorPlan, Slab, Vec2 } from '../model/types'
import type { SlabDesignResultItem } from '../analysis/types'
import { slabOpenings } from '../analysis/buildModel'
import { segIntersection, pointInPolygon, projectOnSegment } from '../geometry/geometry'
import type { LatticeLayout } from './latticeLayout'
import type { RebarGroup3D } from './rebar3d'
import { CANT_COVER, dirSpecs, extentAlong, isDesigned, perp, slabInfoOf, slabNegativeRuns, unit, type SlabInfo } from './slabNegatives'

/**
 * ARMADURAS DAS LAJES MACIÇAS NO 3D (issue #17): todas as barras na posição, com
 * a bitola, o passo e o comprimento da prancha de armação de lajes. As positivas
 * vão de borda a borda e param nos vazios; as negativas existem só no trecho em
 * que há laje dos dois lados do apoio, ou no balanço.
 */

/** "φ8 c/ 15" → bitola e passo, m */
export function parseSlabSpec(spec: string): { phi: number; spacing: number } | null {
  const m = /φ\s*([\d.,]+)\s*c\/\s*([\d.,]+)/.exec(spec)
  if (!m) return null
  const phi = Number(m[1].replace(',', '.')) / 1000
  const spacing = Number(m[2].replace(',', '.')) / 100
  return phi > 0 && spacing > 0.02 ? { phi, spacing } : null
}

/** trechos da reta c + u·t dentro do contorno e fora dos vazios (com folga) */
function insideRuns(c: Vec2, u: Vec2, poly: Vec2[], holes: Vec2[][], gap: number): [number, number][] {
  const FAR = 1e3
  const p0 = { x: c.x - u.x * FAR, y: c.y - u.y * FAR }
  const p1 = { x: c.x + u.x * FAR, y: c.y + u.y * FAR }
  const cuts: number[] = []
  for (const ring of [poly, ...holes]) {
    for (let i = 0; i < ring.length; i++) {
      const q = segIntersection(p0, p1, ring[i], ring[(i + 1) % ring.length])
      if (q) cuts.push((q.x - c.x) * u.x + (q.y - c.y) * u.y)
    }
  }
  cuts.sort((a, b) => a - b)
  const out: [number, number][] = []
  for (let i = 0; i + 1 < cuts.length; i++) {
    if (cuts[i + 1] - cuts[i] < 1e-4) continue
    const t = (cuts[i] + cuts[i + 1]) / 2
    const m = { x: c.x + u.x * t, y: c.y + u.y * t }
    if (!pointInPolygon(m, poly) || holes.some((h) => pointInPolygon(m, h))) continue
    const last = out[out.length - 1]
    if (last && cuts[i] - last[1] < 1e-4) last[1] = cuts[i + 1]
    else out.push([cuts[i], cuts[i + 1]])
  }
  return out.map(([a, b]) => [a + gap, b - gap] as [number, number]).filter(([a, b]) => b - a > 0.15)
}

/** posições das barras numa faixa de lo a hi: passo ≤ o indicado, centradas */
function positions(lo: number, hi: number, spacing: number): number[] {
  const n = Math.max(1, Math.ceil((hi - lo) / spacing - 1e-6))
  const s = (hi - lo) / n
  return Array.from({ length: n }, (_, i) => lo + s * (i + 0.5))
}

const pathLen = (p: number[]): number => {
  let L = 0
  for (let i = 3; i < p.length; i += 3) L += Math.hypot(p[i] - p[i - 3], p[i + 1] - p[i - 2], p[i + 2] - p[i - 1])
  return L
}

/** `zTop` = cota do topo das lajes (o do pavimento) */
export function solidSlabGroups(
  plan: FloorPlan,
  slabDesign: SlabDesignResultItem[],
  layouts: LatticeLayout[],
  cover: number,
  zTop: number,
  levelIndex: number,
  levelName: string,
): RebarGroup3D[] {
  const groups: RebarGroup3D[] = []
  const infos: SlabInfo[] = []
  for (const slab of plan.slabs) {
    const item =
      slabDesign.find((d) => d.slabId === slab.id && d.levelName === levelName) ??
      slabDesign.find((d) => d.slabId === slab.id)
    if (item) infos.push(slabInfoOf(slab, item))
  }
  const holesOf = new Map(infos.map((i) => [i.slab.id, slabOpenings(plan, i.slab).map((o) => o.polygon)]))
  const solid = (i: SlabInfo) => i.item.kind === 'macica' && isDesigned(i.item)
  const push = (
    slab: Slab,
    key: string,
    category: RebarGroup3D['category'],
    phi: number,
    label: string,
    paths: number[][],
  ) => {
    if (paths.length === 0) return
    const ls = paths.map(pathLen)
    const max = Math.max(...ls)
    const min = Math.min(...ls)
    groups.push({
      id: `sm:${slab.id}:${levelIndex}:${key}`,
      category,
      elementKind: 'slab',
      elementId: slab.id,
      elementName: slab.name,
      levelIndex,
      spanIndex: 0,
      phi,
      n: paths.length,
      unitLength: max,
      label: max - min > 0.05 ? `${label} — comprimentos de ${Math.round(min * 100)} a ${Math.round(max * 100)} cm` : label,
      paths,
    })
  }

  // ---- positivas: malha nas duas direções, a mais armada por baixo
  for (const info of infos.filter(solid)) {
    const { slab } = info
    const uA = info.item.gridDesign ? { x: 1, y: 0 } : info.uA
    const dirs = [uA, perp(uA)].map((u) => ({ u, text: dirSpecs(info, u).span, spec: parseSlabSpec(dirSpecs(info, u).span) }))
    const as = (d: (typeof dirs)[number]) => (d.spec ? d.spec.phi ** 2 / d.spec.spacing : 0)
    const lower = as(dirs[0]) >= as(dirs[1]) ? 0 : 1
    const zBot = zTop - slab.thickness + cover
    dirs.forEach((d, k) => {
      if (!d.spec) return
      const n = perp(d.u)
      const z = k === lower ? zBot + d.spec.phi / 2 : zBot + (dirs[lower].spec?.phi ?? 0) + d.spec.phi / 2
      const offs = slab.polygon.map((p) => p.x * n.x + p.y * n.y)
      const paths: number[][] = []
      for (const o of positions(Math.min(...offs), Math.max(...offs), d.spec.spacing)) {
        const c = { x: n.x * o, y: n.y * o }
        for (const [t0, t1] of insideRuns(c, d.u, slab.polygon, holesOf.get(slab.id) ?? [], cover))
          paths.push([c.x + d.u.x * t0, c.y + d.u.y * t0, z, c.x + d.u.x * t1, c.y + d.u.y * t1, z])
      }
      push(slab, `pos:${k}`, 'laje-macica-positiva', d.spec.phi, `positiva — ${d.text}`, paths)
    })
  }

  // ---- negativas: só onde há laje dos dois lados do apoio
  /** barra no topo com as pontas dobradas para baixo */
  const bent = (a: Vec2, b: Vec2, z: number, drop: number): number[] => [
    a.x, a.y, z - drop, a.x, a.y, z, b.x, b.y, z, b.x, b.y, z - drop,
  ]
  const { runs } = slabNegativeRuns(infos, new Map(layouts.map((l) => [l.slabId, l])))
  runs.forEach((r, k) => {
    const spec = parseSlabSpec(r.spec)
    // a nervurada não tem barras no 3D: a negativa entre duas delas também não
    if (!spec || (!solid(r.s1) && !solid(r.s2))) return
    const owner = r.isCant
      ? [r.s1, r.s2].find((s) => s.item.cantilever && projectOnSegment(r.mid, s.item.cantilever.a, s.item.cantilever.b).d < 0.05)!
      : solid(r.s1)
        ? r.s1
        : r.s2
    const h = Math.min(r.s1.slab.thickness, r.s2.slab.thickness)
    // nos cantos, as negativas das duas direções não ocupam a mesma camada
    const layer = !r.isCant && Math.abs(r.n.y) > Math.abs(r.n.x) ? spec.phi : 0
    const z = zTop - cover - spec.phi / 2 - layer
    const drop = Math.max(h - 2 * cover - spec.phi - layer, 0.02)
    const holes = [...(holesOf.get(r.s1.slab.id) ?? []), ...(holesOf.get(r.s2.slab.id) ?? [])]
    const lo = Math.min(r.ext1, r.ext2)
    const hi = Math.max(r.ext1, r.ext2)
    const paths: number[][] = []
    for (const s of positions(r.lo, r.hi, spec.spacing)) {
      const c = { x: r.a.x + r.eDir.x * s, y: r.a.y + r.eDir.y * s }
      // cada lado só até o fim da laje naquele ponto (contorno irregular) e o vazio
      const side = (e: number, poly: Vec2[]): number => {
        const u = { x: r.n.x * Math.sign(e), y: r.n.y * Math.sign(e) }
        const run = insideRuns(c, u, poly, holes, 0).find(([t0, t1]) => t0 < 0.05 && t1 > 0)
        return run ? Math.sign(e) * Math.min(Math.abs(e), Math.max(run[1] - CANT_COVER, 0)) : 0
      }
      const e1 = side(r.ext1, r.s1.slab.polygon)
      const e2 = side(r.ext2, r.s2.slab.polygon)
      if (Math.abs(e1) + Math.abs(e2) < 0.3) continue
      const at = (t: number): Vec2 => ({ x: c.x + r.n.x * t, y: c.y + r.n.y * t })
      paths.push(bent(at(e1), at(e2), z, drop))
    }
    const viz = `${r.s1.slab.name}–${r.s2.slab.name}`
    push(
      owner.slab,
      `neg:${k}`,
      'laje-macica-negativa',
      spec.phi,
      r.isCant ? `principal do balanço — ${r.spec}, sobre o apoio ${viz}` : `negativa — ${r.spec}, sobre o apoio ${viz}`,
      hi - lo > 0 ? paths : [],
    )
  })

  // ---- balanço sem laje do outro lado: ancora na própria viga
  for (const info of infos.filter(solid)) {
    const c = info.item.cantilever
    if (!c || c.continuous) continue
    const eDir = unit({ x: c.b.x - c.a.x, y: c.b.y - c.a.y })
    const n0 = perp(eDir)
    const s = (info.centroid.x - c.a.x) * n0.x + (info.centroid.y - c.a.y) * n0.y >= 0 ? 1 : -1
    const n = { x: n0.x * s, y: n0.y * s }
    const text = dirSpecs(info, n).support
    const spec = parseSlabSpec(text)
    if (!spec) continue
    const z = zTop - cover - spec.phi / 2
    const drop = Math.max(info.slab.thickness - 2 * cover - spec.phi, 0.02)
    const paths: number[][] = []
    for (const d of positions(0, extentAlong([c.a, c.b], eDir), spec.spacing)) {
      const p = { x: c.a.x + eDir.x * d, y: c.a.y + eDir.y * d }
      const run = insideRuns(p, n, info.slab.polygon, holesOf.get(info.slab.id) ?? [], 0).find(([t0, t1]) => t0 < 0.05 && t1 > 0.15)
      if (!run) continue
      const L = run[1] - CANT_COVER
      paths.push(bent(p, { x: p.x + n.x * L, y: p.y + n.y * L }, z, drop))
    }
    push(info.slab, 'neg:viga', 'laje-macica-negativa', spec.phi, `principal do balanço — ${text}, ancorada na viga`, paths)
  }
  return groups
}
