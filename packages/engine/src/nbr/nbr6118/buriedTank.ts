/**
 * Reservatório retangular enterrado (primeiro passo para piscinas — issue #68/#32).
 *
 * NBR 6118 (flexão §17.2, fissuração §17.3.3.2, estanqueidade §13.4.3 — redação
 * confirmada no MPS/Sanepar 2025 mód. 7 §7, cortante/armadura
 * mínima §19.4.1 / tab. 19.1), NBR 6122:2019 (solo, subpressão e flutuação),
 * NBR 8681 (combinações) e NBR 10339:2018 (piscinas — domínio de aplicação).
 *
 * Premissas declaradas (modelo simplificado, NÃO substitui tabelas de placas):
 *  - PAREDES: faixa vertical em balanço, engastada no fundo, por metro de comprimento.
 *    Despreza o momento horizontal nos cantos e a tração nas paredes ortogonais.
 *  - CASO CHEIO (teste de estanqueidade, sem reaterro): pressão hidrostática interna
 *    triangular, Mk = γw·hw³/6, armadura na face interna.
 *  - CASO VAZIO (em serviço): empuxo externo de solo + sobrecarga + pressão da água
 *    subterrânea, calculado por `lateralThrust` do muro de arrimo. Padrão = repouso
 *    (Jaky K0), porque a parede monolítica pouco se desloca; ativo (Rankine) opcional.
 *  - FLUTUAÇÃO: FS = G_perm / (γw·hNA·A_ext) ≥ 1,10 (critério de projeto — MPS/Sanepar
 *    2025 mód. 7 §14.2; não é exigência normativa ABNT), contando só peso permanente.
 *    O MPS/Sanepar 2025 mód. 7 §12 recomenda ainda janelas de alívio de subpressão na
 *    base das paredes para a fase de obra (falha do rebaixamento).
 *
 * γw = 10 kN/m³; unidades SI (m, kN, kPa).
 */

import { GAMMA_WATER, jakyK0, lateralThrust, rankineKa } from '../../geotech/retainingWall'
import { designBeamFlexure, rhoMin } from './beamDesign'
import { crackWidth } from './cracking'
import { pickSlabBars, pickSlabBarsDetail } from './slabDesign'

export interface BuriedTankInput {
  /** dimensões internas em planta, m */
  a: number
  b: number
  /** lâmina d'água interna, m */
  waterHeight: number
  /** altura da parede acima da face superior do fundo (até a borda livre), m */
  wallHeight: number
  wallThickness: number
  bottomThickness: number
  /** nível do lençol freático acima da face INFERIOR do fundo, m */
  groundwaterHeight: number
  /** estado do empuxo externo: repouso (padrão) ou ativo (Rankine) */
  soilState?: 'repouso' | 'ativo'
  /** peso específico do solo natural acima do NA, kN/m³ */
  gamma: number
  /** peso específico do solo saturado abaixo do NA, kN/m³ */
  gammaSat: number
  /** ângulo de atrito interno do solo, graus */
  phiDeg: number
  /** sobrecarga no terrapleno/deck, kN/m² */
  surcharge: number
  /** inclinação do terrapleno, graus (padrão 0) */
  betaDeg?: number
  /** peso específico do concreto, kN/m³ */
  unitWeight: number
  cover: number
  fck: number
  fcd: number
  fyd: number
  fctm: number
  ecs: number
  es: number
  /** critério de projeto para FS de flutuação (padrão 1,10) */
  minFlotationFS?: number
}

export interface BuriedTankCaseResult {
  /** momento característico no engaste da base, kN·m/m */
  mk: number
  /** momento de cálculo (1,4·Mk), kN·m/m */
  md: number
  /** força lateral resultante na parede, kN/m */
  lateralForce: number
  /** braço da resultante a partir da base, m */
  leverArm: number
  /** armadura vertical na face tracionada, m²/m */
  as: number
  spec: string
  /** armadura horizontal de distribuição/retração, m²/m */
  asHoriz: number
  horizSpec: string
  /** abertura de fissura estimada (ELS-W), m */
  wk: number
  wkLimit: number
  ok: boolean
}

export interface BuriedTankWallResult {
  /** face interna: água, sem reaterro (teste de estanqueidade) */
  full: BuriedTankCaseResult
  /** face externa: vazia em serviço (solo + NA máximo + sobrecarga) */
  empty: BuriedTankCaseResult
  ok: boolean
}

