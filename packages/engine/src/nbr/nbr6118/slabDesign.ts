import { designBeamFlexure } from './beamDesign'
import { SLAB_BAR_DIAMETERS } from '../../model/presets'

/**
 * Dimensionamento de lajes maciças retangulares pelo método de Marcus
 * (grelha de faixas com compatibilização de flechas), SEM a redução de
 * momentos por torção — a favor da segurança. NBR 6118 §19 p/ armaduras
 * mínimas e §13.3 p/ espessuras.
 *
 * Condições de apoio por direção: número de bordas engastadas (0, 1 ou 2)
 * nas DUAS bordas que servem de apoio à faixa daquela direção.
 */

export type EdgeCondition = 0 | 1 | 2

export interface SlabStripInput {
  /** vão da faixa, m */
  span: number
  /** bordas engastadas no apoio da faixa (0=biapoiada, 1=um engaste, 2=dois) */
  fixedEnds: EdgeCondition
  /**
   * 'vao' (padrão): apoio nas duas pontas · 'balanco': apoio numa ponta só ·
   * 'livre': sem apoio nesta direção (não carrega; armadura de distribuição)
   */
  support?: 'vao' | 'balanco' | 'livre'
  /** balanço com apoio em parte da borda: borda ÷ trecho apoiado (padrão 1) */
  loadFactor?: number
  /** cargas concentradas no balanço: momento característico no apoio, kN·m/m */
  mConc?: number
  /** idem, p/ a flecha da ponta: Σ P·x²·(3L − x)/6 quase-permanente, kN·m³/m */
  dConc?: number
}

export interface SlabDesignInput {
  /** bitolas permitidas pelo projeto, m (issue #63) */
  barPhis?: readonly number[]
  /** direção A e B (A = ao longo da 1ª borda do polígono) */
  a: SlabStripInput
  b: SlabStripInput
  thickness: number // m
  /** carga total de cálculo? NÃO — característica: g e q separados, kN/m² */
  g: number
  q: number
  /** ψ2 p/ flecha quase-permanente */
  psi2: number
  cover: number // m
  fcd: number
  fck: number
  fyd: number
  fctm: number
  ecs: number // kPa
}

export interface SlabDirectionResult {
  span: number
  fixedEnds: EdgeCondition
  /** ausente = vão com apoio nas duas pontas */
  support?: 'balanco' | 'livre'
  /** quinhão de carga da direção (característico), kN/m² */
  w: number
  mSpanD: number // kN·m/m (de cálculo, 1,4·(g+q) rateado)
  mSupportD: number // kN·m/m nos engastes (0 se biapoiada)
  asSpan: number // m²/m
  asSpanMin: number
  asSupport: number
  spanSpec: string // "φ8 c/ 15"
  supportSpec: string
  ok: boolean
  note?: string
}

export interface SlabDesignOutput {
  dirA: SlabDirectionResult
  dirB: SlabDirectionResult
  oneWay: boolean
  /** trabalha predominantemente em balanço: γn da tab. 13.2 já nos momentos */
  cantilever?: { length: number; gammaN: number }
  /** flecha total estimada (imediata×(1+αf)) na combinação QP, m */
  deflection: number
  deflectionLimit: number // lx/250 (balanço: 2·L/250, tab. 13.3)
  deflectionOk: boolean
  minThicknessOk: boolean
  notes: string[]
}

/** coeficiente de flecha (multiplicador de w·l⁴/(384·EI)) por condição */
const DEFLECTION_COEF: Record<EdgeCondition, number> = { 0: 5, 1: 384 / 185, 2: 1 }
/** divisor do momento de vão: M = w·l²/m */
const SPAN_M: Record<EdgeCondition, number> = { 0: 8, 1: 128 / 9, 2: 24 }
/** divisor do momento de engaste: X = w·l²/n */
const SUPPORT_M: Record<EdgeCondition, number> = { 0: Infinity, 1: 8, 2: 12 }

/** espessura mínima da laje maciça em balanço, m (§13.2.4.1) */
export const CANTILEVER_MIN_THICKNESS = 0.1

/**
 * Coeficiente adicional γn das lajes em balanço (NBR 6118 §13.2.4.1, tab. 13.2):
 * γn = 1,95 − 0,05·h (h em cm) p/ h < 19 cm. Majora os esforços finais de cálculo.
 */
export function cantileverGammaN(h: number): number {
  return Math.max(1, 1.95 - 0.05 * h * 100)
}

/** marca na especificação: nem a maior bitola permitida dá passo ≥ 7,5 cm */
export const SLAB_BARS_SHORT = '(adensar/aumentar h)'

