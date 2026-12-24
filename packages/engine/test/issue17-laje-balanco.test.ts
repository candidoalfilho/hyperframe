import { describe, expect, it } from 'vitest'
import {
  analyze,
  buildSlabRebarDrawing,
  cantileverGammaN,
  createSampleProject,
  designSlab,
  isRectangular,
  latticeRibbed,
  simplifyPolygon,
  simplifyPolygonMap,
  slabScheme,
} from '../src/index'
import type { Project, Slab, SlabLoad, Vec2 } from '../src/index'

import { LATTICE_DEFAULTS } from '../src/model/presets'

const LAT = { ...LATTICE_DEFAULTS }
const pt = (x: number, y: number): Vec2 => ({ x, y })
const rect = (x0: number, y0: number, x1: number, y1: number) => [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)]

const base = createSampleProject()
/** face leste do edifício de exemplo: L3 vai de y = 0 a 4,5 m com viga em x = 12,5 */
const X = 12.5
const beiral = (over: Partial<Slab> = {}): Slab => ({
  id: 'BE',
  name: 'LB',
  polygon: rect(X, 0, X + 1, 4.5),
  thickness: 0.1,
  finishLoad: 1,
  liveLoad: 1.5,
  ...over,
})
function build(slab: Slab, change?: (p: Project) => void): Project {
  const p = structuredClone(base)
  p.settings.slabMethod = 'marcus'
  p.plans[0].slabs.push(slab)
  change?.(p)
  return p
}
const itemOf = (p: Project, id = 'BE') => analyze(p).slabDesign.find((s) => s.slabId === id)!

describe('contorno com vértice repetido (#63)', () => {
  const casos: [string, Vec2[]][] = [
    ['canto repetido', [pt(0, 0), pt(0.9, 0), pt(0.9, 0), pt(0.9, 2.4), pt(0, 2.4)]],
    ['1º vértice repetido', [pt(0, 0), pt(0, 0), pt(0.9, 0), pt(0.9, 2.4), pt(0, 2.4)]],
    ['contorno fechado no 1º ponto', [pt(0, 0), pt(0.9, 0), pt(0.9, 2.4), pt(0, 2.4), pt(0, 0)]],
    ['dois cantos repetidos', [pt(0, 0), pt(0.9, 0), pt(0.9, 0), pt(0.9, 2.4), pt(0, 2.4), pt(0, 2.4), pt(0, 2.4)]],
    ['repetido + colinear', [pt(0, 0), pt(0.5, 0), pt(0.5, 0), pt(0.9, 0), pt(0.9, 2.4), pt(0, 2.4)]],
    ['ida e volta (viga que morre na face)', [pt(0, 0), pt(0.9, 0), pt(0.9, 1), pt(0.5, 1), pt(0.9, 1), pt(0.9, 2.4), pt(0, 2.4)]],
    ['ida e volta no fecho', [pt(0.5, 1), pt(0.9, 1), pt(0.9, 2.4), pt(0, 2.4), pt(0, 0), pt(0.9, 0), pt(0.9, 1)]],
  ]
  for (const [nome, poly] of casos) {
    it(nome, () => {
      expect(isRectangular(poly)).toBe(true)
      const s = simplifyPolygonMap(poly)
      expect(s.polygon).toHaveLength(4)
      expect(s.edgeMap).toHaveLength(poly.length)
      // cada borda não nula original cai na borda simplificada de mesma direção
      expect(Math.max(...s.edgeMap)).toBeLessThan(4)
    })
  }
  it('não mexe no que não é repetido (L continua L; triângulo continua triângulo)', () => {
    const l = [pt(0, 0), pt(6, 0), pt(6, 3), pt(3, 3), pt(3, 6), pt(0, 6)]
    expect(simplifyPolygon(l)).toEqual(l)
    expect(isRectangular(l)).toBe(false)
    expect(simplifyPolygon([pt(0, 0), pt(1, 0), pt(0, 1)])).toHaveLength(3)
  })
  it('na análise: a laje com canto repetido dá a mesma armadura e a mesma carga da laje limpa', () => {
    const limpo = structuredClone(base)
    const sujo = structuredClone(base)
    const s = sujo.plans[0].slabs[0]
    s.polygon = [s.polygon[0], { ...s.polygon[0] }, ...s.polygon.slice(1), { ...s.polygon[3] }]
    for (const metodo of ['marcus', 'grelha'] as const) {
      limpo.settings.slabMethod = metodo
      sujo.settings.slabMethod = metodo
      const a = analyze(limpo)
      const b = analyze(sujo)
      const ia = a.slabDesign.find((x) => x.slabId === s.id)!
      const ib = b.slabDesign.find((x) => x.slabId === s.id)!
      expect(ib.rectangular).toBe(true)
      expect(ib.status).toBe(ia.status)
      if (metodo === 'marcus') expect(ib.design).toEqual(ia.design)
      else expect(ib.gridDesign!.asX).toBeCloseTo(ia.gridDesign!.asX, 8)
      expect(buildSlabRebarDrawing(sujo, sujo.plans[0].id, b.slabDesign).primitives.length).toBe(
        buildSlabRebarDrawing(limpo, limpo.plans[0].id, a.slabDesign).primitives.length + 0,
      )
    }
  })
})

