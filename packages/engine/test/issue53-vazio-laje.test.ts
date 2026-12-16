import { beforeAll, describe, expect, it } from 'vitest'
import { analyze } from '../src/analyze'
import { createSampleProject } from '../src/model/factory'
import { buildSlabRebarDrawing } from '../src/drawing/slabRebar'
import { buildFormworkDrawing } from '../src/drawing/formwork'
import { writeDxf } from '../src/dxf/write'
import { slabOpenings, slabOpeningPolygons } from '../src/analysis/buildModel'
import { basicAnchorage, fbd } from '../src/nbr/nbr6118/anchorage'
import { concreteProps, fyd } from '../src/nbr/nbr6118/materials'
import type { AnalysisResults } from '../src/analysis/types'
import type { Drawing, DrawingPrimitive } from '../src/drawing/types'
import type { Project, Vec2 } from '../src/model/types'

/**
 * issue #53 — a armação de lajes ignorava o vazio da escada: a barra
 * representativa atravessava a abertura e os reforços de borda e de canto,
 * citados nas notas da grelha, não apareciam na prancha. Caso do relato: ESC1
 * (x 5,00–6,40 m · y 5,50–8,30 m) na L5 (4,00–8,50 × 4,50–9,00) do exemplo.
 */

const VOID = { x0: 5, x1: 6.4, y0: 5.5, y1: 8.3 }

type Poly = Extract<DrawingPrimitive, { kind: 'polyline' }>
type Txt = Extract<DrawingPrimitive, { kind: 'text' }>
const polys = (d: Drawing, layer: string) =>
  d.primitives.filter((p): p is Poly => p.kind === 'polyline' && p.layer === layer)
const texts = (d: Drawing) => d.primitives.filter((p): p is Txt => p.kind === 'text')

/** o segmento a–b entra no retângulo do vazio? (amostragem fina; basta para barras retas) */
function crossesVoid(a: Vec2, b: Vec2): boolean {
  for (let i = 0; i <= 200; i++) {
    const t = i / 200
    const x = a.x + (b.x - a.x) * t
    const y = a.y + (b.y - a.y) * t
    if (x > VOID.x0 + 1e-6 && x < VOID.x1 - 1e-6 && y > VOID.y0 + 1e-6 && y < VOID.y1 - 1e-6) return true
  }
  return false
}
const barsCrossing = (d: Drawing) =>
  polys(d, 'ARMADURA').filter((p) => p.points.some((q, i) => i > 0 && crossesVoid(p.points[i - 1], q)))

function build(method: 'marcus' | 'grelha') {
  const project = createSampleProject()
  project.settings.slabMethod = method
  const results = analyze(project)
  const plan = project.plans[0]
  return { project, results, plan, drawing: buildSlabRebarDrawing(project, plan.id, results.slabDesign) }
}

let marcus: ReturnType<typeof build>
let grelha: ReturnType<typeof build>
beforeAll(() => {
  marcus = build('marcus')
  grelha = build('grelha')
})
const l5 = (r: AnalysisResults) => r.slabDesign.find((s) => s.name === 'L5')!

