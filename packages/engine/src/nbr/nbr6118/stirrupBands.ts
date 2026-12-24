/**
 * Estribos de vigas: passo uniforme no vão ou variável por faixas (issue #38).
 *
 * NBR 6118:2023 — modelo I (§17.4.2.2), θ = 45°:
 *   Asw/s = (Vd − Vc)/(0,9·d·fywd) ≥ (Asw/s)mín = 0,2·(fctm/fywk)·bw (§17.4.1.1.1)
 *   torção (§17.5.1.6): mais A90/s em cada ramo externo, somado ao cortante
 *   passo máximo (§18.3.3.2): 0,6·d ≤ 30 cm se Vd ≤ 0,67·VRd2; senão 0,3·d ≤ 20 cm
 *   bitola do estribo (§18.3.3.2): 5 mm ≤ φt ≤ bw/10
 *
 * A norma não diz em quantas faixas dividir o vão — isso é critério de
 * detalhamento. A divisão inicial segue o que o usuário pediu, igual ao
 * critério K36 = 1 do TQS-Vigas: três faixas; duas se o vão livre tem de
 * 1,50 m a 2,50 m; uma se tem menos de 1,50 m. Cada faixa é dimensionada com
 * o maior cortante e a maior torção da envoltória dentro dela, e faixas
 * vizinhas que saem com o mesmo estribo (ou quase) são reunidas.
 *
 * Unidades: m, kN, kN·m, kPa, m²/m.
 */

export type StirrupLayout = 'uniforme' | 'faixas'

/** bitolas de estribo, m — a menor que resolve com passo prático é a adotada */
export const STIRRUP_DIAMETERS = [0.005, 0.0063, 0.008, 0.01]
/** passo abaixo do qual o programa prefere a bitola seguinte, m (critério de execução) */
export const STIRRUP_PRACTICAL_SPACING = 0.1
/** menor passo que o programa adota, m */
export const STIRRUP_MIN_SPACING = 0.05
/** faixas vizinhas com passos até esta diferença viram um trecho só, m */
export const STIRRUP_MERGE_TOL = 0.02

const EPS = 1e-9

/** passo máximo dos estribos (§18.3.3.2) para o cortante do trecho */
export function stirrupMaxSpacing(vd: number, vrd2: number, d: number): number {
  return vd <= 0.67 * vrd2 ? Math.min(0.6 * d, 0.3) : Math.min(0.3 * d, 0.2)
}

/** Asw/s necessário no trecho (modelo I): cortante (≥ mínimo) + torção, m²/m */
export function stirrupRequired(
  vd: number,
  vc: number,
  d: number,
  fywd: number,
  aswSMin: number,
  torsionA90S: number,
): { shear: number; torsion: number } {
  return {
    shear: Math.max(aswSMin, Math.max(0, vd - vc) / (0.9 * d * fywd)),
    torsion: 2 * torsionA90S,
  }
}

/** número de faixas da divisão inicial, pelo vão livre (face a face dos apoios) */
export function stirrupBandCount(clearSpan: number): 1 | 2 | 3 {
  if (clearSpan < 1.5 - EPS) return 1
  if (clearSpan <= 2.5 + EPS) return 2
  return 3
}

const round5 = (v: number): number => Math.round(v / 0.05 - 1e-9) * 0.05
const roundCm = (v: number): number => Math.round(v * 100) / 100

/**
 * Limites das faixas ao longo do vão (0 … L, do eixo de um apoio ao do outro).
 * `a0` e `a1` são as distâncias do início e do fim do vão à face do apoio: a
 * divisão é feita no vão livre, em partes iguais (a faixa de apoio arredondada
 * a 5 cm), e as faixas das pontas se estendem até o eixo do apoio.
 */
export function stirrupBandLimits(length: number, a0: number, a1: number, layout: StirrupLayout): number[] {
  const L = Math.max(length, 0)
  if (layout !== 'faixas') return [0, L]
  const f0 = Math.min(Math.max(a0, 0), 0.45 * L)
  const f1 = Math.min(Math.max(a1, 0), 0.45 * L)
  const clear = L - f0 - f1
  const n = stirrupBandCount(clear)
  if (n === 1) return [0, L]
  if (n === 2) return [0, roundCm(f0 + round5(clear / 2)), L]
  const e = round5(clear / 3)
  return [0, roundCm(f0 + e), roundCm(L - f1 - e), L]
}