describe('γn das lajes em balanço (NBR 6118 tab. 13.2)', () => {
  it('valores da tabela', () => {
    const tab: [number, number][] = [[0.19, 1], [0.18, 1.05], [0.17, 1.1], [0.16, 1.15], [0.15, 1.2], [0.14, 1.25], [0.13, 1.3], [0.12, 1.35], [0.11, 1.4], [0.1, 1.45], [0.25, 1]]
    for (const [h, g] of tab) expect(cantileverGammaN(h)).toBeCloseTo(g, 9)
  })
})

const MAT = { psi2: 0.3, cover: 0.025, fcd: 25000 / 1.4, fck: 25000, fyd: 500000 / 1.15, fctm: 2565, ecs: 24e6 }

describe('faixa em balanço — valores à mão', () => {
  it('Md = γn·1,4·p·L²/2, flecha w·L⁴/8EI e limite 2L/250', () => {
    const d = designSlab({
      a: { span: 1.2, fixedEnds: 1, support: 'balanco' },
      b: { span: 4, fixedEnds: 0, support: 'livre' },
      thickness: 0.12, g: 4, q: 2, ...MAT,
    })
    // 1,35 · 1,4 · 6 · 1,2²/2 = 8,1648
    expect(d.dirA.mSupportD).toBeCloseTo(8.1648, 6)
    expect(d.dirA.mSpanD).toBe(0)
    expect(d.dirB.w).toBe(0)
    // wqp = 4,6 · 1,2⁴ / (8 · 24e6 · 0,12³/12) · 2,32
    expect(d.deflection).toBeCloseTo((4.6 * 1.2 ** 4) / (8 * 24e6 * (0.12 ** 3 / 12)) * 2.32, 9)
    expect(d.deflectionLimit).toBeCloseTo(0.0096, 9)
    expect(d.cantilever).toEqual({ length: 1.2, gammaN: expect.closeTo(1.35, 9) })
  })
  it('h < 10 cm não atende o §13.2.4.1 em balanço, mas 8 cm atende entre apoios', () => {
    const run = (support: 'balanco' | 'vao') =>
      designSlab({
        a: { span: 1, fixedEnds: support === 'vao' ? 0 : 1, support },
        b: { span: 4, fixedEnds: 0, support: support === 'vao' ? 'vao' : 'livre' },
        thickness: 0.08, g: 3, q: 1.5, ...MAT,
      })
    expect(run('balanco').minThicknessOk).toBe(false)
    expect(run('vao').minThicknessOk).toBe(true)
  })
  it('três bordas apoiadas: o vão leva a carga toda, a favor da segurança', () => {
    const d = designSlab({
      a: { span: 3, fixedEnds: 0 },
      b: { span: 2.5, fixedEnds: 1, support: 'balanco' },
      thickness: 0.12, g: 4, q: 2, ...MAT,
    })
    expect(d.cantilever).toBeUndefined()
    expect(d.dirA.mSpanD).toBeCloseTo((1.4 * 6 * 9) / 8, 9)
    expect(d.dirB.mSupportD).toBeGreaterThan(0)
  })
})

