import { describe, expect, it } from 'vitest'
import { createSampleProject } from '../src/model/factory'
import { analyze } from '../src/analyze'
import { runDetailing, stirrupFieldsOf } from '../src/design/detailing'
import {
  designStirrupBands,
  envelopeMax,
  stirrupBandCount,
  stirrupBandLimits,
  STIRRUP_MERGE_TOL,
  type StirrupBandsInput,
} from '../src/nbr/nbr6118/stirrupBands'
import { spanFaceOffsets } from '../src/analysis/spanFaces'
import { buildBeamDetailDrawing } from '../src/drawing/beamDetail'
import { buildMemorialPdf } from '../src/report/memorial'
import { beamRuns, stirrupBandsAlong } from '../src/report/memorialDetail'
import { buildRebar3D } from '../src/design/rebar3d'
import { parseProject, serializeProject } from '../src/io/serialize'
import type { Project } from '../src/model/types'
import type { AnalysisResults } from '../src/analysis/types'

/**
 * Issue #38 — estribos de vigas com passo uniforme ou variável por faixas.
 *
 * Âncora à mão (NBR 6118 §17.4.2.2, modelo I), viga 20×50, d = 45 cm, C25, CA-50:
 *   fctm = 0,3·25^(2/3) = 2,565 MPa · fctd = 0,7·fctm/1,4 = 1,2825 MPa
 *   Vc   = 0,6·1282,5·0,20·0,45 = 69,25 kN
 *   VRd2 = 0,27·(1 − 25/250)·(25000/1,4)·0,20·0,45 = 390,5 kN
 *   (Asw/s)mín = 0,2·(2,565/500)·0,20 = 2,052 cm²/m
 *   Vd = 180 kN ⇒ Asw/s = (180 − 69,25)/(0,9·0,45·435000) = 6,286 cm²/m
 *     φ5 (0,393 cm²)  ⇒ s = 6,2 cm  < 10 ⇒ sobe a bitola
 *     φ6,3 (0,623 cm²) ⇒ s = 9,9 cm  < 10 ⇒ sobe a bitola
 *     φ8 (1,005 cm²)  ⇒ s = 15,99 cm ⇒ c/ 15
 *   s,máx = min(0,6·d; 30 cm) = 27 cm (Vd ≤ 0,67·VRd2)
 */
const FCTM = 0.3 * 25 ** (2 / 3) * 1000
const VC = 0.6 * ((0.7 * FCTM) / 1.4) * 0.2 * 0.45
const VRD2 = 0.27 * 0.9 * (25000 / 1.4) * 0.2 * 0.45
const ASW_MIN = 0.2 * (FCTM / 500_000) * 0.2

/** viga biapoiada com carga uniforme: |V| linear, Vmáx nos apoios */
const triangular = (L: number, vMax: number, n = 41) => {
  const x = Array.from({ length: n }, (_, i) => (L * i) / (n - 1))
  return { x, v: x.map((xi) => vMax * Math.abs(1 - (2 * xi) / L)) }
}
const baseInput = (over: Partial<StirrupBandsInput> = {}): StirrupBandsInput => ({
  length: 6,
  a0: 0.1,
  a1: 0.1,
  layout: 'faixas',
  bw: 0.2,
  d: 0.45,
  vd: 180,
  vc: VC,
  vrd2: VRD2,
  aswSMin: ASW_MIN,
  fywd: 435_000,
  td: 0,
  a90S: 0,
  shearEnv: triangular(6, 180),
  ...over,
})
const aPhi = (phi: number) => (Math.PI * phi * phi) / 4
/** aço de estribo ao longo do vão, em m² de seção × m (para comparar arranjos) */
const steelOf = (out: ReturnType<typeof designStirrupBands>) =>
  out.zones.reduce((acc, z) => acc + ((2 * aPhi(out.phi)) / z.spacing) * z.length, 0)

