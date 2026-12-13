import { describe, expect, it } from 'vitest'
import {
  basePressure,
  designRetainingWall,
  jakyK0,
  lateralThrust,
  pickWallBars,
  rankineKa,
  rankineKp,
  secondarySteel,
  sizeRetainingBase,
  suggestRetainingGeometry,
  type RetainingWallInput,
} from '../src/geotech/retainingWall'
import {
  designRetainingWallOf,
  retainingWallInput,
  retainingWallLength,
  retainingWallLevelIds,
  retainingWallPlan,
  runRetainingWalls,
} from '../src/design/retainingRun'
import { buildRetainingWallDrawing, retainingBarRows, retainingCheckRows } from '../src/drawing/retainingWall'
import { buildSourceDrawing, sheetSourceLabel, sheetSourceOptions } from '../src/drawing/sheetLayout'
import { buildDrawingPdf } from '../src/drawing/drawingPdf'
import { writeDxfBytes } from '../src/dxf/write'
import { buildMemorialPdf } from '../src/report/memorial'
import { buildRetainingWallPdf } from '../src/report/retainingMemo'
import { createSampleProject } from '../src/model/factory'
import { RETAINING_DEFAULTS } from '../src/model/presets'
import { nextRetainingWallName } from '../src/model/naming'
import { parseProject, serializeProject } from '../src/io/serialize'
import { analyze } from '../src/analyze'
import type { Project, RetainingWall } from '../src/model/types'

// materiais C25 / CA-50
const MAT = {
  fck: 25_000,
  fcd: 25_000 / 1.4,
  fctd: (0.7 * 0.3 * 25 ** (2 / 3) * 1000) / 1.4,
  fctm: 0.3 * 25 ** (2 / 3) * 1000,
  fyd: 500_000 / 1.15,
  es: 210e6,
  ecs: 0.8625 * 5600 * 5 * 1000,
}

/**
 * Muro da conta à mão: fuste 2,70 × 0,25, base 2,00 × 0,30 (ponta 0,50 · talão
 * 1,25), γ = 18, φ = 30° (Ka = 1/3), q = 10, μ = 0,5, γc = 25, drenado.
 */
const BASE: RetainingWallInput = {
  hStem: 2.7,
  stemT: 0.25,
  baseB: 2,
  toe: 0.5,
  baseH: 0.3,
  key: null,
  frontFill: 0,
  gammaSoil: 18,
  gammaSat: 20,
  phiDeg: 30,
  betaDeg: 0,
  q: 10,
  state: 'ativo',
  waterHeight: 0,
  phiBaseDeg: 30,
  mu: 0.5,
  sigmaAdm: 200,
  passive: 'nao',
  passiveReduction: 2,
  fsOverturnMin: 2,
  fsSlidingMin: 1.5,
  concreteUnitWeight: 25,
  cover: 0.03,
  psi1: 0.7,
  wkLimit: 0.3e-3,
  gammaF: 1.4,
  ...MAT,
}

const wallOf = (over: Partial<RetainingWall> = {}): RetainingWall => ({
  id: 'w1',
  name: 'MA1',
  path: [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
  ],
  soilSide: 'left',
  elevation: 0,
  ...RETAINING_DEFAULTS,
  ...over,
})

describe('coeficientes de empuxo', () => {
  it('Rankine: Ka(30°) = 1/3, Kp(30°) = 3; Jaky: K0(30°) = 0,5', () => {
    expect(rankineKa(30)).toBeCloseTo(1 / 3, 6)
    expect(rankineKp(30)).toBeCloseTo(3, 6)
    expect(jakyK0(30)).toBeCloseTo(0.5, 6)
  })
  it('terrapleno inclinado: Ka(30°, 20°) = 0,414 e, no limite β = φ, Ka = cos β', () => {
    expect(rankineKa(30, 20)).toBeCloseTo(0.4142, 3)
    expect(rankineKa(30, 30)).toBeCloseTo(Math.cos(Math.PI / 6), 6)
    expect(jakyK0(30, 30)).toBeCloseTo(0.75, 6)
  })
  it('Ka cresce com a inclinação e cai com o ângulo de atrito', () => {
    expect(rankineKa(30, 10)).toBeGreaterThan(rankineKa(30, 0))
    expect(rankineKa(30, 20)).toBeGreaterThan(rankineKa(30, 10))
    expect(rankineKa(35)).toBeLessThan(rankineKa(30))
  })
})

