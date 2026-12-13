import { designBeamFlexure, rhoMin } from '../nbr/nbr6118/beamDesign'
import { slabShearVrd1 } from '../nbr/nbr6118/ribbedSlab'
import { crackWidth } from '../nbr/nbr6118/cracking'

/**
 * MURO DE ARRIMO À FLEXÃO (perfil em L ou T invertido), por metro de muro.
 *
 * Empuxo no plano vertical que passa pela extremidade do talão (método de
 * Rankine para muros de flexão): o solo sobre o talão trabalha com o muro.
 *  - ativo: Ka de Rankine, com terrapleno inclinado de β (empuxo paralelo ao
 *    terrapleno); repouso: K0 = 1 − sen φ (Jaky), × (1 + sen β) com terrapleno
 *    inclinado (EN 1997-1 §9.5.2);
 *  - sobrecarga q no terrapleno: pressão K·q em toda a altura;
 *  - nível d'água atrás do muro: solo submerso (γsat − γw) abaixo do NA,
 *    pressão hidrostática γw·z e subpressão linear na base (γw·hw no talão,
 *    zero na ponta);
 *  - passivo na frente (Kp de Rankine), só o trecho do dente ou a altura toda,
 *    dividido por um redutor (deslocamento para mobilizá-lo é grande).
 *
 * Estabilidade com valores característicos e fatores de segurança globais
 * (NBR 11682:2009: tombamento ≥ 2,0 · deslizamento ≥ 1,5): a sobrecarga entra
 * no empuxo mas NÃO como peso estabilizante. Tensões na base (NBR 6122:2019
 * §7.6.2): σmáx ≤ σadm e área comprimida ≥ 2/3 da base.
 *
 * Concreto (NBR 6118, γf = 1,4): fuste, ponta, talão e dente como lajes em
 * balanço — flexão (§17.2), armadura mínima (tab. 19.1), cortante sem estribos
 * (§19.4.1) e abertura de fissuras na combinação frequente (§17.3.3.2).
 */

/** peso específico da água, kN/m³ */
export const GAMMA_WATER = 10

/** bitolas usadas nas malhas do muro, m */
export const WALL_BAR_DIAMETERS = [0.0063, 0.008, 0.01, 0.0125, 0.016, 0.02]

export type EarthPressureState = 'ativo' | 'repouso'
/** empuxo passivo na frente: não conta, só na altura do dente, ou altura toda */
export type PassiveMode = 'nao' | 'dente' | 'total'

export interface RetainingWallKey {
  /** altura do dente abaixo da face inferior da base, m */
  depth: number
  /** largura do dente, m */
  width: number
  /** distância da face da frente do dente à extremidade da ponta, m */
  x: number
}

export interface RetainingWallInput {
  /** altura do fuste, do topo da base ao topo do muro (= terra contida), m */
  hStem: number
  /** espessura do fuste, m */
  stemT: number
  /** largura total da base, m */
  baseB: number
  /** comprimento da ponta (lado de fora, oposto ao terrapleno), m */
  toe: number
  /** altura da base, m */
  baseH: number
  key?: RetainingWallKey | null
  /** altura de terra na frente do muro, acima do topo da base, m */
  frontFill: number
  /** peso específico natural e saturado do solo, kN/m³ */
  gammaSoil: number
  gammaSat: number
  /** ângulo de atrito do terrapleno, graus */
  phiDeg: number
  /** inclinação do terrapleno com a horizontal, graus */
  betaDeg: number
  /** sobrecarga no terrapleno, kN/m² */
  q: number
  state: EarthPressureState
  /** altura do nível d'água atrás do muro, acima da face inferior da base, m (0 = drenado) */
  waterHeight: number
  /** ângulo de atrito do solo de apoio (passivo), graus */
  phiBaseDeg: number
  /** coeficiente de atrito base–solo (tan δ) */
  mu: number
  /** tensão admissível do solo de apoio, kPa */
  sigmaAdm: number
  passive: PassiveMode
  /** divisor do empuxo passivo (≥ 1) */
  passiveReduction: number
  fsOverturnMin: number
  fsSlidingMin: number
  concreteUnitWeight: number
  cover: number
  fck: number
  fcd: number
  fctd: number
  fctm: number
  fyd: number
  /** módulos do aço e do concreto (secante), kPa */
  es: number
  ecs: number
  /** ψ1 da sobrecarga (combinação frequente) */
  psi1: number
  /** abertura limite de fissuras, m */
  wkLimit: number
  /** coeficiente de ponderação das ações no ELU (1,4) */
  gammaF: number
}

