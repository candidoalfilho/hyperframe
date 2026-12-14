import { describe, expect, it } from 'vitest'
import { analyze } from '../src/analyze'
import { createSampleProject } from '../src/model/factory'
import { LATTICE_DEFAULTS, WELDED_MESHES } from '../src/model/presets'
import { designLatticeSlab, latticeRibbed, trussLinearMass } from '../src/nbr/nbr6118/latticeSlab'
import { concreteProps } from '../src/nbr/nbr6118/materials'
import { buildLatticeLayout, buildLatticeLayouts, scanIntervals, trussZigzag } from '../src/design/latticeLayout'
import { REBAR_CATEGORIES, REBAR_OUTLINE_CATEGORIES, buildRebar3D, latticeGroups, rebarPathLength } from '../src/design/rebar3d'
import { buildSlabRebarDrawing } from '../src/drawing/slabRebar'
import { latticeDetailPrims, latticeListPrims, latticePlanPrims } from '../src/drawing/latticeSlab'
import { buildDrawingPdf } from '../src/drawing/drawingPdf'
import type { LatticeParams, Project, Slab } from '../src/model/types'

/** issue #34 — detalhamento das lajes treliçadas por função e armaduras da laje no 3D */

/** LT 16 (12+4): TR 12645, sapata 12×3, enchimento 30×12 ⇒ intereixo 42 cm */
const LAT: LatticeParams = { ...LATTICE_DEFAULTS }

function panel(w: number, hgt: number, dirs: 'x' | 'y' = 'x', lat: LatticeParams = LAT): Slab {
  const { ribbed, thickness } = latticeRibbed(lat, 0.04, dirs)
  return {
    id: 'L1',
    name: 'L1',
    polygon: [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: hgt }, { x: 0, y: hgt }],
    thickness,
    finishLoad: 1,
    liveLoad: 2,
    ribbed,
  }
}

function design(span: number, width: number, extra: Partial<Parameters<typeof designLatticeSlab>[0]> = {}) {
  const cp = concreteProps(25_000, 'granito', 1.4)
  return designLatticeSlab({
    lattice: LAT,
    topping: 0.04,
    span,
    fixedStart: false,
    fixedEnd: false,
    width,
    g: 3.5,
    q: 2,
    g0: 2.25,
    psi1: 0.4,
    psi2: 0.3,
    fck: cp.fck,
    fcd: cp.fcd,
    fctm: cp.fctm,
    fctd: cp.fctd,
    ecs: cp.ecs,
    fyd: 500_000 / 1.15,
    gammaS: 1.15,
    es: 210e6,
    wkLimit: 0.0003,
    ribsAlongA: true,
    ...extra,
  })
}

/** edifício de exemplo com todas as lajes treliçadas (3 de baixo em X, 3 de cima em Y) */
function sample(): Project {
  const p = createSampleProject()
  for (const pl of p.plans) {
    pl.slabs = pl.slabs.map((s, i) => {
      const { ribbed, thickness } = latticeRibbed({ ...LAT, continuous: i % 2 === 0 }, 0.04, i < 3 ? 'x' : 'y')
      return { ...s, ribbed, thickness }
    })
  }
  return p
}

describe('telas soldadas: fio e malha conferem com a área da designação', () => {
  it('π·φ²/4 ÷ malha = área por metro (±1,5%)', () => {
    for (const m of WELDED_MESHES) {
      const as = (Math.PI * m.phi * m.phi) / 4 / m.spacing
      expect(Math.abs(as - m.as) / m.as).toBeLessThan(0.015)
    }
    // Q-92: 13,85 mm² ÷ 0,15 m = 92,4 mm²/m
    const q92 = WELDED_MESHES.find((m) => m.name === 'Q-92')!
    expect(((Math.PI * q92.phi ** 2) / 4 / q92.spacing) * 1e6).toBeCloseTo(92.4, 1)
  })
})

