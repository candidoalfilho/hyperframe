import { describe, expect, it } from 'vitest'
import { analyze, buildLatticeLayouts, createSampleProject } from '../src/index'
import type { Project, Slab, Vec2 } from '../src/index'
import { buildRebar3D, latticeGroups } from '../src/design/rebar3d'
import { latticePlanPrims } from '../src/drawing/latticeSlab'
import { LATTICE_DEFAULTS } from '../src/model/presets'
import { latticeRibbed } from '../src/nbr/nbr6118/latticeSlab'

/** issue #17, item 5 — negativa da treliçada só onde há laje do outro lado do apoio */

const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  { x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 },
]
const base = { finishLoad: 1, liveLoad: 1.5 }
const lat = (id: string, polygon: Vec2[], continuous = true): Slab => ({
  id, name: id, polygon, ...base, ...latticeRibbed({ ...LATTICE_DEFAULTS, continuous }, 0.04, 'x'),
})
const solid = (id: string, polygon: Vec2[], thickness = 0.12): Slab => ({ id, name: id, polygon, ...base, thickness })
/** T: treliçada de 4,00 × 4,50 m, vigotas em X; o apoio "fim" é a viga em x = 4 */
const run = (...vizinhas: Slab[]) => {
  const p: Project = structuredClone(createSampleProject())
  p.plans[0].slabs = [lat('T', rect(0, 0, 4, 4.5)), ...vizinhas]
  p.plans[0].slabLoads = []
  const r = analyze(p)
  const layouts = buildLatticeLayouts(p.plans[0], r.slabDesign, 0.025)
  const t = layouts.find((l) => l.slabId === 'T')!
  const ld = r.slabDesign.find((d) => d.slabId === 'T')!.latticeDesign!
  const fim = t.negatives.filter((n) => n.end === 'fim')
  return { p, r, t, ld, layouts, reta: fim.find((n) => n.hook === 0 && n.bars.length > 0), borda: fim.find((n) => n.hook > 0) }
}

describe('vizinha em só parte da borda', () => {
  // N treliçada mais fraca (biapoiada): a negativa do trecho comum fica com T
  const { t, ld, reta, borda, p, r } = run(lat('N', rect(4, 0, 8.5, 2.7), false))

  it('barra reta onde há laje; dobrada, sem passar da viga, onde não há', () => {
    expect(reta!.bars.length).toBeGreaterThan(5)
    expect(borda!.bars.length).toBeGreaterThan(3)
    for (const b of reta!.bars) {
      expect(b.a.y).toBeLessThan(2.7)
      expect(b.a.x).toBeCloseTo(4 + reta!.info.reach, 9)
    }
    for (const b of borda!.bars) {
      expect(b.a.y).toBeGreaterThan(2.7)
      expect(b.a.x).toBeCloseTo(4, 9)
    }
    expect(borda!.hook).toBeCloseTo(0.15, 9)
  })
  it('uma linha para cada na lista, com posições diferentes e peso somado', () => {
    const neg = t.items.filter((x) => x.role === 'negativa' && x.label.endsWith('final'))
    expect(neg.map((x) => x.n)).toEqual([reta!.bars.length, borda!.bars.length])
    expect(new Set(t.items.map((x) => x.pos)).size).toBe(t.items.length)
    expect(t.items.reduce((s, x) => s + x.massKg, 0)).toBeCloseTo(t.totalKg, 9)
    const g = latticeGroups(t, 0, 1).filter((x) => x.category === 'laje-negativa')
    expect(new Set(g.map((x) => x.id)).size).toBe(g.length)
    expect(g.map((x) => x.pos).sort()).toEqual(t.items.filter((x) => x.role === 'negativa').map((x) => x.pos).sort())
    const texts = latticePlanPrims(t).flatMap((x) => (x.kind === 'text' ? [x.text] : []))
    for (const x of neg) expect(texts.some((s) => s.startsWith(`N${x.pos} — ${x.n} φ`))).toBe(true)
  })
  it('60% da borda não engasta: a vigota sem vizinha é biapoiada (M = q·ℓ²/8)', () => {
    expect(ld.fixedEnds).toBe(0)
    const so = run().ld
    expect(ld.mdSpan).toBeCloseTo(so.mdSpan, 9)
    expect(ld.asReq).toBeCloseTo(so.asReq, 12)
  })
  it('no 3D nenhuma negativa passa da viga no trecho sem laje', () => {
    const g = buildRebar3D(p, r, { levels: [1] }).filter((x) => x.category === 'laje-negativa')
    expect(g.length).toBeGreaterThan(0)
    for (const x of g)
      for (const path of x.paths)
        for (let i = 0; i < path.length; i += 3) if (path[i + 1] > 2.7) expect(path[i]).toBeLessThanOrEqual(4 + 1e-9)
  })
})