/** parcela do empuxo num plano vertical: resultante, componentes e braço */
export interface ThrustPart {
  /** resultante na direção do empuxo, kN/m */
  e: number
  /** componente horizontal, kN/m */
  h: number
  /** componente vertical (para baixo), kN/m */
  v: number
  /** altura do ponto de aplicação acima do pé do plano, m */
  y: number
}

export interface LateralThrust {
  soil: ThrustPart
  surcharge: ThrustPart
  water: ThrustPart
  /** pressões horizontais ao longo da profundidade z (a partir do topo), kPa */
  diagram: { z: number; soil: number; surcharge: number; water: number }[]
}

/** linha do quadro de forças da verificação de estabilidade */
export interface WallForceRow {
  label: string
  /** vertical, positivo para baixo, kN/m */
  v: number
  /** horizontal, positivo empurrando o muro para fora, kN/m */
  h: number
  /** braço em relação à extremidade da ponta: x (forças verticais) ou y (horizontais), m */
  arm: number
  /** momento em relação à ponta: positivo = estabilizante, kN·m/m */
  m: number
}

/** tensões na base para um caso de carga */
export interface BasePressure {
  /** resultante vertical, kN/m */
  n: number
  /** distância da resultante à extremidade da ponta, m */
  xr: number
  /** excentricidade em relação ao meio da base (positiva para a ponta), m */
  e: number
  insideKern: boolean
  /** tensão na ponta e no talão, kPa */
  sigmaToe: number
  sigmaHeel: number
  /** trecho comprimido da base: início (a partir da ponta) e comprimento, m */
  x0: number
  contact: number
}

/** dimensionamento de uma seção em balanço (por metro) */
export interface WallSectionDesign {
  /** espessura da peça na seção, m */
  t: number
  /** momento característico e de cálculo, kN·m/m */
  mk: number
  md: number
  /** cortante característico e de cálculo, kN/m */
  vk: number
  vd: number
  d: number
  /** x/d */
  xd: number
  asCalc: number
  asMin: number
  /** armadura exigida (flexão, mínima ou fissuração), m²/m */
  as: number
  phi: number
  spacing: number
  asProv: number
  spec: string
  flexOk: boolean
  vrd1: number
  shearOk: boolean
  /** momento de serviço (combinação frequente) e abertura de fissuras */
  ms: number
  wk: number
  wkOk: boolean
  governs: 'flexao' | 'minima' | 'fissuracao'
  ok: boolean
}

/** malha secundária ou construtiva */
export interface WallMesh {
  as: number
  phi: number
  spacing: number
  spec: string
}

export interface RetainingWallOutput {
  /** geometria coerente (talão ≥ 0, dente dentro da base, β ≤ φ) */
  valid: boolean
  /** comprimento do talão, m */
  heel: number
  ka: number
  k0: number
  kp: number
  /** coeficiente adotado no terrapleno (ka ou k0) */
  k: number
  /** altura do plano de empuxo (extremidade do talão), m */
  planeHeight: number
  /** empuxo no plano do talão (estabilidade) */
  thrust: LateralThrust
  /** empuxo horizontal total e componente vertical, kN/m */
  eh: number
  ev: number
  /** subpressão na base, kN/m */
  uplift: number
  /** quadro de forças da estabilidade (sem o peso da sobrecarga) */
  forces: WallForceRow[]
  sumV: number
  mResist: number
  mOverturn: number
  fsOverturn: number
  /** atrito na base e passivo já reduzido, kN/m */
  friction: number
  passiveFull: number
  passiveUsed: number
  fsSliding: number
  /** tensões na base: sem e com o peso da sobrecarga sobre o talão */
  bearing: { semSobrecarga: BasePressure; comSobrecarga: BasePressure }
  sigmaMax: number
  sigmaMin: number
  /** maior excentricidade e menor fração comprimida da base */
  eccentricity: number
  insideKern: boolean
  contactRatio: number
  /** empuxo sobre o fuste (dimensionamento) */
  stemThrust: LateralThrust
  stem: WallSectionDesign
  /** talão: armadura em cima (mk > 0) */
  heelDesign: WallSectionDesign
  /** ponta: armadura embaixo */
  toeDesign: WallSectionDesign
  keyDesign: WallSectionDesign | null
  /** fuste: horizontal na face do terrapleno; malha construtiva na face externa */
  stemDist: WallMesh
  stemFront: WallMesh
  /** base: longitudinais em cima e embaixo */
  baseTopDist: WallMesh
  baseBottomDist: WallMesh
  status: 'ok' | 'atencao' | 'falha'
  notes: string[]
}

const rad = (deg: number): number => (deg * Math.PI) / 180