describe('divisão do vão em faixas (critério K36 = 1)', () => {
  it('número de faixas pelo vão livre: < 1,50 m → 1 · 1,50 a 2,50 m → 2 · > 2,50 m → 3', () => {
    expect(stirrupBandCount(0.8)).toBe(1)
    expect(stirrupBandCount(1.49)).toBe(1)
    expect(stirrupBandCount(1.5)).toBe(2)
    expect(stirrupBandCount(2.0)).toBe(2)
    expect(stirrupBandCount(2.5)).toBe(2)
    expect(stirrupBandCount(2.51)).toBe(3)
    expect(stirrupBandCount(7)).toBe(3)
  })

  it('as faixas dividem o vão LIVRE em partes iguais e as das pontas vão até o eixo do apoio', () => {
    // L = 5,00 com apoios de 20 cm: vão livre 4,80 ⇒ 1,60 por faixa
    expect(stirrupBandLimits(5, 0.1, 0.1, 'faixas')).toEqual([0, 1.7, 3.3, 5])
    // apoios diferentes: livre = 6 − 0,30 − 0,10 = 5,60 ⇒ 1,85 (5,60/3 = 1,867 → 5 cm)
    const lim = stirrupBandLimits(6, 0.3, 0.1, 'faixas')
    expect(lim).toHaveLength(4)
    expect(lim[1]).toBeCloseTo(2.15, 9)
    expect(lim[2]).toBeCloseTo(4.05, 9)
    // duas faixas: o meio do vão livre
    expect(stirrupBandLimits(2.2, 0.1, 0.1, 'faixas')).toEqual([0, 1.1, 2.2])
    // vão livre de 1,40 m: uma faixa só, mesmo com 1,60 m de eixo a eixo
    expect(stirrupBandLimits(1.6, 0.1, 0.1, 'faixas')).toEqual([0, 1.6])
    // é o vão livre que decide: 2,60 de eixo a eixo com apoios de 30 cm = 2,30 livre ⇒ 2 faixas
    expect(stirrupBandLimits(2.6, 0.15, 0.15, 'faixas')).toHaveLength(3)
    expect(stirrupBandLimits(2.6, 0, 0, 'faixas')).toHaveLength(4)
  })

  it('arranjo uniforme: uma faixa do início ao fim, qualquer que seja o vão', () => {
    expect(stirrupBandLimits(8, 0.2, 0.2, 'uniforme')).toEqual([0, 8])
  })

  it('maior valor da envoltória dentro de um trecho, com as pontas interpoladas', () => {
    const env = { x: [0, 1, 2, 3], v: [90, 60, 30, 0] }
    expect(envelopeMax(env, 0, 3, 0)).toBe(90)
    expect(envelopeMax(env, 1.5, 2.5, 0)).toBeCloseTo(45, 9) // entre estações
    expect(envelopeMax(env, 2, 3, 0)).toBe(30)
    expect(envelopeMax(undefined, 0, 1, 77)).toBe(77) // sem envoltória: o valor do vão
  })
})

