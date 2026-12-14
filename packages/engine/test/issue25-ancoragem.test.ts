import { describe, expect, it } from 'vitest'
import { analyze } from '../src/analyze'
import { createSampleProject } from '../src/model/factory'
import { runDetailing } from '../src/design/detailing'
import { edgeTopAnchorage, positiveEndAnchorage, type BarEndInput } from '../src/design/beamAnchorage'
import { anchorageItems } from '../src/design/rebarCheck'
import { buildRebar3D } from '../src/design/rebar3d'
import { buildBeamDetailDrawing } from '../src/drawing/beamDetail'
import { buildMemorialPdf } from '../src/report/memorial'
import {
  anchorageAlpha,
  basicAnchorage,
  bendPinDiameter,
  fbd,
  goodBondZone,
  hookHeight,
  hookLength,
  hookTailMin,
  requiredAnchorage,
  supportAnchorage,
  supportSteelFraction,
  supportTieForce,
} from '../src/nbr/nbr6118/anchorage'
import type { AnalysisResults } from '../src/analysis/types'
import type { BarAnchorage, Project, RebarOverride } from '../src/model/types'

/**
 * Issue #25 — ancoragens editáveis. Âncoras de norma calculadas à mão:
 * C25, CA-50: fctd = 0,21·25^(2/3)/1,4 = 1,28248 MPa; fbd = 2,25·fctd =
 * 2,88559 MPa; fyd = 500/1,15 = 434,783 MPa ⇒ lb = (φ/4)·fyd/fbd = 37,668φ.
 */
const FCTD = 1282.48
const FYD = 434_783
const FYK = 500_000
const LB10 = 0.37668