/** Ka de Rankine; com terrapleno inclinado de β a pressão é paralela a ele (β ≤ φ) */
export function rankineKa(phiDeg: number, betaDeg = 0): number {
  const phi = rad(phiDeg)
  const beta = rad(Math.max(betaDeg, 0))
  if (beta < 1e-9) return Math.tan(Math.PI / 4 - phi / 2) ** 2
  const cb = Math.cos(beta)
  const root = Math.sqrt(Math.max(cb * cb - Math.cos(phi) ** 2, 0))
  return (cb * (cb - root)) / (cb + root)
}

/** Kp de Rankine (terreno horizontal na frente do muro) */
export function rankineKp(phiDeg: number): number {
  return Math.tan(Math.PI / 4 + rad(phiDeg) / 2) ** 2
}

/** K0 de Jaky; terrapleno inclinado: K0·(1 + sen β) — EN 1997-1 §9.5.2 */
export function jakyK0(phiDeg: number, betaDeg = 0): number {
  return (1 - Math.sin(rad(phiDeg))) * (1 + Math.sin(rad(Math.max(betaDeg, 0))))
}

/**
 * Empuxo num plano vertical de altura `height`, com o NA a `waterHeight` do pé.
 * Tensão vertical efetiva: q + γ·z acima do NA e γ' = γsat − γw abaixo dele.
 */
export function lateralThrust(p: {
  height: number
  waterHeight: number
  k: number
  gamma: number
  gammaSat: number
  q: number
  betaDeg: number
}): LateralThrust {
  const H = Math.max(p.height, 0)
  const hw = Math.min(Math.max(p.waterHeight, 0), H)
  const zw = H - hw
  const gSub = Math.max(p.gammaSat - GAMMA_WATER, 0)
  const cb = Math.cos(rad(p.betaDeg))
  const sb = Math.sin(rad(p.betaDeg))
  // solo: triângulo até o NA + retângulo e triângulo submerso abaixo dele
  const a1 = (p.k * p.gamma * zw * zw) / 2
  const a2 = p.k * p.gamma * zw * hw
  const a3 = (p.k * gSub * hw * hw) / 2
  const eSoil = a1 + a2 + a3
  const mSoil = a1 * (hw + zw / 3) + a2 * (hw / 2) + a3 * (hw / 3)
  const eQ = p.k * p.q * H
  const eW = (GAMMA_WATER * hw * hw) / 2
  const part = (e: number, y: number, inclined: boolean): ThrustPart => ({
    e,
    h: inclined ? e * cb : e,
    v: inclined ? e * sb : 0,
    y,
  })
  const pAt = (z: number) => ({
    z,
    soil: p.k * (p.gamma * Math.min(z, zw) + gSub * Math.max(z - zw, 0)) * cb,
    surcharge: p.k * p.q * cb,
    water: GAMMA_WATER * Math.max(z - zw, 0),
  })
  const zs = hw > 1e-9 && zw > 1e-9 ? [0, zw, H] : [0, H]
  return {
    soil: part(eSoil, eSoil > 1e-12 ? mSoil / eSoil : H / 3, true),
    surcharge: part(eQ, H / 2, true),
    water: part(eW, hw / 3, false),
    diagram: zs.map(pAt),
  }
}

/** tensões lineares na base para a resultante N aplicada a xr da ponta */
export function basePressure(n: number, xr: number, b: number): BasePressure {
  const e = b / 2 - xr
  if (n <= 1e-9 || xr <= 1e-6 || xr >= b - 1e-6) {
    // resultante fora da base (ou tração): sem equilíbrio possível
    return { n, xr, e, insideKern: false, sigmaToe: Infinity, sigmaHeel: 0, x0: 0, contact: 0 }
  }
  if (Math.abs(e) <= b / 6 + 1e-9) {
    return {
      n,
      xr,
      e,
      insideKern: true,
      sigmaToe: (n / b) * (1 + (6 * e) / b),
      sigmaHeel: (n / b) * (1 - (6 * e) / b),
      x0: 0,
      contact: b,
    }
  }
  if (e > 0) {
    const c = 3 * xr
    return { n, xr, e, insideKern: false, sigmaToe: (2 * n) / c, sigmaHeel: 0, x0: 0, contact: c }
  }
  const c = 3 * (b - xr)
  return { n, xr, e, insideKern: false, sigmaToe: 0, sigmaHeel: (2 * n) / c, x0: b - c, contact: c }
}

/** tensão de contato no ponto x (a partir da ponta) */
function sigmaAt(bp: BasePressure, b: number, x: number): number {
  if (bp.contact <= 1e-9 || !Number.isFinite(bp.sigmaToe)) return 0
  if (x < bp.x0 - 1e-12 || x > bp.x0 + bp.contact + 1e-12) return 0
  if (bp.insideKern) return bp.sigmaToe + ((bp.sigmaHeel - bp.sigmaToe) * x) / b
  if (bp.sigmaHeel === 0) return bp.sigmaToe * (1 - x / bp.contact)
  return (bp.sigmaHeel * (x - bp.x0)) / bp.contact
}

