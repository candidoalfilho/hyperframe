/**
 * Ancoragem das pontas das barras de viga nos apoios (issue #25): a solução do
 * programa, a que o engenheiro escolheu no editor e os números da verificação
 * — NBR 6118 §9.3.1 (zona de aderência), §9.4.2.3 (ganchos), §9.4.2.4/5
 * (lb e lb,nec) e §18.3.2.4.1 (comprimento a partir da face do apoio).
 *
 * Unidades: m, m², kPa.
 */

import type { BarEndAnchorage, BeamEndSupport } from '../analysis/types'
import type { BarAnchorage } from '../model/types'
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
} from '../nbr/nbr6118/anchorage'

/** entrada mínima da barra no apoio quando o apoio é mais estreito que o cobrimento, m */
const MIN_EMBED = 0.03

const ceilCm = (v: number): number => Math.ceil(v * 100 - 1e-6) / 100

export interface BarEndInput {
  /** ponta da viga (início do 1º vão ou fim do último) */
  extreme: boolean
  /** o que sustenta a ponta; null/ausente = não identificado */
  support?: BeamEndSupport | null
  /** da ponta do vão de cálculo até a face do apoio, quando `support` não veio */
  face?: number
  phi: number
  /** área das barras que chegam ao apoio */
  asEf: number
  /** área a ancorar no apoio */
  asCalc: number
  /** área calculada no vão — regra das pontas sem apoio identificado e dos apoios internos */
  asSpan: number
  /** cobrimento da viga e cobrimento no plano normal ao do gancho (lateral) */
  cover: number
  coverNormal: number
  fyd: number
  fyk: number
  fctd: number
  /** altura da viga e altura do eixo da barra acima da face inferior */
  h: number
  yBar: number
  /** há reação nesta ponta (senão é ponta livre de balanço) */
  loaded: boolean
  /** perna do gancho vertical usada quando o apoio não é identificado (h − 2c) */
  legacyLeg: number
  override?: BarAnchorage
}

/** distância da ponta do vão à face interna do apoio */
export function endFace(inp: { support?: BeamEndSupport | null; face?: number }): number {
  return inp.support?.face ?? inp.face ?? 0
}

function finish(
  inp: BarEndInput,
  base: {
    kind: BarEndAnchorage['kind']
    support: BarEndAnchorage['support']
    embed: number
    available?: number
    tail?: number
    asCalc: number
    lb: number
    goodBond: boolean
    pinD: number
  },
  required: (lbNec: number, pin: number) => number,
): BarEndAnchorage {
  const { kind, embed, lb, pinD } = base
  const tailMin = hookTailMin(kind, inp.phi)
  const tail = kind === 'reta' ? 0 : (base.tail ?? ceilCm(tailMin))
  const alpha = anchorageAlpha(kind, inp.coverNormal, inp.phi)
  const lbNec = base.asCalc > 0 ? requiredAnchorage(lb, base.asCalc, inp.asEf, inp.phi, alpha < 1) : 0
  return {
    kind,
    manual: inp.override ? true : undefined,
    support: base.support,
    supportName: inp.support?.name,
    supportWidth: inp.support?.width,
    embed,
    available: base.available,
    tail,
    tailMin,
    pinD: kind === 'reta' ? 0 : pinD,
    hookLength: hookLength(kind, inp.phi, tail, pinD),
    hookHeight: hookHeight(kind, inp.phi, tail, pinD),
    lb,
    alpha,
    lbNec,
    required: required(lbNec, kind === 'reta' ? 0 : pinD),
    asCalc: base.asCalc,
    asEf: inp.asEf,
    goodBond: base.goodBond,
    coverNormal: inp.coverNormal,
  }
}

/**
 * Ponta de uma barra POSITIVA.
 *
 * - Apoio de extremidade identificado: a barra vai até a face externa menos o
 *   cobrimento; reta se lb,nec cabe, senão gancho a 90° com a ponta mínima.
 *   Exigido: máx(lb,nec; r + 5,5φ; 6 cm) a partir da face (§18.3.2.4.1), com
 *   As,calc = RSd/fyd (§18.3.2.4-b).
 * - Apoio intermediário: a barra passa lb,nec (da armadura do vão) além do
 *   eixo; exigido 10φ além da face.
 * - Ponta livre (balanço): a barra para a um cobrimento da ponta.
 * - Há reação mas o apoio não foi identificado: lb,nec com gancho além do nó
 *   e a perna vertical h − 2c (regra conservadora).
 */