describe('dimensionamento por faixa', () => {
  it('âncora à mão: φ8 c/ 15 junto aos apoios e c/ 27 (passo máximo) no meio', () => {
    const out = designStirrupBands(baseInput())
    expect(out.phi).toBe(0.008)
    expect(out.bands).toHaveLength(3)
    // limites: livre 5,80 ⇒ 1,95 (5,80/3 = 1,933 → 5 cm) a partir de cada face
    expect(out.bands.map((b) => [b.x0, b.x1])).toEqual([
      [0, 2.05],
      [2.05, 3.95],
      [3.95, 6],
    ])
    const [b1, b2, b3] = out.bands
    expect(b1.vd).toBeCloseTo(180, 6)
    expect(b1.aswS * 1e4).toBeCloseTo(6.286, 2)
    expect(b1.sMax).toBeCloseTo(0.27, 9)
    expect(b1.spacing).toBeCloseTo(0.15, 9)
    expect(b1.governs).toBe('cortante')
    // faixa do meio: Vd = 180·(1 − 2,05/3) = 57,0 kN < Vc ⇒ armadura mínima; manda o passo máximo
    expect(b2.vd).toBeCloseTo(57, 6)
    expect(b2.aswCalc).toBe(0)
    expect(b2.aswS * 1e4).toBeCloseTo(2.052, 2)
    expect(b2.spacing).toBeCloseTo(0.27, 9)
    expect(b2.governs).toBe('passo-maximo')
    expect(b3.spacing).toBeCloseTo(0.15, 9)
    expect(out.zones.map((z) => z.spacing)).toEqual([0.15, 0.27, 0.15])
    expect(out.zones.reduce((a, z) => a + z.length, 0)).toBeCloseTo(6, 9)
    expect(out.spacing).toBeCloseTo(0.15, 9)
    expect(out.ok).toBe(true)
  })

  it('uniforme com os mesmos esforços: φ8 c/ 15 no vão inteiro — e as faixas gastam menos aço', () => {
    const uni = designStirrupBands(baseInput({ layout: 'uniforme' }))
    expect(uni.phi).toBe(0.008)
    expect(uni.bands).toHaveLength(1)
    expect(uni.zones).toEqual([{ x0: 0, x1: 6, length: 6, spacing: 0.15 }])
    const fx = designStirrupBands(baseInput())
    // 1,90 m centrais a c/ 27 em vez de c/ 15: (1,9/0,27 + 4,1/0,15) / (6/0,15) = 0,859
    expect(steelOf(fx) / steelOf(uni)).toBeCloseTo((1.9 / 0.27 + 4.1 / 0.15) / (6 / 0.15), 6)
  })

  it('a bitola é a mesma no vão inteiro e respeita φt ≤ bw/10', () => {
    // bw = 12 cm: φ ≤ 12 mm, todas servem; bw = 7 cm: só φ5 e φ6,3
    const fino = designStirrupBands(baseInput({ bw: 0.07 }))
    expect(fino.phi).toBe(0.0063)
    // pouco cortante: fica o φ5
    const leve = designStirrupBands(baseInput({ vd: 90, shearEnv: triangular(6, 90) }))
    expect(leve.phi).toBe(0.005)
  })

  it('tudo na armadura mínima: as três faixas saem iguais e viram um trecho só', () => {
    const out = designStirrupBands(baseInput({ vd: 60, shearEnv: triangular(6, 60) }))
    expect(out.bands).toHaveLength(3)
    expect(out.zones).toHaveLength(1)
    expect(out.zones[0].length).toBeCloseTo(6, 9)
    expect(out.bands.every((b) => b.zone === 0 && b.governs === 'minima')).toBe(true)
    // φ5 de 2 ramos na armadura mínima: 0,3927/2,052 = 19,1 cm ⇒ c/ 19
    expect(out.zones[0].spacing).toBeCloseTo(0.19, 9)
  })

  it('carga concentrada no meio (cortante constante): não há o que economizar — um trecho', () => {
    const x = [0, 1.5, 3, 3, 4.5, 6]
    const out = designStirrupBands(baseInput({ vd: 150, shearEnv: { x, v: x.map(() => 150) } }))
    expect(out.zones).toHaveLength(1)
    expect(out.bands.every((b) => b.vd === 150)).toBe(true)
  })

  it('passos vizinhos quase iguais são reunidos, ficando o menor', () => {
    // cortante que cai pouco: faixas pedem passos a menos de 2 cm um do outro
    // (180 kN pede c/ 15; 170 kN pede 1,005/5,72 = 17,6 ⇒ c/ 17)
    const x = [0, 2, 2, 4, 4, 6]
    const out = designStirrupBands(baseInput({ vd: 180, shearEnv: { x, v: [180, 180, 170, 170, 180, 180] } }))
    expect(out.bands.map((b) => b.vd)).toEqual([180, 170, 180])
    const calc = out.bands.map((b) => b.spacingCalc)
    expect(calc[1]).toBeGreaterThan(calc[0])
    expect(calc[1] - calc[0]).toBeLessThanOrEqual(STIRRUP_MERGE_TOL + 1e-9)
    expect(out.zones).toHaveLength(1)
    expect(out.zones[0].spacing).toBeCloseTo(calc[0], 9)
    // a faixa do meio fica com o passo do trecho (mais apertado que o dela) e continua atendendo
    expect(out.bands[1].spacing).toBeCloseTo(calc[0], 9)
    expect(out.bands.every((b) => b.ok)).toBe(true)
  })

  it('carga assimétrica: cada ponta com o seu passo', () => {
    // reação maior à esquerda (carga concentrada perto do apoio esquerdo)
    const x = [0, 1.5, 1.5, 6]
    const out = designStirrupBands(baseInput({ vd: 220, shearEnv: { x, v: [220, 220, 75, 75] } }))
    expect(out.zones.length).toBeGreaterThanOrEqual(2)
    expect(out.zones[0].spacing).toBeLessThan(out.zones[out.zones.length - 1].spacing)
    expect(out.bands[0].vd).toBe(220)
    expect(out.bands[2].vd).toBe(75)
  })

  it('torção só num trecho: os estribos de torção entram só na faixa onde ela existe', () => {
    const x = [0, 2.05, 2.05, 6]
    const out = designStirrupBands(
      baseInput({
        vd: 60,
        shearEnv: triangular(6, 60),
        td: 12,
        a90S: 1.2e-4, // por ramo, para Td = 12 kN·m
        torsionEnv: { x, v: [12, 12, 0, 0] },
      }),
    )
    expect(out.bands[0].td).toBe(12)
    expect(out.bands[0].aswTorsion).toBeCloseTo(2.4e-4, 12)
    expect(out.bands[0].governs).toBe('cortante')
    expect(out.bands[2].td).toBe(0)
    expect(out.bands[2].aswTorsion).toBe(0)
    expect(out.bands[0].spacing).toBeLessThan(out.bands[2].spacing)
    // uniforme: a torção máxima vale para o vão inteiro
    const uni = designStirrupBands(
      baseInput({ layout: 'uniforme', vd: 60, shearEnv: triangular(6, 60), td: 12, a90S: 1.2e-4 }),
    )
    expect(uni.zones[0].spacing).toBeCloseTo(out.bands[0].spacing, 9)
  })

  it('cortante além do que 2 ramos resolvem: avisa em vez de adotar um estribo que não atende', () => {
    // viga-parede de transição: 600 kN ⇒ 600/(0,9·0,45·435000) = 34,1 cm²/m > φ10 c/ 5 (31,4 cm²/m)
    const out = designStirrupBands(baseInput({ vd: 600, vc: 0, vrd2: 2000, shearEnv: triangular(6, 600) }))
    expect(out.phi).toBe(0.01)
    expect(out.ok).toBe(false)
    expect(out.note).toMatch(/insuficiente/)
    expect(out.bands[0].ok).toBe(false)
  })

  it('por faixas nunca gasta mais aço que o uniforme, e toda faixa atende (200 casos ao acaso)', () => {
    let seed = 38
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296
      return seed / 4294967296
    }
    for (let k = 0; k < 200; k++) {
      const L = 1 + rnd() * 8
      const n = 5 + Math.floor(rnd() * 20)
      const x = Array.from({ length: n }, (_, i) => (L * i) / (n - 1))
      const vMax = 40 + rnd() * 260
      const v = x.map(() => rnd() * vMax)
      v[Math.floor(rnd() * n)] = vMax
      const tMax = rnd() < 0.4 ? rnd() * 15 : 0
      const t = x.map(() => rnd() * tMax)
      if (tMax > 0) t[Math.floor(rnd() * n)] = tMax
      const common = {
        length: L,
        a0: rnd() * 0.3,
        a1: rnd() * 0.3,
        vd: vMax,
        shearEnv: { x, v },
        td: tMax,
        a90S: tMax * 1e-5,
        torsionEnv: { x, v: t },
      }
      const uni = designStirrupBands(baseInput({ ...common, layout: 'uniforme' }))
      const fx = designStirrupBands(baseInput({ ...common, layout: 'faixas' }))
      // o uniforme soma o maior cortante com a maior torção, mesmo em pontos
      // diferentes do vão; as faixas, só o que coincide em cada trecho
      expect(fx.phi).toBeLessThanOrEqual(uni.phi)
      expect(steelOf(fx)).toBeLessThanOrEqual(steelOf(uni) + 1e-12)
      expect(fx.zones.reduce((a, z) => a + z.length, 0)).toBeCloseTo(L, 9)
      if (tMax === 0) expect(fx.spacing).toBeCloseTo(uni.spacing, 9) // só cortante: a faixa mais solicitada é a do uniforme
      if (uni.ok) {
        expect(fx.ok).toBe(true)
        for (const b of fx.bands) {
          expect((2 * aPhi(fx.phi)) / b.spacing + 1e-9).toBeGreaterThanOrEqual(b.aswS)
          expect(b.spacing).toBeLessThanOrEqual(b.sMax + 1e-9)
        }
      }
    }
  })
})