/** resultante e momento (em relação a `about`) de uma carga linear entre xa e xb */
function linearLoad(fa: number, fb: number, xa: number, xb: number, about: number): { f: number; m: number } {
  const L = xb - xa
  if (L <= 1e-12) return { f: 0, m: 0 }
  const f = ((fa + fb) / 2) * L
  if (Math.abs(fa + fb) < 1e-12) return { f: 0, m: 0 }
  const xc = xa + (L * (fa + 2 * fb)) / (3 * (fa + fb))
  return { f, m: f * (xc - about) }
}

/** reação do solo (tensão de contato) entre xa e xb */
function soilReaction(bp: BasePressure, b: number, xa: number, xb: number, about: number): { f: number; m: number } {
  const lo = Math.max(xa, bp.x0)
  const hi = Math.min(xb, bp.x0 + bp.contact)
  if (hi <= lo) return { f: 0, m: 0 }
  return linearLoad(sigmaAt(bp, b, lo), sigmaAt(bp, b, hi), lo, hi, about)
}

const fmtPhi = (phi: number): string => {
  const mm = Math.round(phi * 10000) / 10
  return mm % 1 === 0 ? mm.toFixed(0) : String(mm)
}

/**
 * Malha por metro: a menor bitola com passo ≥ 10 cm (prático de montar);
 * passo máximo = mín(2·t; 20 cm) — NBR 6118 §20.1 — em centímetros inteiros.
 */
export function pickWallBars(as: number, t: number): { phi: number; spacing: number; spec: string; ok: boolean } {
  const sMax = Math.min(2 * t, 0.2)
  const cm = (s: number) => Math.floor(s * 100 + 1e-9) / 100
  const area = (phi: number) => (Math.PI * phi * phi) / 4
  const need = Math.max(as, 1e-9)
  for (const phi of WALL_BAR_DIAMETERS) {
    const s = cm(Math.min(area(phi) / need, sMax))
    if (s >= 0.1) return { phi, spacing: s, spec: `φ${fmtPhi(phi)} c/ ${Math.round(s * 100)}`, ok: true }
  }
  const phi = WALL_BAR_DIAMETERS[WALL_BAR_DIAMETERS.length - 1]
  const s = cm(area(phi) / need)
  if (s >= 0.075) return { phi, spacing: s, spec: `φ${fmtPhi(phi)} c/ ${Math.round(s * 100)}`, ok: true }
  const sMin = Math.max(s, 0.05)
  return { phi, spacing: sMin, spec: `φ${fmtPhi(phi)} c/ ${Math.round(sMin * 100)} (aumentar a espessura)`, ok: false }
}

const meshOf = (as: number, t: number): WallMesh => {
  const p = pickWallBars(as, t)
  return { as, phi: p.phi, spacing: p.spacing, spec: p.spec }
}

/** armadura secundária de laje armada numa direção — NBR 6118 tab. 19.1 */
export function secondarySteel(asMain: number, t: number, fck: number): number {
  return Math.max(0.2 * asMain, 0.9e-4, 0.5 * rhoMin(fck / 1000) * t)
}