describe('aberturas da laje no modelo', () => {
  it('a ESC1 abre a L5 — e só ela', () => {
    const { plan } = marcus
    const open = plan.slabs.map((s) => [s.name, slabOpenings(plan, s)] as const).filter(([, o]) => o.length > 0)
    expect(open.map(([n]) => n)).toEqual(['L5'])
    const o = open[0][1][0]
    expect(o.name).toBe('ESC1')
    const xs = o.polygon.map((p) => p.x)
    const ys = o.polygon.map((p) => p.y)
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([5, 6.4, 5.5, 8.3])
    // a função antiga continua devolvendo os mesmos polígonos
    const l5s = plan.slabs.find((s) => s.name === 'L5')!
    expect(slabOpeningPolygons(plan, l5s)).toEqual([o.polygon])
  })

  it('o resultado da laje traz a abertura; Marcus sem reforço dimensionado (verificação manual)', () => {
    const it5 = l5(marcus.results)
    expect(it5.openings).toHaveLength(1)
    expect(it5.openings![0]).toMatchObject({ name: 'ESC1', box: VOID, reinforcement: null })
    expect(it5.notes.some((n) => /Marcus não considera aberturas/.test(n))).toBe(true)
    // lajes sem abertura não ganham o campo
    expect(marcus.results.slabDesign.filter((s) => s.name !== 'L5').every((s) => !s.openings?.length)).toBe(true)
  })

  it('grelha: reforço de borda e de canto com números (§13.2.5 + ancoragem §9.4.2.4)', () => {
    const it5 = l5(grelha.results)
    const r = it5.openings![0].reinforcement!
    const g = it5.gridDesign!
    // repõe a armadura interrompida, metade de cada lado: barras ∥ X cortadas
    // ao longo da altura do vazio (2,80 m), barras ∥ Y ao longo da largura (1,40 m)
    const aPhi10 = (Math.PI * 0.01 * 0.01) / 4
    expect(r.phi).toBe(0.01)
    expect(r.nAlongX).toBe(Math.max(2, Math.ceil((g.asX * 2.8) / 2 / aPhi10)))
    expect(r.nAlongY).toBe(Math.max(2, Math.ceil((g.asY * 1.4) / 2 / aPhi10)))
    // lb à mão — C30, CA-50, φ 10, boa aderência: fctd = 0,7·0,3·30^(2/3)/1,4 = 1,448 MPa;
    // fbd = 2,25·1·1·1,448 = 3,259 MPa; lb = (1,0/4)·(434,8/3,259) = 33,4 cm (> 25φ)
    const s = grelha.project.settings
    const cp = concreteProps(s.concrete.fck, s.concrete.aggregate, s.concrete.gammaC)
    const lb = basicAnchorage(0.01, fyd(s.steel), fbd(cp.fctd, true, 0.01))
    expect(lb).toBeCloseTo(0.334, 2)
    expect(r.lb).toBeCloseTo(lb, 9)
    expect(r.lengthX).toBeCloseTo(1.4 + 2 * lb, 9)
    expect(r.lengthY).toBeCloseTo(2.8 + 2 * lb, 9)
    expect(r.diagonalsPerCorner).toBe(2)
    expect(r.diagonalLength).toBeCloseTo(2 * lb, 9)
    // a nota de texto continua, agora com o comprimento, e a do Marcus sai
    const note = it5.notes.find((n) => /^Furo 1|^ESC1/.test(n))!
    expect(note).toContain(`${r.nAlongX} φ 10`)
    expect(note).toContain('45°')
    expect(it5.notes.some((n) => /Marcus não considera aberturas/.test(n))).toBe(false)
  })
})