describe('NBR 6118 — aderência e ganchos', () => {
  it('§9.3.1: zona de boa aderência pela altura da peça', () => {
    // h < 60 cm: até 30 cm acima do fundo
    expect(goodBondZone(0.5, 0.3)).toBe(true)
    expect(goodBondZone(0.5, 0.31)).toBe(false)
    // h ≥ 60 cm: pelo menos 30 cm abaixo do topo
    expect(goodBondZone(0.6, 0.3)).toBe(true)
    expect(goodBondZone(0.6, 0.31)).toBe(false)
    expect(goodBondZone(0.8, 0.05)).toBe(true)
  })

  it('§9.4.2.4: lb = (φ/4)·fyd/fbd, nunca menor que 25φ', () => {
    const f = fbd(FCTD, true, 0.01)
    expect(f).toBeCloseTo(2885.58, 1)
    expect(basicAnchorage(0.01, FYD, f)).toBeCloseTo(LB10, 4)
    // má aderência: η2 = 0,7 ⇒ lb/0,7
    expect(basicAnchorage(0.01, FYD, fbd(FCTD, false, 0.01))).toBeCloseTo(LB10 / 0.7, 4)
    // fyd/fbd = 80 daria 20φ: vale o piso de 25φ
    expect(basicAnchorage(0.01, 400, 5)).toBeCloseTo(0.25, 9)
  })

  it('§9.4.2.3: ponta reta mínima de 2φ, 4φ e 8φ', () => {
    expect(hookTailMin('g180', 0.01)).toBeCloseTo(0.02, 9)
    expect(hookTailMin('g135', 0.01)).toBeCloseTo(0.04, 9)
    expect(hookTailMin('g90', 0.01)).toBeCloseTo(0.08, 9)
    expect(hookTailMin('reta', 0.01)).toBe(0)
  })

  it('Tabela 9.1: pino de dobramento por aço e bitola', () => {
    expect(bendPinDiameter(0.01, 250_000)).toBeCloseTo(0.04, 9)
    expect(bendPinDiameter(0.02, 250_000)).toBeCloseTo(0.1, 9)
    expect(bendPinDiameter(0.01, FYK)).toBeCloseTo(0.05, 9)
    expect(bendPinDiameter(0.016, FYK)).toBeCloseTo(0.08, 9)
    expect(bendPinDiameter(0.02, FYK)).toBeCloseTo(0.16, 9)
    expect(bendPinDiameter(0.005, 600_000)).toBeCloseTo(0.03, 9)
  })

  it('comprimento e altura do gancho (φ10, pino de 5 cm)', () => {
    // 90°: raio 2,5 + φ 1 + ponta 8 = 11,5 cm
    expect(hookLength('g90', 0.01, 0.08, 0.05)).toBeCloseTo(0.115, 9)
    expect(hookHeight('g90', 0.01, 0.08, 0.05)).toBeCloseTo(0.115, 9)
    // 180°: π·3 + 2 − 3,5 = 7,925 cm; ocupa pino + 2φ = 7 cm
    expect(hookLength('g180', 0.01, 0.02, 0.05)).toBeCloseTo(0.079248, 5)
    expect(hookHeight('g180', 0.01, 0.02, 0.05)).toBeCloseTo(0.07, 9)
    // 135°: 0,75π·3 + 4 − 3,5 = 7,569 cm
    expect(hookLength('g135', 0.01, 0.04, 0.05)).toBeCloseTo(0.075686, 5)
    expect(hookLength('reta', 0.01, 0, 0)).toBe(0)
  })

  it('§9.4.2.5: α = 0,7 só com gancho e cobrimento ≥ 3φ', () => {
    expect(anchorageAlpha('g90', 0.035, 0.01)).toBe(0.7)
    expect(anchorageAlpha('g90', 0.035, 0.0125)).toBe(1)
    expect(anchorageAlpha('reta', 0.1, 0.01)).toBe(1)
  })

  it('§18.3.2.4: força a ancorar, parcela da armadura e comprimento a partir da face', () => {
    expect(supportTieForce(0.225, 0.45, 100)).toBeCloseTo(50, 9)
    expect(supportTieForce(0.225, 0.45, -100, 10)).toBeCloseTo(60, 9)
    expect(supportSteelFraction(0, 50)).toBeCloseTo(1 / 3, 9)
    expect(supportSteelFraction(25, 50)).toBeCloseTo(1 / 3, 9)
    expect(supportSteelFraction(30, 50)).toBeCloseTo(1 / 4, 9)
    // extremo: máx(lb,nec; r + 5,5φ; 6 cm)
    expect(supportAnchorage({ extreme: true, lbNec: 0.1, phi: 0.01, pinD: 0 })).toBeCloseTo(0.1, 9)
    expect(supportAnchorage({ extreme: true, lbNec: 0.05, phi: 0.01, pinD: 0.05 })).toBeCloseTo(0.08, 9)
    expect(supportAnchorage({ extreme: true, lbNec: 0.03, phi: 0.008, pinD: 0 })).toBeCloseTo(0.06, 9)
    // intermediário: 10φ
    expect(supportAnchorage({ extreme: false, lbNec: 0, phi: 0.0125, pinD: 0 })).toBeCloseTo(0.125, 9)
  })
})

// 3 φ 10 chegando a um pilar de 20 cm; viga 20×50, cobrimento 3 cm, estribo φ5
const AS3 = 3 * ((Math.PI * 0.01 * 0.01) / 4)
const end = (over: Partial<BarEndInput> = {}): BarEndInput => ({
  extreme: true,
  support: { kind: 'pilar', name: 'P1', width: 0.2, face: 0.1, back: 0.1 },
  phi: 0.01,
  asEf: AS3,
  asCalc: 0.5e-4,
  asSpan: 2.2e-4,
  cover: 0.03,
  coverNormal: 0.035,
  fyd: FYD,
  fyk: FYK,
  fctd: FCTD,
  h: 0.5,
  yBar: 0.04,
  loaded: true,
  legacyLeg: 0.45,
  ...over,
})