/** seção em balanço por metro: flexão, mínima, fissuração e cortante */
function designSection(
  inp: RetainingWallInput,
  t: number,
  mk: number,
  vk: number,
  ms: number,
): WallSectionDesign {
  const m = Math.abs(mk)
  const md = inp.gammaF * m
  const vd = inp.gammaF * Math.abs(vk)
  const asMin = rhoMin(inp.fck / 1000) * t
  let phi = 0.01
  let d = t - inp.cover - phi / 2
  let asCalc = 0
  let xd = 0
  let flexOk = true
  let as = asMin
  let pick = pickWallBars(as, t)
  let governs: WallSectionDesign['governs'] = 'minima'
  const flex = () => {
    d = Math.max(t - inp.cover - phi / 2, 0.4 * t)
    const f = designBeamFlexure({ md, bw: 1, h: t, d, fcd: inp.fcd, fyd: inp.fyd, fck: inp.fck })
    asCalc = f.as
    xd = f.xd
    flexOk = f.ok
  }
  for (let it = 0; it < 3; it++) {
    flex()
    as = Math.max(asCalc, asMin)
    governs = asCalc > asMin ? 'flexao' : 'minima'
    pick = pickWallBars(as, t)
    if (Math.abs(pick.phi - phi) < 1e-9) break
    phi = pick.phi
  }
  const provided = () => (Math.PI * pick.phi * pick.phi) / 4 / pick.spacing
  // fissuração (§17.3.3.2): aumenta a armadura até wk ≤ limite
  const msAbs = Math.abs(ms)
  const wkOf = () =>
    crackWidth({
      ms: msAbs,
      bw: 1,
      h: t,
      d: Math.max(t - inp.cover - pick.phi / 2, 0.4 * t),
      as: provided(),
      phi: pick.phi,
      alphaE: inp.es / inp.ecs,
      es: inp.es,
      fctm: inp.fctm,
    }).wk
  let wk = msAbs > 1e-6 ? wkOf() : 0
  for (let it = 0; it < 80 && wk > inp.wkLimit + 1e-9 && pick.ok; it++) {
    as *= 1.05
    governs = 'fissuracao'
    pick = pickWallBars(as, t)
    wk = wkOf()
  }
  phi = pick.phi
  flex()
  // bitola maior reduz d: garante que o adotado cobre a flexão recalculada
  if (Math.max(asCalc, asMin) > as) {
    as = Math.max(asCalc, asMin)
    pick = pickWallBars(as, t)
  }
  const asProv = provided()
  const vrd1 = slabShearVrd1(1, d, inp.fctd, asProv / d)
  const shearOk = vd <= vrd1 + 1e-9
  const wkOk = wk <= inp.wkLimit + 1e-9
  return {
    t,
    mk,
    md,
    vk,
    vd,
    d,
    xd,
    asCalc,
    asMin,
    as,
    phi: pick.phi,
    spacing: pick.spacing,
    asProv,
    spec: pick.spec,
    flexOk,
    vrd1,
    shearOk,
    ms,
    wk,
    wkOk,
    governs,
    ok: flexOk && shearOk && wkOk && pick.ok,
  }
}

/** pré-dimensionamento usual de muro de flexão a partir da altura do fuste */
export function suggestRetainingGeometry(hStem: number): {
  stemT: number
  baseB: number
  toe: number
  baseH: number
} {
  const r5 = (v: number) => Math.ceil(v * 20 - 1e-9) / 20
  const baseH = Math.max(0.25, r5(hStem / 10))
  const H = hStem + baseH
  const stemT = Math.max(0.2, r5(H / 12))
  const baseB = Math.max(1, r5(0.6 * H))
  const toe = r5(baseB / 3)
  return { stemT, baseB, toe, baseH }
}

/**
 * Menor base (de 5 em 5 cm) que atende tombamento, deslizamento e tensões no
 * solo, mantidos o fuste, a altura da base e o dente; a ponta fica com a fração
 * da base que dá a menor largura. null = não fecha nem com base de 2·H.
 */
export function sizeRetainingBase(inp: RetainingWallInput): { baseB: number; toe: number } | null {
  const H = inp.hStem + inp.baseH
  const r5 = (v: number) => Math.round(v * 20) / 20
  // além dos fatores de segurança, mantém a resultante no terço central
  const stable = (o: RetainingWallOutput) =>
    o.valid &&
    o.insideKern &&
    o.fsOverturn >= inp.fsOverturnMin &&
    o.fsSliding >= inp.fsSlidingMin &&
    Number.isFinite(o.sigmaMax) &&
    o.sigmaMax <= inp.sigmaAdm &&
    o.contactRatio >= 2 / 3
  for (let b = Math.max(r5(0.4 * H), r5(inp.stemT + 0.3)); b <= 2 * H + 1e-9; b = r5(b + 0.05)) {
    for (const frac of [1 / 3, 0.25, 0.4, 0.15, 0.5, 0]) {
      const toe = Math.min(r5(frac * b), Math.max(r5(b - inp.stemT), 0))
      const key = inp.key ? { ...inp.key, x: Math.min(inp.key.x, Math.max(b - inp.key.width, 0)) } : inp.key
      if (stable(designRetainingWall({ ...inp, baseB: b, toe, key }))) return { baseB: b, toe }
    }
  }
  return null
}