describe('varredura do contorno', () => {
  it('retângulo, L e reta fora do polígono', () => {
    const rect = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }]
    expect(scanIntervals(rect, 'x', 1.5)).toEqual([[0, 4]])
    expect(scanIntervals(rect, 'y', 1)).toEqual([[0, 3]])
    expect(scanIntervals(rect, 'x', 5)).toEqual([])
    // L: 6×2 embaixo e 2×4 em cima, à esquerda
    const L = [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 2 }, { x: 2, y: 2 }, { x: 2, y: 6 }, { x: 0, y: 6 }]
    expect(scanIntervals(L, 'x', 1)).toEqual([[0, 6]])
    expect(scanIntervals(L, 'x', 4)).toEqual([[0, 2]])
    // U: a reta atravessa as duas pernas
    const U = [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 4 }, { x: 4, y: 4 }, { x: 4, y: 1 }, { x: 2, y: 1 }, { x: 2, y: 4 }, { x: 0, y: 4 }]
    expect(scanIntervals(U, 'x', 3)).toEqual([[0, 2], [4, 6]])
  })

  it('zigue-zague da sinusoide: nós embaixo e em cima alternados, do início ao fim', () => {
    const z = trussZigzag(4)
    expect(z.length).toBe(41) // 4 m ÷ meio passo de 10 cm
    expect(z[0]).toEqual({ s: 0, top: false })
    expect(z[1].top).toBe(true)
    expect(z[40].s).toBeCloseTo(4, 9)
  })
})

describe('detalhamento de um painel 4,00 × 4,20 m (vigotas em X)', () => {
  const slab = panel(4, 4.2)
  const ld = design(4, 4.2)
  const l = buildLatticeLayout(slab, ld, { rectangular: true, cover: 0.025 })!

  it('vigotas: 4,20 ÷ 0,42 = 10, centradas, de apoio a apoio', () => {
    expect(l.joists.length).toBe(10)
    expect(l.joists.length).toBe(ld.detail.joists)
    expect(l.joists[0].a).toEqual({ x: 0, y: 0.21 })
    expect(l.joists[0].b).toEqual({ x: 4, y: 0.21 })
    expect(l.joists[9].a.y).toBeCloseTo(3.99, 9)
    expect(l.joistGroups).toEqual([{ length: 4, n: 10 }])
    expect(l.axis).toBe('x')
  })

  it('armação treliçada: peso = massa linear × 40 m de vigota', () => {
    const it = l.items[0]
    expect(it.role).toBe('trelica')
    expect(it.pos).toBe(1)
    expect(it.total).toBeCloseTo(40, 6)
    expect(it.massKg).toBeCloseTo(trussLinearMass(LAT) * 40, 6)
    expect(it.spec).toContain('10 vigotas c/ 42')
    expect(it.spec).toContain('banzo sup. 1 φ6')
    expect(it.spec).toContain('banzo inf. 2 φ5')
    expect(it.orientation).toBe('longitudinal')
  })

  it('negativas de borda nos dois apoios: mesma contagem do dimensionamento, com dobra', () => {
    expect(l.negatives.map((n) => n.info.kind)).toEqual(['borda', 'borda'])
    for (const ng of l.negatives) {
      expect(ng.bars.length).toBe(ng.info.count)
      // dobra = comprimento − alcance
      expect(ng.hook).toBeCloseTo(ng.info.length - ng.info.reach, 9)
      expect(ng.hook).toBeCloseTo(0.15, 9)
    }
    const [ini, fim] = l.negatives
    expect(ini.side).toBe('min')
    expect(fim.side).toBe('max')
    // a ponta `a` (com a dobra) fica no eixo do apoio; `b`, a um alcance para dentro
    expect(ini.bars[0].a.x).toBe(0)
    expect(ini.bars[0].b.x).toBeCloseTo(ini.info.reach, 9)
    expect(fim.bars[0].a.x).toBe(4)
    expect(fim.bars[0].b.x).toBeCloseTo(4 - fim.info.reach, 9)
    const neg = l.items.filter((it) => it.role === 'negativa')
    expect(neg.length).toBe(2)
    expect(neg[0].label).toBe('Negativa de borda — apoio inicial')
    expect(neg[0].spec).toContain('dobra 15')
    expect(neg[0].where).toContain('por cima da tela')
  })

  it('distribuição: tela no meio da capa, fios nas duas direções pela malha de catálogo', () => {
    expect(l.mesh.name).toBe('Q-61')
    expect(l.mesh.spacing).toBe(0.15)
    expect(l.mesh.wiresU.length).toBe(28) // 4,20 ÷ 0,15
    expect(l.mesh.wiresV.length).toBe(27) // 4,00 ÷ 0,15 = 26,7
    expect(l.z.mesh).toBeCloseTo(0.14, 9) // 16 − 4/2
    const it = l.items.find((x) => x.role === 'distribuicao')!
    expect(it.orientation).toBe('duas direções')
    expect(it.where).toBe('meio da capa')
    // 16,8 m² × 1,1 de traspasse × 2 direções × 0,61 cm²/m × 7850
    expect(it.total).toBeCloseTo(18.48, 6)
    expect(it.massKg).toBeCloseTo(2 * 0.61e-4 * 7850 * 18.48, 6)
  })

  it('alturas: banzo inferior na sapata, superior na capa, negativa por cima da tela', () => {
    expect(l.z.bottomChord).toBeCloseTo(0.015 + 0.0025, 9)
    expect(l.z.topChord).toBeLessThanOrEqual(0.16 - 0.025)
    expect(l.z.topChord).toBeGreaterThan(LAT.fillerHeight) // dentro da capa
    expect(l.z.negative).toBeGreaterThan(l.z.mesh)
    expect(l.z.negative).toBeLessThan(0.16)
    expect(l.z.bracingBottom).toBeGreaterThan(LAT.baseHeight)
  })

  it('vão de 4,00 m não pede travamento; o total fecha com a soma das linhas', () => {
    expect(l.bracing.ribs.length).toBe(0)
    expect(l.items.some((x) => x.role === 'travamento')).toBe(false)
    expect(l.totalKg).toBeCloseTo(l.items.reduce((a, x) => a + x.massKg, 0), 9)
    expect(l.kgPerM2).toBeCloseTo(l.totalKg / 16.8, 9)
    expect(l.items.map((x) => x.pos)).toEqual(l.items.map((_, i) => i + 1))
  })
})