describe('ancoragem de uma ponta de barra positiva', () => {
  it('apoio de extremidade: reta quando lb,nec cabe, até a face externa menos o cobrimento', () => {
    const a = positiveEndAnchorage(end())
    // lb,nec = máx(37,668·0,5/2,356 = 7,99; lb,mín = máx(0,3·lb = 11,3; 10φ; 10 cm)) = 11,3 cm
    expect(a).toMatchObject({ kind: 'reta', support: 'extremo', supportName: 'P1', alpha: 1, goodBond: true })
    expect(a.available!).toBeCloseTo(0.17, 9)
    expect(a.embed).toBeCloseTo(0.17, 9)
    expect(a.lb).toBeCloseTo(LB10, 4)
    expect(a.lbNec).toBeCloseTo(0.3 * LB10, 4)
    expect(a.required).toBeCloseTo(0.3 * LB10, 4)
    expect(a.hookLength).toBe(0)
    expect(anchorageItems('p', 'Positivo', a, 0.01, 0.5, 0.03, false).every((i) => i.ok)).toBe(true)
  })

  it('não cabe reta: gancho a 90° com a ponta mínima; se ainda falta, a verificação reprova e diz o que fazer', () => {
    const a = positiveEndAnchorage(end({ asCalc: 2.2e-4 }))
    // reta: 37,668·2,2/2,356 = 35,2 cm > 17 cm ⇒ gancho; α = 0,7 ⇒ 24,6 cm
    expect(a.kind).toBe('g90')
    expect(a.alpha).toBe(0.7)
    expect(a.lbNec).toBeCloseTo(0.7 * LB10 * (2.2e-4 / AS3), 4)
    expect(a.tail).toBeCloseTo(0.08, 9)
    expect(a.pinD).toBeCloseTo(0.05, 9)
    expect(a.hookLength).toBeCloseTo(0.115, 9)
    const items = anchorageItems('p', 'Positivo', a, 0.01, 0.5, 0.03, false)
    const main = items.find((i) => i.id === 'p-anc')!
    expect(main.ok).toBe(false)
    expect(main.label).toContain('P1')
    expect(main.detail).toContain('§18.3.2.4.1')
    expect(main.detail).toContain('leve mais barras até o apoio')
    // com mais barras chegando ao apoio (As,ef maior) passa
    const b = positiveEndAnchorage(end({ asCalc: 2.2e-4, asEf: 2 * AS3 }))
    expect(b.kind).toBe('g90')
    expect(b.lbNec).toBeLessThan(0.17)
    expect(anchorageItems('p', 'Positivo', b, 0.01, 0.5, 0.03, false).every((i) => i.ok)).toBe(true)
  })

  it('o engenheiro escolhe o tipo, o comprimento e a ponta', () => {
    const a = positiveEndAnchorage(end({ override: { kind: 'g180', embed: 0.15 } }))
    expect(a).toMatchObject({ kind: 'g180', manual: true })
    expect(a.embed).toBeCloseTo(0.15, 9)
    expect(a.tail).toBeCloseTo(0.02, 9)
    expect(a.hookLength).toBeCloseTo(0.079248, 5)
    // ponta menor que a mínima do tipo: reprovada
    const short = positiveEndAnchorage(end({ override: { kind: 'g90', tail: 0.05 } }))
    const hook = anchorageItems('p', 'Positivo', short, 0.01, 0.5, 0.03, false).find((i) => i.id === 'p-hook')!
    expect(hook.ok).toBe(false)
    expect(hook.detail).toContain('8φ = 8 cm')
    // barra que passa da face externa do apoio
    const long = positiveEndAnchorage(end({ override: { kind: 'reta', embed: 0.25 } }))
    const main = anchorageItems('p', 'Positivo', long, 0.01, 0.5, 0.03, false).find((i) => i.id === 'p-anc')!
    expect(main.ok).toBe(false)
    expect(main.detail).toContain('passa do apoio: cabem 17 cm')
    // gancho alto demais para a viga
    const tall = positiveEndAnchorage(end({ h: 0.2, override: { kind: 'g90', tail: 0.2 } }))
    expect(anchorageItems('p', 'Positivo', tall, 0.01, 0.2, 0.03, false).find((i) => i.id === 'p-hook')!.detail).toContain(
      'o gancho ocupa',
    )
  })

  it('gancho sem cobrimento lateral de 3φ não reduz o comprimento', () => {
    const a = positiveEndAnchorage(end({ phi: 0.016, asEf: 4e-4, asCalc: 3.9e-4 }))
    expect(a.kind).toBe('g90')
    expect(a.alpha).toBe(1)
  })

  it('apoio intermediário, ponta livre e apoio não identificado', () => {
    const mid = positiveEndAnchorage(end({ extreme: false, support: { kind: 'pilar', name: 'P2', width: 0.3, face: 0.15, back: 0.15 } }))
    const lbSpan = requiredAnchorage(LB10, 2.2e-4, AS3, 0.01, false)
    expect(mid).toMatchObject({ kind: 'reta', support: 'intermediario' })
    expect(mid.embed).toBeCloseTo(0.15 + lbSpan, 3)
    expect(mid.required).toBeCloseTo(0.1, 9)
    expect(mid.available).toBeUndefined()

    const free = positiveEndAnchorage(end({ support: null, loaded: false }))
    expect(free).toMatchObject({ kind: 'reta', support: 'livre', required: 0 })
    expect(free.embed).toBeCloseTo(-0.03, 9)

    // há reação mas o apoio não foi achado: lb,nec com gancho além do nó e a perna h − 2c
    const undef = positiveEndAnchorage(end({ support: null }))
    expect(undef).toMatchObject({ kind: 'g90', support: 'indefinido' })
    expect(undef.embed).toBeCloseTo(requiredAnchorage(LB10, 2.2e-4, AS3, 0.01, true), 3)
    expect(undef.hookLength).toBeCloseTo(0.45, 9)
  })
})