describe('prancha de armação de lajes', () => {
  it('antes: a barra do relato (y = 6,03 m, x de 4,855 a 7,645 m) cruzava o vazio', () => {
    expect(crossesVoid({ x: 4.855, y: 6.03 }, { x: 7.645, y: 6.03 })).toBe(true)
  })

  for (const method of ['marcus', 'grelha'] as const) {
    it(`${method}: nenhuma barra atravessa o vazio — positivas, negativas e reforços`, () => {
      const d = (method === 'marcus' ? marcus : grelha).drawing
      expect(polys(d, 'ARMADURA').length).toBeGreaterThan(12)
      expect(barsCrossing(d)).toEqual([])
    })

    it(`${method}: o vazio aparece com contorno, X e identificação`, () => {
      const d = (method === 'marcus' ? marcus : grelha).drawing
      const outline = polys(d, 'CONTORNO').filter(
        (p) =>
          p.closed &&
          p.points.length === 4 &&
          p.points.every((q) => [VOID.x0, VOID.x1].includes(q.x) && [VOID.y0, VOID.y1].includes(q.y)),
      )
      expect(outline).toHaveLength(1)
      const diag = d.primitives.filter(
        (p) =>
          p.kind === 'line' &&
          p.layer === 'CONTORNO' &&
          [p.x1, p.x2].sort().join() === [VOID.x0, VOID.x1].join() &&
          [p.y1, p.y2].sort().join() === [VOID.y0, VOID.y1].join(),
      )
      expect(diag).toHaveLength(2)
      const name = texts(d).find((t) => /ESC1/.test(t.text) && /VAZIO/.test(t.text))!
      expect(name).toBeDefined()
      expect(name.x).toBeGreaterThan(VOID.x0)
      expect(name.x).toBeLessThan(VOID.x1)
    })

    it(`${method}: as duas positivas e o nome da L5 continuam na laje, fora do vazio`, () => {
      const d = (method === 'marcus' ? marcus : grelha).drawing
      const inside = (t: Txt) => t.x > VOID.x0 && t.x < VOID.x1 && t.y > VOID.y0 && t.y < VOID.y1
      const name = texts(d).find((t) => t.text.startsWith('L5 h='))!
      expect(inside(name)).toBe(false)
      const inL5 = (q: Vec2) => q.x > 4 && q.x < 8.5 && q.y > 4.5 && q.y < 9
      const positives = texts(d).filter((t) => t.text.startsWith('inf.') && inL5(t))
      expect(positives).toHaveLength(2)
      for (const t of positives) expect(inside(t)).toBe(false)
    })
  }

  it('lajes sem abertura não mudam: as barras da L1 ficam onde estavam', () => {
    // L1 (0–4 × 0–4,5): positivas a 16% do centro, 62% do vão — a regra de sempre
    const d = marcus.drawing
    const inL1 = (p: Poly) => p.points.every((q) => q.x > 0 && q.x < 4 && q.y > 0 && q.y < 4.5)
    const bars = polys(d, 'ARMADURA').filter(inL1)
    const horizontal = bars.find((p) => Math.abs(p.points[1].y - p.points[2].y) < 1e-9)!
    expect(horizontal.points[1].y).toBeCloseTo(2.25 - 0.16 * 4.5, 9)
    expect(horizontal.points[2].x - horizontal.points[1].x).toBeCloseTo(0.62 * 4, 9)
    // e os rótulos também: o da barra horizontal 16 cm abaixo dela, o da vertical 16 cm à direita
    const labels = texts(d).filter((t) => t.text.startsWith('inf.') && t.x > 0 && t.x < 4 && t.y > 0 && t.y < 4.5)
    expect(labels).toHaveLength(2)
    const hLab = labels.find((t) => (t.rotation ?? 0) === 0)!
    expect(hLab.x).toBeCloseTo(2, 9)
    expect(hLab.y).toBeCloseTo(2.25 - 0.16 * 4.5 - 0.16, 9)
    const vLab = labels.find((t) => t.rotation === 90)!
    expect(vLab.x).toBeCloseTo(2 + 0.16 * 4 + 0.16, 9)
    expect(vLab.y).toBeCloseTo(2.25, 9)
    expect(hLab.text).toContain('L≈376')
  })

  it('Marcus: a pendência da verificação manual vai para a prancha, junto do vazio', () => {
    const d = marcus.drawing
    const pend = texts(d).filter((t) => /verificação manual/i.test(t.text) && /reforço/i.test(t.text))
    expect(pend.length).toBeGreaterThanOrEqual(1)
    const near = pend.find((t) => t.x > VOID.x0 && t.x < VOID.x1 && t.y > VOID.y0 && t.y < VOID.y1)
    expect(near).toBeDefined()
    // e não há barras de reforço inventadas
    expect(polys(d, 'ARMADURA').filter((p) => p.dashed)).toEqual([])
    expect(texts(d).some((t) => /45°/.test(t.text))).toBe(false)
  })

  it('grelha: reforços desenhados — duas barras por direção e uma diagonal por canto', () => {
    const d = grelha.drawing
    const r = l5(grelha.results).openings![0].reinforcement!
    const len = (p: Poly) => Math.hypot(p.points[1].x - p.points[0].x, p.points[1].y - p.points[0].y)
    const reinf = polys(d, 'ARMADURA').filter((p) => p.points.length === 2 && !p.closed)
    const horiz = reinf.filter((p) => Math.abs(p.points[0].y - p.points[1].y) < 1e-9)
    const vert = reinf.filter((p) => Math.abs(p.points[0].x - p.points[1].x) < 1e-9)
    const diag = reinf.filter((p) => !horiz.includes(p) && !vert.includes(p))
    // bordas ∥ X: logo abaixo e logo acima do vazio, com furo + 2·lb
    expect(horiz).toHaveLength(2)
    for (const p of horiz) {
      expect(len(p)).toBeCloseTo(r.lengthX, 6)
      expect(Math.min(Math.abs(p.points[0].y - VOID.y0), Math.abs(p.points[0].y - VOID.y1))).toBeLessThan(0.15)
      expect(p.points[0].y < VOID.y0 || p.points[0].y > VOID.y1).toBe(true)
    }
    expect(vert).toHaveLength(2)
    for (const p of vert) {
      expect(len(p)).toBeCloseTo(r.lengthY, 6)
      expect(p.points[0].x < VOID.x0 || p.points[0].x > VOID.x1).toBe(true)
    }
    // diagonais a 45°, uma por canto (cada uma representa 2 barras), fora do vazio
    expect(diag).toHaveLength(4)
    for (const p of diag) {
      expect(len(p)).toBeCloseTo(r.diagonalLength, 6)
      expect(Math.abs(Math.abs(p.points[1].x - p.points[0].x) - Math.abs(p.points[1].y - p.points[0].y))).toBeLessThan(1e-9)
    }
    // rótulos com quantidade, bitola e comprimento
    const t = texts(d).map((x) => x.text)
    expect(t.some((s) => s.includes(`${r.nAlongX} φ 10`) && s.includes(`L=${Math.round(r.lengthX * 100)}`))).toBe(true)
    expect(t.some((s) => s.includes(`${r.nAlongY} φ 10`) && s.includes(`L=${Math.round(r.lengthY * 100)}`))).toBe(true)
    expect(t.some((s) => /2 φ 10/.test(s) && /45°/.test(s))).toBe(true)
    // e nada de pendência manual
    expect(t.some((s) => /verificação manual/i.test(s))).toBe(false)
  })

  it('a nota geral da prancha explica o vazio', () => {
    for (const b of [marcus, grelha]) {
      expect(texts(b.drawing).some((t) => /vazio/i.test(t.text) && /interrompid/i.test(t.text))).toBe(true)
    }
    // sem abertura no pavimento, a nota não aparece (Cobertura: RES1 não abre a laje)
    const cob = marcus.project.plans[1]
    const d = buildSlabRebarDrawing(marcus.project, cob.id, marcus.results.slabDesign)
    expect(texts(d).some((t) => /vazio/i.test(t.text))).toBe(false)
    expect(polys(d, 'CONTORNO')).toEqual([])
  })
})