describe('campos do editor de armaduras', () => {
  it('três trechos: apoio esquerdo, central e apoio direito', () => {
    expect(
      stirrupFieldsOf([
        { length: 1.7, spacing: 0.1 },
        { length: 1.6, spacing: 0.2 },
        { length: 1.7, spacing: 0.12 },
      ]),
    ).toEqual({ spacing: 0.2, left: { length: 1.7, spacing: 0.1 }, right: { length: 1.7, spacing: 0.12 } })
  })
  it('dois trechos: o de maior passo é o central', () => {
    expect(stirrupFieldsOf([{ length: 1.1, spacing: 0.1 }, { length: 1.1, spacing: 0.2 }])).toEqual({
      spacing: 0.2,
      left: { length: 1.1, spacing: 0.1 },
    })
    expect(stirrupFieldsOf([{ length: 1.1, spacing: 0.2 }, { length: 1.1, spacing: 0.1 }])).toEqual({
      spacing: 0.2,
      right: { length: 1.1, spacing: 0.1 },
    })
  })
  it('um trecho: só o passo', () => {
    expect(stirrupFieldsOf([{ length: 4, spacing: 0.15 }])).toEqual({ spacing: 0.15 })
  })
})

// ---------------------------------------------------------------------------
// no edifício exemplo
// ---------------------------------------------------------------------------

/** edifício exemplo com sobrecarga de depósito (12 kN/m²): o cortante passa de Vc */
const loaded = (layout?: 'uniforme' | 'faixas'): Project => {
  const p = createSampleProject()
  for (const pl of p.plans) for (const s of pl.slabs) s.liveLoad = 12
  if (layout) p.settings.stirrupLayout = layout
  return p
}
const keyOf = (b: { beamId: string; spanIndex: number }) => `${b.beamId}|${b.spanIndex}`