export function designRetainingWall(inp: RetainingWallInput): RetainingWallOutput {
  const notes: string[] = []
  const B = inp.baseB
  const heel = B - inp.toe - inp.stemT
  const key = inp.key && inp.key.depth > 1e-6 && inp.key.width > 1e-6 ? inp.key : null
  const beta = Math.max(inp.betaDeg, 0)
  let valid = true
  if (heel < -1e-9 || inp.toe < -1e-9) {
    valid = false
    notes.push('Geometria inválida: ponta + fuste maior que a base.')
  }
  if (key && (key.x < -1e-9 || key.x + key.width > B + 1e-9)) {
    valid = false
    notes.push('Dente fora da base: rever a posição ou a largura.')
  }
  if (beta > inp.phiDeg + 1e-9) {
    valid = false
    notes.push(
      `Terrapleno mais inclinado (${beta.toFixed(0)}°) que o ângulo de atrito (${inp.phiDeg.toFixed(0)}°): o talude não é estável por si — rever.`,
    )
  }
  const betaCalc = Math.min(beta, inp.phiDeg)
  const hl = Math.max(heel, 0)
  const gc = inp.concreteUnitWeight
  const ka = rankineKa(inp.phiDeg, betaCalc)
  const k0 = jakyK0(inp.phiDeg, betaCalc)
  const kp = rankineKp(inp.phiBaseDeg)
  const k = inp.state === 'repouso' ? k0 : ka
  const tanB = Math.tan(rad(betaCalc))

  // ---- empuxo no plano do talão ----
  const planeHeight = inp.hStem + inp.baseH + hl * tanB
  const hw = Math.min(Math.max(inp.waterHeight, 0), inp.hStem + inp.baseH)
  const soilP = { k, gamma: inp.gammaSoil, gammaSat: inp.gammaSat, q: inp.q, betaDeg: betaCalc }
  const thrust = lateralThrust({ height: planeHeight, waterHeight: hw, ...soilP })
  const eh = thrust.soil.h + thrust.surcharge.h + thrust.water.h
  const ev = thrust.soil.v + thrust.surcharge.v
  const uplift = (GAMMA_WATER * hw * B) / 2

  // ---- pesos (por metro) e braços em relação à extremidade da ponta ----
  const hwStem = Math.min(Math.max(hw - inp.baseH, 0), inp.hStem)
  const xBack = inp.toe + inp.stemT
  const wSoilRect = hl * (inp.gammaSoil * (inp.hStem - hwStem) + inp.gammaSat * hwStem)
  const wSoilTri = (inp.gammaSoil * hl * hl * tanB) / 2
  const forces: WallForceRow[] = []
  const addV = (label: string, v: number, x: number) => {
    if (Math.abs(v) > 1e-9) forces.push({ label, v, h: 0, arm: x, m: v * x })
  }
  const addH = (label: string, h: number, y: number) => {
    if (Math.abs(h) > 1e-9) forces.push({ label, v: 0, h, arm: y, m: -h * y })
  }
  addV('Fuste', inp.stemT * inp.hStem * gc, inp.toe + inp.stemT / 2)
  addV('Base', B * inp.baseH * gc, B / 2)
  if (key) addV('Dente', key.width * key.depth * gc, key.x + key.width / 2)
  addV('Solo sobre o talão', wSoilRect, xBack + hl / 2)
  addV('Solo sobre o talão (cunha do talude)', wSoilTri, xBack + (2 * hl) / 3)
  addV('Componente vertical do empuxo', ev, B)
  addV('Subpressão', -uplift, (2 * B) / 3)
  addH('Empuxo do solo', thrust.soil.h, thrust.soil.y)
  addH('Empuxo da sobrecarga', thrust.surcharge.h, thrust.surcharge.y)
  addH('Pressão de água', thrust.water.h, thrust.water.y)

  const sumV = forces.reduce((s, f) => s + f.v, 0)
  // subpressão do lado desestabilizante (como os empuxos)
  const mResist = forces.reduce((s, f) => s + (f.m > 0 ? f.m : 0), 0)
  const mOverturn = forces.reduce((s, f) => s + (f.m < 0 ? -f.m : 0), 0)
  const fsOverturn = mOverturn > 1e-9 ? mResist / mOverturn : Infinity

  // ---- deslizamento ----
  const d0 = Math.max(inp.frontFill, 0) + inp.baseH
  const hk = key ? key.depth : 0
  const passiveFull =
    inp.passive === 'total'
      ? (kp * inp.gammaSoil * (d0 + hk) ** 2) / 2
      : inp.passive === 'dente' && key
        ? (kp * inp.gammaSoil * ((d0 + hk) ** 2 - d0 ** 2)) / 2
        : 0
  const red = Math.max(inp.passiveReduction, 1)
  const passiveUsed = passiveFull / red
  const friction = inp.mu * Math.max(sumV, 0)
  const fsSliding = eh > 1e-9 ? (friction + passiveUsed) / eh : Infinity

  // ---- tensões na base: sem e com o peso da sobrecarga no talão ----
  const mNet = mResist - mOverturn
  const semSobrecarga = basePressure(sumV, sumV > 1e-9 ? mNet / sumV : 0, B)
  const wQ = inp.q * hl
  const nQ = sumV + wQ
  const comSobrecarga = basePressure(nQ, nQ > 1e-9 ? (mNet + wQ * (xBack + hl / 2)) / nQ : 0, B)
  const cases = [semSobrecarga, comSobrecarga]
  const sigmaMax = Math.max(...cases.map((c) => Math.max(c.sigmaToe, c.sigmaHeel)))
  const sigmaMin = Math.min(...cases.map((c) => Math.min(c.sigmaToe, c.sigmaHeel)))
  const worstE = cases.reduce((a, c) => (Math.abs(c.e) > Math.abs(a.e) ? c : a))
  const insideKern = cases.every((c) => c.insideKern)
  const contactRatio = Math.min(...cases.map((c) => c.contact / B))

  // ---- fuste: empuxo sobre a face do terrapleno, do topo ao pé do fuste ----
  const stemThrust = lateralThrust({ height: inp.hStem, waterHeight: hwStem, ...soilP })
  const st = stemThrust
  const mgStem = st.soil.h * st.soil.y + st.water.h * st.water.y
  const mqStem = st.surcharge.h * st.surcharge.y
  const stem = designSection(
    inp,
    inp.stemT,
    mgStem + mqStem,
    st.soil.h + st.surcharge.h + st.water.h,
    mgStem + inp.psi1 * mqStem,
  )

  // ---- base: ponta (tração embaixo) e talão (tração em cima) ----
  const uAt = (x: number) => (GAMMA_WATER * hw * x) / B
  const baseSection = (bp: BasePressure, withQ: boolean) => {
    // ponta: reação do solo e subpressão para cima, peso próprio para baixo
    const rT = soilReaction(bp, B, 0, inp.toe, inp.toe)
    const uT = linearLoad(uAt(0), uAt(inp.toe), 0, inp.toe, inp.toe)
    const wT = gc * inp.baseH * inp.toe
    const toeM = -(rT.m + uT.m) - (wT * inp.toe) / 2
    const toeV = rT.f + uT.f - wT
    // talão: solo, sobrecarga, peso próprio e componente vertical do empuxo
    // para baixo; reação do solo e subpressão para cima
    const down =
      (wSoilRect + gc * inp.baseH * hl + (withQ ? wQ : 0)) * (hl / 2) + wSoilTri * ((2 * hl) / 3) + ev * hl
    const downF = wSoilRect + gc * inp.baseH * hl + (withQ ? wQ : 0) + wSoilTri + ev
    const rH = soilReaction(bp, B, xBack, B, xBack)
    const uH = linearLoad(uAt(xBack), uAt(B), xBack, B, xBack)
    return { toeM, toeV, heelM: down - rH.m - uH.m, heelV: downF - rH.f - uH.f }
  }
  const sA = baseSection(semSobrecarga, false)
  const sB = baseSection(comSobrecarga, true)
  const pickAbs = (a: number, b: number) => (Math.abs(a) >= Math.abs(b) ? a : b)
  const toeM = Math.max(sA.toeM, sB.toeM, 0)
  const toeV = pickAbs(sA.toeV, sB.toeV)
  const heelTop = Math.max(sA.heelM, sB.heelM, 0)
  const heelBottom = Math.max(-sA.heelM, -sB.heelM, 0)
  const heelV = pickAbs(sA.heelV, sB.heelV)
  // serviço na base: momento característico (a favor da segurança)
  const heelDesign = designSection(inp, inp.baseH, heelTop, heelV, heelTop)
  const toeDesign = designSection(inp, inp.baseH, Math.max(toeM, heelBottom), toeV, Math.max(toeM, heelBottom))
  if (heelBottom > toeM + 1e-6 && heelBottom > 0.5) {
    notes.push(
      'Talão com tração na face inferior (reação do solo maior que o peso sobre ele): a armadura de baixo da base cobre esse momento.',
    )
  }

  // ---- dente: balanço para baixo sob o passivo que ele mobiliza ----
  let keyDesign: WallSectionDesign | null = null
  if (key) {
    const pTop = kp * inp.gammaSoil * d0
    const pBot = kp * inp.gammaSoil * (d0 + hk)
    const share = inp.passive === 'nao' ? 0 : 1 / red
    const f = ((pTop + pBot) / 2) * hk * share
    const arm = pTop + pBot > 1e-12 ? (hk * (pTop + 2 * pBot)) / (3 * (pTop + pBot)) : hk / 2
    keyDesign = designSection(inp, key.width, f * arm, f, f * arm)
  }

  const stemDistAs = secondarySteel(stem.asProv, inp.stemT, inp.fck)
  const stemFrontAs = secondarySteel(0, inp.stemT, inp.fck)
  const out: RetainingWallOutput = {
    valid,
    heel,
    ka,
    k0,
    kp,
    k,
    planeHeight,
    thrust,
    eh,
    ev,
    uplift,
    forces,
    sumV,
    mResist,
    mOverturn,
    fsOverturn,
    friction,
    passiveFull,
    passiveUsed,
    fsSliding,
    bearing: { semSobrecarga, comSobrecarga },
    sigmaMax,
    sigmaMin,
    eccentricity: worstE.e,
    insideKern,
    contactRatio,
    stemThrust,
    stem,
    heelDesign,
    toeDesign,
    keyDesign,
    stemDist: meshOf(stemDistAs, inp.stemT),
    stemFront: meshOf(stemFrontAs, inp.stemT),
    baseTopDist: meshOf(secondarySteel(heelDesign.asProv, inp.baseH, inp.fck), inp.baseH),
    baseBottomDist: meshOf(secondarySteel(toeDesign.asProv, inp.baseH, inp.fck), inp.baseH),
    status: 'ok',
    notes,
  }

  // ---- situação ----
  const f2 = (v: number) => (Number.isFinite(v) ? v.toFixed(2).replace('.', ',') : '∞')
  let falha = !valid
  let atencao = false
  if (fsOverturn < inp.fsOverturnMin - 1e-9) {
    falha = true
    notes.push(
      `Tombamento: FS = ${f2(fsOverturn)} < ${f2(inp.fsOverturnMin)} — aumentar a base (o talão é o que mais ajuda).`,
    )
  }
  if (fsSliding < inp.fsSlidingMin - 1e-9) {
    falha = true
    notes.push(
      `Deslizamento: FS = ${f2(fsSliding)} < ${f2(inp.fsSlidingMin)} — aumentar a base ou prever dente${key && inp.passive === 'nao' ? ' (o dente só conta com o passivo ligado)' : ''}.`,
    )
  }
  if (!Number.isFinite(sigmaMax) || contactRatio < 2 / 3 - 1e-9) {
    falha = true
    notes.push(
      'Base com menos de 2/3 da largura comprimida (NBR 6122 §7.6.2): a resultante está perto demais da borda — aumentar a base.',
    )
  } else if (sigmaMax > inp.sigmaAdm + 1e-9) {
    falha = true
    notes.push(
      `Tensão na base: σmáx = ${sigmaMax.toFixed(0)} kPa > σadm = ${inp.sigmaAdm.toFixed(0)} kPa — aumentar a base ou a ponta.`,
    )
  } else if (!insideKern) {
    atencao = true
    notes.push('Resultante fora do terço central: parte da base descola do solo (ainda ≥ 2/3 comprimida).')
  }
  const parts: [string, WallSectionDesign | null, string][] = [
    ['Fuste', stem, 'a espessura do fuste'],
    ['Talão', heelDesign, 'a altura da base'],
    ['Ponta', toeDesign, 'a altura da base'],
    ['Dente', keyDesign, 'a largura do dente'],
  ]
  for (const [name, s, what] of parts) {
    if (!s) continue
    if (!s.flexOk) {
      falha = true
      notes.push(`${name}: seção insuficiente à flexão (x/d > 0,45) — aumentar ${what}.`)
    }
    if (!s.shearOk) {
      falha = true
      notes.push(
        `${name}: VSd = ${s.vd.toFixed(1)} kN/m > VRd1 = ${s.vrd1.toFixed(1)} kN/m (§19.4.1) — aumentar ${what}.`,
      )
    }
    if (!s.wkOk) {
      falha = true
      notes.push(`${name}: abertura de fissuras acima do limite mesmo com a armadura adensada — aumentar ${what}.`)
    } else if (s.governs === 'fissuracao') {
      notes.push(`${name}: armadura aumentada para limitar a abertura de fissuras (§17.3.3.2).`)
    }
  }
  if (hw > 1e-6) {
    notes.push(
      `Nível d'água a ${f2(hw)} m da face inferior da base: solo submerso, pressão hidrostática e subpressão considerados.`,
    )
  } else {
    notes.push(
      'Empuxo calculado SEM pressão de água: o muro depende da drenagem (barbacãs e colchão drenante junto ao fuste). Se a drenagem não puder ser garantida, informar o nível d’água.',
    )
  }
  if (inp.q < 20 - 1e-9) {
    notes.push(
      `Sobrecarga de ${f2(inp.q)} kN/m² no terrapleno: a NBR 11682 pede no mínimo 20 kN/m², e valor menor precisa ser justificado no projeto.`,
    )
  }
  if (inp.passive !== 'nao' && passiveFull > 0) {
    notes.push(
      `Empuxo passivo ${inp.passive === 'dente' ? 'só na altura do dente' : 'em toda a altura enterrada'}, dividido por ${f2(red)}: o solo da frente não pode ser escavado.`,
    )
  }
  out.status = falha ? 'falha' : atencao ? 'atencao' : 'ok'
  return out
}