describe('mesma abertura nas outras saídas', () => {
  it('forma e armação concordam no contorno do vazio', () => {
    const { project, plan, drawing } = marcus
    const forma = buildFormworkDrawing(project, plan.id)
    const key = (p: Poly) => p.points.map((q) => `${q.x},${q.y}`).sort().join(' ')
    const isVoid = (p: Poly) => p.closed && p.points.every((q) => q.x >= 5 && q.x <= 6.4 && q.y >= 5.5 && q.y <= 8.3)
    const a = polys(forma, 'CONTORNO').filter(isVoid).map(key)
    const b = polys(drawing, 'CONTORNO').filter(isVoid).map(key)
    expect(a).toHaveLength(1)
    expect(b).toEqual(a)
  })

  it('DXF da armação leva o vazio (contorno na camada CONTORNO e o texto)', () => {
    const dxf = writeDxf(grelha.drawing)
    expect(dxf).toContain('ESC1')
    expect(dxf).toContain('VAZIO')
    expect(dxf).toContain('CONTORNO')
  })
})

describe('casos de borda', () => {
  // furo que atravessa a L1 (0–4 × 0–4,5) de lado a lado: não há faixa livre para a barra ∥ Y
  const band = { x0: 0, x1: 4, y0: 2, y1: 2.6 }
  const inBand = (a: Vec2, b: Vec2) => {
    for (let i = 0; i <= 200; i++) {
      const x = a.x + ((b.x - a.x) * i) / 200
      const y = a.y + ((b.y - a.y) * i) / 200
      if (x > band.x0 + 1e-6 && x < band.x1 - 1e-6 && y > band.y0 + 1e-6 && y < band.y1 - 1e-6) return true
    }
    return false
  }
  for (const method of ['marcus', 'grelha'] as const) {
    it(`${method}: furo de lado a lado — a barra é interrompida na borda, nenhuma atravessa`, () => {
      const project = createSampleProject()
      project.settings.slabMethod = method
      const plan = project.plans[0]
      plan.loadRegions.push({
        id: 'f1',
        name: 'F1',
        kind: 'furo',
        polygon: [
          { x: band.x0, y: band.y0 },
          { x: band.x1, y: band.y0 },
          { x: band.x1, y: band.y1 },
          { x: band.x0, y: band.y1 },
        ],
        g: 0,
        q: 0,
      })
      const results = analyze(project)
      const d = buildSlabRebarDrawing(project, plan.id, results.slabDesign)
      const crossing = polys(d, 'ARMADURA').filter((p) => p.points.some((q, i) => i > 0 && inBand(p.points[i - 1], q)))
      expect(crossing).toEqual([])
      expect(barsCrossing(d)).toEqual([])
      expect(texts(d).some((t) => /interrompida no vazio/.test(t.text))).toBe(true)
      expect(texts(d).some((t) => /F1 — VAZIO/.test(t.text))).toBe(true)
      // nenhuma coordenada inválida no desenho
      const nums = d.primitives.flatMap((p) =>
        p.kind === 'polyline' ? p.points.flatMap((q) => [q.x, q.y]) : p.kind === 'text' ? [p.x, p.y] : [],
      )
      expect(nums.every(Number.isFinite)).toBe(true)
    })
  }

  it('prancha de laje sem resultado de dimensionamento ainda mostra o vazio', () => {
    const d = buildSlabRebarDrawing(marcus.project, marcus.plan.id, [])
    expect(texts(d).some((t) => /ESC1 — VAZIO/.test(t.text))).toBe(true)
    expect(polys(d, 'ARMADURA')).toEqual([])
  })
})