describe('empuxo num plano vertical', () => {
  const P = { k: 1 / 3, gamma: 18, gammaSat: 20, betaDeg: 0 }
  it('seco: triângulo de solo a H/3 e retângulo da sobrecarga a H/2', () => {
    const t = lateralThrust({ ...P, height: 3, waterHeight: 0, q: 10 })
    expect(t.soil.h).toBeCloseTo(27, 6)
    expect(t.soil.y).toBeCloseTo(1, 6)
    expect(t.surcharge.h).toBeCloseTo(10, 6)
    expect(t.surcharge.y).toBeCloseTo(1.5, 6)
    expect(t.water.h).toBe(0)
  })
  it('com água a 1,50 m do pé: solo 24,0 kN/m a 1,0625 m e água 11,25 kN/m a 0,50 m', () => {
    // solo: ⅓·(18·1,5²/2 + 18·1,5·1,5 + 10·1,5²/2) = ⅓·(20,25 + 40,5 + 11,25) = 24
    const t = lateralThrust({ ...P, height: 3, waterHeight: 1.5, q: 0 })
    expect(t.soil.h).toBeCloseTo(24, 6)
    expect(t.soil.y).toBeCloseTo(25.5 / 24, 6)
    expect(t.water.h).toBeCloseTo(11.25, 6)
    expect(t.water.y).toBeCloseTo(0.5, 6)
    // o diagrama quebra no nível d'água
    expect(t.diagram.map((p) => p.z)).toEqual([0, 1.5, 3])
    expect(t.diagram[2].water).toBeCloseTo(15, 6)
  })
  it('água sempre piora: o empuxo total cresce com o nível', () => {
    const tot = (hw: number) => {
      const t = lateralThrust({ ...P, height: 3, waterHeight: hw, q: 0 })
      return t.soil.h + t.water.h
    }
    expect(tot(1)).toBeGreaterThan(tot(0))
    expect(tot(2)).toBeGreaterThan(tot(1))
    expect(tot(3)).toBeGreaterThan(tot(2))
  })
  it('terrapleno inclinado: empuxo paralelo ao talude (componentes h e v)', () => {
    const t = lateralThrust({ ...P, height: 3, waterHeight: 0, q: 0, betaDeg: 20 })
    expect(t.soil.h).toBeCloseTo(27 * Math.cos((20 * Math.PI) / 180), 6)
    expect(t.soil.v).toBeCloseTo(27 * Math.sin((20 * Math.PI) / 180), 6)
  })
})

describe('tensões na base', () => {
  it('resultante centrada: tensão uniforme', () => {
    const b = basePressure(100, 1, 2)
    expect(b.sigmaToe).toBeCloseTo(50, 6)
    expect(b.sigmaHeel).toBeCloseTo(50, 6)
    expect(b.insideKern).toBe(true)
  })
  it('fora do terço central: triângulo com 3·xr de contato', () => {
    const b = basePressure(100, 0.5, 2)
    expect(b.insideKern).toBe(false)
    expect(b.contact).toBeCloseTo(1.5, 6)
    expect(b.sigmaToe).toBeCloseTo(133.33, 1)
    expect(b.sigmaHeel).toBe(0)
  })
  it('resultante fora da base: sem equilíbrio', () => {
    expect(basePressure(100, -0.1, 2).contact).toBe(0)
    expect(basePressure(100, 2.2, 2).contact).toBe(0)
  })
  it('a tensão integra a resultante em qualquer excentricidade', () => {
    for (const xr of [0.3, 0.5, 0.7, 1, 1.3, 1.6]) {
      const b = basePressure(120, xr, 2)
      expect(((b.sigmaToe + b.sigmaHeel) / 2) * b.contact).toBeCloseTo(120, 6)
    }
  })
})

