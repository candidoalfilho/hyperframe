import { describe, expect, it } from 'vitest'
import {
  analyze,
  beamsCrossingSlab,
  contourToBeamAxes,
  createSampleProject,
  isValidContour,
  polygonArea,
  slabScheme,
  splitContour,
} from '../src/index'
import type { Beam, FloorPlan, Slab, SlabLoad, Vec2 } from '../src/index'

const pt = (x: number, y: number): Vec2 => ({ x, y })
const rect = (x0: number, y0: number, x1: number, y1: number) => [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)]
const beam = (id: string, ...path: Vec2[]): Beam => ({ id, name: id, path, section: { bw: 0.14, h: 0.4 } }) as Beam
const planOf = (beams: Beam[], slabs: Slab[] = []): FloorPlan =>
  ({ id: 'p', name: 'P', beams, slabs, wallLoads: [], loadRegions: [] }) as FloorPlan
const slab = (id: string, polygon: Vec2[]): Slab => ({ id, name: id, polygon, thickness: 0.1, finishLoad: 1, liveLoad: 1.5 })
/** casa 5 × 4 m com viga em toda a volta */
const casa = () => [
  beam('V1', pt(0, 0), pt(5, 0)),
  beam('V2', pt(0, 4), pt(5, 4)),
  beam('V3', pt(0, 0), pt(0, 4)),
  beam('V4', pt(5, 0), pt(5, 4)),
]
const areas = (ps: Vec2[][]) => ps.map((p) => +polygonArea(p).toFixed(4)).sort((a, b) => a - b)

describe('contorno livre dividido nas vigas (#17)', () => {
  it('beiral em toda a volta: miolo + 4 beirais, todos retangulares e com apoio', () => {
    const plan = planOf(casa())
    const ps = splitContour(plan, rect(-1, -1, 6, 5))
    // 5×4 = 20; laterais 1×4; os dois lados compridos levam os cantos: 7×1
    expect(areas(ps)).toEqual([4, 4, 7, 7, 20])
    const all = planOf(casa(), ps.map((p, i) => slab(`L${i}`, p)))
    for (const s of all.slabs) {
      const sch = slabScheme(all, s)
      expect(sch.rectangular).toBe(true)
      const a = polygonArea(s.polygon)
      if (a > 10) expect(sch.supported).toHaveLength(4)
      else {
        expect(sch.supported).toHaveLength(1)
        expect(sch.cantilever!.length).toBeCloseTo(1, 6)
        expect(sch.cantilever!.continuous).toBe(true)
        // 7 m de borda sobre 5 m de viga: a carga dos cantos desce nela
        expect(sch.cantilever!.loadFactor).toBeCloseTo(a > 5 ? 1.4 : 1, 9)
      }
    }
  })
  it('sentido do desenho não importa', () => {
    expect(areas(splitContour(planOf(casa()), rect(-1, -1, 6, 5).reverse()))).toEqual([4, 4, 7, 7, 20])
  })
  it('com a laje do miolo já lançada, só entram os beirais', () => {
    const l = slab('L1', rect(0, 0, 5, 4))
    expect(areas(splitContour(planOf(casa(), [l]), rect(-1, -1, 6, 5), [l]))).toEqual([4, 4, 7, 7])
    expect(splitContour(planOf(casa(), [l]), rect(0, 0, 5, 4), [l])).toEqual([])
  })
  it('beiral de um lado só fica como foi desenhado', () => {
    const ps = splitContour(planOf(casa()), rect(5, 0, 6.2, 4))
    expect(areas(ps)).toEqual([4.8])
  })
  it('beiral mais curto que a vizinha: a laje do outro lado conta como continuidade', () => {
    const miolo = slab('M', rect(0, 0, 5, 4))
    const plan = planOf(casa(), [miolo, slab('B', rect(5, 1, 6, 3))])
    expect(slabScheme(plan, plan.slabs[1]).cantilever!.continuous).toBe(true)
    // sem laje do outro lado, continua sem
    const so = planOf(casa(), [slab('B', rect(5, 1, 6, 3))])
    expect(slabScheme(so, so.slabs[0]).cantilever!.continuous).toBe(false)
  })
  it('sem viga nenhuma, o contorno é uma laje só (laje lisa)', () => {
    const l = [pt(0, 0), pt(6, 0), pt(6, 3), pt(3, 3), pt(3, 6), pt(0, 6)]
    expect(areas(splitContour(planOf([]), l))).toEqual([27])
  })
  it('borda desenhada na face da viga vai para o eixo', () => {
    const plan = planOf(casa())
    const p = contourToBeamAxes(plan, rect(5.07, 0, 6.2, 4))
    expect(Math.min(...p.map((v) => v.x))).toBeCloseTo(5, 9)
    const [b] = splitContour(plan, rect(5.07, -0.07, 6.2, 4.07))
    const all = planOf(casa(), [slab('B', b)])
    expect(slabScheme(all, all.slabs[0]).cantilever!.length).toBeCloseTo(1.2, 6)
    // borda livre longe de viga não se mexe
    expect(Math.max(...p.map((v) => v.x))).toBeCloseTo(6.2, 9)
  })
  it('contorno inválido: lados que se cruzam, vértice encostando em outro lado, sem área', () => {
    expect(isValidContour(rect(0, 0, 2, 1))).toBe(true)
    expect(isValidContour([pt(0, 0), pt(2, 2), pt(2, 0), pt(0, 2)])).toBe(false)
    expect(isValidContour([pt(0, 0), pt(4, 0), pt(4, 3), pt(2, 0), pt(0, 3)])).toBe(false)
    expect(isValidContour([pt(0, 0), pt(1, 0), pt(2, 0)])).toBe(false)
  })
  it('aponta a viga que cruza a laje por dentro, não a da borda', () => {
    const plan = planOf([...casa(), beam('V5', pt(2, 0), pt(2, 4))])
    expect(beamsCrossingSlab(plan, slab('L', rect(0, 0, 5, 4)))).toEqual(['V5'])
    expect(beamsCrossingSlab(planOf(casa()), slab('L', rect(0, 0, 5, 4)))).toEqual([])
  })
})

