import { describe, expect, it } from 'vitest'
import { designBuriedTank, type BuriedTankInput } from '../src/nbr/nbr6118/buriedTank'
import { designTank } from '../src/nbr/nbr6118/tanks'

function relErr(actual: number, expected: number): number {
  return Math.abs(actual / expected - 1)
}

/**
 * Âncoras calculadas à mão (revisão técnica 31/12/2026, issue #68):
 * caixa 8 x 4 m internos, lâmina 1,50 m, parede/fundo 20 cm, H = 1,65 m,
 * solo γ = 18, γsat = 20 kN/m³, φ = 30°, sobrecarga 5 kN/m², γc = 25 kN/m³.
 *
 * K0(30°) = 1 − sen 30° = 0,50 ; Ka(30°) = tg²(45° − 15°) = 1/3.
 * M_cheia  = 10·1,5³/6                              = 5,625 kN·m/m
 * M_vazia  = 0,5·18·1,65³/6 + 0,5·5·1,65²/2         = 10,1413125 kN·m/m
 * M_ativo  = (1/3)·18·1,65³/6 + (1/3)·5·1,65²/2     = 6,760875 kN·m/m
 * M_NAtopo = 0,5·10·1,65³/6 + 10·1,65³/6 + 0,5·5·1,65²/2 = 14,6334375 kN·m/m
 * G_perm   = 36,96·0,20·25 + 24,80·0,20·1,65·25     = 389,4 kN
 * FS(NA=1,00 m) = 389,4 / (10·1,00·36,96)           = 1,0535
 */
const BASE: BuriedTankInput = {
  a: 8,
  b: 4,
  waterHeight: 1.5,
  wallHeight: 1.65,
  wallThickness: 0.2,
  bottomThickness: 0.2,
  /** nível do lençol acima da face INFERIOR do fundo; 0,20 = na face superior (sem água na parede) */
  groundwaterHeight: 0.2,
  soilState: 'repouso',
  gamma: 18,
  gammaSat: 20,
  phiDeg: 30,
  surcharge: 5,
  betaDeg: 0,
  unitWeight: 25,
  cover: 0.03,
  fck: 25_000,
  fcd: 17_857.1,
  fyd: 434_782.6,
  fctm: 2565,
  ecs: 2.415e7,
  es: 210_000_000,
}