export interface BuriedTankOutput {
  a: number
  b: number
  waterHeight: number
  wallHeight: number
  groundwaterHeight: number
  k: number
  soilState: 'repouso' | 'ativo'
  /** volume útil, m³ */
  volume: number
  /** peso permanente da estrutura (fundo + paredes), kN */
  permanentWeight: number
  /** força de subpressão na base, kN */
  upliftForce: number
  /** FS de flutuação = G_perm / uplift (Infinito sem lençol) */
  flotationFS: number
  minFlotationFS: number
  flotationOk: boolean
  wall: BuriedTankWallResult
  notes: string[]
  ok: boolean
}

/** Projeto de uma face da parede: flexão + estanqueidade com a bitola efetivamente adotada. */
function designFace(
  mk: number,
  lateralForce: number,
  leverArm: number,
  inp: BuriedTankInput,
): BuriedTankCaseResult {
  const t = inp.wallThickness
  const md = 1.4 * mk
  const asMin = Math.max(0.0015, rhoMin(inp.fck / 1000)) * t
  const alphaE = inp.es / inp.ecs
  const wkLimit = 0.2e-3 // estanqueidade — NBR 6118 §13.4 (critério de projeto)

  let phi = 0.01
  let as = asMin
  let wk = 0
  let flexOk = true
  let spec = '-'
  let horizSpec = '-'
  let asHoriz = Math.max(0.0015 * t, 0.2 * as)

  for (let pass = 0; pass < 4; pass++) {
    const d = Math.max(t - inp.cover - phi / 2, 0.5 * t)
    const flex = designBeamFlexure({
      md,
      bw: 1,
      h: t,
      d,
      fcd: inp.fcd,
      fyd: inp.fyd,
      fck: inp.fck,
    })
    flexOk = flex.ok
    const asFlex = Math.max(flex.as, asMin)
    as = asFlex

    // estanqueidade: amplia As até 3× o As de flexão, com a bitola candidata
    for (let iter = 0; iter < 12; iter++) {
      wk = crackWidth({ ms: mk, bw: 1, h: t, d, as, phi, alphaE, es: inp.es, fctm: inp.fctm }).wk
      if (wk <= wkLimit || as > 3 * asFlex) break
      as *= 1.15
    }

    const det = pickSlabBarsDetail(as, t)
    spec = det?.spec ?? '-'
    const nextPhi = det?.phi ?? phi
    asHoriz = Math.max(0.0015 * t, 0.2 * as)
    horizSpec = pickSlabBars(asHoriz, t)
    if (Math.abs(nextPhi - phi) < 1e-9) break
    phi = nextPhi
  }

  // última conferência de wk com a bitola e o As finais
  const d = Math.max(t - inp.cover - phi / 2, 0.5 * t)
  const asFlex = Math.max(
    designBeamFlexure({ md, bw: 1, h: t, d, fcd: inp.fcd, fyd: inp.fyd, fck: inp.fck }).as,
    asMin,
  )
  for (let iter = 0; iter < 12; iter++) {
    wk = crackWidth({ ms: mk, bw: 1, h: t, d, as, phi, alphaE, es: inp.es, fctm: inp.fctm }).wk
    if (wk <= wkLimit || as > 3 * asFlex) break
    as *= 1.15
  }
  const det = pickSlabBarsDetail(as, t)
  spec = det?.spec ?? '-'
  asHoriz = Math.max(0.0015 * t, 0.2 * as)
  horizSpec = pickSlabBars(asHoriz, t)

  return {
    mk,
    md,
    lateralForce,
    leverArm,
    as,
    spec,
    asHoriz,
    horizSpec,
    wk,
    wkLimit,
    ok: flexOk && wk <= wkLimit + 1e-9,
  }
}