export function positiveEndAnchorage(inp: BarEndInput): BarEndAnchorage {
  const good = goodBondZone(inp.h, inp.yBar)
  const lb = basicAnchorage(inp.phi, inp.fyd, fbd(inp.fctd, good, inp.phi))
  const pinD = bendPinDiameter(inp.phi, inp.fyk)
  const ov = inp.override
  const face = endFace(inp)
  const common = { lb, goodBond: good, pinD }

  if (inp.extreme && inp.support) {
    const available = Math.max(inp.support.face + inp.support.back - inp.cover, MIN_EMBED)
    const lbStraight = requiredAnchorage(lb, inp.asCalc, inp.asEf, inp.phi, false)
    const kind = ov?.kind ?? (lbStraight <= available + 1e-9 ? 'reta' : 'g90')
    return finish(
      inp,
      { ...common, kind, support: 'extremo', embed: ov?.embed ?? available, available, tail: ov?.tail, asCalc: inp.asCalc },
      (lbNec, pin) => supportAnchorage({ extreme: true, lbNec, phi: inp.phi, pinD: pin }),
    )
  }
  if (inp.extreme && !inp.loaded) {
    return finish(
      inp,
      { ...common, kind: ov?.kind ?? 'reta', support: 'livre', embed: ov?.embed ?? -inp.cover, tail: ov?.tail, asCalc: 0 },
      () => 0,
    )
  }
  if (inp.extreme) {
    const kind = ov?.kind ?? 'g90'
    const legacyTail = Math.max(hookTailMin('g90', inp.phi), inp.legacyLeg - pinD / 2 - inp.phi)
    return finish(
      inp,
      {
        ...common,
        kind,
        support: 'indefinido',
        embed: ov?.embed ?? face + requiredAnchorage(lb, inp.asSpan, inp.asEf, inp.phi, true),
        tail: ov?.tail ?? (kind === 'g90' ? legacyTail : undefined),
        asCalc: inp.asSpan,
      },
      (lbNec) => lbNec,
    )
  }
  return finish(
    inp,
    {
      ...common,
      kind: ov?.kind ?? 'reta',
      support: 'intermediario',
      embed: ov?.embed ?? face + requiredAnchorage(lb, inp.asSpan, inp.asEf, inp.phi, false),
      tail: ov?.tail,
      asCalc: inp.asSpan,
    },
    () => supportAnchorage({ extreme: false, lbNec: 0, phi: inp.phi, pinD: 0 }),
  )
}

/**
 * Ponta de uma barra NEGATIVA no apoio de extremidade da viga: entra até a
 * face externa menos o cobrimento e dobra para baixo (perna h − 2c). A barra
 * trabalha com a tensão do momento negativo na face do apoio, então o exigido
 * é lb,nec (§9.4.2.5) com As,calc do negativo. `developed` (reto + perna) e
 * `lbNecStraight` servem à verificação da ancoragem completada pela perna.
 */
export function edgeTopAnchorage(
  inp: Omit<BarEndInput, 'extreme' | 'asSpan' | 'loaded'> & { legacyEmbed: number },
): BarEndAnchorage {
  const good = goodBondZone(inp.h, inp.yBar)
  const lb = basicAnchorage(inp.phi, inp.fyd, fbd(inp.fctd, good, inp.phi))
  const pinD = bendPinDiameter(inp.phi, inp.fyk)
  const ov = inp.override
  const face = endFace(inp)
  const available = inp.support
    ? Math.max(inp.support.face + inp.support.back - inp.cover, MIN_EMBED)
    : undefined
  const kind = ov?.kind ?? 'g90'
  // com o apoio identificado, a perna não passa do que cabe entre cobrimentos
  const leg = inp.support ? Math.min(inp.legacyLeg, Math.max(inp.h - 2 * inp.cover, 0)) : inp.legacyLeg
  const legacyTail = Math.max(hookTailMin('g90', inp.phi), leg - pinD / 2 - inp.phi)
  const full: BarEndInput = { ...inp, extreme: true, asSpan: inp.asCalc, loaded: true }
  const a = finish(
    full,
    {
      lb,
      goodBond: good,
      pinD,
      kind,
      support: inp.support ? 'extremo' : 'indefinido',
      embed: ov?.embed ?? available ?? face + inp.legacyEmbed,
      available,
      tail: ov?.tail ?? (kind === 'g90' ? legacyTail : undefined),
      asCalc: inp.asCalc,
    },
    (lbNec) => lbNec,
  )
  return {
    ...a,
    developed: a.embed + a.hookLength,
    lbNecStraight: inp.asCalc > 0 ? requiredAnchorage(lb, inp.asCalc, inp.asEf, inp.phi, false) : 0,
  }
}