describe('casos do detalhamento', () => {
  it('vão de 5,00 m: nervura de travamento no meio, 2 barras embaixo e 1 em cima', () => {
    const ld = design(5, 4.2)
    const l = buildLatticeLayout(panel(5, 4.2), ld, { rectangular: true, cover: 0.025 })!
    expect(ld.bracing.phiTop).toBe(0.0063)
    expect([0.0063, 0.008, 0.01, 0.0125]).toContain(ld.bracing.phiBottom)
    expect(l.bracing.ribs.length).toBe(1)
    expect(l.bracing.ribs[0].a).toEqual({ x: 2.5, y: 0 })
    expect(l.bracing.ribs[0].b).toEqual({ x: 2.5, y: 4.2 })
    const [inf, sup] = l.items.filter((x) => x.role === 'travamento')
    expect(inf.n).toBe(2)
    expect(inf.orientation).toBe('transversal')
    expect(inf.total).toBeCloseTo(8.4, 6)
    expect(sup.n).toBe(1)
    expect(sup.phi).toBe(0.0063)
    // 4,2 m de φ6,3: 0,2448 kg/m × 4,2
    expect(sup.massKg).toBeCloseTo(((Math.PI * 0.0063 ** 2) / 4) * 7850 * 4.2, 6)
  })

  it('positiva adicional: n por vigota, do comprimento da vigota, na sapata', () => {
    const ld = design(5, 4.2, { lattice: { ...LAT, extraBars: { n: 2, phi: 0.008 } } })
    expect(ld.extra).toMatchObject({ n: 2, phi: 0.008 })
    const l = buildLatticeLayout(panel(5, 4.2), ld, { rectangular: true, cover: 0.025 })!
    const it = l.items.find((x) => x.role === 'positiva')!
    expect(it.n).toBe(ld.extra!.n * 10)
    expect(it.unitLength).toBe(5)
    expect(it.total).toBeCloseTo(ld.extra!.n * 50, 6)
    expect(it.where).toContain('sapata')
    expect(it.steel).toBe(ld.extra!.phi <= 0.006 ? 'CA-60' : 'CA-50')
  })

  it('vigotas em Y: o eixo troca e as vigotas correm na vertical', () => {
    const slab = panel(4.2, 4, 'y')
    const l = buildLatticeLayout(slab, design(4, 4.2), { rectangular: true, cover: 0.025 })!
    expect(l.axis).toBe('y')
    expect(l.joists.length).toBe(10)
    expect(l.joists[0].a).toEqual({ x: 0.21, y: 0 })
    expect(l.joists[0].b).toEqual({ x: 0.21, y: 4 })
  })

  it('painel em L: cada vigota do tamanho do trecho em que está', () => {
    const slab = panel(6, 6)
    slab.polygon = [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 2.1 }, { x: 2, y: 2.1 }, { x: 2, y: 6.3 }, { x: 0, y: 6.3 }]
    const l = buildLatticeLayout(slab, design(6, 6.3), { rectangular: false, cover: 0.025 })!
    // 6,30 ÷ 0,42 = 15 vigotas: 5 de 6,00 m (y < 2,10) e 10 de 2,00 m
    expect(l.joists.length).toBe(15)
    expect(l.joistGroups).toEqual([{ length: 6, n: 5 }, { length: 2, n: 10 }])
    expect(l.items[0].total).toBeCloseTo(5 * 6 + 10 * 2, 6)
    // as negativas acompanham o contorno: do lado maior, a ponta em x = 6 ou x = 2
    const fim = l.negatives.find((n) => n.side === 'max')!
    expect(new Set(fim.bars.map((b) => b.a.x))).toEqual(new Set([6, 2]))
  })

  it('laje que não é treliçada não tem detalhamento', () => {
    const slab = { ...panel(4, 4), ribbed: undefined }
    expect(buildLatticeLayout(slab, design(4, 4), { rectangular: true, cover: 0.025 })).toBeNull()
  })
})