describe('edifício exemplo — uniforme (o comportamento de sempre)', () => {
  const pU = loaded()
  const rU = analyze(pU)

  it("ausente e 'uniforme' dão o mesmo resultado", () => {
    const pE = loaded('uniforme')
    // mesmos ids para comparar: copia o projeto
    const copy: Project = { ...pU, settings: { ...pU.settings, stirrupLayout: 'uniforme' } }
    const rE = analyze(copy)
    expect(rE.beamDesign.map((b) => b.shear.spec)).toEqual(rU.beamDesign.map((b) => b.shear.spec))
    expect(rE.beamDesign.map((b) => b.steelKg)).toEqual(rU.beamDesign.map((b) => b.steelKg))
    expect(pE.settings.stirrupLayout).toBe('uniforme')
  })

  it('um trecho por vão, com o maior cortante do vão; sem trechos no detalhamento', () => {
    for (const b of rU.beamDesign) {
      expect(b.shear.layout).toBe('uniforme')
      expect(b.shear.bands).toHaveLength(1)
      expect(b.shear.bands![0].vd).toBe(b.shear.vd)
      expect(b.shear.zones).toHaveLength(1)
      expect(b.shear.spec).toMatch(/^φ[\d,]+ c\/ \d+$/)
    }
    expect(rU.detailing.beams.every((d) => d.stirrup.zones === undefined)).toBe(true)
  })

  it('faces dos apoios: meio pilar na direção da viga', () => {
    // V1 corre em x; P1 (canto, girado 90°) tem 25 cm nessa direção e P2 tem 60 cm
    const v1 = rU.beamDesign.find((b) => b.beamName === 'V1' && b.spanIndex === 0)!
    expect(v1.shear.faceStart).toBeCloseTo(0.125, 6)
    expect(v1.shear.faceEnd).toBeCloseTo(0.3, 6)
  })

  it('face do apoio: função isolada', () => {
    const p = createSampleProject()
    const plan = p.plans[0]
    const beam = plan.beams[0]
    const li = p.levels.findIndex((l) => l.planId === plan.id)
    const f = spanFaceOffsets({ project: p, plan, levelIndex: li, beamId: beam.id, start: { x: 0, y: 0 }, end: { x: 4, y: 0 } })
    expect(f.a0).toBeCloseTo(0.125, 9)
    expect(f.a1).toBeCloseTo(0.3, 9)
    // ponta sem apoio (no meio do vão): zero
    const g = spanFaceOffsets({ project: p, plan, levelIndex: li, beamId: beam.id, start: { x: 0, y: 0 }, end: { x: 2, y: 0 } })
    expect(g.a1).toBe(0)
  })
})