describe('designBuriedTank (reservatório retangular enterrado)', () => {
  it('caso cheio, sem reaterro: Mk = γw·hw³/6 = 5,625 kN·m/m e Md = 1,4·Mk', () => {
    const r = designBuriedTank(BASE)
    expect(relErr(r.wall.full.mk, 5.625)).toBeLessThan(1e-9)
    expect(relErr(r.wall.full.md, 7.875)).toBeLessThan(1e-9)
  })

  it('caso vazio, repouso (padrão): Mk = 10,141 kN·m/m — governado pelo solo', () => {
    const r = designBuriedTank(BASE)
    expect(relErr(r.wall.empty.mk, 10.1413125)).toBeLessThan(1e-9)
    expect(r.k).toBeCloseTo(0.5, 12)
    expect(r.wall.empty.mk).toBeGreaterThan(r.wall.full.mk)
  })

  it('caso vazio, Rankine ativo opcional: Mk = 6,761 kN·m/m', () => {
    const r = designBuriedTank({ ...BASE, soilState: 'ativo' })
    expect(relErr(r.k, 1 / 3)).toBeLessThan(1e-9)
    expect(relErr(r.wall.empty.mk, 6.760875)).toBeLessThan(1e-9)
  })

  it('caso vazio com NA no topo da parede: Mk = 14,633 kN·m/m (solo submerso + água)', () => {
    const r = designBuriedTank({ ...BASE, groundwaterHeight: BASE.bottomThickness + BASE.wallHeight })
    expect(relErr(r.wall.empty.mk, 14.6334375)).toBeLessThan(1e-9)
  })

  it('peso permanente G = 389,4 kN e FS de flutuação = 1,05 com NA a 1,00 m', () => {
    const r = designBuriedTank({ ...BASE, groundwaterHeight: 1.0 })
    expect(relErr(r.permanentWeight, 389.4)).toBeLessThan(1e-9)
    expect(relErr(r.upliftForce, 369.6)).toBeLessThan(1e-9)
    expect(relErr(r.flotationFS, 389.4 / 369.6)).toBeLessThan(1e-9)
    expect(r.minFlotationFS).toBeCloseTo(1.1, 12)
    expect(r.flotationOk).toBe(false)
  })

  it('FS de flutuação decresce monotonicamente com a subida do lençol', () => {
    const fs = [0.2, 0.5, 1.0, 1.5].map((h) => designBuriedTank({ ...BASE, groundwaterHeight: h }).flotationFS)
    for (let i = 1; i < fs.length; i++) expect(fs[i]).toBeLessThan(fs[i - 1])
    expect(designBuriedTank({ ...BASE, groundwaterHeight: 0.2 }).flotationOk).toBe(true)
  })

  it('sem solo e sem água externa, a parede cheia reproduz designTank', () => {
    const tank = designTank({
      a: BASE.a,
      b: BASE.b,
      waterHeight: BASE.waterHeight,
      wallThickness: BASE.wallThickness,
      bottomThickness: BASE.bottomThickness,
      topThickness: 0.1,
      finish: 1.0,
      unitWeight: BASE.unitWeight,
      cover: BASE.cover,
      fck: BASE.fck,
      fcd: BASE.fcd,
      fyd: BASE.fyd,
      fctm: BASE.fctm,
      ecs: BASE.ecs,
      es: BASE.es,
      psi2: 0.3,
    })
    const buried = designBuriedTank({
      ...BASE,
      gamma: 0,
      gammaSat: 0,
      surcharge: 0,
      groundwaterHeight: BASE.bottomThickness,
    })
    expect(relErr(buried.wall.full.mk, tank.wall.mk)).toBeLessThan(1e-9)
    expect(buried.wall.empty.mk).toBeLessThan(1e-9)
    expect(buried.wall.empty.as).toBeCloseTo(0.0015 * BASE.wallThickness, 12)
  })

  it('estanqueidade: wk ≤ 0,2 mm nas duas faces com a bitola adotada', () => {
    const r = designBuriedTank({ ...BASE, groundwaterHeight: 1.0 })
    expect(r.wall.full.wkLimit).toBeCloseTo(0.2e-3, 12)
    expect(r.wall.empty.wkLimit).toBeCloseTo(0.2e-3, 12)
    expect(r.wall.full.wk).toBeLessThanOrEqual(r.wall.full.wkLimit + 1e-9)
    expect(r.wall.empty.wk).toBeLessThanOrEqual(r.wall.empty.wkLimit + 1e-9)
    expect(r.wall.full.spec).toMatch(/^[fφØ]\d/)
    expect(r.wall.empty.spec).toMatch(/^[fφØ]\d/)
  })

  it('volume útil, domínio simplificado e janela de alívio de subpressão (Sanepar §12)', () => {
    const r = designBuriedTank(BASE)
    expect(relErr(r.volume, 8 * 4 * 1.5)).toBeLessThan(1e-9)
    const notes = r.notes.join(' ')
    expect(notes).toMatch(/placas|simplificado/i)
    expect(notes).toMatch(/janela[s]? de alívio de subpressão/i)
    expect(notes).toMatch(/13\.4\.3/)
    expect(notes).toMatch(/alívio do empuxo de terra/i)
    expect(notes).toMatch(/flexão inversa/i)
    const rFail = designBuriedTank({ ...BASE, groundwaterHeight: 1.0 })
    expect(rFail.notes.join(' ')).toMatch(/FS de flutuação abaixo do critério/)
  })
})