describe('beiral que passa do canto da viga', () => {
  /** beiral de 1 m na face leste do exemplo (viga de y = 0 a 4,5), de y0 a y1 */
  const caso = (y: [number, number] | null, metodo: 'marcus' | 'grelha', carga?: SlabLoad) => {
    const p = structuredClone(createSampleProject())
    p.settings.slabMethod = metodo
    if (y) p.plans[0].slabs.push(slab('BE', rect(12.5, y[0], 13.5, y[1])))
    if (carga) p.plans[0].slabLoads = [carga]
    const r = analyze(p)
    const fz = (id: string) =>
      r.foundationLoads!.reduce((t, f) => t + (f.cases.find((c) => c.caseId === id)?.fz ?? 0), 0)
    const pavimentos = p.levels.filter((l) => l.planId === p.plans[0].id).length
    return { it: r.slabDesign.find((s) => s.slabId === 'BE'), g: fz('G'), q: fz('Q'), pavimentos }
  }
  it('o momento sobe na razão borda ÷ viga (5,5 m sobre 4,5 m)', () => {
    const inteiro = caso([0, 4.5], 'marcus').it!
    const passa = caso([-1, 4.5], 'marcus').it!
    expect(inteiro.cantilever!.loadFactor).toBe(1)
    expect(passa.cantilever!.loadFactor).toBeCloseTo(5.5 / 4.5, 9)
    const m = (x: typeof passa) => Math.max(x.design!.dirA.mSupportD, x.design!.dirB.mSupportD)
    // à mão: 1,45·1,4·5·1²/2 = 5,075 kN·m/m
    expect(m(inteiro)).toBeCloseTo(5.075, 6)
    expect(m(passa)).toBeCloseTo((5.075 * 5.5) / 4.5, 6)
    expect(passa.notes.join()).toContain('passa da ponta da viga')
    expect(inteiro.notes.join()).not.toContain('passa da ponta')
  })
  for (const metodo of ['marcus', 'grelha'] as const) {
    const casos: [string, [number, number]][] = [
      ['do tamanho da viga', [0, 4.5]],
      ['passa do canto da viga', [-1, 4.5]],
      ['mais curto que a viga', [0, 3]],
      ['no meio da viga', [1, 3.2]],
      ['canto a poucos cm do pilar', [0.08, 4.5]],
    ]
    it(`${metodo}: a carga do beiral chega inteira às fundações`, () => {
      const sem = caso(null, metodo)
      for (const [nome, y] of casos) {
        const com = caso(y, metodo)
        // g = 0,1·25 + 1 = 3,5; q = 1,5 kN/m²
        const area = (y[1] - y[0]) * com.pavimentos
        expect(com.g - sem.g, nome).toBeCloseTo(area * 3.5, 1)
        expect(com.q - sem.q, nome).toBeCloseTo(area * 1.5, 1)
      }
    }, 60000)
    it(`${metodo}: carga pontual na ponta do beiral também`, () => {
      const sem = caso([1, 3.2], metodo)
      const cp: SlabLoad = { id: 'c', name: 'CP1', kind: 'point', a: pt(13.3, 2), g: 6, q: 2 }
      const com = caso([1, 3.2], metodo, cp)
      expect(com.g - sem.g).toBeCloseTo(6 * com.pavimentos, 1)
      expect(com.q - sem.q).toBeCloseTo(2 * com.pavimentos, 1)
    }, 60000)
  }
})
