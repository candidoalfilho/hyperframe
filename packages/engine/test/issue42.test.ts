import { describe, expect, it } from 'vitest'
import { createEmptyProject } from '../src/model/factory'
import { analyze } from '../src/analyze'
import { runDetailing } from '../src/design/detailing'
import { planHangers, planTopBars, type TopDemand, type TopSpanInput } from '../src/design/topBars'
import { buildRebar3D } from '../src/design/rebar3d'
import { buildBeamDetailDrawing } from '../src/drawing/beamDetail'
import { buildFormworkDrawing } from '../src/drawing/formwork'
import { beamAxisPath, beamPlanOutlines } from '../src/geometry/beamOutline'
import { beamFaceOffset, beamOuterSide, beamOverhangs, beamSideLabel } from '../src/model/beamAlign'
import { parseProject, serializeProject } from '../src/io/serialize'
import type { Beam, Project, RebarOverride } from '../src/model/types'
import type { AnalysisResults } from '../src/analysis/types'

/**
 * issue #42 — barras superiores até o pilar (uma negativa por apoio, barra
 * prolongada de verdade, porta-estribos) e viga alinhada pela face do pilar.
 */

// ---------------------------------------------------------------------------
// plano das barras superiores: contas à mão
// ---------------------------------------------------------------------------

/** ancoragem fixa para as contas: 30 cm com gancho, 40 cm reta */
const ctx = { lb: (_phi: number, _a: number, _b: number, hook: boolean) => (hook ? 0.3 : 0.4) }
const dem = (cutZero: number, patch: Partial<TopDemand> = {}): TopDemand => ({
  as: 1.5e-4,
  asProvided: 1.57e-4,
  barsN: 2,
  barsPhi: 0.01,
  cutZero,
  ...patch,
})
const span = (length: number, negLeft: TopDemand | null, negRight: TopDemand | null, patch: Partial<TopSpanInput> = {}): TopSpanInput => ({
  length,
  leg: 0.44,
  al: 0.3,
  negLeft,
  negRight,
  ...patch,
})
/** dois vãos, 4 m e 5 m, com negativas nos três apoios */
const twoSpans = (a: Partial<TopSpanInput> = {}, b: Partial<TopSpanInput> = {}) => [
  span(4, dem(0.6), dem(1.0), a),
  span(5, dem(1.2), dem(0.6), b),
]