describe('edifício de exemplo com treliçadas', () => {
  const p = sample()
  const r = analyze(p)
  const plan = p.plans[0]
  const layouts = buildLatticeLayouts(plan, r.slabDesign, 0.025)
  const by = (name: string) => layouts.find((l) => l.name === name)!

  it('um detalhamento por painel, com o sentido de cada um', () => {
    expect(layouts.map((l) => l.name)).toEqual(['L1', 'L2', 'L3', 'L4', 'L5', 'L6'])
    expect(layouts.map((l) => l.axis)).toEqual(['x', 'x', 'x', 'y', 'y', 'y'])
    for (const l of layouts) {
      const item = r.slabDesign.find((d) => d.slabId === l.slabId)!
      expect(l.joists.length).toBe(item.latticeDesign!.detail.joists)
    }
  })

  it('apoio comum a duas treliçadas: UMA negativa, no painel de maior armadura', () => {
    // L1 | L2 | L3 lado a lado com vigotas em X: L1 e L3 têm continuidade, L2 só construtiva
    const l2 = by('L2')
    expect(l2.negatives.map((n) => n.bars.length)).toEqual([0, 0])
    expect(l2.negatives.map((n) => n.sharedWith)).toEqual(['L1', 'L3'])
    expect(l2.items.some((x) => x.role === 'negativa')).toBe(false)
    // a numeração do L2 não deixa buraco
    expect(l2.items.map((x) => x.pos)).toEqual(l2.items.map((_, i) => i + 1))
    const l1 = by('L1')
    const fim = l1.negatives.find((n) => n.end === 'fim')!
    expect(fim.info.kind).toBe('continuidade')
    expect(fim.hook).toBe(0)
    // cavalga o eixo x = 4: um alcance para cada lado
    expect(fim.bars[0].a.x).toBeCloseTo(4 + fim.info.reach, 9)
    expect(fim.bars[0].b.x).toBeCloseTo(4 - fim.info.reach, 9)
    expect(fim.info.length).toBeCloseTo(2 * fim.info.reach, 9)
    // sem a regra, o aço sobre os dois apoios entraria em dobro
    const solo = buildLatticeLayout(plan.slabs[1], r.slabDesign.find((d) => d.slabId === plan.slabs[1].id)!.latticeDesign!, { rectangular: true, cover: 0.025 })!
    expect(solo.items.filter((x) => x.role === 'negativa').length).toBe(2)
    expect(l2.totalKg).toBeLessThan(solo.totalKg)
  })

  it('prancha de armação de lajes: planta de montagem, cortes e lista por função', () => {
    const d = buildSlabRebarDrawing(p, plan.id, r.slabDesign)
    const texts = d.primitives.filter((x) => x.kind === 'text').map((x) => (x.kind === 'text' ? x.text : ''))
    const has = (t: string) => texts.some((x) => x.includes(t))
    expect(has('L1 — LT 16 (12+4) · TR 12645')).toBe(true)
    expect(has('sentido das vigotas')).toBe(true)
    expect(has('11 vigotas c/ 42')).toBe(true)
    expect(has('positiva adicional, na sapata')).toBe(true)
    expect(has('(dobra 15)')).toBe(true)
    expect(has('no meio da capa, nas duas direções')).toBe(true)
    expect(has('NT1 10×16')).toBe(true)
    expect(has('CORTE TRANSVERSAL — LT 16 (12+4)')).toBe(true)
    expect(has('CORTE LONGITUDINAL')).toBe(true)
    expect(has('LAJES TRELIÇADAS — LISTA DE ARMADURAS POR FUNÇÃO')).toBe(true)
    expect(has('ver L1: a barra cavalga o apoio comum')).toBe(true)
    expect(has('Total das lajes treliçadas desta planta')).toBe(true)
    // não sobra a barra genérica "inf. … /vigota" das lajes maciças
    expect(has('/vigota · L≈')).toBe(false)
    // uma linha tracejada por vigota
    const joists = layouts.reduce((a, l) => a + l.joists.length, 0)
    expect(d.primitives.filter((x) => x.kind === 'line' && x.layer === 'LAJES' && x.dashed).length).toBeGreaterThanOrEqual(joists)
    // proporção de prancha (nem tira comprida, nem coluna)
    const w = d.bounds.maxX - d.bounds.minX
    const h = d.bounds.maxY - d.bounds.minY
    expect(w / h).toBeGreaterThan(1)
    expect(w / h).toBeLessThan(2.5)
    expect(buildDrawingPdf(d).length).toBeGreaterThan(5000)
  })

  it('planta sem treliçada continua como antes (sem lista nem cortes)', () => {
    const p0 = createSampleProject()
    const d = buildSlabRebarDrawing(p0, p0.plans[0].id, analyze(p0).slabDesign)
    const texts = d.primitives.filter((x) => x.kind === 'text').map((x) => (x.kind === 'text' ? x.text : ''))
    expect(texts.some((t) => t.includes('TRELIÇADAS'))).toBe(false)
    expect(texts.some((t) => t.startsWith('inf. '))).toBe(true)
  })

  it('3D: cada função numa categoria, na cota certa, com as quantidades da lista', () => {
    const li = 1
    const groups = buildRebar3D(p, r, { levels: [li] }).filter((g) => g.elementKind === 'slab')
    const cats = new Set(groups.map((g) => g.category))
    expect(cats).toEqual(new Set(['laje-trelica', 'laje-positiva', 'laje-negativa', 'laje-distribuicao', 'laje-travamento', 'laje-vigota']))
    const l1 = by('L1')
    const mine = groups.filter((g) => g.elementId === l1.slabId)
    const top = p.levels[li].elevation
    const zOf = (id: string) => mine.find((g) => g.id.endsWith(id))!
    // banzo superior: uma barra por vigota, dentro da laje
    const tsup = zOf(':tsup')
    expect(tsup.n).toBe(l1.joists.length)
    expect(tsup.paths[0][2]).toBeCloseTo(top - 0.16 + l1.z.topChord, 9)
    expect(rebarPathLength(tsup.paths[0])).toBeCloseTo(4, 6)
    // banzo inferior: 2 fios por vigota, afastados de 2 × chordHalf
    const tinf = zOf(':tinf')
    expect(tinf.n).toBe(2 * l1.joists.length)
    expect(Math.abs(tinf.paths[0][1] - tinf.paths[1][1])).toBeCloseTo(2 * l1.section.chordHalf, 9)
    // diagonais: sobem do banzo inferior ao superior
    const diag = zOf(':tdiag')
    const zs = diag.paths[0].filter((_, i) => i % 3 === 2)
    expect(Math.min(...zs)).toBeCloseTo(top - 0.16 + l1.z.bottomChord, 9)
    expect(Math.max(...zs)).toBeCloseTo(top - 0.16 + l1.z.topChord, 9)
    // negativa de borda: 3 pontos (a dobra desce 15 cm)
    const neg = zOf(':neg:inicio')
    expect(neg.paths.length).toBe(l1.negatives[0].bars.length)
    expect(neg.paths[0].length).toBe(9)
    expect(neg.paths[0][5] - neg.paths[0][2]).toBeCloseTo(0.15, 9)
    expect(neg.pos).toBe(l1.items.find((x) => x.label.endsWith('apoio inicial'))!.pos)
    // tela: dois grupos (as duas direções), no meio da capa
    const dist = mine.filter((g) => g.category === 'laje-distribuicao')
    expect(dist.length).toBe(2)
    expect(dist[0].paths[0][2]).toBeCloseTo(top - 0.02, 9)
    // tudo dentro da espessura da laje (salvo a dobra, que desce na viga)
    for (const g of mine) {
      if (g.category === 'laje-negativa') continue
      for (const path of g.paths) {
        for (let i = 2; i < path.length; i += 3) {
          expect(path[i]).toBeGreaterThanOrEqual(top - 0.16 - 1e-9)
          expect(path[i]).toBeLessThanOrEqual(top + 1e-9)
        }
      }
    }
    // o L2 cedeu as negativas aos vizinhos: nada duplicado no 3D
    expect(groups.some((g) => g.elementId === by('L2').slabId && g.category === 'laje-negativa')).toBe(false)
  })

  it('categorias novas na legenda; o contorno da vigota não é armadura', () => {
    const lajes = REBAR_CATEGORIES.filter((c) => c.group === 'Lajes treliçadas').map((c) => c.id)
    expect(lajes).toEqual(['laje-trelica', 'laje-positiva', 'laje-negativa', 'laje-distribuicao', 'laje-travamento', 'laje-vigota'])
    expect(REBAR_OUTLINE_CATEGORIES).toEqual(['laje-vigota'])
    const g = latticeGroups(by('L4'), 3, 1)
    expect(g.find((x) => x.category === 'laje-vigota')!.phi).toBe(0)
    expect(g.filter((x) => x.category === 'laje-travamento').map((x) => x.n)).toEqual([2, 1])
  })

  it('edifício sem treliçada: nenhum grupo de laje no 3D', () => {
    const p0 = createSampleProject()
    expect(buildRebar3D(p0, analyze(p0)).some((g) => g.elementKind === 'slab')).toBe(false)
  })

  it('peças do desenho isoladas: planta, cortes e lista', () => {
    const l1 = by('L1')
    expect(latticePlanPrims(l1).length).toBeGreaterThan(20)
    // apoio entregue à regra geral (vizinha maciça mais armada): a negativa some da planta
    const semIni = latticePlanPrims(l1, new Set(['inicio'] as const))
    expect(semIni.filter((x) => x.kind === 'text' && x.text.includes('(dobra')).length).toBe(0)
    const det = latticeDetailPrims(l1, { x: 0, y: 0 }, ['L1'])
    expect(det.prims.some((x) => x.kind === 'dim' && x.text === 'intereixo 42')).toBe(true)
    expect(det.prims.some((x) => x.kind === 'dim' && x.text === 'capa 4')).toBe(true)
    expect(det.prims.some((x) => x.kind === 'text' && x.text.includes('dobra 15'))).toBe(true)
    expect(det.prims.some((x) => x.kind === 'text' && x.text.includes('enchimento'))).toBe(true)
    const list = latticeListPrims(layouts, { x: 0, y: 0 })
    expect(list.width).toBeCloseTo(2 * 15.4 + 1.2, 9) // 6 painéis: duas colunas
    expect(latticeListPrims(layouts.slice(0, 2), { x: 0, y: 0 }).width).toBeCloseTo(15.4, 9)
  })
})