describe('beiral no edifício de exemplo', () => {
  it('Marcus: momento de balanço, armadura em cima e borda de apoio certa', () => {
    const it0 = itemOf(build(beiral()))
    // p = 2,5 + 1 + 1,5 = 5 → 1,45·1,4·5·1²/2 = 5,075
    expect(it0.design!.dirA.mSupportD).toBeCloseTo(5.075, 6)
    expect(it0.design!.dirA.asSupport).toBeGreaterThan(it0.design!.dirA.asSpan)
    expect(it0.cantilever).toMatchObject({ length: 1, continuous: true, pure: true })
    expect(it0.cantilever!.a.x).toBeCloseTo(X, 9)
    expect(it0.cantilever!.b.x).toBeCloseTo(X, 9)
    expect(it0.status).toBe('ok')
  })
  it('grelha: não fica abaixo do balanço isostático com γn', () => {
    const it0 = itemOf(build(beiral(), (p) => (p.settings.slabMethod = 'grelha')))
    expect(it0.gridDesign!.mxSupport).toBeGreaterThan(5.075 * 0.98)
    expect(it0.gridDesign!.deflectionLimit).toBeCloseTo(2 / 250, 9)
    expect(it0.cantilever!.gammaN).toBeCloseTo(1.45, 9)
  })
  it('8 cm em balanço: falha nos dois métodos', () => {
    for (const m of ['marcus', 'grelha'] as const) {
      const it0 = itemOf(build(beiral({ thickness: 0.08 }), (p) => (p.settings.slabMethod = m)))
      expect(it0.status).toBe('falha')
      expect(it0.notes.join(' ')).toContain('10 cm')
    }
  })
  it('a laje vizinha não conta com engaste no beiral: o positivo dela não diminui', () => {
    const l3 = base.plans[0].slabs.find((s) => s.polygon.some((q) => q.x === X && q.y === 0))!
    const antes = itemOf(build(beiral({ id: 'X9', polygon: rect(40, 0, 41, 1) })), l3.id)
    const depois = itemOf(build(beiral()), l3.id)
    expect(depois.design!.dirA.fixedEnds).toBe(antes.design!.dirA.fixedEnds)
    expect(depois.design!.dirA.mSpanD).toBeCloseTo(antes.design!.dirA.mSpanD, 9)
  })
  it('parapeito na ponta: soma P·x no momento', () => {
    const load = { id: 'q1', name: 'Q1', kind: 'line', a: pt(X + 0.95, 0), b: pt(X + 0.95, 4.5), g: 2, q: 0 } as SlabLoad
    for (const m of ['marcus', 'grelha'] as const) {
      const p = build(beiral(), (x) => {
        x.settings.slabMethod = m
        x.plans[0].slabLoads = [load]
      })
      const d = itemOf(p).design!
      // + 1,45·1,4·2·0,95 = 3,857
      expect(d.dirA.mSupportD).toBeCloseTo(5.075 + 1.45 * 1.4 * 2 * 0.95, 4)
    }
  })
  it('sem laje do outro lado: avisa a torção na viga e não sai "ok"', () => {
    const p = build(beiral(), (x) => {
      const pl = x.plans[0]
      pl.slabs = pl.slabs.filter((s) => s.id === 'BE' || !s.polygon.some((q) => q.x === X && q.y < 4.5))
    })
    const it0 = itemOf(p)
    expect(it0.cantilever!.continuous).toBe(false)
    expect(it0.status).toBe('atencao')
    expect(it0.notes.join(' ')).toContain('TORÇÃO')
    const txt = JSON.stringify(buildSlabRebarDrawing(p, p.plans[0].id, analyze(p).slabDesign).primitives)
    expect(txt).toContain('ancorar na viga')
  })
  it('laje sem nenhum apoio: não dimensiona', () => {
    const it0 = itemOf(build(beiral({ polygon: rect(X + 2, 0, X + 3, 4.5) })))
    expect(it0.design).toBeNull()
    expect(it0.status).toBe('atencao')
  })
  it('treliçada e nervurada em beiral: sem números de biapoiada, com o motivo', () => {
    const lat = latticeRibbed({ ...LAT }, 0.04, 'x')
    for (const dirs of ['x', 'y'] as const) {
      const r = latticeRibbed({ ...LAT }, 0.04, dirs)
      const p = build(beiral({ ribbed: r.ribbed, thickness: r.thickness }))
      const res = analyze(p).slabDesign
      const it0 = res.find((s) => s.slabId === 'BE')!
      expect(it0.latticeDesign ?? null).toBeNull()
      expect(it0.status).toBe('atencao')
      expect(it0.notes.join(' ')).toContain('NÃO dimensionada')
      const prims = buildSlabRebarDrawing(p, p.plans[0].id, res).primitives
      expect(JSON.stringify(prims)).toContain('NÃO DIMENSIONADA')
      // nenhuma barra entra na laje sem cálculo
      for (const q of prims)
        if (q.kind === 'polyline' && q.layer === 'ARMADURA')
          expect(Math.max(...q.points.map((v) => v.x))).toBeLessThan(X + 1e-6)
    }
    const { lattice: _l, ...nerv } = lat.ribbed
    const it1 = itemOf(build(beiral({ ribbed: nerv, thickness: 0.2 })))
    expect(it1.ribbedDesign).toBeNull()
    expect(it1.status).toBe('atencao')
  })
})

describe('esquema de apoio', () => {
  it('lajes do exemplo: quatro bordas apoiadas, sem balanço', () => {
    for (const pl of base.plans)
      for (const s of pl.slabs) {
        const k = slabScheme(pl, s)
        expect(k.supported).toHaveLength(4)
        expect(k.cantilever).toBeNull()
        expect(k.sharedFreeEdge).toBe(false)
      }
  })
  it('contorno girado: mesmo balanço', () => {
    const r = rect(X, 0, X + 1, 4.5)
    for (let k = 0; k < 4; k++) {
      const it0 = itemOf(build(beiral({ polygon: [...r.slice(k), ...r.slice(0, k)] })))
      const d = it0.design!
      expect(Math.max(d.dirA.mSupportD, d.dirB.mSupportD)).toBeCloseTo(5.075, 6)
    }
  })
})

describe('prancha', () => {
  it('a negativa do balanço vai até a ponta e entra 1,5·L na vizinha', () => {
    const p = build(beiral())
    const dr = buildSlabRebarDrawing(p, p.plans[0].id, analyze(p).slabDesign)
    const i = dr.primitives.findIndex((q) => q.kind === 'text' && q.text.includes('balanço L='))
    expect(i).toBeGreaterThan(0)
    const bar = dr.primitives[i - 1]
    if (bar.kind !== 'polyline') throw new Error('barra')
    const xs = bar.points.map((q) => q.x)
    expect(Math.max(...xs)).toBeCloseTo(X + 0.97, 6)
    expect(Math.min(...xs)).toBeCloseTo(X - 1.5, 6)
  })
})