/**
 * Maior valor de uma envoltória amostrada (x crescente) dentro de [x0, x1],
 * com os extremos interpolados — o trecho pode começar entre duas estações.
 */
export function envelopeMax(env: { x: number[]; v: number[] } | undefined, x0: number, x1: number, fallback: number): number {
  if (!env || env.x.length < 2) return fallback
  const { x, v } = env
  let out = 0
  for (let k = 0; k < x.length; k++) {
    if (x[k] >= x0 - 1e-6 && x[k] <= x1 + 1e-6) out = Math.max(out, v[k])
  }
  for (const xe of [x0, x1]) {
    for (let k = 0; k + 1 < x.length; k++) {
      if (xe >= x[k] && xe <= x[k + 1] && x[k + 1] > x[k]) {
        out = Math.max(out, v[k] + ((v[k + 1] - v[k]) * (xe - x[k])) / (x[k + 1] - x[k]))
      }
    }
  }
  return out
}

export interface StirrupBandsInput {
  /** bitola escolhida no projeto, m; ausente = a menor que dá passo prático */
  phi?: number
  /** comprimento do vão (eixo a eixo dos apoios), m */
  length: number
  /** distância do início / do fim do vão à face do apoio, m (ausente = 0) */
  a0?: number
  a1?: number
  layout: StirrupLayout
  bw: number
  d: number
  /** maior cortante de cálculo do vão, kN */
  vd: number
  vc: number
  vrd2: number
  aswSMin: number
  /** kPa (≤ 435 MPa) */
  fywd: number
  /** maior torção de cálculo do vão, kN·m */
  td: number
  /** estribos de torção por ramo para `td`, m²/m (0 se a torção é desprezível) */
  a90S: number
  /** envoltórias de |V| e |T| ao longo do vão (x desde o início do vão) */
  shearEnv?: { x: number[]; v: number[] }
  torsionEnv?: { x: number[]; v: number[] }
}

/** uma faixa da divisão inicial, com o dimensionamento próprio */
export interface StirrupBand {
  /** início e fim no vão, m */
  x0: number
  x1: number
  /** maior cortante e maior torção de cálculo dentro da faixa */
  vd: number
  td: number
  /** Asw/s que o cortante pede (sem o mínimo), m²/m */
  aswCalc: number
  /** parcela de cortante adotada: max(calculado, mínimo) */
  aswShear: number
  /** parcela de torção (2 ramos externos) */
  aswTorsion: number
  /** Asw/s necessário: cortante + torção */
  aswS: number
  /** passo máximo da faixa (§18.3.3.2), m */
  sMax: number
  /** passo que a faixa pede sozinha, m */
  spacingCalc: number
  /** passo adotado (o do trecho em que a faixa ficou), m */
  spacing: number
  /** trecho (faixas reunidas) a que pertence, a partir de 0 */
  zone: number
  /** o que definiu o passo da faixa */
  governs: 'cortante' | 'minima' | 'passo-maximo'
  /** a armadura adotada cobre o necessário e respeita o passo máximo */
  ok: boolean
}

/** trecho de estribos constantes: uma faixa ou várias reunidas */
export interface StirrupRun {
  x0: number
  x1: number
  length: number
  spacing: number
}

export interface StirrupBandsOutput {
  layout: StirrupLayout
  /** bitola do estribo (2 ramos), a mesma no vão inteiro, m */
  phi: number
  bands: StirrupBand[]
  /** trechos resultantes, da esquerda para a direita */
  zones: StirrupRun[]
  /** menor passo do vão, m */
  spacing: number
  /** maior Asw/s necessário do vão, m²/m */
  aswS: number
  ok: boolean
  note?: string
}

/**
 * Dimensiona os estribos do vão (2 ramos): escolhe a bitola, calcula o passo
 * de cada faixa e reúne as faixas vizinhas de mesmo estribo. No arranjo
 * uniforme há uma faixa só, com o maior cortante e a maior torção do vão.
 */