describe('edifício exemplo — por faixas', () => {
  const pU = loaded('uniforme')
  const rU = analyze(pU)
  const pF: Project = { ...pU, settings: { ...pU.settings, stirrupLayout: 'faixas' } }
  const rF = analyze(pF)
  const multi = rF.beamDesign.filter((b) => (b.shear.zones?.length ?? 0) > 1)
  const checkOf = (d: { beamId: string; spanIndex: number }) =>
    rF.detailing.checks!.beams.find((c) => keyOf(c) === keyOf(d))!

  it('há vãos com mais de um trecho, e o resto do dimensionamento não muda', () => {
    expect(multi.length).toBeGreaterThan(0)
    expect(rF.beamDesign.map(keyOf)).toEqual(rU.beamDesign.map(keyOf))
    rF.beamDesign.forEach((b, i) => {
      const u = rU.beamDesign[i]
      expect(b.positive.as).toBe(u.positive.as)
      expect(b.negLeft?.as).toBe(u.negLeft?.as)
      expect(b.shear.vd).toBe(u.shear.vd)
      expect(b.shear.vrd2).toBe(u.shear.vrd2)
      expect(b.shear.aswS).toBeLessThanOrEqual(u.shear.aswS + 1e-12)
      expect(b.shear.phi).toBeLessThanOrEqual(u.shear.phi!)
      expect(b.shear.spacing).toBeGreaterThanOrEqual(u.shear.spacing! - 1e-9) // nunca mais apertado que o uniforme
      expect(b.torsion).toEqual(u.torsion)
      expect(b.status).toBe(u.status)
    })
  })

  it('as faixas cobrem o vão sem buraco e cada uma tem o cortante do seu trecho', () => {
    for (const b of rF.beamDesign) {
      const bands = b.shear.bands!
      expect(bands[0].x0).toBe(0)
      expect(bands[bands.length - 1].x1).toBeCloseTo(b.length, 9)
      for (let i = 1; i < bands.length; i++) expect(bands[i].x0).toBe(bands[i - 1].x1)
      const clear = b.length - b.shear.faceStart! - b.shear.faceEnd!
      expect(bands.length).toBe(stirrupBandCount(clear))
      for (const band of bands) {
        expect(band.vd).toBeLessThanOrEqual(b.shear.vd + 1e-9)
        expect(band.vd).toBeCloseTo(Math.min(b.shear.vd, envelopeMax(b.shearEnv, band.x0, band.x1, b.shear.vd)), 9)
        expect(band.ok).toBe(true)
      }
      expect(Math.max(...bands.map((x) => x.vd))).toBeCloseTo(b.shear.vd, 9)
      expect(b.shear.zones!.reduce((a, z) => a + z.length, 0)).toBeCloseTo(b.length, 9)
    }
  })

  it('o texto da especificação lista os passos da esquerda para a direita', () => {
    for (const b of multi) {
      const passos = b.shear.zones!.map((z) => Math.round(z.spacing * 100)).join(' · ')
      expect(b.shear.spec).toMatch(new RegExp(`^φ[\\d,]+ c/ ${passos}$`))
    }
  })

  it('o detalhamento leva os trechos do dimensionamento e a conferência passa em todos', () => {
    for (const b of multi) {
      const d = rF.detailing.beams.find((x) => keyOf(x) === keyOf(b))!
      expect(d.stirrup.manual).toBeUndefined()
      expect(d.stirrup.phi).toBe(b.shear.phi)
      expect(d.stirrup.zones!.map((z) => [z.length, z.spacing])).toEqual(b.shear.zones!.map((z) => [z.length, z.spacing]))
      expect(d.stirrup.count).toBe(d.stirrup.zones!.reduce((a, z) => a + z.count, 0))
      const st = checkOf(d).items.filter((i) => i.id.startsWith('st-'))
      expect(st.length).toBeGreaterThan(3)
      expect(st.filter((i) => !i.ok)).toEqual([])
      // um item de resistência e um de passo máximo por trecho
      expect(st.filter((i) => i.id.startsWith('st-area-'))).toHaveLength(d.stirrup.zones!.length)
    }
    // e nenhum vão do prédio reprova nos estribos
    for (const d of rF.detailing.beams) {
      expect(checkOf(d).items.filter((i) => i.id.startsWith('st-') && !i.ok)).toEqual([])
    }
  })

  it('menos estribos e menos aço que no uniforme', () => {
    const count = (r: AnalysisResults) => r.detailing.beams.reduce((a, d) => a + d.stirrup.count, 0)
    expect(count(rF)).toBeLessThan(count(rU))
    for (const b of multi) {
      const u = rU.beamDesign.find((x) => keyOf(x) === keyOf(b))!
      expect(b.steelKg).toBeLessThan(u.steelKg)
      const dF = rF.detailing.beams.find((x) => keyOf(x) === keyOf(b))!
      const dU = rU.detailing.beams.find((x) => keyOf(x) === keyOf(b))!
      expect(dF.stirrup.count).toBeLessThan(dU.stirrup.count)
    }
    const kg = (r: AnalysisResults) => r.beamDesign.reduce((a, b) => a + b.steelKg, 0)
    expect(kg(rF)).toBeLessThan(kg(rU))
  })

  it('ajuste manual no editor vale mais que as faixas', () => {
    const b = multi[0]
    const p: Project = {
      ...pF,
      rebarOverrides: [{ beamId: b.beamId, spanIndex: b.spanIndex, slot: 'stirrup', spacing: 0.08 }],
    }
    const d = runDetailing(p, rF.beamDesign, rF.columnDesign, rF.beamService).beams.find((x) => keyOf(x) === keyOf(b))!
    expect(d.stirrup.manual).toBe(true)
    expect(d.stirrup.zones).toBeUndefined()
    expect(d.stirrup.spacing).toBe(0.08)
    // só a bitola no ajuste (projeto antigo): passo seguro, o menor do vão
    const p2: Project = {
      ...pF,
      rebarOverrides: [{ beamId: b.beamId, spanIndex: b.spanIndex, slot: 'stirrup', phi: 0.008 }],
    }
    const d2 = runDetailing(p2, rF.beamDesign, rF.columnDesign, rF.beamService).beams.find((x) => keyOf(x) === keyOf(b))!
    expect(d2.stirrup.spacing).toBe(b.shear.spacing)
    expect(d2.stirrup.zones).toBeUndefined()
    // o editor semeia o ajuste com os trechos do programa: o resultado é o mesmo do automático
    const dAuto = rF.detailing.beams.find((x) => keyOf(x) === keyOf(b))!
    const seed = stirrupFieldsOf(dAuto.stirrup.zones!)
    const p3: Project = {
      ...pF,
      rebarOverrides: [{ beamId: b.beamId, spanIndex: b.spanIndex, slot: 'stirrup', legs: 2, ...seed }],
    }
    const d3 = runDetailing(p3, rF.beamDesign, rF.columnDesign, rF.beamService).beams.find((x) => keyOf(x) === keyOf(b))!
    expect(d3.stirrup.zones!.map((z) => z.spacing)).toEqual(dAuto.stirrup.zones!.map((z) => z.spacing))
    expect(d3.stirrup.count).toBe(dAuto.stirrup.count)
  })

  it('desenho de armação: trechos identificados, com quantidade, passo e cota', () => {
    const b = multi[0]
    const spans = rF.detailing.beams.filter((d) => d.beamId === b.beamId)
    const dr = buildBeamDetailDrawing(b.beamName, spans)
    const texts = dr.primitives.filter((p) => p.kind === 'text').map((p) => (p.kind === 'text' ? p.text : ''))
    const d = spans.find((s) => s.spanIndex === b.spanIndex)!
    const zones = d.stirrup.zones!
    const label = zones.map((z, i) => `T${i + 1} ${z.count} c/${Math.round(z.spacing * 100)}`).join(' + ')
    expect(texts.some((t) => t.includes(label))).toBe(true)
    // uma cota por trecho, somando o vão
    const dims = dr.primitives.filter((p) => p.kind === 'dim' && /^T\d+ = \d+$/.test(p.text ?? ''))
    const nZones = spans.reduce((a, s) => a + (s.stirrup.zones?.length ?? 0), 0)
    expect(dims).toHaveLength(nZones)
    // a cota do vão desce para a linha de fora em todos os vãos da viga
    const spanDims = dr.primitives.filter((p) => p.kind === 'dim' && /^\d+$/.test(p.text ?? ''))
    expect(spanDims).toHaveLength(spans.length)
    for (const sd of spanDims) expect(sd.kind === 'dim' && sd.offset).toBe(-0.85)
    // no uniforme a cota do vão fica onde sempre esteve
    const spansU = rU.detailing.beams.filter((x) => x.beamId === b.beamId)
    const drU = buildBeamDetailDrawing(b.beamName, spansU)
    expect(drU.primitives.some((p) => p.kind === 'dim' && /^T\d/.test(p.text ?? ''))).toBe(false)
    for (const sd of drU.primitives.filter((p) => p.kind === 'dim')) expect(sd.kind === 'dim' && sd.offset).toBe(-0.45)
  })

  it('vista 3D: um estribo por posição do detalhamento', () => {
    const groups = buildRebar3D(pF, rF).filter((g) => g.category === 'viga-estribo')
    const b = multi[0]
    const d = rF.detailing.beams.find((x) => keyOf(x) === keyOf(b))!
    const all = groups.filter((x) => x.elementId === b.beamId && x.spanIndex === b.spanIndex)
    const g = all.filter((x) => x.levelIndex === all[0].levelIndex) // um pavimento
    expect(g.length).toBeGreaterThan(0)
    const n = g.reduce((a, x) => a + x.paths.length, 0)
    // a vista distribui pelos passos de cada trecho: perto da quantidade do quadro
    expect(Math.abs(n - d.stirrup.count)).toBeLessThanOrEqual(d.stirrup.zones!.length + 1)
  })

  it('régua do diagrama de cortante: trechos de todos os vãos, em sequência ao longo da viga', () => {
    const b = multi[0]
    const run = beamRuns(rF).get(b.beamId)!
    const bands = stirrupBandsAlong(rF, run, b.beamId)
    const spans = rF.beamDesign.filter((x) => x.beamId === b.beamId)
    expect(bands).toHaveLength(spans.reduce((a, s) => a + s.shear.zones!.length, 0))
    expect(bands[0].x0).toBeCloseTo(0, 9)
    expect(bands[bands.length - 1].x1).toBeCloseTo(run.total, 6)
    for (let i = 1; i < bands.length; i++) expect(bands[i].x0).toBeCloseTo(bands[i - 1].x1, 6)
    expect(bands[0].label).toMatch(/^φ[\d,]+ c\/\d+$/)
    expect(bands[0].short).toMatch(/^c\/\d+$/)
  })

  const CP1252: Record<number, string> = { 0x85: '…', 0x95: '•', 0x96: '–', 0x97: '—' }
  const memorialText = (p: Project, r: AnalysisResults, detail: 'resumido' | 'detalhado', only?: string): string => {
    const pdf = buildMemorialPdf(p, r, {
      generatedAt: '07/12/2026',
      appVersion: 'teste',
      detail,
      only: only ? { beams: [only], columns: [], slabs: [] } : undefined,
    })
    const raw = new TextDecoder('latin1').decode(pdf)
    const out: string[] = []
    for (const m of raw.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)) {
      out.push(
        m[1]
          .replace(/\\(\d{3})/g, (_, o: string) => CP1252[parseInt(o, 8)] ?? String.fromCharCode(parseInt(o, 8)))
          .replace(/\\([()\\])/g, '$1'),
      )
    }
    return out.join(' ').replace(/\s+/g, ' ')
  }

  it('memorial resumido diz qual arranjo foi usado', () => {
    expect(memorialText(pF, rF, 'resumido')).toMatch(/Arranjo dos estribos por faixas/)
    expect(memorialText(pU, rU, 'resumido')).toMatch(/Arranjo dos estribos uniforme/)
  })

  it('memorial detalhado por faixas: divisão do vão, tabela por faixa e trechos', () => {
    const b = multi[0]
    const txt = memorialText(pF, rF, 'detalhado', b.beamId)
    expect(txt).toMatch(/Estribos por faixas . vão livre \(entre as faces dos apoios\) = \d,\d\d m/)
    expect(txt).toMatch(/mais de 2,50 m: três faixas/)
    expect(txt).toContain('Asw/s mín')
    expect(txt).toContain('Asw/s nec.')
    expect(txt).toContain('Define o passo')
    // uma linha por faixa, com a posição e o cortante do trecho
    const band = b.shear.bands![0]
    const f2 = (v: number) => v.toFixed(2).replace('.', ',')
    expect(txt).toContain(`${f2(band.x0)} – ${f2(band.x1)}`)
    expect(txt).toContain(band.vd.toFixed(1).replace('.', ','))
    expect(txt).toMatch(/Trechos no desenho de armação: T1 de 0,00 a \d,\d\d m \(\d+ cm\), \d+ estribos Ø[\d,]+ c\/ \d+/)
    // o vão com trechos diferentes aparece com os passos de cada um
    const zs = b.shear.zones!
    const phiTxt = String(Math.round(b.shear.phi! * 10000) / 10).replace('.', ',')
    for (const z of zs) expect(txt).toContain(`Ø${phiTxt} c/ ${Math.round(z.spacing * 100)}`)
    expect(txt).toMatch(/régua acima do gráfico: trechos de estribo/)
  })

  it('memorial detalhado uniforme: o passo único e a verificação que o justifica', () => {
    const b = multi[0]
    const txt = memorialText(pU, rU, 'detalhado', b.beamId)
    expect(txt).toMatch(/passo único no vão, o da seção mais solicitada: s = \d+ cm <= s,máx = \d+ cm/)
    expect(txt).not.toMatch(/Estribos por faixas . vão livre/)
  })

  it('a opção é gravada com o projeto', () => {
    const back = parseProject(serializeProject(pF))
    expect(back.settings.stirrupLayout).toBe('faixas')
    const plain = parseProject(serializeProject(createSampleProject()))
    expect(plain.settings.stirrupLayout).toBeUndefined()
  })
})