describe('uma negativa por apoio', () => {
  it('apoio interno: uma barra só, cortada de cada lado pelo diagrama do seu vão', () => {
    const g = planTopBars(twoSpans(), ctx)
    expect(g.map((x) => x.supports)).toEqual([[0], [1], [2]])
    const mid = g[1]
    // esquerda: 1,00 + al 0,30 + lb 0,30 = 1,60 · direita: 1,20 + 0,60 = 1,80
    expect(mid.x0).toBeCloseTo(4 - 1.6, 9)
    expect(mid.x1).toBeCloseTo(4 + 1.8, 9)
    // 3,40 de trecho reto + 2 ganchos de 44 cm = 4,28 ⇒ 4,30
    expect(mid.length).toBeCloseTo(4.3, 9)
    expect(mid.home).toEqual({ span: 0, slot: 'negRight' })
    expect(mid.refs).toEqual([{ span: 1, slot: 'negLeft' }])
    expect(mid.edge).toBe(false)
    expect(mid.through).toBe(false)
  })

  it('apoio de extremidade: entra 10 cm no apoio e corre para o vão, com gancho', () => {
    const [first, , last] = planTopBars(twoSpans(), ctx)
    // 0,60 + 0,30 + 0,30 = 1,20 no vão; 1,30 de trecho reto + 0,88 = 2,18 ⇒ 2,20
    expect(first).toMatchObject({ edge: true, legStart: 0.44, legEnd: 0.44 })
    expect(first.x0).toBeCloseTo(-0.1, 9)
    expect(first.x1).toBeCloseTo(1.2, 9)
    expect(first.length).toBeCloseTo(2.2, 9)
    expect(last.x0).toBeCloseTo(9 - 1.2, 9)
    expect(last.x1).toBeCloseTo(9.1, 9)
    expect(last.home).toEqual({ span: 1, slot: 'negRight' })
  })

  it('a bitola é a do lado que pede mais aço', () => {
    const spans = [
      span(4, null, dem(1.0, { as: 1.0e-4, barsN: 2, barsPhi: 0.008 })),
      span(5, dem(1.2, { as: 2.2e-4, barsN: 3, barsPhi: 0.01 }), null),
    ]
    const [g] = planTopBars(spans, ctx)
    expect(g).toMatchObject({ n: 3, phi: 0.01, asRequired: 2.2e-4 })
  })

  it('momento só de um lado: a barra espelha o corte para o outro, sem passar do vão vizinho', () => {
    const [g] = planTopBars([span(1.2, null, null), span(5, dem(1.2), null)], ctx)
    expect(g.home).toEqual({ span: 1, slot: 'negLeft' })
    expect(g.refs).toEqual([])
    // direita 1,80; esquerda limitada ao vão de 1,20; soma 3,00 (sem folga de arredondamento)
    expect(g.x1 - g.x0).toBeCloseTo(3.0, 9)
    expect(g.x0).toBeCloseTo(1.2 - 1.2, 9)
  })

  it('sem o ponto de momento nulo, corta a 0,25·ℓ + al + lb', () => {
    const [g] = planTopBars([span(4, dem(0, { cutZero: undefined }), null)], ctx)
    // 0,25·4 + 0,30 + 0,30 = 1,60
    expect(g.x1).toBeCloseTo(1.6, 9)
    expect(g.byDiagram).toBe(false)
  })

  it('4 barras ou mais: metade é cortada no ponto de 50% do momento', () => {
    const d = (cz: number, ch: number) => dem(cz, { barsN: 4, cutHalf: ch })
    const g = planTopBars([span(4, null, d(1.0, 0.4)), span(5, d(1.2, 0.5), null)], ctx)[0]
    expect(g.n).toBe(2)
    // curtas: 0,40 + 0,60 = 1,00 à esquerda e 0,50 + 0,60 = 1,10 à direita ⇒ 2,10 + 0,88 = 2,98 ⇒ 3,00
    expect(g.cut).toMatchObject({ n: 2 })
    expect(g.cut!.length).toBeCloseTo(3.0, 9)
    expect(g.cut!.x0).toBeCloseTo(4 - 1.0, 9)
    expect(g.cut!.x1).toBeCloseTo(4 + 1.1, 9)
  })

  it('ajuste do editor: vale de qualquer lado do apoio; se os dois ajustam, o maior', () => {
    const a = planTopBars(twoSpans({ ovRight: { n: 3, phi: 0.0125 } }), ctx)[1]
    expect(a).toMatchObject({ n: 3, phi: 0.0125, manual: true, manualBars: true })
    // arquivo antigo, com o ajuste guardado no lado do vão seguinte
    const b = planTopBars(twoSpans({}, { ovLeft: { n: 4, phi: 0.01 } }), ctx)[1]
    expect(b).toMatchObject({ n: 4, phi: 0.01 })
    const c = planTopBars(twoSpans({ ovRight: { n: 2, phi: 0.008 } }, { ovLeft: { n: 3, phi: 0.016 } }), ctx)[1]
    expect(c).toMatchObject({ n: 3, phi: 0.016 })
  })

  it('comprimento informado: a barra do apoio interno encolhe dos dois lados na mesma proporção', () => {
    const g = planTopBars(twoSpans({ ovRight: { length: 3 } }), ctx)[1]
    const k = (3 - 0.88) / 3.4
    expect(g).toMatchObject({ length: 3, manualLength: true })
    expect(g.lengthAuto).toBeCloseTo(4.3, 9)
    expect(g.x0).toBeCloseTo(4 - 1.6 * k, 9)
    expect(g.x1).toBeCloseTo(4 + 1.8 * k, 9)
  })

  it('comprimento informado na ponta: a entrada no apoio fica, o corte no vão acompanha', () => {
    const g = planTopBars(twoSpans({ ovLeft: { length: 3 } }), ctx)[0]
    expect(g.x0).toBeCloseTo(-0.1, 9)
    expect(g.x1).toBeCloseTo(-0.1 + 3 - 0.88, 9)
  })
})