/** escolha de malha: menor φ com espaçamento dentro de [7,5 cm; min(2h, 20 cm)] */
export function pickSlabBarsDetail(
  as: number,
  thickness: number,
  phis: readonly number[] = SLAB_BAR_DIAMETERS,
): { spec: string; phi: number; spacing: number } | null {
  const sMax = Math.min(2 * thickness, 0.2)
  if (as < 1e-9) return null
  for (const phi of phis) {
    const aPhi = (Math.PI * phi * phi) / 4
    let s = aPhi / as
    if (s > sMax) s = sMax
    if (s >= 0.075) {
      const mm = Math.round(phi * 10000) / 10
      const scm = Math.floor(s * 100)
      return { spec: `φ${mm % 1 === 0 ? mm.toFixed(0) : mm} c/ ${scm}`, phi, spacing: scm / 100 }
    }
  }
  const phi = phis[phis.length - 1]
  const aPhi = (Math.PI * phi * phi) / 4
  const s = Math.max(0.05, aPhi / as)
  const scm = Math.floor(s * 100)
  return { spec: `φ${Math.round(phi * 10000) / 10} c/ ${scm} ${SLAB_BARS_SHORT}`, phi, spacing: scm / 100 }
}

export function pickSlabBars(as: number, thickness: number, phis?: readonly number[]): string {
  return pickSlabBarsDetail(as, thickness, phis)?.spec ?? '—'
}

/** ρmin de tab. 17.3 (mesma do beamDesign) aplicada a lajes */
function rhoMin(fck: number): number {
  const fckMPa = fck / 1000
  if (fckMPa <= 30) return 0.0015
  const table: [number, number][] = [
    [30, 0.0015],
    [35, 0.00164],
    [40, 0.00179],
    [45, 0.00194],
    [50, 0.00208],
  ]
  for (let i = 0; i + 1 < table.length; i++) {
    const [f1, r1] = table[i]
    const [f2, r2] = table[i + 1]
    if (fckMPa <= f2) return r1 + ((r2 - r1) * (fckMPa - f1)) / (f2 - f1)
  }
  return 0.00208
}

/** flexibilidade da faixa sob carga uniforme (×384·EI/w); ∞ = sem apoio */
function stripFlex(s: SlabStripInput): number {
  const sup = s.support ?? 'vao'
  if (sup === 'livre') return Infinity
  return (sup === 'balanco' ? 48 : DEFLECTION_COEF[s.fixedEnds]) * s.span ** 4
}

/**
 * Direção principal de uma laje com borda livre. Vão contra balanço: o
 * balanço só governa se tiver continuidade no apoio (fixedEnds = 1) e o outro
 * vão passar do dobro dele. Dois balanços (canto): o que tem continuidade e,
 * no empate, o menor.
 */
function pickPrimary(a: SlabStripInput, b: SlabStripInput): 'a' | 'b' {
  const sa = a.support ?? 'vao'
  const sb = b.support ?? 'vao'
  if (sa === 'livre' || sb === 'livre') return sa === 'livre' ? 'b' : 'a'
  if (sa === sb) {
    if (sa === 'balanco' && a.fixedEnds !== b.fixedEnds) return a.fixedEnds > b.fixedEnds ? 'a' : 'b'
    return a.span <= b.span ? 'a' : 'b'
  }
  const cant = sa === 'balanco' ? a : b
  const span = sa === 'balanco' ? b : a
  const cantGoverns = cant.fixedEnds > 0 && span.span > 2 * cant.span
  return (cantGoverns ? cant : span) === a ? 'a' : 'b'
}