describe('muro da conta à mão', () => {
  const r = designRetainingWall(BASE)
  it('empuxo: 27 + 10 = 37 kN/m', () => {
    expect(r.ka).toBeCloseTo(1 / 3, 6)
    expect(r.eh).toBeCloseTo(37, 6)
    expect(r.ev).toBe(0)
  })
  it('pesos sem a sobrecarga: ΣV = 92,6 kN/m; Mest = 109,1 e Mtomb = 42,0 kN·m/m', () => {
    // fuste 16,875·0,625 + base 15·1,0 + solo 60,75·1,375
    expect(r.sumV).toBeCloseTo(92.625, 3)
    expect(r.mResist).toBeCloseTo(10.547 + 15 + 83.531, 2)
    expect(r.mOverturn).toBeCloseTo(42, 6)
  })
  it('FS tombamento = 2,60 e FS deslizamento = 1,25 (falha)', () => {
    expect(r.fsOverturn).toBeCloseTo(2.597, 2)
    expect(r.fsSliding).toBeCloseTo((0.5 * 92.625) / 37, 4)
    expect(r.status).toBe('falha')
    expect(r.notes.join(' ')).toMatch(/Deslizamento: FS = 1,25/)
  })
  it('tensões: 84,6 / 8,0 kPa sem a sobrecarga no talão e 83,9 / 21,3 kPa com ela', () => {
    expect(r.bearing.semSobrecarga.sigmaToe).toBeCloseTo(84.63, 1)
    expect(r.bearing.semSobrecarga.sigmaHeel).toBeCloseTo(7.99, 1)
    expect(r.bearing.comSobrecarga.sigmaToe).toBeCloseTo(83.85, 1)
    expect(r.bearing.comSobrecarga.sigmaHeel).toBeCloseTo(21.27, 1)
    expect(r.sigmaMax).toBeCloseTo(84.63, 1)
    expect(r.insideKern).toBe(true)
  })
  it('fuste: Mk = ⅓·18·2,7³/6 + ⅓·10·2,7²/2 = 31,8 kN·m/m e Vk = 30,9 kN/m', () => {
    expect(r.stem.mk).toBeCloseTo(31.833, 2)
    expect(r.stem.md).toBeCloseTo(1.4 * 31.833, 2)
    expect(r.stem.vk).toBeCloseTo(30.87, 2)
    expect(r.stem.ms).toBeCloseTo(19.683 + 0.7 * 12.15, 2)
  })
  it('ponta: 8,89 kN·m/m (com a sobrecarga) e talão: 25,1 kN·m/m (sem ela)', () => {
    expect(r.toeDesign.mk).toBeCloseTo(8.89, 1)
    expect(r.heelDesign.mk).toBeCloseTo(25.11, 1)
  })
  it('armadura adotada cobre a exigida e respeita a mínima e o passo', () => {
    for (const s of [r.stem, r.heelDesign, r.toeDesign]) {
      expect(s.asProv).toBeGreaterThanOrEqual(s.as - 1e-9)
      expect(s.as).toBeGreaterThanOrEqual(s.asMin - 1e-12)
      expect(s.spacing).toBeLessThanOrEqual(0.2)
      expect(s.spacing).toBeGreaterThanOrEqual(0.075)
      expect(s.wk).toBeLessThanOrEqual(BASE.wkLimit)
      expect(s.shearOk).toBe(true)
    }
  })
  it('base maior resolve o deslizamento', () => {
    const ok = designRetainingWall({ ...BASE, baseB: 2.6 })
    expect(ok.fsSliding).toBeGreaterThanOrEqual(1.5)
    expect(ok.status).not.toBe('falha')
  })
})

