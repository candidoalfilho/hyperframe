import { describe, expect, it } from 'vitest'
import { createEmptyProject } from '../src/model/factory'
import { analyze } from '../src/analyze'
import { assignSlabLoads, sampleSlabLoad, slabLoadArea, slabLoadTotal, slabLoadUnit } from '../src/analysis/slabLoads'
import { pointInPolygon } from '../src/geometry/geometry'
import { latticeRibbed } from '../src/nbr/nbr6118/latticeSlab'
import { LATTICE_DEFAULTS } from '../src/model/presets'
import { buildMemorialPdf } from '../src/report/memorial'
import { parseProject, serializeProject } from '../src/io/serialize'
import type { Project, SlabLoad, Vec2 } from '../src/model/types'

/** issue #32 — cargas distribuídas por área em lajes (laje inteira ou região) */

/** pórtico de 1 painel a × b com 4 pilares, 4 vigas e 1 laje maciça (o mesmo dos testes da issue #8) */
const panel = (a: number, b: number, loads: SlabLoad[], mut?: (p: Project) => void): Project => {
  const p = createEmptyProject({
    name: 't',
    fck: 30_000,
    aggregate: 'granito',
    caa: 'II',
    numFloors: 1,
    floorHeight: 3,
    wind: { enabled: false, v0: 30, s1: 1, category: 4, s3Group: 2 },
  })
  p.settings.notionalImperfections = false
  const [base, top] = p.levels
  const pts = [
    { x: 0, y: 0 },
    { x: a, y: 0 },
    { x: a, y: b },
    { x: 0, y: b },
  ]
  p.columns = pts.map((pos, i) => ({
    id: `c${i}`,
    name: `P${i + 1}`,
    pos,
    section: { bw: 0.2, h: 0.2 },
    rotationDeg: 0 as const,
    baseLevelId: base.id,
    topLevelId: top.id,
  }))
  p.plans[0].beams = pts.map((q, i) => ({ id: `b${i}`, name: `V${i + 1}`, path: [q, pts[(i + 1) % 4]], section: { bw: 0.15, h: 0.4 } }))
  p.plans[0].slabs = [{ id: 's', name: 'L1', polygon: pts.map((q) => ({ ...q })), thickness: 0.12, finishLoad: 1, liveLoad: 2, liveLoadLabel: 'x' }]
  p.plans[0].slabLoads = loads
  mut?.(p)
  return p
}
const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
]
const area = (polygon: Vec2[], g: number, q = 0, id = 'a1'): SlabLoad => ({ id, name: 'CA1', kind: 'area', a: polygon[0], polygon, g, q })
const fz = (r: ReturnType<typeof analyze>, k: 'G' | 'Q') => r.cases.elu[k]!.reactions.reduce((s, q) => s + q.fz, 0)
const weight = (r: ReturnType<typeof analyze>, k: 'G' | 'Q') => r.model.levelWeights.reduce((s, lw) => s + lw[k], 0)
const reactionsAt = (r: ReturnType<typeof analyze>, ref: ReturnType<typeof analyze>) =>
  new Map(
    r.cases.elu.G!.reactions.map((q, i) => {
      const n = r.model.nodes[q.nodeId]
      return [`${n.x},${n.y}`, q.fz - ref.cases.elu.G!.reactions[i].fz]
    }),
  )