describe('barra prolongada até o outro apoio', () => {
  it('prolongada para os dois lados num apoio do meio: uma barra de ponta a ponta', () => {
    const g = planTopBars(twoSpans({ ovRight: { through: true } }, { ovLeft: { through: true } }), ctx)
    expect(g.length).toBe(1)
    const bar = g[0]
    expect(bar.supports).toEqual([0, 1, 2])
    expect(bar.through).toBe(true)
    // de 10 cm além do 1º apoio a 10 cm além do último, com gancho nas duas pontas
    expect(bar.x0).toBeCloseTo(-0.1, 9)
    expect(bar.x1).toBeCloseTo(9.1, 9)
    expect(bar).toMatchObject({ legStart: 0.44, legEnd: 0.44 })
    // 9,20 + 0,88 = 10,08 ⇒ 10,10
    expect(bar.length).toBeCloseTo(10.1, 9)
    // o registro fica no apoio do meio (onde o prolongamento foi marcado)
    expect(bar.home).toEqual({ span: 0, slot: 'negRight' })
    expect(bar.refs).toEqual([
      { span: 0, slot: 'negLeft' },
      { span: 1, slot: 'negLeft' },
      { span: 1, slot: 'negRight' },
    ])
  })

  it('prolongada só para um lado: chega à ponta da viga e substitui a negativa de lá', () => {
    const g = planTopBars(twoSpans({ ovRight: { through: true } }), ctx)
    expect(g.map((x) => x.supports)).toEqual([[0, 1], [2]])
    expect(g[0].x0).toBeCloseTo(-0.1, 9)
    expect(g[0].x1).toBeCloseTo(4 + 1.8, 9)
    // 5,90 + 0,88 = 6,78 ⇒ 6,80
    expect(g[0].length).toBeCloseTo(6.8, 9)
    expect(g[0].home).toEqual({ span: 0, slot: 'negRight' })
  })

  it('a negativa da ponta, quando prolongada, atende também o apoio seguinte só se ele for a outra ponta', () => {
    // viga de um vão: a da esquerda prolongada cobre a da direita
    const one = planTopBars([span(4, dem(0.6), dem(0.6), { ovLeft: { through: true } })], ctx)
    expect(one.length).toBe(1)
    expect(one[0].supports).toEqual([0, 1])
    expect(one[0].x1 - one[0].x0).toBeCloseTo(4.2, 9)
    // dois vãos: a da ponta chega ao apoio do meio e passa lb reto (40 cm), sem gancho
    const two = planTopBars(twoSpans({ ovLeft: { through: true } }), ctx)
    expect(two.map((x) => x.supports)).toEqual([[0], [1], [2]])
    expect(two[0].x1).toBeCloseTo(4.4, 9)
    expect(two[0].legEnd).toBe(0)
  })

  it('negativa da ponta ajustada à mão não é substituída: as duas ficam', () => {
    const g = planTopBars(twoSpans({ ovLeft: { n: 3 }, ovRight: { through: true } }), ctx)
    expect(g.map((x) => x.supports)).toEqual([[0], [1], [2]])
    expect(g[0].n).toBe(3)
    // a prolongada ancora na ponta como a negativa de extremidade
    expect(g[1].x0).toBeCloseTo(-0.1, 9)
    expect(g[1].legStart).toBe(0.44)
  })

  it('três vãos: só se juntam as barras prolongadas uma em direção à outra', () => {
    const three = (b: Partial<TopSpanInput>) => [
      span(4, null, dem(1.0)),
      span(5, dem(1.2), dem(1.0), b),
      span(4, dem(1.2), null),
    ]
    const sep = planTopBars(three({ ovLeft: { through: true } }), ctx)
    expect(sep.map((x) => x.supports)).toEqual([[1], [2]])
    // passa lb reto (40 cm) do segundo apoio interno
    expect(sep[0].x1).toBeCloseTo(9.4, 9)
    expect(sep[0].legEnd).toBe(0)
    const one = planTopBars(three({ ovLeft: { through: true }, ovRight: { through: true } }), ctx)
    expect(one.map((x) => x.supports)).toEqual([[1, 2]])
    expect(one[0].x0).toBeCloseTo(4 - 1.6, 9)
    expect(one[0].x1).toBeCloseTo(9 + 1.8, 9)
  })

  it('barra corrida com ajuste de quantidade: o ajuste vale, e não desfaz a barra', () => {
    const g = planTopBars(
      twoSpans({ ovRight: { through: true, n: 2, phi: 0.0125 } }, { ovLeft: { through: true } }),
      ctx,
    )
    expect(g.length).toBe(1)
    expect(g[0]).toMatchObject({ n: 2, phi: 0.0125, manualBars: true })
  })
})

describe('porta-estribos', () => {
  const lap = () => 0.2
  it('cobrem o trecho sem negativas, com 20 cm de traspasse de cada lado', () => {
    const spans = twoSpans()
    const h = planHangers(spans, planTopBars(spans, ctx), lap)
    // vão 1: negativas até 1,20 e a partir de 2,40 ⇒ de 1,00 a 2,60
    expect(h[0]).toMatchObject({ span: 0 })
    expect(h[0].x0).toBeCloseTo(1.0, 9)
    expect(h[0].x1).toBeCloseTo(2.6, 9)
    expect(h[0].center).toBeCloseTo(1.8, 9)
    // vão 2: de 5,80 a 7,80 ⇒ de 5,60 a 8,00
    expect(h[1].x0).toBeCloseTo(5.6, 9)
    expect(h[1].x1).toBeCloseTo(8.0, 9)
  })

  it('vão sem negativas: de apoio a apoio, entrando 10 cm em cada um', () => {
    const h = planHangers([{ length: 3 }], [], lap)
    expect(h).toEqual([{ span: 0, x0: -0.1, x1: 3.1, center: 1.5 }])
  })

  it('vão coberto pela barra prolongada: sem porta-estribo', () => {
    const spans = twoSpans({ ovRight: { through: true } })
    const h = planHangers(spans, planTopBars(spans, ctx), lap)
    expect(h.map((x) => x.span)).toEqual([1])
  })
})

// ---------------------------------------------------------------------------
// a casa do relato: baldrame e laje, viga de dois vãos de 3,56 m
// ---------------------------------------------------------------------------

function casa(): Project {
  const p = createEmptyProject({
    name: 'Casa',
    fck: 25_000,
    aggregate: 'granito',
    caa: 'II',
    numFloors: 1,
    floorHeight: 3,
    wind: { enabled: false, v0: 30, s1: 1, category: 4, s3Group: 2 },
  })
  const [l0, l1] = p.levels
  l0.name = 'Baldrame'
  l1.name = 'Laje'
  const laje = p.plans[0]
  const baldrame = { id: 'plB', name: 'Baldrame', beams: [] as Beam[], slabs: [], wallLoads: [], loadRegions: [] }
  p.plans.push(baldrame)
  l0.planId = 'plB'
  const col = (name: string, x: number, y: number) => ({
    id: name,
    name,
    pos: { x, y },
    // 14 cm na direção Y, 28 cm ao longo da viga de fachada
    section: { bw: 0.14, h: 0.28 },
    rotationDeg: 0 as const,
    baseLevelId: l0.id,
    topLevelId: l1.id,
  })
  p.columns = [
    col('P1', 0, 0),
    col('P2', 3.56, 0),
    col('P3', 7.12, 0),
    col('P4', 0, 3),
    col('P5', 3.56, 3),
    col('P6', 7.12, 3),
    col('P7', 3.56, 1.15),
  ]
  const beam = (id: string, path: [number, number][]): Beam => ({
    id,
    name: id,
    path: path.map(([x, y]) => ({ x, y })),
    section: { bw: 0.2, h: 0.3 },
  })
  for (const pl of [baldrame, laje]) {
    const s = pl === baldrame ? 'B' : 'V'
    pl.beams = [
      beam(`${s}101`, [[0, 0], [3.56, 0], [7.12, 0]]),
      beam(`${s}103`, [[0, 3], [3.56, 3], [7.12, 3]]),
      beam(`${s}108`, [[0, 0], [0, 3]]),
      beam(`${s}114`, [[7.12, 0], [7.12, 3]]),
      beam(`${s}102`, [[3.56, 0], [3.56, 1.15]]),
      beam(`${s}110`, [[3.56, 1.15], [3.56, 3]]),
    ]
    pl.wallLoads = pl.beams.map((b, i) => ({ id: `w${s}${i}`, beamId: b.id, w: 6 }))
  }
  return p
}