describe('água, dente, passivo, repouso e terrapleno inclinado', () => {
  it('nível d’água: subpressão γw·hw·B/2 = 15 kN/m entra no tombamento e reduz ΣV', () => {
    const dry = designRetainingWall(BASE)
    const wet = designRetainingWall({ ...BASE, waterHeight: 1.5 })
    expect(wet.uplift).toBeCloseTo(15, 6)
    expect(wet.thrust.water.h).toBeCloseTo(11.25, 6)
    expect(wet.fsOverturn).toBeLessThan(dry.fsOverturn)
    expect(wet.fsSliding).toBeLessThan(dry.fsSliding)
    expect(wet.stem.mk).toBeGreaterThan(dry.stem.mk)
    expect(wet.notes.join(' ')).toMatch(/Nível d'água a 1,50 m/)
    expect(dry.notes.join(' ')).toMatch(/drenagem/i)
  })
  it('água só na altura da base não carrega o fuste', () => {
    const wet = designRetainingWall({ ...BASE, waterHeight: 0.3 })
    expect(wet.stemThrust.water.h).toBe(0)
    expect(wet.stem.mk).toBeCloseTo(designRetainingWall(BASE).stem.mk, 6)
  })
  it('dente com passivo: ½·3·18·(0,7² − 0,3²)/2 = 5,4 kN/m a mais no deslizamento', () => {
    const k = designRetainingWall({ ...BASE, key: { depth: 0.4, width: 0.3, x: 0.5 }, passive: 'dente' })
    expect(k.passiveFull).toBeCloseTo(10.8, 6)
    expect(k.passiveUsed).toBeCloseTo(5.4, 6)
    expect(k.fsSliding).toBeCloseTo((0.5 * (92.625 + 3) + 5.4) / 37, 4)
    expect(k.keyDesign).not.toBeNull()
    expect(k.keyDesign!.mk).toBeGreaterThan(0)
  })
  it('passivo desligado: o dente só pesa, e a nota avisa', () => {
    const k = designRetainingWall({ ...BASE, key: { depth: 0.4, width: 0.3, x: 0.5 } })
    expect(k.passiveUsed).toBe(0)
    expect(k.notes.join(' ')).toMatch(/dente só conta com o passivo ligado/)
  })
  it('passivo na altura toda é maior que só no dente; sem dente o modo "dente" dá zero', () => {
    const key = { depth: 0.4, width: 0.3, x: 0.5 }
    const t = designRetainingWall({ ...BASE, key, passive: 'total' })
    expect(t.passiveFull).toBeCloseTo((3 * 18 * 0.7 ** 2) / 2, 6)
    expect(designRetainingWall({ ...BASE, passive: 'dente' }).passiveFull).toBe(0)
  })
  it('redutor do passivo divide a parcela usada', () => {
    const key = { depth: 0.4, width: 0.3, x: 0.5 }
    const a = designRetainingWall({ ...BASE, key, passive: 'dente', passiveReduction: 3 })
    expect(a.passiveUsed).toBeCloseTo(3.6, 6)
  })
  it('repouso empurra mais que o ativo', () => {
    const a = designRetainingWall(BASE)
    const r0 = designRetainingWall({ ...BASE, state: 'repouso' })
    expect(r0.k).toBeCloseTo(0.5, 6)
    expect(r0.eh).toBeCloseTo(37 * 1.5, 4)
    expect(r0.fsSliding).toBeLessThan(a.fsSliding)
  })
  it('terrapleno inclinado: plano mais alto, cunha de solo no talão e componente vertical', () => {
    const r = designRetainingWall({ ...BASE, betaDeg: 20 })
    expect(r.planeHeight).toBeCloseTo(3 + 1.25 * Math.tan((20 * Math.PI) / 180), 6)
    expect(r.ev).toBeGreaterThan(0)
    expect(r.forces.some((f) => /cunha/.test(f.label))).toBe(true)
    expect(r.eh).toBeGreaterThan(37)
  })
  it('talude mais íngreme que o ângulo de atrito é inválido', () => {
    const r = designRetainingWall({ ...BASE, betaDeg: 35 })
    expect(r.valid).toBe(false)
    expect(r.status).toBe('falha')
  })
  it('geometria impossível (ponta + fuste > base) e dente fora da base reprovam', () => {
    expect(designRetainingWall({ ...BASE, toe: 1.9 }).status).toBe('falha')
    expect(designRetainingWall({ ...BASE, key: { depth: 0.3, width: 0.5, x: 1.8 } }).valid).toBe(false)
  })
  it('sobrecarga abaixo de 20 kN/m² gera aviso; com 20 não', () => {
    expect(designRetainingWall(BASE).notes.join(' ')).toMatch(/NBR 11682 pede no mínimo 20/)
    expect(designRetainingWall({ ...BASE, q: 20 }).notes.join(' ')).not.toMatch(/pede no mínimo 20/)
  })
  it('solo fraco: tensão acima da admissível reprova', () => {
    const r = designRetainingWall({ ...BASE, baseB: 2.6, sigmaAdm: 60 })
    expect(r.status).toBe('falha')
    expect(r.notes.join(' ')).toMatch(/σmáx/)
  })
  it('base curta: menos de 2/3 comprimida reprova (NBR 6122 §7.6.2)', () => {
    const r = designRetainingWall({ ...BASE, baseB: 1.2, toe: 0.2 })
    expect(r.contactRatio).toBeLessThan(2 / 3)
    expect(r.status).toBe('falha')
  })
  it('limite de fissura apertado aumenta a armadura do fuste', () => {
    const tall = { ...BASE, hStem: 4, baseB: 3.4, toe: 0.8, stemT: 0.3, baseH: 0.4, q: 20 }
    const a = designRetainingWall(tall)
    const b = designRetainingWall({ ...tall, wkLimit: 0.1e-3 })
    expect(b.stem.asProv).toBeGreaterThan(a.stem.asProv)
    expect(b.stem.governs).toBe('fissuracao')
    expect(b.stem.wk).toBeLessThanOrEqual(0.1e-3 + 1e-9)
  })
  it('fuste fino demais reprova por flexão ou cortante', () => {
    const r = designRetainingWall({ ...BASE, hStem: 6, baseB: 5, toe: 1, stemT: 0.15, baseH: 0.5 })
    expect(r.stem.ok).toBe(false)
    expect(r.status).toBe('falha')
  })
})

describe('malhas', () => {
  it('menor bitola com passo ≥ 10 cm, em centímetros inteiros', () => {
    // 5 cm²/m: φ6,3 daria 6 cm; φ8 dá 10 cm
    const p = pickWallBars(5e-4, 0.25)
    expect(p.phi).toBe(0.008)
    expect(p.spacing).toBeCloseTo(0.1, 9)
    expect(p.spec).toBe('φ8 c/ 10')
  })
  it('passo máximo de 20 cm (ou 2·t em peça fina)', () => {
    expect(pickWallBars(0.5e-4, 0.3).spacing).toBeCloseTo(0.2, 9)
    expect(pickWallBars(0.5e-4, 0.08).spacing).toBeCloseTo(0.16, 9)
  })
  it('armadura impossível de alojar é sinalizada', () => {
    expect(pickWallBars(60e-4, 0.2).ok).toBe(false)
  })
  it('secundária: maior entre 20% da principal, 0,9 cm²/m e metade da mínima', () => {
    expect(secondarySteel(10e-4, 0.2, 25_000)).toBeCloseTo(2e-4, 9)
    expect(secondarySteel(1e-4, 0.1, 25_000)).toBeCloseTo(0.9e-4, 9)
    expect(secondarySteel(1e-4, 0.4, 25_000)).toBeCloseTo(0.5 * 0.0015 * 0.4, 9)
  })
})

describe('dimensionamento automático da base', () => {
  it('devolve a menor base que passa, com a resultante no terço central', () => {
    const s = sizeRetainingBase({ ...BASE, q: 20 })!
    expect(s).not.toBeNull()
    const r = designRetainingWall({ ...BASE, q: 20, ...s })
    expect(r.fsOverturn).toBeGreaterThanOrEqual(2)
    expect(r.fsSliding).toBeGreaterThanOrEqual(1.5)
    expect(r.insideKern).toBe(true)
    expect(r.sigmaMax).toBeLessThanOrEqual(BASE.sigmaAdm)
    // 5 cm a menos, com a mesma ponta, já não passa em tudo
    const less = designRetainingWall({ ...BASE, q: 20, baseB: s.baseB - 0.05, toe: Math.min(s.toe, s.baseB - 0.3) })
    expect(
      less.fsOverturn >= 2 && less.fsSliding >= 1.5 && less.insideKern && less.sigmaMax <= BASE.sigmaAdm,
    ).toBe(false)
  })
  it('200 muros ao acaso: a base sugerida sempre fecha a estabilidade', () => {
    let seed = 7
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed / 2147483648
    }
    let sized = 0
    for (let n = 0; n < 200; n++) {
      const hStem = 1.2 + 3.8 * rnd()
      const g = suggestRetainingGeometry(hStem)
      const phi = 26 + 12 * rnd()
      const inp: RetainingWallInput = {
        ...BASE,
        hStem,
        stemT: g.stemT,
        baseH: g.baseH,
        phiDeg: phi,
        phiBaseDeg: phi,
        mu: Math.tan((phi * Math.PI) / 180),
        q: 30 * rnd(),
        betaDeg: rnd() < 0.3 ? 15 * rnd() : 0,
        waterHeight: rnd() < 0.3 ? hStem * 0.5 * rnd() : 0,
        sigmaAdm: 150 + 250 * rnd(),
        gammaSoil: 16 + 4 * rnd(),
      }
      const s = sizeRetainingBase(inp)
      if (!s) continue
      sized++
      const r = designRetainingWall({ ...inp, ...s })
      expect(r.valid).toBe(true)
      expect(r.fsOverturn).toBeGreaterThanOrEqual(inp.fsOverturnMin)
      expect(r.fsSliding).toBeGreaterThanOrEqual(inp.fsSlidingMin)
      expect(r.sigmaMax).toBeLessThanOrEqual(inp.sigmaAdm)
      // equilíbrio: as tensões na base devolvem a resultante vertical
      for (const b of [r.bearing.semSobrecarga, r.bearing.comSobrecarga]) {
        expect(((b.sigmaToe + b.sigmaHeel) / 2) * b.contact).toBeCloseTo(b.n, 6)
      }
      // forças do quadro fecham com as somas
      expect(r.forces.reduce((a, f) => a + f.v, 0)).toBeCloseTo(r.sumV, 9)
      expect(r.forces.reduce((a, f) => a + f.h, 0)).toBeCloseTo(r.eh, 9)
    }
    expect(sized).toBeGreaterThan(180)
  })
  it('pré-dimensionamento: espessuras crescem com a altura e respeitam os mínimos', () => {
    const a = suggestRetainingGeometry(1.5)
    const b = suggestRetainingGeometry(4)
    expect(a.stemT).toBeGreaterThanOrEqual(0.2)
    expect(a.baseH).toBeGreaterThanOrEqual(0.25)
    expect(b.stemT).toBeGreaterThan(a.stemT)
    expect(b.baseB).toBeGreaterThan(a.baseB)
  })
})

