import { describe, expect, it } from 'vitest'
import { createEmptyProject } from '../src/model/factory'
import { analyze } from '../src/analyze'
import { runDetailing } from '../src/design/detailing'
import { columnStirrups } from '../src/nbr/nbr6118/columnDesign'
import type { ColumnRebarOverride, Project } from '../src/model/types'

/**
 * issue #42 (2º relato) — trocar a bitola das barras do pilar por outra que
 * atende reprovava, porque o estribo ficava com o passo calculado para a
 * bitola antiga (NBR 6118 §18.4.3: s ≤ 12φ; φt ≥ φ/4).
 */

describe('estribo do pilar pela bitola longitudinal (§18.4.3)', () => {
  const sec = { bw: 0.14, h: 0.28 }
  it('passo = min(20 cm; menor dimensão; 12φ)', () => {
    // φ10: 12 × 1,0 = 12 cm · φ12,5: 15 cm, mas a menor dimensão é 14 · φ16 e φ20: 14
    expect(columnStirrups(sec, 0.01).spacing).toBeCloseTo(0.12, 12)
    expect(columnStirrups(sec, 0.0125).spacing).toBeCloseTo(0.14, 12)
    expect(columnStirrups(sec, 0.016).spacing).toBeCloseTo(0.14, 12)
    // seção 30×60: φ16 ⇒ 19,2 cm; φ20 e φ25 ⇒ 20 cm
    expect(columnStirrups({ bw: 0.3, h: 0.6 }, 0.016).spacing).toBeCloseTo(0.192, 12)
    expect(columnStirrups({ bw: 0.3, h: 0.6 }, 0.025).spacing).toBeCloseTo(0.2, 12)
  })
  it('bitola = a comercial que cobre max(5 mm; φ/4)', () => {
    // φ20: 5 mm · φ25: 6,25 ⇒ 6,3 · φ32: 8
    expect(columnStirrups(sec, 0.01).phi).toBe(0.005)
    expect(columnStirrups(sec, 0.02).phi).toBe(0.005)
    expect(columnStirrups(sec, 0.025).phi).toBe(0.0063)
    expect(columnStirrups(sec, 0.032).phi).toBe(0.008)
    expect(columnStirrups(sec, 0.01).spec).toBe('φ5 c/ 12')
    expect(columnStirrups({ bw: 0.3, h: 0.6 }, 0.025).spec).toBe('φ6.3 c/ 20')
  })
})

/** pórtico de 1 vão; pilares 14×28 (casa) ou 30×60 */
function frame(bw: number, h: number): Project {
  const p = createEmptyProject({
    name: 't',
    fck: 25_000,
    aggregate: 'granito',
    caa: 'II',
    numFloors: 1,
    floorHeight: 3,
    wind: { enabled: false, v0: 30, s1: 1, category: 4, s3Group: 2 },
  })
  const [b, t] = p.levels
  p.columns = [0, 3.56].map((x, i) => ({
    id: `c${i}`,
    name: `P${i + 1}`,
    pos: { x, y: 0 },
    section: { bw, h },
    rotationDeg: 0 as const,
    baseLevelId: b.id,
    topLevelId: t.id,
  }))
  p.plans[0].beams = [
    { id: 'b0', name: 'V1', path: [{ x: 0, y: 0 }, { x: 3.56, y: 0 }], section: { bw: 0.14, h: 0.3 } },
  ]
  p.plans[0].wallLoads = [{ id: 'w', beamId: 'b0', w: 6 }]
  return p
}

describe('trocar a armadura do pilar no editor', () => {
  const base = frame(0.14, 0.28)
  const ref = analyze(base)
  const run = (ov: ColumnRebarOverride | null, from = base, res = ref) => {
    const p: Project = JSON.parse(JSON.stringify(from))
    p.columnRebarOverrides = ov ? [ov] : []
    const d = runDetailing(p, res.beamDesign, res.columnDesign, res.beamService)
    return {
      det: d.columns.find((c) => c.columnId === 'c0')!,
      ck: d.checks!.columns.find((c) => c.columnId === 'c0')!,
      steel: d.steel.items.filter((i) => i.elementId === 'c0'),
    }
  }

  it('o programa dá 4 φ 12,5 com estribo c/ 14 (regressão)', () => {
    const { det, ck } = run(null)
    expect(det).toMatchObject({ barsN: 4, barsPhi: 0.0125, stirrupPhi: 0.005 })
    expect(det.stirrupSpacing).toBeCloseTo(0.14, 12)
    expect(ck.status).toBe('ok')
  })

  it('6 φ 10 no lugar de 4 φ 12,5: o estribo passa a c/ 12 e o pilar atende', () => {
    const { det, ck, steel } = run({ columnId: 'c0', n: 6, phi: 0.01 })
    expect(det).toMatchObject({ barsN: 6, barsPhi: 0.01, stirrupPhi: 0.005 })
    expect(det.stirrupSpacing).toBeCloseTo(0.12, 12)
    expect(ck.status).toBe('ok')
    expect(ck.items.find((i) => i.id === 'st-s')!.ok).toBe(true)
    // 3,00 m / 0,12 = 25 estribos (antes: 22 a cada 14)
    const st = steel.find((i) => i.phi === 0.005)!
    expect(st.n).toBe(25)
    expect(st.note).toContain('acompanha a bitola adotada')
  })

  it('só a quantidade muda (mesma bitola): o estribo do programa fica', () => {
    const { det, steel } = run({ columnId: 'c0', n: 6, phi: 0.0125 })
    expect(det.stirrupSpacing).toBeCloseTo(0.14, 12)
    expect(steel.find((i) => i.phi === 0.005)!.note).toBeUndefined()
  })

  it('estribo informado pelo engenheiro tem prioridade — e a verificação aponta', () => {
    const { det, ck } = run({ columnId: 'c0', n: 6, phi: 0.01, stirrupSpacing: 0.14 })
    expect(det.stirrupSpacing).toBeCloseTo(0.14, 12)
    expect(ck.items.find((i) => i.id === 'st-s')!.ok).toBe(false)
    expect(ck.status).toBe('falha')
  })

  it('bitola maior num pilar 30×60: estribo engrossa para φ 6,3 e o passo acompanha', () => {
    const big = frame(0.3, 0.6)
    const res = analyze(big)
    const auto = run(null, big, res).det
    expect(auto.stirrupPhi).toBe(0.005)
    const { det, ck } = run({ columnId: 'c0', n: 4, phi: 0.025 }, big, res)
    expect(det.stirrupPhi).toBe(0.0063)
    expect(det.stirrupSpacing).toBeCloseTo(0.2, 12)
    expect(ck.items.find((i) => i.id === 'st-phi')!.ok).toBe(true)
    expect(ck.items.find((i) => i.id === 'st-s')!.ok).toBe(true)
  })

  it('"ver a solução do programa" ignora tudo', () => {
    const p: Project = JSON.parse(JSON.stringify(base))
    p.columnRebarOverrides = [{ columnId: 'c0', n: 6, phi: 0.01 }]
    p.rebarOverridesOff = true
    const d = runDetailing(p, ref.beamDesign, ref.columnDesign, ref.beamService)
    expect(d.columns.find((c) => c.columnId === 'c0')!.stirrupSpacing).toBeCloseTo(0.14, 12)
  })
})