export function designStirrupBands(input: StirrupBandsInput): StirrupBandsOutput {
  const { layout, bw, d, vc, vrd2, aswSMin, fywd } = input
  const L = Math.max(input.length, 0)
  const limits = stirrupBandLimits(L, input.a0 ?? 0, input.a1 ?? 0, layout)
  const single = limits.length === 2

  // ---- solicitações e armadura necessária de cada faixa
  const raw = limits.slice(0, -1).map((x0, i) => {
    const x1 = limits[i + 1]
    // faixa única: os máximos do vão (o mesmo número do dimensionamento à flexão)
    const vd = single ? input.vd : Math.min(input.vd, envelopeMax(input.shearEnv, x0, x1, input.vd))
    const td = single ? input.td : Math.min(input.td, envelopeMax(input.torsionEnv, x0, x1, input.td))
    const a90 = input.td > EPS ? input.a90S * (td / input.td) : 0
    const req = stirrupRequired(vd, vc, d, fywd, aswSMin, a90)
    const aswCalc = Math.max(0, vd - vc) / (0.9 * d * fywd)
    return { x0, x1, vd, td, aswCalc, aswShear: req.shear, aswTorsion: req.torsion, aswS: req.shear + req.torsion, sMax: stirrupMaxSpacing(vd, vrd2, d) }
  })
  const aswMax = Math.max(...raw.map((b) => b.aswS), 0)

  // ---- bitola: a menor que dá passo prático na faixa mais solicitada (φt ≤ bw/10)
  const area = (phi: number) => (Math.PI * phi * phi) / 4
  // bitola escolhida no projeto (issue #63): vale ela, até o limite bw/10 (§18.3.3.2)
  const usable = STIRRUP_DIAMETERS.filter((p, i) => i === 0 || p <= bw / 10 + EPS)
  const chosen = input.phi !== undefined ? usable.filter((p) => p <= input.phi! + EPS).slice(-1) : []
  const allowed = chosen.length > 0 ? chosen : usable
  let phi = allowed[allowed.length - 1]
  for (const p of allowed) {
    if (aswMax <= EPS || (2 * area(p)) / aswMax >= STIRRUP_PRACTICAL_SPACING - EPS) {
      phi = p
      break
    }
  }
  const aPhi = area(phi)

  // ---- passo de cada faixa: o da armadura necessária, limitado ao máximo, em cm inteiros
  const stepOf = (b: (typeof raw)[number]): number => {
    const s = Math.floor(Math.min((2 * aPhi) / Math.max(b.aswS, 1e-12), b.sMax) * 100) / 100
    return Math.max(STIRRUP_MIN_SPACING, Math.round(s * 100) / 100)
  }
  const calc = raw.map(stepOf)

  // ---- reúne faixas vizinhas de mesmo passo (ou quase: fica o menor)
  const zones: StirrupRun[] = []
  const zoneOf: number[] = []
  raw.forEach((b, i) => {
    const last = zones[zones.length - 1]
    if (last && Math.abs(last.spacing - calc[i]) <= STIRRUP_MERGE_TOL + EPS) {
      last.spacing = Math.min(last.spacing, calc[i])
      last.x1 = b.x1
      last.length = last.x1 - last.x0
    } else {
      zones.push({ x0: b.x0, x1: b.x1, length: b.x1 - b.x0, spacing: calc[i] })
    }
    zoneOf.push(zones.length - 1)
  })

  const bands: StirrupBand[] = raw.map((b, i) => {
    const spacing = zones[zoneOf[i]].spacing
    const provided = (2 * aPhi) / spacing
    const byArea = (2 * aPhi) / Math.max(b.aswS, 1e-12)
    return {
      ...b,
      spacingCalc: calc[i],
      spacing,
      zone: zoneOf[i],
      governs: byArea > b.sMax + EPS ? 'passo-maximo' : b.aswCalc + EPS < aswSMin && b.aswTorsion <= EPS ? 'minima' : 'cortante',
      ok: provided + 1e-9 >= b.aswS && spacing <= b.sMax + 1e-9,
    }
  })
  const ok = bands.every((b) => b.ok)
  return {
    layout,
    phi,
    bands,
    zones,
    spacing: Math.min(...zones.map((z) => z.spacing)),
    aswS: aswMax,
    ok,
    note: ok
      ? undefined
      : `estribo de 2 ramos insuficiente mesmo com φ${String(Math.round(phi * 10000) / 10).replace('.', ',')} c/ ${Math.round(STIRRUP_MIN_SPACING * 100)} — aumentar a seção ou usar mais ramos`,
  }
}