describe('muro no projeto', () => {
  const project: Project = { ...createSampleProject(), retainingWalls: [wallOf()] }
  const res = designRetainingWallOf(project, project.retainingWalls![0])

  it('muro novo (padrão) passa em tudo com os materiais do edifício exemplo', () => {
    expect(res.status).toBe('ok')
    expect(res.design.fsOverturn).toBeGreaterThanOrEqual(2)
    expect(res.design.fsSliding).toBeGreaterThanOrEqual(1.5)
    expect(res.design.insideKern).toBe(true)
    expect(res.anchorage.ok).toBe(true)
  })
  it('dados que faltam vêm do projeto: σadm, cobrimento ≥ 3 cm, atrito = tan φ', () => {
    const inp = retainingWallInput(project, project.retainingWalls![0])
    expect(inp.sigmaAdm).toBe(project.settings.soil.sigmaAdm)
    expect(inp.cover).toBeGreaterThanOrEqual(0.03)
    expect(inp.mu).toBeCloseTo(Math.tan(Math.PI / 6), 9)
    expect(inp.fsOverturnMin).toBe(2)
    expect(inp.fsSlidingMin).toBe(1.5)
    const own = retainingWallInput(project, wallOf({ sigmaAdm: 120, mu: 0.4, cover: 0.045 }))
    expect(own.sigmaAdm).toBe(120)
    expect(own.mu).toBe(0.4)
    expect(own.cover).toBe(0.045)
  })
  it('quadro de ferros: 8 posições, quantidades pelo comprimento e peso coerente', () => {
    expect(res.bars.map((b) => b.pos)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    const n1 = res.bars[0]
    expect(n1.shape).toBe('L')
    expect(n1.n).toBe(Math.ceil(10 / n1.spacing! - 1e-9) + 1)
    expect(n1.legs[0]).toBeCloseTo(2.5 + 0.3 - 2 * res.input.cover, 9)
    for (const b of res.bars) {
      expect(b.kg).toBeCloseTo(b.n * b.unitLength * ((Math.PI * b.phi ** 2) / 4) * 7850, 6)
      expect(b.unitLength).toBeLessThanOrEqual(12)
    }
    expect(res.steelKg).toBeCloseTo(res.bars.reduce((s, b) => s + b.kg, 0), 9)
    expect(res.concrete).toBeCloseTo((0.25 * 2.5 + 2.4 * 0.3) * 10, 9)
    expect(res.formwork).toBeCloseTo((2 * 2.5 + 2 * 0.3) * 10, 9)
  })
  it('dente acrescenta o grampo em U e as longitudinais', () => {
    const k = designRetainingWallOf(project, wallOf({ key: { depth: 0.4, width: 0.3 }, passive: 'dente' }))
    expect(k.bars).toHaveLength(10)
    expect(k.bars[8].shape).toBe('U')
    expect(k.input.key!.x).toBeCloseTo(RETAINING_DEFAULTS.toe, 9)
    expect(k.concrete).toBeGreaterThan(res.concrete)
  })
  it('muro com mais de 12 m: barras corridas emendadas por traspasse', () => {
    const long = designRetainingWallOf(
      project,
      wallOf({
        path: [
          { x: 0, y: 0 },
          { x: 30, y: 0 },
        ],
      }),
    )
    const n2 = long.bars[1]
    expect(n2.longitudinal).toBe(true)
    expect(n2.unitLength).toBeLessThanOrEqual(12)
    expect(n2.lap).toBeGreaterThan(0)
    expect(n2.n).toBeGreaterThan(res.bars[1].n * 2)
  })
  it('traçado em L: comprimento somado e aviso de armadura de canto', () => {
    const w = wallOf({
      path: [
        { x: 0, y: 0 },
        { x: 6, y: 0 },
        { x: 6, y: 4 },
      ],
    })
    expect(retainingWallLength(w)).toBeCloseTo(10, 9)
    expect(designRetainingWallOf(project, w).notes.join(' ')).toMatch(/armadura de canto/)
  })
  it('base baixa demais para ancorar a armadura do fuste vira atenção', () => {
    const r = designRetainingWallOf(
      project,
      wallOf({ height: 4, stemT: 0.3, baseB: 3.4, toe: 0.05, baseH: 0.25 }),
    )
    if (!r.anchorage.ok) {
      expect(r.status).not.toBe('ok')
      expect(r.notes.join(' ')).toMatch(/Ancoragem da armadura do fuste/)
    }
    expect(r.anchorage.available).toBeGreaterThan(0)
  })
  it('lista de muros sai em ordem de nome e ignora traçado degenerado', () => {
    const p: Project = {
      ...project,
      retainingWalls: [
        wallOf({ id: 'b', name: 'MA10' }),
        wallOf({ id: 'a', name: 'MA2' }),
        wallOf({ id: 'z', name: 'MA3', path: [{ x: 1, y: 1 }, { x: 1, y: 1 }] }),
      ],
    }
    expect(runRetainingWalls(p).map((r) => r.name)).toEqual(['MA2', 'MA10'])
    expect(nextRetainingWallName(p)).toBe('MA11')
    expect(nextRetainingWallName(createSampleProject())).toBe('MA1')
  })
  it('a análise do edifício devolve os muros; sem muro, lista vazia', () => {
    expect(analyze(project).retainingWalls).toHaveLength(1)
    expect(analyze(createSampleProject()).retainingWalls).toEqual([])
  })
  it('vai e volta no arquivo do projeto; muro corrompido é descartado', () => {
    const p: Project = {
      ...project,
      retainingWalls: [wallOf({ key: { depth: 0.4, width: 0.3, x: 0.6 }, waterHeight: 1, betaDeg: 10 })],
    }
    const back = parseProject(serializeProject(p))
    expect(back.retainingWalls).toEqual(p.retainingWalls)
    const raw = JSON.parse(serializeProject(p))
    raw.project.retainingWalls.push({ id: 'x', name: 'MA9', path: [{ x: 0, y: 0 }] })
    raw.project.retainingWalls.push({ ...raw.project.retainingWalls[0], id: 'y', height: 'alto' })
    expect(parseProject(JSON.stringify(raw)).retainingWalls).toHaveLength(1)
    // projeto antigo, sem o campo, continua abrindo
    const old = JSON.parse(serializeProject(createSampleProject()))
    delete old.project.retainingWalls
    expect(parseProject(JSON.stringify(old)).retainingWalls ?? []).toEqual([])
  })
})

describe('muro em planta e nos níveis', () => {
  it('faixas a partir do eixo do fuste: ponta do lado livre, talão sob o terrapleno', () => {
    const [sg] = retainingWallPlan(wallOf())
    expect(sg.length).toBe(10)
    expect(sg.angle).toBe(0)
    expect(sg.n.y).toBe(1)
    expect(sg.stemOff).toEqual([-0.125, 0.125])
    expect(sg.baseOff[0]).toBeCloseTo(-0.525, 9)
    expect(sg.baseOff[1]).toBeCloseTo(1.875, 9)
    expect(sg.baseOff[1] - sg.baseOff[0]).toBeCloseTo(RETAINING_DEFAULTS.baseB, 9)
    expect(sg.key).toBeNull()
    const [inv] = retainingWallPlan(wallOf({ soilSide: 'right' }))
    expect(inv.n.y).toBe(-1)
  })
  it('traçado em L dá dois trechos; trecho de comprimento nulo é ignorado', () => {
    const w = wallOf({
      path: [
        { x: 0, y: 0 },
        { x: 6, y: 0 },
        { x: 6, y: 0 },
        { x: 6, y: 4 },
      ],
    })
    const segs = retainingWallPlan(w)
    expect(segs).toHaveLength(2)
    expect(segs[1].angle).toBeCloseTo(Math.PI / 2, 9)
    // terrapleno à esquerda de quem sobe em +y: −x
    expect(segs[1].n.x).toBeCloseTo(-1, 9)
  })
  it('aparece na planta dos níveis cujo pé-direito (abaixo do nível) cruza o muro', () => {
    const levels = [0, 3, 6, 9].map((elevation, i) => ({ id: `n${i}`, name: `N${i}`, elevation, planId: null }))
    const ids = (over: Partial<RetainingWall>) => retainingWallLevelIds({ levels }, wallOf(over))
    // base em 0, topo em 2,5: fundação (base enterrada) e o 1º piso
    expect(ids({ elevation: 0 })).toEqual(['n0', 'n1'])
    // muro alto, de 0 a 4,5: passa pelo 1º piso e aparece também no 2º
    expect(ids({ elevation: 0, height: 4.5 })).toEqual(['n0', 'n1', 'n2'])
    // muro no 2º pé-direito
    expect(ids({ elevation: 3.3 })).toEqual(['n2'])
    // subsolo abaixo de tudo: nível mais baixo; acima de tudo: o mais alto
    expect(ids({ elevation: -6 })).toEqual(['n0'])
    expect(ids({ elevation: 12 })).toEqual(['n3'])
    expect(retainingWallLevelIds({ levels: [] }, wallOf())).toEqual([])
  })
})

describe('desenho e memorial', () => {
  const project: Project = {
    ...createSampleProject(),
    retainingWalls: [wallOf({ key: { depth: 0.4, width: 0.3 }, passive: 'dente', waterHeight: 1.2, betaDeg: 10 })],
  }
  const res = designRetainingWallOf(project, project.retainingWalls![0])
  const drawing = buildRetainingWallDrawing(res)
  const texts = drawing.primitives.flatMap((p) => (p.kind === 'text' ? [p.text] : []))

  it('seção: contorno fechado com o dente, armaduras e rótulo de cada posição', () => {
    const outline = drawing.primitives.find((p) => p.kind === 'polyline' && p.closed && p.layer === 'CONTORNO')
    expect(outline && outline.kind === 'polyline' ? outline.points.length : 0).toBe(12)
    expect(drawing.primitives.some((p) => p.layer === 'ARMADURA' && p.kind === 'polyline')).toBe(true)
    for (const b of res.bars) expect(texts.some((t) => t.startsWith(`N${b.pos} φ`))).toBe(true)
    expect(drawing.title).toBe('MURO DE ARRIMO MA1 — SEÇÃO TRANSVERSAL')
  })
  it('cotas em cm: base, ponta, fuste, talão, alturas e dente', () => {
    const dims = drawing.primitives.flatMap((p) => (p.kind === 'dim' ? [p.text] : []))
    for (const v of ['240', '40', '25', '175', '250', '30']) expect(dims).toContain(v)
  })
  it('diagramas, nível d’água, quadro de ferros e verificações no desenho', () => {
    expect(texts).toContain('EMPUXO (kPa)')
    expect(texts).toContain('TENSÕES NA BASE')
    expect(texts).toContain('NA')
    expect(texts.some((t) => t.startsWith('QUADRO DE FERROS — MA1'))).toBe(true)
    expect(texts).toContain('VERIFICAÇÕES')
    expect(texts.some((t) => /^Eh = /.test(t))).toBe(true)
    expect(texts.some((t) => /Nível d'água a 120 cm/.test(t))).toBe(true)
  })
  it('muro drenado mostra a nota de drenagem em vez do NA', () => {
    const dry = buildRetainingWallDrawing(designRetainingWallOf(project, wallOf()))
    const t = dry.primitives.flatMap((p) => (p.kind === 'text' ? [p.text] : []))
    expect(t).not.toContain('NA')
    expect(t.some((x) => /Drenagem obrigatória/.test(x))).toBe(true)
  })
  it('quadros: uma linha por posição + total; verificações com a situação', () => {
    const rows = retainingBarRows(res)
    expect(rows).toHaveLength(res.bars.length + 1)
    expect(rows[rows.length - 1][0]).toBe('TOTAL')
    const checks = retainingCheckRows(res)
    expect(checks.map((r) => r[0])).toEqual([
      'Tombamento',
      'Deslizamento',
      'Tensão máxima na base',
      'Base comprimida',
    ])
    expect(checks.every((r) => ['OK', 'NÃO ATENDE', 'ATENÇÃO'].includes(r[3]))).toBe(true)
  })
  it('sai em PDF e em DXF', () => {
    expect(buildDrawingPdf(drawing).length).toBeGreaterThan(5000)
    const dxf = new TextDecoder('latin1').decode(writeDxfBytes(drawing))
    expect(dxf).toContain('QUADRO DE FERROS')
    expect(dxf).toContain('ARMADURA')
  })
  it('entra nas pranchas sem depender da análise', () => {
    const opts = sheetSourceOptions(project, null).filter((o) => o.group === 'Muros de arrimo')
    expect(opts).toHaveLength(1)
    expect(opts[0].label).toBe('Muro de arrimo MA1 — seção e armaduras')
    expect(sheetSourceLabel(project, { kind: 'muro', wallId: 'nao-existe' })).toMatch(/\?/)
    expect(buildSourceDrawing(project, null, opts[0].source)?.title).toBe(drawing.title)
    expect(buildSourceDrawing(project, null, { kind: 'muro', wallId: 'nao-existe' })).toBeNull()
  })
  it('memorial do edifício ganha a seção 12.3 só quando há muro', () => {
    const textOf = (pdf: Uint8Array) => new TextDecoder('latin1').decode(pdf)
    const withWall = textOf(buildMemorialPdf(project, analyze(project), { generatedAt: 'x' }))
    expect(withWall).toContain('12.3 Muros de arrimo')
    expect(withWall).toContain('Tombamento')
    expect(withWall).toContain('Deslizamento')
    const base = createSampleProject()
    expect(textOf(buildMemorialPdf(base, analyze(base), { generatedAt: 'x' }))).not.toContain('12.3 Muros de arrimo')
  })
  it('memorial avulso do muro não precisa da análise do pórtico', () => {
    const pdf = new TextDecoder('latin1').decode(
      buildRetainingWallPdf(project, runRetainingWalls(project), { generatedAt: 'x', appVersion: '0.0.0' }),
    )
    expect(pdf).toContain('Muros de Arrimo')
    expect(pdf).toContain('MA1')
    expect(pdf).toContain('Base comprimida')
    expect(pdf).toContain('N10')
  })
})