export function designBuriedTank(inp: BuriedTankInput): BuriedTankOutput {
  const { a, b, wallHeight: H, wallThickness: t, bottomThickness: tb } = inp
  const soilState = inp.soilState ?? 'repouso'
  const betaDeg = inp.betaDeg ?? 0
  const k = soilState === 'ativo' ? rankineKa(inp.phiDeg, betaDeg) : jakyK0(inp.phiDeg, betaDeg)
  const hw = Math.max(inp.waterHeight, 0)
  const hNA = Math.max(inp.groundwaterHeight, 0)
  // nível da água externa medido a partir da face superior do fundo (base da parede)
  const hwExt = Math.min(Math.max(hNA - tb, 0), H)

  // Caso cheio, sem reaterro: pressão hidrostática interna triangular (face interna)
  const fullMk = (GAMMA_WATER * hw ** 3) / 6
  const fullForce = (GAMMA_WATER * hw ** 2) / 2
  const full = designFace(fullMk, fullForce, hw > 1e-9 ? hw / 3 : 0, inp)

  // Caso vazio: empuxo externo de solo + sobrecarga + água subterrânea (face externa)
  const thrust = lateralThrust({
    height: H,
    waterHeight: hwExt,
    k,
    gamma: inp.gamma,
    gammaSat: inp.gammaSat,
    q: inp.surcharge,
    betaDeg,
  })
  const emptyMk =
    thrust.soil.e * thrust.soil.y + thrust.surcharge.e * thrust.surcharge.y + thrust.water.e * thrust.water.y
  const emptyForce = thrust.soil.h + thrust.surcharge.h + thrust.water.h
  const empty = designFace(emptyMk, emptyForce, emptyForce > 1e-9 ? emptyMk / emptyForce : 0, inp)

  // Peso permanente (fundo + paredes) x subpressão na base (face inferior do fundo)
  const aExt = a + 2 * t
  const bExt = b + 2 * t
  const areaExt = aExt * bExt
  const perimeter = 2 * (a + t + b + t)
  const permanentWeight = inp.unitWeight * (areaExt * tb + perimeter * t * H)
  const upliftForce = GAMMA_WATER * hNA * areaExt
  const flotationFS = upliftForce > 1e-9 ? permanentWeight / upliftForce : Number.POSITIVE_INFINITY
  const minFlotationFS = inp.minFlotationFS ?? 1.1
  const flotationOk = flotationFS >= minFlotationFS

  const notes = [
    'A parede cheia não conta com o alívio do empuxo de terra (a estrutura pode ser enchida antes do reaterro ou o solo escavado depois).',
    'Fundo: o dimensionamento da laje de fundo sob subpressão (flexão inversa) fica para PR posterior; aqui verifica-se apenas a flutuação global (subpressão uniforme sob o fundo todo).',
    'Modelo simplificado (paredes em balanço engastadas no fundo): não contabiliza momento horizontal nos cantos nem tração anular — validar com tabelas de placas para execução.',
    `Empuxo externo: ${soilState === 'ativo' ? 'ativo de Rankine' : 'de repouso (Jaky), padrão para parede monolítica pouco deslocada'}.`,
    'Estanqueidade: wk ≤ 0,2 mm (NBR 6118 §13.4.3 e §17.3.3.2; MPS/Sanepar 2025 mód. 7 §7) com a bitola adotada.',
    `Flutuação: FS ≥ ${minFlotationFS.toFixed(2)} contando apenas peso permanente (critério de projeto — MPS/Sanepar 2025 mód. 7 §14.2, não norma ABNT). Verificar obra com rebaixamento interrompido (NBR 6122).`,
    'Fase de obra (MPS/Sanepar 2025 mód. 7 §12): prever janelas de alívio de subpressão na base das paredes (passagem 40×30 cm com isopor/caixa de madeira, vedada após o reaterro com groute e fita hidroexpansiva) para anular o empuxo caso o rebaixamento falhe.',
    ...(flotationOk
      ? []
      : [
          'FS de flutuação abaixo do critério adotado: prever janela de alívio de subpressão, lastro de concreto/aterro permanente ou ancoragem (NBR 6122; MPS/Sanepar 2025 mód. 7 §§12 e 14.2).',
        ]),
    'Conferir NBR 10339:2018 (piscinas), NBR 6120:2019 (sobrecargas) e NBR 8681 (combinações) antes da execução.',
  ]

  return {
    a,
    b,
    waterHeight: hw,
    wallHeight: H,
    groundwaterHeight: hNA,
    k,
    soilState,
    volume: a * b * hw,
    permanentWeight,
    upliftForce,
    flotationFS,
    minFlotationFS,
    flotationOk,
    wall: { full, empty, ok: full.ok && empty.ok },
    notes,
    ok: full.ok && empty.ok && flotationOk,
  }
}