describe('a carga por área', () => {
  it('área, unidade e resultante = pressão × área', () => {
    const l = area(rect(1, 1, 3, 2.5), 4, 1.5)
    expect(slabLoadArea(l)).toBeCloseTo(3, 12)
    expect(slabLoadUnit(l)).toBe('kN/m²')
    expect(slabLoadTotal(l)).toEqual({ g: 12, q: 4.5 })
    // as outras continuam como eram
    expect(slabLoadUnit({ kind: 'line' })).toBe('kN/m')
    expect(slabLoadUnit({ kind: 'point' })).toBe('kN')
    expect(slabLoadArea({ id: 'x', name: 'x', kind: 'point', a: { x: 0, y: 0 }, g: 1, q: 0 })).toBe(0)
    // triângulo e sentido horário: a área é a mesma
    const tri = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 3 }]
    expect(slabLoadArea(area(tri, 1))).toBeCloseTo(6, 12)
    expect(slabLoadArea(area([...tri].reverse(), 1))).toBeCloseTo(6, 12)
  })

  it('vira forças no centro de células de 12,5 cm, todas dentro da região, somando a resultante exata', () => {
    const l = area(rect(1, 1, 3, 2.5), 4, 1.5)
    const s = sampleSlabLoad(l)
    expect(s).toHaveLength(16 * 12)
    expect(s.reduce((n, x) => n + x.g, 0)).toBeCloseTo(12, 9)
    expect(s.reduce((n, x) => n + x.q, 0)).toBeCloseTo(4.5, 9)
    for (const x of s) expect(pointInPolygon(x.pos, l.polygon!)).toBe(true)
    // região uniforme: o centro de carga é o centróide
    expect(s.reduce((n, x) => n + x.g * x.pos.x, 0) / 12).toBeCloseTo(2, 9)
    expect(s.reduce((n, x) => n + x.g * x.pos.y, 0) / 12).toBeCloseTo(1.75, 9)
  })

  it('região poligonal (L e triângulo): a soma continua exata mesmo com células cortadas na borda', () => {
    const L = [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 3 }, { x: 0, y: 3 }]
    const sL = sampleSlabLoad(area(L, 2))
    expect(sL.reduce((n, x) => n + x.g, 0)).toBeCloseTo(2 * 5, 9)
    for (const x of sL) expect(pointInPolygon(x.pos, L)).toBe(true)
    const tri = [{ x: 0, y: 0 }, { x: 2.3, y: 0 }, { x: 0, y: 1.7 }]
    const sT = sampleSlabLoad(area(tri, 3, 1))
    expect(sT.reduce((n, x) => n + x.g, 0)).toBeCloseTo(3 * 1.955, 9)
    expect(sT.reduce((n, x) => n + x.q, 0)).toBeCloseTo(1.955, 9)
    // centro de carga do triângulo: a 1/3 de cada cateto, com a folga da malha
    expect(sT.reduce((n, x) => n + x.g * x.pos.x, 0) / (3 * 1.955)).toBeCloseTo(2.3 / 3, 1)
  })

  it('região degenerada ou menor que uma célula não some nem quebra', () => {
    expect(sampleSlabLoad(area([{ x: 0, y: 0 }, { x: 1, y: 0 }], 5))).toEqual([])
    expect(sampleSlabLoad({ id: 'x', name: 'x', kind: 'area', a: { x: 0, y: 0 }, g: 5, q: 0 })).toEqual([])
    const tiny = sampleSlabLoad(area(rect(1, 1, 1.04, 1.04), 100))
    expect(tiny.reduce((n, x) => n + x.g, 0)).toBeCloseTo(100 * 0.0016, 9)
  })
})

