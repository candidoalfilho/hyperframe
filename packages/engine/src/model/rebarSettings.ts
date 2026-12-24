import type { ProjectSettings } from './types'
import { BAR_DIAMETERS, SLAB_BAR_DIAMETERS } from './presets'

/**
 * Preferências de armadura do projeto (issue #63): faixa de bitolas
 * longitudinais por tipo de elemento, bitola dos estribos e comprimento das
 * barras contínuas. São critérios de detalhamento do projetista, não da norma:
 * os limites da NBR 6118 (φ/4, bw/10, espaçamentos) continuam valendo por cima.
 */

export type RebarElement = 'beams' | 'columns' | 'slabs' | 'foundations'

export interface PhiRange {
  /** menor e maior bitola, m */
  min: number
  max: number
}

export interface RebarSettings {
  /** faixa de bitolas longitudinais; ausente = a lista padrão do programa */
  beams?: PhiRange
  columns?: PhiRange
  /** lajes e escadas */
  slabs?: PhiRange
  /** sapatas, sapatas associadas, vigas alavanca e blocos sobre estacas */
  foundations?: PhiRange
  /** bitola dos estribos, m; ausente = escolhida pelo programa */
  beamStirrup?: number
  columnStirrup?: number
  /** comprimento máximo de uma peça, m; ausente = 12 */
  maxBarLength?: number
  /**
   * comprimento mínimo da positiva das vigas, m: abaixo dele, a barra é unida à
   * do vão vizinho de mesma quantidade e bitola. Ausente = uma por vão
   */
  minBarLength?: number
}

/** bitolas que cada elemento pode receber (NBR 7480; pilar ≥ 10 mm, §18.4.2.1) */
export const REBAR_CHOICES: Record<RebarElement, readonly number[]> = {
  beams: BAR_DIAMETERS,
  columns: [0.01, 0.0125, 0.016, 0.02, 0.025],
  slabs: [0.005, 0.0063, 0.008, 0.01, 0.0125, 0.016],
  foundations: [0.008, 0.01, 0.0125, 0.016, 0.02, 0.025],
}

/** o que o programa usa quando não há faixa escolhida */
export const REBAR_DEFAULTS: Record<Exclude<RebarElement, 'foundations'>, readonly number[]> = {
  beams: BAR_DIAMETERS,
  columns: [0.0125, 0.016, 0.02, 0.025],
  slabs: SLAB_BAR_DIAMETERS,
}

export const STIRRUP_CHOICES: readonly number[] = [0.005, 0.0063, 0.008, 0.01]

/** comprimento comercial da barra, m */
export const STOCK_BAR_LENGTH = 12
export const MIN_STOCK_LENGTH = 3

const EPS = 1e-6

/** bitolas da faixa escolhida para o elemento (undefined = padrão do programa) */
export function barPhisOf(s: Pick<ProjectSettings, 'rebar'>, el: RebarElement): readonly number[] | undefined {
  const r = s.rebar?.[el]
  if (!r) return undefined
  const list = REBAR_CHOICES[el].filter((p) => p >= r.min - EPS && p <= r.max + EPS)
  return list.length > 0 ? list : undefined
}

export const maxBarLengthOf = (s: Pick<ProjectSettings, 'rebar'>): number =>
  Math.min(Math.max(s.rebar?.maxBarLength ?? STOCK_BAR_LENGTH, MIN_STOCK_LENGTH), STOCK_BAR_LENGTH)

/** comprimento mínimo pedido, nunca acima do máximo (0 = sem mínimo) */
export const minBarLengthOf = (s: Pick<ProjectSettings, 'rebar'>): number =>
  Math.min(Math.max(s.rebar?.minBarLength ?? 0, 0), maxBarLengthOf(s))

/** "8 a 12,5 mm" · "10 mm" */
export function phiRangeText(phis: readonly number[]): string {
  const mm = (p: number) => String(Math.round(p * 10000) / 10).replace('.', ',')
  const [a, b] = [phis[0], phis[phis.length - 1]]
  return a === b ? `${mm(a)} mm` : `${mm(a)} a ${mm(b)} mm`
}

/** resumo das preferências para o memorial (null = tudo no padrão do programa) */
export function rebarSettingsText(s: Pick<ProjectSettings, 'rebar'>): string | null {
  const r = s.rebar
  if (!r) return null
  const name: Record<RebarElement, string> = { beams: 'vigas', columns: 'pilares', slabs: 'lajes', foundations: 'fundações' }
  const bars = (Object.keys(name) as RebarElement[]).flatMap((el) => {
    const phis = barPhisOf(s, el)
    return phis ? [`${name[el]} φ ${phiRangeText(phis)}`] : []
  })
  const st = [
    r.beamStirrup ? `vigas φ ${phiRangeText([r.beamStirrup])}` : '',
    r.columnStirrup ? `pilares φ ${phiRangeText([r.columnStirrup])}` : '',
  ].filter(Boolean)
  const m = (v: number) => String(v).replace('.', ',')
  const parts = [
    bars.length > 0 ? `bitolas longitudinais: ${bars.join(', ')}` : '',
    st.length > 0 ? `estribos: ${st.join(', ')}` : '',
    r.maxBarLength ? `barras de até ${m(maxBarLengthOf(s))} m` : '',
    r.minBarLength ? `positivas das vigas com pelo menos ${m(minBarLengthOf(s))} m, unindo vãos` : '',
  ].filter(Boolean)
  return parts.length > 0 ? parts.join(' · ') : null
}

/**
 * Altura útil adotada no dimensionamento das vigas: cobrimento + estribo +
 * meia barra φ16. O estribo é o φ6,3 usual, ou o escolhido se for mais grosso.
 */
export function beamEffectiveDepth(h: number, cover: number, stirrup?: number): number {
  return Math.max(h - cover - Math.max(0.0063, stirrup ?? 0) - 0.008, 0.5 * h)
}

/** descarta valores inválidos de arquivo editado à mão */
export function sanitizeRebarSettings(raw: unknown): RebarSettings | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const r = raw as Record<string, unknown>
  const out: RebarSettings = {}
  for (const el of Object.keys(REBAR_CHOICES) as RebarElement[]) {
    const v = r[el] as PhiRange | undefined
    if (v && Number.isFinite(v.min) && Number.isFinite(v.max) && v.min <= v.max && v.min > 0) {
      const one: PhiRange = { min: v.min, max: v.max }
      if (barPhisOf({ rebar: { [el]: one } }, el)) out[el] = one
    }
  }
  for (const k of ['beamStirrup', 'columnStirrup'] as const) {
    const v = r[k]
    const hit = STIRRUP_CHOICES.find((p) => typeof v === 'number' && Math.abs(p - v) < EPS)
    if (hit !== undefined) out[k] = hit
  }
  for (const k of ['maxBarLength', 'minBarLength'] as const) {
    const v = r[k]
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[k] = Math.min(v, STOCK_BAR_LENGTH)
  }
  return Object.keys(out).length > 0 ? out : undefined
}
