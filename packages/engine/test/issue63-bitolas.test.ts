import { describe, expect, it } from 'vitest'
import {
  analyze,
  barPhisOf,
  createSampleProject,
  parseProject,
  sanitizeRebarSettings,
  serializeProject,
  type Project,
  type RebarSettings,
} from '../src'
import { pickBars } from '../src/nbr/nbr6118/beamDesign'
import { columnStirrups, designColumnSection } from '../src/nbr/nbr6118/columnDesign'
import { pickSlabBarsDetail } from '../src/nbr/nbr6118/slabDesign'
import { beamEffectiveDepth, rebarSettingsText } from '../src/model/rebarSettings'

/** issue #63 — faixa de bitolas por elemento, estribo escolhido e comprimento de barra */

const run = (rebar?: RebarSettings, edit?: (p: Project) => void) => {
  const p = createSampleProject()
  if (rebar) p.settings.rebar = rebar
  edit?.(p)
  return { p, r: analyze(p) }
}
/** bitolas (mm) citadas numa especificação: "4 φ 12.5 c/ 20" */
const phisIn = (spec: string) => [...spec.matchAll(/φ\s?(\d+(?:[.,]\d+)?)/g)].map((m) => Number(m[1].replace(',', '.')))
const base = run()

describe('faixa de bitolas', () => {
  it('sem escolha não há lista; a faixa filtra a série comercial', () => {
    expect(barPhisOf({}, 'beams')).toBeUndefined()
    expect(barPhisOf({ rebar: { beams: { min: 0.008, max: 0.0125 } } }, 'beams')).toEqual([0.008, 0.01, 0.0125])
    // pilar: φ ≥ 10 mm (§18.4.2.1)
    expect(barPhisOf({ rebar: { columns: { min: 0.005, max: 0.0125 } } }, 'columns')).toEqual([0.01, 0.0125])
  })

  it('cada elemento respeita só a própria faixa', () => {
    const { r } = run({
      beams: { min: 0.01, max: 0.0125 },
      columns: { min: 0.016, max: 0.016 },
      slabs: { min: 0.008, max: 0.01 },
      foundations: { min: 0.016, max: 0.016 },
    })
    const beams = r.detailing!.beams
    expect(beams.length).toBeGreaterThan(0)
    for (const b of beams) {
      expect([0.01, 0.0125]).toContain(b.positive.phi)
      for (const n of [b.negLeft, b.negRight]) if (n) expect([0.01, 0.0125]).toContain(n.phi)
    }
    for (const c of r.detailing!.columns) expect(c.barsPhi).toBeCloseTo(0.016, 6)
    const slab = r.slabDesign.flatMap((s) => (s.design ? [s.design.dirA.spanSpec, s.design.dirB.spanSpec] : []))
    expect(slab.length).toBeGreaterThan(0)
    for (const x of slab.flatMap(phisIn)) expect([8, 10]).toContain(x)
    const foot = r.foundations.flatMap((f) => (f.footing ? [f.footing.specA, f.footing.specB] : []))
    expect(foot.length).toBeGreaterThan(0)
    for (const x of foot.flatMap(phisIn)) expect(x).toBe(16)
  })

  it('faixa que não resolve sai com aviso, nunca como ok', () => {
    // As = 20 cm² em bw 14: φ 8 não cabe em 2 camadas
    expect(pickBars(20e-4, 0.14, 0.03, { phis: [0.008] }).fits).toBe(false)
    const { r } = run({ beams: { min: 0.0063, max: 0.0063 } })
    const bad = r.beamDesign.filter((b) => [b.positive, b.negLeft, b.negRight].some((x) => x?.note?.includes('amplie a faixa')))
    expect(bad.length).toBeGreaterThan(0)
    for (const b of bad) expect(b.status).not.toBe('ok')
    // laje: 15 cm²/m com φ 6,3
    expect(pickSlabBarsDetail(15e-4, 0.12, [0.0063])!.spec).toMatch(/^φ6\.3 .*adensar/)
  })

  it('vigas de 8 a 12,5 mm: em 2 camadas a quantidade cobre o momento na posição real', () => {
    const { r } = run({ beams: { min: 0.008, max: 0.0125 } })
    const fail = r.detailing!.checks!.beams.flatMap((c) => c.items.filter((i) => !i.ok && i.id.endsWith('-mrd')))
    expect(fail).toEqual([])
    // 5,4 cm² em φ 10: 7 barras bastam pela área; se a conferência pede 8, saem 8
    expect(pickBars(5.4e-4, 0.2, 0.03, { phis: [0.01] }).n).toBe(7)
    expect(pickBars(5.4e-4, 0.2, 0.03, { phis: [0.01], accept: (n) => n >= 8 }).n).toBe(8)
  })

  it('pilar sem arranjo na faixa diz isso na nota', () => {
    const sec = { bw: 0.2, h: 0.2, cover: 0.03, fcd: 17857, fyd: 434783, es: 210e6 }
    const out = designColumnSection(sec, [{ label: 'c', nd: 900, mu: 60, mv: 60 }], 0.0016, [0.01])
    expect(out.ok).toBe(false)
    expect(out.notes.join(' ')).toContain('bitolas escolhidas (10 mm)')
  })
})