const base = casa()
const ref = analyze(base)
const detail = (ovs: RebarOverride[]) => {
  const p: Project = JSON.parse(JSON.stringify(base))
  p.rebarOverrides = ovs
  return runDetailing(p, ref.beamDesign, ref.columnDesign, ref.beamService)
}
const spansOf = (d: ReturnType<typeof runDetailing>, id: string) =>
  d.beams.filter((b) => b.beamId === id).sort((a, b) => a.spanIndex - b.spanIndex)
const itemsOf = (d: ReturnType<typeof runDetailing>, id: string) => d.steel.items.filter((i) => i.elementId === id)
const through = (spanIndex: number, slot: 'negLeft' | 'negRight'): RebarOverride => ({ beamId: 'B101', spanIndex, slot, through: true })

describe('detalhamento da viga de dois vãos', () => {
  it('no apoio do meio há uma negativa só, e o outro vão aponta para ela', () => {
    const [s0, s1] = spansOf(ref.detailing, 'B101')
    expect(s0.negRight).toMatchObject({ pos: 3, x0: expect.any(Number) })
    expect(s0.negRight!.shared).toBeUndefined()
    expect(s1.negLeft).toMatchObject({
      shared: true,
      pos: s0.negRight!.pos,
      n: s0.negRight!.n,
      phi: s0.negRight!.phi,
      home: { spanIndex: 0, slot: 'negRight' },
    })
    // a barra cavalga o apoio: começa antes e termina depois de x = 3,56
    expect(s0.negRight!.x0!).toBeLessThan(3.56)
    expect(s0.negRight!.x1!).toBeGreaterThan(3.56)
    // no quadro: positiva, 2 negativas, porta-estribo e estribo no 1º vão; positiva, 1 negativa, porta-estribo e estribo no 2º
    expect(itemsOf(ref.detailing, 'B101').map((i) => i.pos)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
    const negs = itemsOf(ref.detailing, 'B101').filter((i) => i.note?.startsWith('negativo'))
    expect(negs.length).toBe(3)
  })

  it('porta-estribos: 2 φ 6,3 no trecho sem negativas, com traspasse de 20 cm', () => {
    const [s0] = spansOf(ref.detailing, 'B101')
    const top = s0.top!
    expect(top).toMatchObject({ n: 2, phi: 0.0063 })
    // começa 20 cm antes do fim da negativa da ponta e acaba 20 cm depois do início da do apoio
    expect(top.x0).toBeCloseTo(s0.negLeft!.x1! - 0.2, 9)
    // o comprimento é arredondado para cima a cada 5 cm: o traspasse do outro lado é de 20 a 25 cm
    const lapEnd = top.x1 - s0.negRight!.x0!
    expect(lapEnd).toBeGreaterThanOrEqual(0.2 - 1e-9)
    expect(lapEnd).toBeLessThan(0.25)
    expect(top.length).toBeCloseTo(top.x1 - top.x0, 9)
    const item = itemsOf(ref.detailing, 'B101').find((i) => i.pos === top.pos)!
    expect(item.note).toContain('porta-estribo')
    expect(item.unitLength).toBeCloseTo(top.length, 9)
  })

  it('viga sem negativa num apoio tem porta-estribo até ele (face superior nunca fica sem barra)', () => {
    for (const d of ref.detailing.beams) {
      // algum ferro em cima em todo o vão: negativa, referência a uma, ou porta-estribo
      expect(!!d.negLeft || !!d.negRight || !!d.top, `${d.beamName} vão ${d.spanIndex + 1}`).toBe(true)
    }
    const v102 = spansOf(ref.detailing, 'V102')[0]
    expect(v102.negLeft).toBeNull()
    expect(v102.top!.x0).toBeCloseTo(-0.1, 9)
  })

  it('o porta-estribo nunca é mais fino que o estribo', () => {
    const d = detail([{ beamId: 'B101', spanIndex: 0, slot: 'stirrup', phi: 0.008, spacing: 0.15 }])
    expect(spansOf(d, 'B101')[0].top!.phi).toBe(0.008)
    expect(spansOf(d, 'B101')[1].top!.phi).toBe(0.0063)
  })

  it('porta-estribo editável: quantidade, bitola e comprimento (centrado no trecho livre)', () => {
    const d = detail([{ beamId: 'B101', spanIndex: 0, slot: 'top', n: 3, phi: 0.008, length: 1.2 }])
    const top = spansOf(d, 'B101')[0].top!
    const s0 = spansOf(ref.detailing, 'B101')[0]
    expect(top).toMatchObject({ n: 3, phi: 0.008, length: 1.2, manual: true })
    expect((top.x0 + top.x1) / 2).toBeCloseTo((s0.negLeft!.x1! + s0.negRight!.x0!) / 2, 9)
    expect(itemsOf(d, 'B101').find((i) => i.pos === top.pos)!.n).toBe(3)
  })

  it('"até o outro apoio" nos dois lados do P2: uma barra de P1 a P3', () => {
    const d = detail([through(0, 'negRight'), through(1, 'negLeft')])
    const [s0, s1] = spansOf(d, 'B101')
    const bar = s0.negRight!
    // da face externa do P1 à do P3 menos o cobrimento (pilar de 28 cm: 14 − 3 = 11 cm
    // além do eixo), pernas de 24 cm (30 − 2·3): 7,34 + 0,48 = 7,82 ⇒ 7,85 (issue #25)
    expect(bar.x0).toBeCloseTo(-0.11, 9)
    expect(bar.x1).toBeCloseTo(7.23, 9)
    expect(bar.length).toBeCloseTo(7.85, 9)
    expect(bar.through).toBe(true)
    expect(bar.legStart).toBeCloseTo(0.24, 9)
    expect(bar.legEnd).toBeCloseTo(0.24, 9)
    for (const r of [s0.negLeft, s1.negLeft, s1.negRight]) {
      expect(r).toMatchObject({ shared: true, pos: bar.pos, home: { spanIndex: 0, slot: 'negRight' } })
    }
    // sem porta-estribos (a barra cobre os dois vãos) e uma negativa só no quadro
    expect(s0.top).toBeNull()
    expect(s1.top).toBeNull()
    const items = itemsOf(d, 'B101')
    expect(items.filter((i) => i.note?.startsWith('negativo')).length).toBe(1)
    expect(items.find((i) => i.pos === bar.pos)!.note).toContain('negativo corrido: atende 3 apoios')
    // as verificações continuam atendendo nos dois vãos
    for (const c of d.checks!.beams.filter((b) => b.beamId === 'B101')) expect(c.status).toBe('ok')
  })

  it('desmarcar volta às três negativas', () => {
    const d = detail([])
    expect(itemsOf(d, 'B101').filter((i) => i.note?.startsWith('negativo')).length).toBe(3)
  })

  it('"ver a solução do programa" ignora o prolongamento', () => {
    const p: Project = JSON.parse(JSON.stringify(base))
    p.rebarOverrides = [through(0, 'negRight'), through(1, 'negLeft')]
    p.rebarOverridesOff = true
    const d = runDetailing(p, ref.beamDesign, ref.columnDesign, ref.beamService)
    expect(spansOf(d, 'B101')[0].negRight!.through).toBeUndefined()
  })

  it('o peso do quadro é a soma das posições, e cada posição aparece uma vez', () => {
    for (const d of [ref.detailing, detail([through(0, 'negRight')])]) {
      const items = itemsOf(d, 'B101')
      expect(new Set(items.map((i) => i.pos)).size).toBe(items.length)
      for (const it of items) {
        expect(it.kg).toBeCloseTo(it.totalLength * ((Math.PI * it.phi ** 2) / 4) * 7850, 9)
        expect(it.totalLength).toBeCloseTo(it.unitLength * it.n, 9)
      }
    }
  })
})

describe('desenho e 3D', () => {
  const draw = (d: ReturnType<typeof runDetailing>) =>
    buildBeamDetailDrawing('B101', spansOf(d, 'B101'), undefined, itemsOf(d, 'B101'))
  const bars = (d: ReturnType<typeof runDetailing>) =>
    draw(d).primitives.filter((p) => p.kind === 'polyline' && p.layer === 'ARMADURA') as Extract<
      ReturnType<typeof draw>['primitives'][number],
      { kind: 'polyline' }
    >[]
  const xs = (b: { points: { x: number }[] }) => [Math.min(...b.points.map((p) => p.x)), Math.max(...b.points.map((p) => p.x))]

  it('a barra prolongada é desenhada do primeiro ao último pilar', () => {
    const d = detail([through(0, 'negRight'), through(1, 'negLeft')])
    // barras com gancho para baixo (as de cima): só uma
    const top = bars(d).filter((b) => b.points[0].y < b.points[1].y)
    expect(top.length).toBe(1)
    expect(xs(top[0])[0]).toBeCloseTo(-0.11, 9)
    expect(xs(top[0])[1]).toBeCloseTo(7.23, 9)
    expect(draw(d).primitives.some((p) => p.kind === 'text' && p.text.includes('C=785'))).toBe(true)
  })

  it('sem prolongar: três negativas, e a do meio cavalga o P2', () => {
    const top = bars(ref.detailing).filter((b) => b.points[0].y < b.points[1].y)
    expect(top.length).toBe(3)
    const mid = top.map(xs).find(([a, b]) => a < 3.56 && b > 3.56)!
    expect(mid).toBeDefined()
    // cada rótulo de posição aparece uma vez (nada de N3 e N6 sobre o mesmo apoio)
    const labels = draw(ref.detailing)
      .primitives.filter((p) => p.kind === 'text' && /^N\d+ \d+ φ/.test(p.text))
      .map((p) => (p as { text: string }).text.split(' ')[0])
    expect(new Set(labels).size).toBe(labels.length)
  })

  it('o porta-estribo é uma barra reta, com rótulo', () => {
    const d = draw(ref.detailing)
    const top = spansOf(ref.detailing, 'B101')[0].top!
    const line = d.primitives.find(
      (p) => p.kind === 'line' && p.layer === 'ARMADURA' && Math.abs(p.x1 - top.x0) < 1e-9 && Math.abs(p.x2 - top.x1) < 1e-9,
    )
    expect(line).toBeDefined()
    expect(d.primitives.some((p) => p.kind === 'text' && p.text === `N${top.pos} 2 φ 6,3 C=${Math.round(top.length * 100)}`)).toBe(true)
  })

  it('corte da seção: sem negativas no vão, mostra os porta-estribos em cima', () => {
    const d = buildBeamDetailDrawing('V', [
      { ...spansOf(ref.detailing, 'B101')[0], negLeft: null, negRight: null },
    ])
    expect(d.primitives.some((p) => p.kind === 'text' && p.text === '2 φ 6,3')).toBe(true)
  })

  it('3D: porta-estribos numa categoria própria, e nenhuma barra em dobro', () => {
    const res: AnalysisResults = ref
    const groups = buildRebar3D(base, res).filter((g) => g.elementId === 'B101')
    const hang = groups.filter((g) => g.category === 'viga-montagem')
    expect(hang.length).toBe(2)
    for (const g of hang) expect(g.n).toBe(2)
    // negativas: 3 grupos (P1, P2, P3) — a referência do 2º vão não vira barra
    expect(groups.filter((g) => g.category === 'viga-negativa').length).toBe(3)
    // a soma das barras desenhadas bate com o quadro
    for (const g of groups.filter((x) => x.category !== 'viga-estribo')) {
      const row = itemsOf(ref.detailing, 'B101').find((i) => i.pos === g.pos)!
      expect(g.n, g.id).toBe(row.n)
    }
  })

  it('3D da barra corrida: vai de uma ponta à outra da viga', () => {
    const d = detail([through(0, 'negRight'), through(1, 'negLeft')])
    const groups = buildRebar3D(base, { ...ref, detailing: d }).filter(
      (g) => g.elementId === 'B101' && g.category === 'viga-negativa',
    )
    expect(groups.length).toBe(1)
    const xsAll = groups[0].paths.flatMap((p) => p.filter((_, i) => i % 3 === 0))
    // dentro do concreto: do cobrimento de uma ponta ao da outra
    expect(Math.min(...xsAll)).toBeLessThan(0.05)
    expect(Math.max(...xsAll)).toBeGreaterThan(7.07)
  })
})

// ---------------------------------------------------------------------------
// viga alinhada pela face do pilar
// ---------------------------------------------------------------------------

describe('alinhamento da viga pela face do pilar', () => {
  // viga de fachada B101: 20 cm de largura sobre pilares de 14 cm em Y, centrados em y = 0
  const b101 = base.plans.find((p) => p.id === 'plB')!.beams.find((b) => b.id === 'B101')!

  it('deslocamento para faciar: (14 − 20)/2 = −3 cm para cada lado', () => {
    // esquerda de quem vai de P1 a P3 = +Y: face do pilar em +7, da viga em off + 10 ⇒ off = −3 cm
    expect(beamFaceOffset(base, 'plB', b101, 'left')).toEqual({ offset: -0.03, flush: ['P1', 'P2', 'P3'], others: [] })
    expect(beamFaceOffset(base, 'plB', b101, 'right')!.offset).toBeCloseTo(0.03, 9)
    expect(beamSideLabel(b101, 'left')).toBe('de cima')
    expect(beamSideLabel(b101, 'right')).toBe('de baixo')
  })

  it('lado de fora: o oposto ao centro da planta', () => {
    const of = (id: string) => base.plans.find((p) => p.id === 'plB')!.beams.find((b) => b.id === id)!
    expect(beamOuterSide(base, 'plB', b101)).toBe('right') // fachada de baixo: fora = −Y
    expect(beamOuterSide(base, 'plB', of('B103'))).toBe('left') // fachada de cima
    expect(beamSideLabel(of('B108'), beamOuterSide(base, 'plB', of('B108')))).toBe('esquerda')
    expect(beamSideLabel(of('B114'), beamOuterSide(base, 'plB', of('B114')))).toBe('direita')
  })

  it('sobra da viga além do pilar: 3 cm de cada lado no eixo; 6 cm de um lado só, faceada', () => {
    for (const o of beamOverhangs(base, 'plB', b101)) {
      expect(o.left).toBeCloseTo(0.03, 9)
      expect(o.right).toBeCloseTo(0.03, 9)
    }
    for (const o of beamOverhangs(base, 'plB', { ...b101, offset: 0.03 })) {
      expect(o.left).toBeCloseTo(0.06, 9)
      expect(o.right).toBeCloseTo(0, 9)
    }
  })

  it('pilares desalinhados: vale a face da maioria, e o outro é apontado', () => {
    const p: Project = JSON.parse(JSON.stringify(base))
    p.columns.find((c) => c.name === 'P2')!.pos.y = 0.02
    const a = beamFaceOffset(p, 'plB', b101, 'right')!
    expect(a.offset).toBeCloseTo(0.03, 9)
    expect(a.flush).toEqual(['P1', 'P3'])
    expect(a.others).toEqual(['P2'])
  })

  it('pilar da divisa fora do traçado (caso do relato): a viga encosta na face de fora', () => {
    // pilar 28×14 com o centro em y = 0,08 e a viga lançada em y = 0,10
    const p: Project = JSON.parse(JSON.stringify(base))
    for (const c of p.columns.filter((c) => ['P1', 'P2', 'P3'].includes(c.name))) c.pos.y = 0.08
    const beam: Beam = { ...b101, path: b101.path.map((q) => ({ x: q.x, y: 0.1 })) }
    // face de fora do pilar em y = 0,01 ⇒ eixo da viga em y = 0,11 ⇒ +1 cm (à esquerda)
    expect(beamFaceOffset(p, 'plB', beam, 'right')!.offset).toBeCloseTo(0.01, 9)
    // antes: a viga passa 1 cm da face de fora e 5 cm da de dentro; depois: 0 e 6 cm
    expect(beamOverhangs(p, 'plB', beam)[0].right).toBeCloseTo(0.01, 9)
    expect(beamOverhangs(p, 'plB', { ...beam, offset: 0.01 })[0]).toMatchObject({ column: 'P1' })
    expect(beamOverhangs(p, 'plB', { ...beam, offset: 0.01 })[0].right).toBeCloseTo(0, 9)
    expect(beamOverhangs(p, 'plB', { ...beam, offset: 0.01 })[0].left).toBeCloseTo(0.06, 9)
  })

  it('viga que não cruza pilar: nada a alinhar', () => {
    const solo: Beam = { ...b101, path: [{ x: 1, y: 1.5 }, { x: 3, y: 1.5 }] }
    expect(beamFaceOffset(base, 'plB', solo, 'left')).toBeNull()
    expect(beamOverhangs(base, 'plB', solo)).toEqual([])
  })

  it('eixo real da seção: paralelo ao traçado, à esquerda quando positivo', () => {
    expect(beamAxisPath(b101)).toBe(b101.path)
    const ax = beamAxisPath({ ...b101, offset: 0.03 })
    for (const q of ax) expect(q.y).toBeCloseTo(0.03, 12)
    expect(ax.map((q) => q.x)).toEqual([0, 3.56, 7.12])
  })

  it('planta: o contorno acompanha o deslocamento e o canto continua fechado', () => {
    const plan = base.plans.find((p) => p.id === 'plB')!
    const shifted = plan.beams.map((b) => (b.id === 'B101' ? { ...b, offset: 0.03 } : b))
    const segs = beamPlanOutlines(shifted).get('B101')!
    const ys = segs.flatMap(([, y1, , y2]) => [y1, y2])
    // faces em y = 0,03 ± 0,10
    expect(Math.min(...ys)).toBeCloseTo(-0.07, 9)
    expect(Math.max(...ys)).toBeCloseTo(0.13, 9)
    // a viga do canto (B108, vertical em x = 0) continua chegando à face de fora da B101
    const b108 = beamPlanOutlines(shifted).get('B108')!
    expect(Math.min(...b108.flatMap(([, y1, , y2]) => [y1, y2]))).toBeCloseTo(-0.07, 9)
    // e a planta de forma desenha o eixo deslocado
    const p: Project = JSON.parse(JSON.stringify(base))
    p.plans.find((pl) => pl.id === 'plB')!.beams[0].offset = 0.03
    const dashed = buildFormworkDrawing(p, 'plB').primitives.filter(
      (q) => q.kind === 'polyline' && q.layer === 'VIGAS' && q.dashed,
    ) as { points: { x: number; y: number }[] }[]
    expect(dashed.some((d) => d.points.every((q) => Math.abs(q.y - 0.03) < 1e-9))).toBe(true)
  })

  it('o deslocamento vai e volta no arquivo; zero e valor inválido somem', () => {
    const p: Project = JSON.parse(JSON.stringify(base))
    const beams = p.plans.find((pl) => pl.id === 'plB')!.beams
    beams[0].offset = 0.03
    beams[1].offset = 0
    ;(beams[2] as { offset?: unknown }).offset = 'x'
    p.rebarOverrides = [{ beamId: 'B101', spanIndex: 0, slot: 'top', n: 3, phi: 0.008 }]
    const back = parseProject(serializeProject(p))
    const bb = back.plans.find((pl) => pl.id === 'plB')!.beams
    expect(bb[0].offset).toBe(0.03)
    expect('offset' in bb[1]).toBe(false)
    expect('offset' in bb[2]).toBe(false)
    expect(back.rebarOverrides).toEqual(p.rebarOverrides)
  })
})

describe('análise com a viga deslocada', () => {
  /** pórtico de 1 vão em x; pilares 20×50 com o lado de 50 ao longo de Y */
  const frame = (yBeam: number, offset?: number): Project => {
    const p = createEmptyProject({
      name: 't',
      fck: 30_000,
      aggregate: 'granito',
      caa: 'II',
      numFloors: 1,
      floorHeight: 3,
      wind: { enabled: false, v0: 30, s1: 1, category: 4, s3Group: 2 },
    })
    p.settings.considerSelfWeight = false
    p.settings.notionalImperfections = false
    const [b, t] = p.levels
    p.columns = [0, 5].map((x, i) => ({
      id: `c${i}`,
      name: `P${i + 1}`,
      pos: { x, y: 0 },
      section: { bw: 0.2, h: 0.5 },
      rotationDeg: 90 as const,
      baseLevelId: b.id,
      topLevelId: t.id,
    }))
    p.plans[0].beams = [
      { id: 'b0', name: 'V1', path: [{ x: 0, y: yBeam }, { x: 5, y: yBeam }], section: { bw: 0.15, h: 0.4 }, ...(offset ? { offset } : {}) },
    ]
    p.plans[0].wallLoads = [{ id: 'w', beamId: 'b0', w: 10 }]
    return p
  }

  it('deslocar o eixo 15 cm equivale a lançar a viga 15 cm fora do eixo: M = 25 × 0,15 = 3,75 kN·m', () => {
    const r = analyze(frame(0, 0.15))
    const beam = r.model.members.find((m) => m.ref.kind === 'beam')!
    expect(beam.offI![1]).toBeCloseTo(0.15, 12)
    expect(beam.offJ![1]).toBeCloseTo(0.15, 12)
    expect(beam.length).toBeCloseTo(5, 9)
    const rx = r.cases.elu.G!.reactions
    for (const q of rx) {
      expect(q.fz).toBeCloseTo(25, 6)
      expect(Math.abs(q.mx)).toBeCloseTo(3.75, 6)
    }
    const lanced = analyze(frame(0.15)).cases.elu.G!.reactions
    rx.forEach((q, i) => expect(q.mx).toBeCloseTo(lanced[i].mx, 6))
    expect(r.model.warnings.some((w) => w.startsWith('Excentricidade viga–pilar considerada'))).toBe(true)
  })

  it('deslocamento para o outro lado inverte o momento; sem deslocamento, nada muda', () => {
    const plus = analyze(frame(0, 0.15)).cases.elu.G!.reactions
    const minus = analyze(frame(0, -0.15)).cases.elu.G!.reactions
    plus.forEach((q, i) => expect(q.mx).toBeCloseTo(-minus[i].mx, 6))
    const none = analyze(frame(0))
    expect(none.model.members.every((m) => !m.offI && !m.offJ)).toBe(true)
  })

  it('o deslocamento pode anular a excentricidade de uma viga lançada fora do eixo', () => {
    const r = analyze(frame(0.15, -0.15))
    for (const q of r.cases.elu.G!.reactions) expect(Math.abs(q.mx)).toBeLessThan(1e-6)
  })

  const faced = (from: Project): Project => {
    const p: Project = JSON.parse(JSON.stringify(from))
    for (const pl of p.plans) {
      for (const b of pl.beams) {
        const a = beamFaceOffset(p, pl.id, b, beamOuterSide(p, pl.id, b))
        if (a) b.offset = a.offset
      }
    }
    return p
  }
  const sum = (res: AnalysisResults) => res.cases.elu.G!.reactions.reduce((s, q) => s + q.fz, 0)

  it('casa sem o baldrame: toda a carga chega aos pilares, com ou sem as vigas faceadas', () => {
    // (com o baldrame sobre solo elástico parte da carga vai direto ao terreno,
    //  e a soma nos pilares deixa de ser a carga total)
    const p: Project = JSON.parse(JSON.stringify(base))
    p.levels[0].planId = null
    const a = analyze(p)
    const b = analyze(faced(p))
    // vigas: 23,24 m × (parede 6 + peso próprio 0,20 × 0,30 × 25 = 1,5) = 174,30 kN
    // pilares: 7 × 0,14 × 0,28 × 3 m × 25 = 20,58 kN
    expect(sum(a)).toBeCloseTo(23.24 * 7.5 + 7 * 0.14 * 0.28 * 3 * 25, 6)
    expect(sum(b)).toBeCloseTo(sum(a), 6)
    // as vigas de fachada correm a 3 cm do traçado, presas aos nós por braço rígido
    const arms = b.model.members.filter((m) => m.ref.kind === 'beam' && m.offI)
    expect(arms.length).toBeGreaterThan(0)
    expect(arms.some((m) => Math.abs(Math.hypot(m.offI![0], m.offI![1]) - 0.03) < 1e-9)).toBe(true)
  })

  it('casa: os vãos não mudam com as vigas faceadas, e o aviso mostra a sobra de um lado só', () => {
    const r = analyze(faced(base))
    expect(r.beamDesign.map((b) => `${b.beamName}:${b.spanIndex}:${b.length.toFixed(3)}`)).toEqual(
      ref.beamDesign.map((b) => `${b.beamName}:${b.spanIndex}:${b.length.toFixed(3)}`),
    )
    for (const b of r.beamDesign) expect(Number.isFinite(b.positive.md)).toBe(true)
    // o aviso passa a mostrar a sobra de um lado só (6 cm) nas vigas de fachada
    const w = r.model.warnings.find((x) => x.startsWith('Viga parcialmente fora da seção do pilar'))!
    expect(w).toContain('6 cm além da face')
    expect(ref.model.warnings.find((x) => x.startsWith('Viga parcialmente fora'))).toContain('3 cm além da face')
  })
})