describe('vãos curtos por faixas', () => {
  it('vão livre abaixo de 1,50 m fica com uma faixa; entre 1,50 e 2,50 m, com duas', () => {
    const p = createSampleProject()
    p.settings.stirrupLayout = 'faixas'
    // eixos em x: 0 · 1,6 · 4,0 · 12,5 ⇒ vãos de 1,60 m (livre ~1,2) e 2,40 m (livre ~1,8)
    const move = (from: number, to: number) => {
      for (const c of p.columns) if (Math.abs(c.pos.x - from) < 1e-9) c.pos.x = to
      for (const pl of p.plans) {
        for (const b of pl.beams) for (const v of b.path) if (Math.abs(v.x - from) < 1e-9) v.x = to
        for (const s of pl.slabs) for (const v of s.polygon) if (Math.abs(v.x - from) < 1e-9) v.x = to
      }
    }
    move(4.0, 1.6)
    move(8.5, 4.0)
    const r = analyze(p)
    const v1 = r.beamDesign.filter((b) => b.beamName === 'V1').sort((a, b) => a.spanIndex - b.spanIndex)
    const byLen = (L: number) => v1.find((b) => Math.abs(b.length - L) < 0.01)!
    const s16 = byLen(1.6)
    const s24 = byLen(2.4)
    expect(s16.shear.bands).toHaveLength(1)
    expect(s16.shear.layout).toBe('faixas')
    expect(s24.shear.bands).toHaveLength(2)
    const long = v1.find((b) => b.length > 5)!
    expect(long.shear.bands).toHaveLength(3)
  })
})