describe('bitola do estribo', () => {
  it('altura útil: φ 10 tira 3,7 mm a mais que o φ 6,3 usual; φ 5 não aumenta d', () => {
    expect(beamEffectiveDepth(0.5, 0.03)).toBeCloseTo(0.4557, 6)
    expect(beamEffectiveDepth(0.5, 0.03, 0.01)).toBeCloseTo(0.452, 6)
    expect(beamEffectiveDepth(0.5, 0.03, 0.005)).toBeCloseTo(0.4557, 6)
  })

  it('vigas usam o escolhido, limitado a bw/10 (§18.3.3.2)', () => {
    const { r } = run({ beamStirrup: 0.008 })
    for (const b of r.detailing!.beams) expect(b.stirrup.phi).toBeCloseTo(0.008, 6)
    expect(base.r.detailing!.beams.some((b) => b.stirrup.phi < 0.008)).toBe(true)
  })

  it('pilar: vale o maior entre o escolhido e φ/4 (§18.4.3)', () => {
    const sec = { bw: 0.2, h: 0.4 }
    expect(columnStirrups({ ...sec, stirrupPhi: 0.008 }, 0.0125).phi).toBeCloseTo(0.008, 6)
    expect(columnStirrups({ ...sec, stirrupPhi: 0.005 }, 0.025)).toEqual(columnStirrups(sec, 0.025))
  })
})

describe('comprimento da barra', () => {
  it('máximo de 4 m: nenhuma posição longitudinal de viga passa disso', () => {
    const { r } = run({ maxBarLength: 4 })
    const over = (x: typeof r) =>
      x.detailing!.steel.items.filter((i) => i.element.startsWith('Viga') && i.unitLength > 4 + 1e-6).length
    expect(over(base.r)).toBeGreaterThan(0)
    expect(r.detailing!.beams.some((b) => (b.positive.splices ?? 0) > 0)).toBe(true)
    expect(over(r)).toBe(0)
  })

  it('mínimo: une positivas iguais de vãos vizinhos, conta uma vez e cobre os dois vãos', () => {
    const one: RebarSettings = { beams: { min: 0.0125, max: 0.0125 }, minBarLength: 11 }
    const a = run({ beams: one.beams }).r.detailing!.beams
    const b = run(one).r.detailing!.beams
    const homes = b.filter((x) => x.positive.continuous && !x.positive.shared)
    expect(homes.length).toBeGreaterThan(0)
    for (const h of homes) {
      const { from, to } = h.positive.continuous!
      const spans = b.filter((x) => x.beamId === h.beamId && x.spanIndex >= from && x.spanIndex <= to)
      expect(h.positive.length).toBeLessThanOrEqual(12)
      const total = spans.reduce((s, x) => s + x.length, 0)
      expect(h.positive.x1! - h.positive.x0!).toBeGreaterThan(total - 0.6)
      for (const x of spans) {
        expect(x.positive.n).toBe(h.positive.n)
        expect(x.positive.pos).toBe(h.positive.pos)
        expect(!!x.positive.shared).toBe(x !== h)
      }
      // menor que a soma das barras separadas (não há mais transpasse no apoio)
      const apart = a.filter((x) => x.beamName === h.beamName && x.spanIndex >= from && x.spanIndex <= to)
      expect(h.positive.length).toBeLessThan(apart.reduce((s, x) => s + x.positive.length, 0) + 0.05)
    }
  })

  it('ajuste manual ou alturas diferentes não são unidos', () => {
    const s: RebarSettings = { beams: { min: 0.0125, max: 0.0125 }, minBarLength: 11 }
    const first = run(s)
    const h = first.r.detailing!.beams.find((x) => x.positive.continuous && !x.positive.shared)!
    const p = first.p
    {
      p.rebarOverrides = [{ beamId: h.beamId, spanIndex: h.spanIndex, slot: 'positive', n: h.positive.n, phi: 0.0125 }] as never
    }
    const r = analyze(p)
    const same = r.detailing!.beams.find((x) => x.beamId === h.beamId && x.spanIndex === h.spanIndex)!
    expect(same.positive.manual).toBe(true)
    expect(same.positive.continuous).toBeUndefined()
  })
})

describe('arquivo e memorial', () => {
  it('salva, reabre e descarta valores inválidos', () => {
    const p = createSampleProject()
    p.settings.rebar = { slabs: { min: 0.0063, max: 0.01 }, columnStirrup: 0.008, maxBarLength: 8 }
    p.columns[0].fixedPoint = 'sw'
    const back = parseProject(serializeProject(p))
    expect(back.settings.rebar).toEqual(p.settings.rebar)
    expect(back.columns[0].fixedPoint).toBe('sw')
    expect(sanitizeRebarSettings({ beams: { min: 0.02, max: 0.01 }, beamStirrup: 0.007, maxBarLength: -1 })).toBeUndefined()
    expect(sanitizeRebarSettings({ maxBarLength: 30 })).toEqual({ maxBarLength: 12 })
  })

  it('o resumo do memorial cita as escolhas', () => {
    expect(rebarSettingsText({})).toBeNull()
    expect(rebarSettingsText({ rebar: { beams: { min: 0.008, max: 0.0125 }, beamStirrup: 0.0063, maxBarLength: 8 } })).toBe(
      'bitolas longitudinais: vigas φ 8 a 12,5 mm · estribos: vigas φ 6,3 mm · barras de até 8 m',
    )
  })
})