describe('ancoragem da negativa no apoio de extremidade', () => {
  const top = (over: Partial<BarEndInput> = {}) =>
    edgeTopAnchorage({ ...end({ asCalc: 2e-4, yBar: 0.46, ...over }), legacyEmbed: 0.1 })

  it('barra superior de viga de 50 cm: má aderência, entra até a face externa e dobra com a perna que cabe', () => {
    const a = top()
    expect(a).toMatchObject({ kind: 'g90', support: 'extremo', goodBond: false, alpha: 0.7 })
    expect(a.lb).toBeCloseTo(LB10 / 0.7, 4)
    expect(a.embed).toBeCloseTo(0.17, 9)
    // perna = h − 2c = 44 cm (a regra antiga arredondava a 45 e furava o cobrimento)
    expect(a.hookLength).toBeCloseTo(0.44, 9)
    expect(a.developed!).toBeCloseTo(0.61, 9)
    // reto 17 cm < lb,nec com gancho; a perna completa: 61 cm ≥ lb,nec sem gancho
    expect(a.embed).toBeLessThan(a.lbNec)
    expect(a.developed!).toBeGreaterThan(a.lbNecStraight!)
    const item = anchorageItems('n', 'Negativo esquerdo', a, 0.01, 0.5, 0.03, true).find((i) => i.id === 'n-anc')!
    expect(item.ok).toBe(true)
    expect(item.detail).toContain('completada pela perna da dobra')
    expect(item.detail).toContain('má aderência')
  })

  it('viga de 30 cm: a barra superior fica na zona de boa aderência', () => {
    expect(top({ h: 0.3, yBar: 0.26, legacyLeg: 0.25 }).goodBond).toBe(true)
  })

  it('trocar o gancho por ponta reta num pilar estreito reprova', () => {
    const a = top({ override: { kind: 'reta' } })
    expect(a.hookLength).toBe(0)
    const item = anchorageItems('n', 'Negativo esquerdo', a, 0.01, 0.5, 0.03, true).find((i) => i.id === 'n-anc')!
    expect(item.ok).toBe(false)
    expect(item.detail).toContain('reduza a bitola')
  })

  it('sem apoio identificado vale a regra antiga: 10 cm além do nó e a perna do vão', () => {
    const a = top({ support: null })
    expect(a.support).toBe('indefinido')
    expect(a.embed).toBeCloseTo(0.1, 9)
    expect(a.hookLength).toBeCloseTo(0.45, 9)
  })
})