describe('vizinha na borda inteira', () => {
  it('continua engastada, só com barras retas', () => {
    const { ld, reta, borda } = run(lat('N', rect(4, 0, 8.5, 4.5), false))
    expect(ld.fixedEnds).toBe(1)
    expect(ld.mdSpan).toBeLessThan(run().ld.mdSpan)
    expect(reta!.info.kind).toBe('continuidade')
    expect(borda).toBeUndefined()
  })
  it('duas vizinhas somando a borda valem como uma', () => {
    const { ld, reta, borda } = run(lat('N1', rect(4, 0, 8.5, 2), false), lat('N2', rect(4, 2, 8.5, 4.5), false))
    expect(ld.fixedEnds).toBe(1)
    expect(reta!.bars.length).toBeGreaterThan(5)
    expect(borda).toBeUndefined()
  })
  it('vizinha curta: a barra para no cobrimento da borda livre dela', () => {
    const { reta } = run(lat('N', rect(4, 0, 4.4, 4.5), false))
    expect(reta!.info.reach).toBeGreaterThan(0.4)
    expect(reta!.outer).toBeCloseTo(0.35, 9)
    for (const b of reta!.bars) expect(b.a.x).toBeCloseTo(4.35, 9)
    expect(reta!.info.length).toBeCloseTo(reta!.info.reach + 0.35, 9)
  })
})

describe('vizinha maciça que pede negativa maior', () => {
  const { t, reta, borda, p, r } = run(solid('M', rect(4, 0, 5.2, 2.7)))
  it('cede só o trecho comum; o resto da borda segue com a armadura do painel', () => {
    const m = r.slabDesign.find((d) => d.slabId === 'M')!
    expect(m.cantilever).toBeTruthy()
    expect(reta).toBeUndefined()
    expect(t.negatives.find((n) => n.end === 'fim' && n.sharedWith)!.sharedWith).toBe('M')
    expect(borda!.bars.every((b) => b.a.y > 2.7)).toBe(true)
    // no 3D: a principal do balanço no trecho comum, sem repetir a da treliçada
    const g = buildRebar3D(p, r, { levels: [1] })
    expect(g.some((x) => x.elementId === 'M' && x.category === 'laje-macica-negativa')).toBe(true)
    const fim = g.filter((x) => x.elementId === 'T' && x.id.includes(':neg:fim'))
    expect(fim.map((x) => x.n)).toEqual([borda!.bars.length])
  })
})

describe('quatro treliçadas em volta de um pilar', () => {
  it('cada painel cede a barra só à laje do outro lado do apoio, não à da diagonal', () => {
    const p = structuredClone(createSampleProject())
    p.plans[0].slabs = [
      lat('A', rect(0, 0, 4, 4.5)), lat('B', rect(4, 0, 8.5, 4.5), false),
      lat('C', rect(0, 4.5, 4, 9)), lat('D', rect(4, 4.5, 8.5, 9), false),
    ]
    const layouts = buildLatticeLayouts(p.plans[0], analyze(p).slabDesign, 0.025)
    const de = (id: string) => layouts.find((l) => l.slabId === id)!.negatives.flatMap((n) => n.sharedWith ?? [])
    expect([de('A'), de('B'), de('C'), de('D')]).toEqual([[], ['A'], [], ['C']])
  })
})
