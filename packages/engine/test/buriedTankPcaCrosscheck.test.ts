import { describe, expect, it } from 'vitest'
import { designBuriedTank, type BuriedTankInput } from '../src/nbr/nbr6118/buriedTank'

/**
 * Confronto independente com exemplo numérico publicado:
 * "A Design Example for a Rectangular Concrete Tank — PCA Design Method",
 * Ben Blackard, University of Colorado Boulder (CVEN 4830/4434, 2008):
 * https://civil.colorado.edu/~silverst/cven4830/Rectangular_Tank_Example_Latest.pdf
 *
 * Dados do exemplo (unidades imperiais convertidas p/ SI):
 *  - fluido interno: 15 ft = 4,572 m, γ = 63 pcf = 9,8965 kN/m³
 *    → Mk interno característico = 35.437,5 lb·ft/ft = 157,63 kN·m/m
 *  - parede enterrada: solo até 7 ft = 2,1336 m acima da base, NA a 3 ft = 0,9144 m
 *    da base, pressão lateral equivalente 45 pcf acima do NA e 95 pcf saturado abaixo
 *    → Mk externo característico = 2.797,5 lb·ft/ft = 12,44 kN·m/m
 *
 * O PCA adota ACI 350 (fator sanitário 1,3 × 1,7 fluido / 1,6 solo), diferente da
 * NBR 8681; por isso **comparamos apenas os momentos característicos**, antes dos
 * fatores de majoração. A tolerância de 2% cobre a diferença entre γw = 10 kN/m³
 * do motor e γw = 62,4 pcf = 9,802 kN/m³ do exemplo americano.
 *
 * Para representar as "pressões equivalentes de fluido" do PCA (sem coeficiente K),
 * usa-se φ = 0° ⇒ K0 = Jaky(0°) = 1,0 e bottomThickness = 0.
 */
const PCF = 0.15708746 // kN/m³ por lb/ft³
const FT = 0.3048 // m por ft
const LBFT_PER_FT = 0.0044482216 // kN·m/m por lb·ft/ft

const BASE: BuriedTankInput = {
  a: 30 * FT,
  b: 60 * FT,
  waterHeight: 15 * FT,
  wallHeight: 7 * FT, // trecho enterrado (abaixo do terrapleno)
  wallThickness: 0.2,
  bottomThickness: 0, // NA medido diretamente da base da parede
  groundwaterHeight: 3 * FT,
  soilState: 'repouso',
  gamma: 45 * PCF,
  gammaSat: 95 * PCF,
  phiDeg: 0, // K0 = 1 (pressão lateral equivalente do PCA)
  surcharge: 0,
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

function relErr(actual: number, expected: number): number {
  return Math.abs(actual / expected - 1)
}

describe('confronto com exemplo PCA Rectangular Concrete Tanks (esforços característicos)', () => {
  it('parede cheia, sem reaterro: Mk ≈ 35.437,5 lb·ft/ft = 157,63 kN·m/m', () => {
    const r = designBuriedTank(BASE)
    const expected = 35_437.5 * LBFT_PER_FT
    expect(relErr(r.wall.full.mk, expected)).toBeLessThan(0.02)
    expect(r.k).toBeCloseTo(1, 12)
  })

  it('parede vazia com reaterro e NA a 3 ft: Mk ≈ 2.797,5 lb·ft/ft = 12,44 kN·m/m', () => {
    const r = designBuriedTank(BASE)
    const expected = 2_797.5 * LBFT_PER_FT
    expect(relErr(r.wall.empty.mk, expected)).toBeLessThan(0.02)
  })

  it('o caso vazio com NA alto aumenta o momento externo em relação ao NA na base', () => {
    const base = designBuriedTank({ ...BASE, groundwaterHeight: 0, gammaSat: 45 * PCF })
    const high = designBuriedTank(BASE)
    expect(high.wall.empty.mk).toBeGreaterThan(base.wall.empty.mk)
  })
})