describe('caminho de carga: laje → vigas → pilares', () => {
  const ref = analyze(panel(4, 4, []))

  it('a carga chega inteira às reações, G e Q separados', () => {
    const r = analyze(panel(4, 4, [area(rect(1, 1, 3, 2.5), 4, 1.5)]))
    expect(fz(r, 'G') - fz(ref, 'G')).toBeCloseTo(12, 4)
    expect(fz(r, 'Q') - fz(ref, 'Q')).toBeCloseTo(4.5, 4)
    expect(fz(r, 'G')).toBeCloseTo(weight(r, 'G'), 4)
    expect(fz(r, 'Q')).toBeCloseTo(weight(r, 'Q'), 4)
  })

  it('região centrada: 1/4 para cada pilar; região num canto: o pilar do canto leva mais', () => {
    const mid = reactionsAt(analyze(panel(4, 4, [area(rect(1, 1, 3, 3), 5)])), ref)
    for (const v of mid.values()) expect(v).toBeCloseTo(5, 2)
    const corner = reactionsAt(analyze(panel(4, 4, [area(rect(0, 0, 1.5, 1.5), 10)])), ref)
    expect([...corner.values()].reduce((s, v) => s + v, 0)).toBeCloseTo(22.5, 4)
    expect(corner.get('0,0')!).toBeGreaterThan(12)
    expect(corner.get('4,4')!).toBeLessThan(2)
    expect(corner.get('4,0')!).toBeCloseTo(corner.get('0,4')!, 2)
  })

  it('carga na laje inteira = a mesma pressão posta no revestimento da laje (reações iguais)', () => {
    // 2 kN/m² em toda a laje, de duas formas
    const viaArea = analyze(panel(4, 4, [area(rect(0, 0, 4, 4), 2)]))
    const viaLaje = analyze(panel(4, 4, [], (p) => (p.plans[0].slabs[0].finishLoad += 2)))
    expect(fz(viaArea, 'G')).toBeCloseTo(fz(viaLaje, 'G'), 3)
    const a = reactionsAt(viaArea, ref)
    const b = reactionsAt(viaLaje, ref)
    for (const [k, v] of a) expect(v).toBeCloseTo(b.get(k)!, 1)
    for (const v of a.values()) expect(v).toBeCloseTo(8, 1)
  })

  it('carga na laje inteira: os momentos e a flecha da laje sobem na proporção das pressões', () => {
    // laje: g = 0,12·25 + 1 = 4 kN/m², q = 2 kN/m². Mais 3 kN/m² permanentes em tudo:
    // momentos ×(4 + 3 + 2)/(4 + 2) = 1,50; flecha quase-permanente ×(7 + ψ2·2)/(4 + ψ2·2)
    const p = panel(4, 4, [area(rect(0, 0, 4, 4), 3)])
    const r = analyze(p)
    const cc = r.slabDesign[0].concentrated!
    expect(cc.totalG).toBeCloseTo(48, 6)
    expect(cc.loads).toEqual([{ id: 'a1', name: 'CA1', kind: 'area', g: expect.closeTo(48, 6), q: 0 }])
    expect(cc.kx!).toBeCloseTo(1.5, 1)
    expect(cc.ky!).toBeCloseTo(1.5, 1)
    const psi2 = p.settings.psiLive.psi2
    expect(cc.kw!).toBeCloseTo((7 + psi2 * 2) / (4 + psi2 * 2), 1)
    // e a armadura da laje acompanha
    const semCarga = analyze(panel(4, 4, [])).slabDesign[0]
    expect(r.slabDesign[0].design!.dirA.asSpan).toBeGreaterThan(semCarga.design!.dirA.asSpan)
    // carga por área não é carga pontual: sem verificação de punção
    expect(cc.punching).toEqual([])
  })

  it('região sobre duas lajes: cada uma recebe a parte que está sobre ela', () => {
    // dois painéis 4 × 4 lado a lado; região de 2 × 2 atravessando a viga do meio, 1,5 m numa e 0,5 m na outra
    const p = panel(4, 4, [])
    const [base, top] = p.levels
    p.columns.push(
      { id: 'c4', name: 'P5', pos: { x: 8, y: 0 }, section: { bw: 0.2, h: 0.2 }, rotationDeg: 0, baseLevelId: base.id, topLevelId: top.id },
      { id: 'c5', name: 'P6', pos: { x: 8, y: 4 }, section: { bw: 0.2, h: 0.2 }, rotationDeg: 0, baseLevelId: base.id, topLevelId: top.id },
    )
    const sec = { bw: 0.15, h: 0.4 }
    p.plans[0].beams.push(
      { id: 'b4', name: 'V5', path: [{ x: 4, y: 0 }, { x: 8, y: 0 }], section: sec },
      { id: 'b5', name: 'V6', path: [{ x: 8, y: 0 }, { x: 8, y: 4 }], section: sec },
      { id: 'b6', name: 'V7', path: [{ x: 8, y: 4 }, { x: 4, y: 4 }], section: sec },
    )
    p.plans[0].slabs.push({ id: 's2', name: 'L2', polygon: rect(4, 0, 8, 4), thickness: 0.12, finishLoad: 1, liveLoad: 2, liveLoadLabel: 'x' })
    const semCarga = analyze(p)
    p.plans[0].slabLoads = [area(rect(2.5, 1, 4.5, 3), 6)]
    const asg = assignSlabLoads(p.plans[0])
    const sum = (id: string) => (asg.bySlab.get(id) ?? []).reduce((n, x) => n + x.g, 0)
    expect(sum('s')).toBeCloseTo(6 * 1.5 * 2, 6)
    expect(sum('s2')).toBeCloseTo(6 * 0.5 * 2, 6)
    expect(asg.outside.size).toBe(0)
    const r = analyze(p)
    expect(fz(r, 'G') - fz(semCarga, 'G')).toBeCloseTo(24, 4)
    expect(r.slabDesign.find((s) => s.slabId === 's')!.concentrated!.totalG).toBeCloseTo(18, 6)
    expect(r.slabDesign.find((s) => s.slabId === 's2')!.concentrated!.totalG).toBeCloseTo(6, 6)
  })

  it('parte da região fora de qualquer laje: essa parte não é aplicada e a análise avisa', () => {
    const p = panel(4, 4, [area(rect(3, 1, 5, 3), 5)])
    const asg = assignSlabLoads(p.plans[0])
    // metade da região (2 × 2 de 4 m²) está fora da laje
    expect(asg.outside.get('a1')!.g).toBeCloseTo(10, 6)
    const r = analyze(p)
    expect(fz(r, 'G') - fz(ref, 'G')).toBeCloseTo(10, 4)
    expect(r.model.warnings.some((w) => /fora|não foi aplicad|sem laje/i.test(w))).toBe(true)
  })

  it('laje treliçada (unidirecional): a carga vai para os apoios das vigotas', () => {
    const p = panel(4, 4, [area(rect(0.5, 0.5, 3.5, 3.5), 2)], (q) => {
      const { ribbed, thickness } = latticeRibbed({ ...LATTICE_DEFAULTS }, 0.04, 'x')
      q.plans[0].slabs[0].ribbed = ribbed
      q.plans[0].slabs[0].thickness = thickness
    })
    const base = analyze({ ...p, plans: [{ ...p.plans[0], slabLoads: [] }] })
    const r = analyze(p)
    expect(fz(r, 'G') - fz(base, 'G')).toBeCloseTo(18, 3)
  })
})

describe('memorial e arquivo', () => {
  it('o memorial lista a carga por área com a pressão, a região e a resultante', () => {
    const p = panel(4, 4, [{ ...area(rect(1, 1, 3, 2.5), 4, 1.5), label: 'caixa d’água' }])
    const pdf = buildMemorialPdf(p, analyze(p), { generatedAt: '02/12/2026', appVersion: 'teste' })
    const raw = new TextDecoder('latin1').decode(pdf)
    const texts = [...raw.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((m) => m[1].replace(/\\(\d{3})/g, (_, o: string) => String.fromCharCode(parseInt(o, 8))).replace(/\\([()\\])/g, '$1'))
    const t = texts.join(' ')
    expect(t).toContain('por área')
    expect(t).toContain('região de 3,00 m² (4 vértices)')
    expect(t).toContain('4,00 kN/m²')
    expect(t).toContain('1,50 kN/m²')
    expect(t).toContain('16,5')
  })

  it('a região vai e volta no arquivo', () => {
    const p = panel(4, 4, [area(rect(1, 1, 3, 2.5), 4, 1.5)])
    expect(parseProject(serializeProject(p)).plans[0].slabLoads).toEqual(p.plans[0].slabLoads)
  })
})