// ---------------------------------------------------------------- edifício
const base = createSampleProject()
const ref = analyze(base)
const detail = (overrides: RebarOverride[], r: AnalysisResults = ref) => {
  const p: Project = { ...structuredClone(base), rebarOverrides: overrides }
  return { p, d: runDetailing(p, r.beamDesign, r.columnDesign, r.beamService) }
}
// 1º vão de uma viga de mais de um vão, com negativa no apoio de extremidade
const first = ref.detailing.beams.find(
  (b) => b.spanIndex === 0 && b.negLeft && !b.negLeft.shared && b.negLeft.anchorStart && ref.detailing.beams.some((x) => x.beamId === b.beamId && x.spanIndex === 1),
)!
const design0 = ref.beamDesign.find((b) => b.beamId === first.beamId && b.spanIndex === 0)!
const ov = (slot: RebarOverride['slot'], patch: Partial<RebarOverride>): RebarOverride => ({
  beamId: first.beamId,
  spanIndex: 0,
  slot,
  ...patch,
})
const spanOf = (d: AnalysisResults['detailing']) => d.beams.find((b) => b.beamId === first.beamId && b.spanIndex === 0)!
const checkOf = (d: AnalysisResults['detailing']) =>
  d.checks!.beams.find((c) => c.beamId === first.beamId && c.spanIndex === 0)!