export function designSlab(inp: SlabDesignInput): SlabDesignOutput {
  const notes: string[] = []
  const h = inp.thickness
  const wk = inp.g + inp.q // característico
  const gammaF = 1.4
  const la = inp.a.span
  const lb = inp.b.span
  const lx = Math.min(la, lb)
  const supA = inp.a.support ?? 'vao'
  const supB = inp.b.support ?? 'vao'
  const allSpans = supA === 'vao' && supB === 'vao'
  /** direção que equilibra a carga inteira quando há borda livre */
  const primary: 'a' | 'b' = pickPrimary(inp.a, inp.b)
  const oneWay = allSpans
    ? Math.max(la, lb) / Math.max(lx, 1e-6) > 2
    : (primary === 'a' ? supB : supA) === 'livre'
  const cantilever = (primary === 'a' ? supA : supB) === 'balanco'
  const gammaN = cantilever ? cantileverGammaN(h) : 1

  // distribuição de Marcus (flechas compatíveis) — característica
  let wa: number
  let wb: number
  if (!allSpans) {
    // borda livre: a direção principal leva TODA a carga (solução de equilíbrio,
    // a favor da segurança) e a outra, se tiver apoio, ainda recebe o quinhão
    // da compatibilidade de flechas — a armadura cobre os dois mecanismos
    const da = stripFlex(inp.a)
    const db = stripFlex(inp.b)
    const share = (own: number, oth: number) =>
      Number.isFinite(own) ? (Number.isFinite(oth) ? (wk * oth) / (own + oth) : wk) : 0
    wa = primary === 'a' ? wk : share(da, db)
    wb = primary === 'b' ? wk : share(db, da)
  } else if (oneWay) {
    if (la <= lb) {
      wa = wk
      wb = 0
    } else {
      wa = 0
      wb = wk
    }
    notes.push('Laje armada em uma direção (λ > 2) — armadura de distribuição na outra.')
  } else {
    const da = DEFLECTION_COEF[inp.a.fixedEnds] * la ** 4
    const db = DEFLECTION_COEF[inp.b.fixedEnds] * lb ** 4
    wa = (wk * db) / (da + db)
    wb = wk - wa
  }

  const dPos = Math.max(h - inp.cover - 0.005, 0.5 * h) // φ~10 estimado
  const asMinSpan = 0.67 * rhoMin(inp.fck) * h // tab. 19.1: positiva ≥ 0,67·ρmin
  const asMinSupport = rhoMin(inp.fck) * h

  const designDir = (
    strip: SlabStripInput,
    w: number,
    otherAsSpan: number,
  ): SlabDirectionResult => {
    const support = strip.support ?? 'vao'
    if (support !== 'vao') {
      const isCant = support === 'balanco'
      // balanço: M = γn·γf·(w·L²/2 + cargas concentradas), tração em CIMA
      const m = isCant ? gammaN * gammaF * (((strip.loadFactor ?? 1) * w * strip.span ** 2) / 2 + (strip.mConc ?? 0)) : 0
      const flex = designBeamFlexure({ md: m, bw: 1, h, d: dPos, fcd: inp.fcd, fyd: inp.fyd, fck: inp.fck })
      const asSup = m > 0 ? Math.max(flex.as, asMinSupport) : 0
      const other = primary === 'a' ? inp.a : inp.b
      // em baixo só a mínima; sem apoio na direção, a de distribuição
      const asBottom = Math.max(asMinSpan, otherAsSpan * 0.2, 0.9e-4, 0.5 * rhoMin(inp.fck) * h)
      return {
        span: strip.span,
        fixedEnds: isCant ? 1 : 0,
        support,
        w,
        mSpanD: 0,
        mSupportD: m,
        asSpan: other === strip && isCant ? asMinSpan : asBottom,
        asSpanMin: asMinSpan,
        asSupport: asSup,
        spanSpec: pickSlabBars(other === strip && isCant ? asMinSpan : asBottom, h, inp.barPhis),
        supportSpec: m > 0 ? pickSlabBars(asSup, h, inp.barPhis) : '—',
        ok: flex.ok,
        note: flex.note,
      }
    }
    const wd = gammaF * w
    const mSpanD = strip.span > 0 ? (wd * strip.span ** 2) / SPAN_M[strip.fixedEnds] : 0
    const mSupportD =
      strip.fixedEnds > 0 ? (wd * strip.span ** 2) / SUPPORT_M[strip.fixedEnds] : 0

    const flexSpan = designBeamFlexure({
      md: mSpanD,
      bw: 1,
      h,
      d: dPos,
      fcd: inp.fcd,
      fyd: inp.fyd,
      fck: inp.fck,
    })
    // armadura de distribuição quando a direção quase não trabalha
    const asDist = Math.max(0.2 * otherAsSpan, 0.9e-4, 0.5 * rhoMin(inp.fck) * h)
    const asSpan = Math.max(flexSpan.as, asMinSpan, w < 1e-9 ? asDist : 0)

    let asSupport = 0
    if (mSupportD > 0) {
      const flexSup = designBeamFlexure({
        md: mSupportD,
        bw: 1,
        h,
        d: dPos,
        fcd: inp.fcd,
        fyd: inp.fyd,
        fck: inp.fck,
      })
      asSupport = Math.max(flexSup.as, asMinSupport)
    }
    return {
      span: strip.span,
      fixedEnds: strip.fixedEnds,
      w,
      mSpanD,
      mSupportD,
      asSpan,
      asSpanMin: asMinSpan,
      asSupport,
      spanSpec: pickSlabBars(asSpan, h, inp.barPhis),
      supportSpec: mSupportD > 0 ? pickSlabBars(asSupport, h, inp.barPhis) : '—',
      ok: flexSpan.ok,
      note: flexSpan.note,
    }
  }

  // duas passadas p/ resolver a dependência da armadura de distribuição
  let dirA = designDir(inp.a, wa, 0)
  let dirB = designDir(inp.b, wb, dirA.asSpan)
  dirA = designDir(inp.a, wa, dirB.asSpan)

  // flecha: faixa governante (a que carrega mais na direção do menor vão;
  // com borda livre, a direção principal)
  const wQp = inp.g + inp.psi2 * inp.q
  const ratio = wk > 1e-9 ? wQp / wk : 0
  const governA = allSpans ? dirA.span <= dirB.span : primary === 'a'
  const govern = governA ? { strip: inp.a, w: wa } : { strip: inp.b, w: wb }
  const iC = h ** 3 / 12 // por metro
  // balanço: w·L⁴/(8·EI) = 48·w·L⁴/(384·EI)
  const coef = cantilever ? 48 * (govern.strip.loadFactor ?? 1) : DEFLECTION_COEF[govern.strip.fixedEnds]
  const deltaElastic =
    (coef * (govern.w * ratio) * govern.strip.span ** 4) / (384 * inp.ecs * iC) +
    (cantilever ? (govern.strip.dConc ?? 0) / (inp.ecs * iC) : 0)
  // fissuração (Branson) na faixa: Ma em serviço QP
  const maQp =
    govern.strip.span > 0
      ? cantilever
        ? ((govern.strip.loadFactor ?? 1) * govern.w * ratio * govern.strip.span ** 2) / 2 + (govern.strip.mConc ?? 0)
        : ((govern.w * ratio) * govern.strip.span ** 2) / SPAN_M[govern.strip.fixedEnds]
      : 0
  const mr = 0.25 * inp.fctm * 1 * h * h // α=1,5 · fct · W0, W0 = h²/6 (b=1)
  let ieqRatio = 1
  if (maQp > mr) {
    // laje fissurada: aproximação com III ≈ 0,3·Ic (típico p/ ρ baixas)
    const iii = 0.3 * iC
    const r3 = (mr / maQp) ** 3
    ieqRatio = iC / Math.min(iC, r3 * iC + (1 - r3) * iii)
    notes.push('Laje fissura em serviço (Ma > Mr) — flecha ampliada por Branson (III≈0,3·Ic).')
  }
  const alphaF = 1.32 // ξ(∞)=2, ξ(1 mês)=0,68, ρ′=0
  const deflection = deltaElastic * ieqRatio * (1 + alphaF)
  // tab. 13.3: no balanço, o vão equivalente é o dobro do comprimento
  const deflectionLimit = allSpans
    ? lx / 250
    : (cantilever ? 2 * govern.strip.span : govern.strip.span) / 250

  // §13.2.4.1: piso ≥ 8 cm (não em balanço); em balanço ≥ 10 cm
  const minThicknessOk = h >= (cantilever ? CANTILEVER_MIN_THICKNESS : 0.08) - 1e-9
  if (cantilever) {
    const c = governA ? dirA : dirB
    const n2 = (v: number) => v.toFixed(2).replace('.', ',')
    notes.push(
      `Laje em BALANÇO (L = ${n2(c.span)} m): Md = γn·1,4·(p·L²/2${(govern.strip.mConc ?? 0) > 1e-9 ? ' + cargas concentradas' : ''}) = ${n2(c.mSupportD)} kN·m/m, tração em cima, com γn = ${n2(gammaN)} (§13.2.4.1, tab. 13.2).`,
    )
    if ((govern.strip.loadFactor ?? 1) > 1.01)
      notes.push(
        `O balanço passa da ponta da viga: a carga do canto desce no trecho apoiado (momento ×${n2(govern.strip.loadFactor!)}). Reforçar o canto com barras em leque, na face superior.`,
      )
    if (!minThicknessOk)
      notes.push('Espessura < 10 cm — mínimo da NBR 6118 §13.2.4.1 p/ laje maciça em balanço.')
  } else if (!minThicknessOk) notes.push('Espessura < 8 cm — mínimo da NBR 6118 §13.2.4.1 p/ laje de piso.')

  return {
    dirA,
    dirB,
    oneWay,
    ...(cantilever ? { cantilever: { length: govern.strip.span, gammaN } } : {}),
    deflection,
    deflectionLimit,
    deflectionOk: deflection <= deflectionLimit,
    minThicknessOk,
    notes,
  }
}