describe('detalhamento do edifício de exemplo', () => {
  it('a análise grava o apoio de cada ponta de vão', () => {
    const s = design0.supports!
    expect(s.start).toMatchObject({ kind: 'pilar' })
    expect(s.start!.face + s.start!.back).toBeCloseTo(s.start!.width, 9)
    expect(s.end!.name).not.toBe(s.start!.name)
  })

  it('toda positiva tem a ancoragem das duas pontas e o corte que a geometria dá', () => {
    for (const b of ref.detailing.beams) {
      const p = b.positive
      expect(p.anchorStart, b.beamName).toBeDefined()
      expect(p.anchorEnd, b.beamName).toBeDefined()
      const run = p.x1! - p.x0!
      expect(Math.abs(run + p.anchorStart!.hookLength + p.anchorEnd!.hookLength - p.length), b.beamName).toBeLessThan(0.011)
    }
  })

  it('no apoio de extremidade a positiva vai até a face externa menos o cobrimento', () => {
    const a = first.positive.anchorStart!
    const s = design0.supports!.start!
    expect(a.support).toBe('extremo')
    expect(a.supportName).toBe(s.name)
    expect(a.available!).toBeCloseTo(s.width - 0.03, 9)
    expect(a.embed).toBeCloseTo(a.available!, 9)
    // a ponta fica a um cobrimento da face externa do pilar (corte arredondado para baixo)
    expect(first.positive.x0!).toBeGreaterThanOrEqual(-(s.back - 0.03) - 1e-9)
    expect(first.positive.x0!).toBeLessThan(-(s.back - 0.03) + 0.006)
    // As a ancorar = RSd/fyd, bem menor que a armadura do vão
    expect(a.asCalc).toBeLessThan(a.asEf)
    expect(first.positive.anchorEnd!.support).toBe('intermediario')
  })

  it('a solução do programa atende todas as verificações de ancoragem', () => {
    const items = ref.detailing.checks!.beams.flatMap((c) => c.items.filter((i) => /-anc[SE]-/.test(i.id)))
    expect(items.length).toBeGreaterThan(20)
    expect(items.filter((i) => !i.ok)).toEqual([])
  })

  it('trocar a ponta por gancho: o corte cresce o que o gancho acrescenta e o quadro de ferros acompanha', () => {
    const { d } = detail([ov('positive', { anchorStart: { kind: 'g90' } })])
    const s = spanOf(d)
    const a = s.positive.anchorStart!
    expect(a).toMatchObject({ kind: 'g90', manual: true })
    expect(s.positive.length - first.positive.length).toBeGreaterThan(a.hookLength - 0.011)
    expect(s.positive.length - first.positive.length).toBeLessThan(a.hookLength + 0.011)
    expect(s.positive.legStart!).toBeCloseTo(a.hookLength, 9)
    const row = d.steel.items.find((i) => i.elementId === first.beamId && i.pos === s.positive.pos)!
    expect(row.unitLength).toBeCloseTo(s.positive.length, 9)
    expect(row.note).toContain('gancho 90°')
    expect(row.kg).toBeGreaterThan(ref.detailing.steel.items.find((i) => i.elementId === first.beamId && i.pos === first.positive.pos)!.kg)
    expect(checkOf(d).items.find((i) => i.id === 'pos-ancS-hook')!.ok).toBe(true)
  })

  it('comprimento que passa do apoio e ponta curta demais são reprovados; a solução do programa volta sem apagar o ajuste', () => {
    const bad: BarAnchorage = { kind: 'g90', embed: 0.6, tail: 0.02 }
    const { p, d } = detail([ov('positive', { anchorStart: bad })])
    const c = checkOf(d)
    expect(c.status).toBe('falha')
    expect(c.items.find((i) => i.id === 'pos-ancS-anc')!.detail).toContain('passa do apoio')
    expect(c.items.find((i) => i.id === 'pos-ancS-hook')!.ok).toBe(false)
    const off = runDetailing({ ...p, rebarOverridesOff: true }, ref.beamDesign, ref.columnDesign, ref.beamService)
    expect(spanOf(off).positive.length).toBeCloseTo(first.positive.length, 9)
    expect(spanOf(off).positive.anchorStart!.manual).toBeUndefined()
  })

  it('negativa de extremidade: editar o gancho muda a perna e o corte; ponta reta reprova', () => {
    const a0 = first.negLeft!.anchorStart!
    expect(a0).toMatchObject({ kind: 'g90', support: 'extremo' })
    expect(first.negLeft!.x0!).toBeCloseTo(-(design0.supports!.start!.back - 0.03), 9)
    const { d } = detail([ov('negLeft', { anchorStart: { kind: 'g90', tail: 0.2 } })])
    const n = spanOf(d).negLeft!
    expect(n.anchorStart!.tail).toBeCloseTo(0.2, 9)
    expect(n.legStart!).toBeCloseTo(n.anchorStart!.hookLength, 9)
    expect(n.legStart!).toBeLessThan(first.negLeft!.legStart!)
    expect(n.length).toBeLessThanOrEqual(first.negLeft!.length)
    const straight = detail([ov('negLeft', { anchorStart: { kind: 'reta' } })]).d
    expect(spanOf(straight).negLeft!.legStart).toBe(0)
    expect(checkOf(straight).items.find((i) => i.id === 'negL-ancS-anc')!.ok).toBe(false)
  })

  it('3D e elevação desenham o gancho de 180° voltando sobre a barra', () => {
    const { p, d } = detail([ov('positive', { anchorStart: { kind: 'g180' } })])
    const res = { ...ref, detailing: d }
    const g3 = buildRebar3D(p, res).find(
      (g) => g.elementId === first.beamId && g.spanIndex === 0 && g.id.endsWith(':positive'),
    )!
    const g0 = buildRebar3D(base, ref).find(
      (g) => g.elementId === first.beamId && g.spanIndex === 0 && g.id.endsWith(':positive'),
    )!
    // dois pontos a mais por barra (dobra e ponta), e a ponta fica acima da barra
    expect(g3.paths[0].length).toBe(g0.paths[0].length + 6)
    expect(g3.paths[0][2]).toBeGreaterThan(g3.paths[0][8])
    const polys = (dd: AnalysisResults['detailing']) =>
      buildBeamDetailDrawing(first.beamName, dd.beams.filter((b) => b.beamId === first.beamId)).primitives.filter(
        (x) => x.kind === 'polyline' && x.layer === 'ARMADURA',
      ) as { points: { x: number; y: number }[] }[]
    const hooked = polys(d).find((pl) => pl.points.length === 4 && pl.points[0].x > pl.points[1].x)
    expect(hooked).toBeDefined()
  })

  it('memorial: seção de ancoragem com o critério; pontas editadas e reprovadas aparecem', () => {
    const textOf = (pdf: Uint8Array) => new TextDecoder('latin1').decode(pdf)
    const plain = textOf(buildMemorialPdf(base, ref, { generatedAt: 'x' }))
    expect(plain).toContain('14.3 Ancoragem das barras de viga nos apoios')
    expect(plain).toContain('todas atendem')
    const { p, d } = detail([ov('positive', { anchorStart: { kind: 'g90', embed: 0.6 } })])
    const pdf = textOf(buildMemorialPdf(p, { ...ref, detailing: d }, { generatedAt: 'x' }))
    // o PDF grava os acentos em octal (WinAnsi)
    expect(pdf).toContain('N\\303O ATENDE')
    expect(pdf).toContain('passa do apoio')
  })
})
