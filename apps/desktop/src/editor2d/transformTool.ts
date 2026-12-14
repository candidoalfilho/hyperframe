import type { Vec2 } from '@hyperframe/engine'
import type { AiGhost, Tool } from '../store'
import { rotatePoint } from '../store/transform'

/**
 * Ferramentas de transformação (issue #43): mover, copiar e rotacionar com
 * ponto-base. Aqui ficam as contas puras do gesto; o Editor2D cuida dos
 * eventos e a TransformBar da entrada numérica.
 *
 * Etapas: 'pick' (escolher os elementos, quando a ferramenta é chamada sem
 * seleção) → 'base' (ponto-base ou centro) → 'dest' (destino ou ângulo).
 */
export type XfTool = 'move' | 'copy' | 'rotate'
export type XfStage = 'pick' | 'base' | 'dest'

export const isXfTool = (t: Tool): t is XfTool => t === 'move' || t === 'copy' || t === 'rotate'

export const XF_TITLE: Record<XfTool, string> = { move: 'Mover', copy: 'Copiar', rotate: 'Rotacionar' }

/** o que a ferramenta espera do usuário em cada etapa */
export function xfPrompt(tool: XfTool, stage: XfStage, count: number): string {
  if (stage === 'pick') {
    return count === 0
      ? 'clique nos elementos ou abra uma janela'
      : `${count} ${count === 1 ? 'elemento' : 'elementos'} — Enter para continuar`
  }
  if (stage === 'base') {
    return tool === 'rotate'
      ? 'clique o centro de rotação'
      : 'clique o ponto-base, ou digite o deslocamento'
  }
  if (tool === 'rotate') return 'clique a direção, ou digite o ângulo'
  return tool === 'copy'
    ? 'clique o destino de cada cópia, ou digite a distância — Enter encerra'
    : 'clique o destino, ou digite a distância'
}

/** número digitado em pt-BR ("1,5", "-2.30", " 3 "); vazio ou inválido = null */
export function parseNum(text: string): number | null {
  const t = text.trim().replace(/\s+/g, '').replace(',', '.')
  if (t === '' || !/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) return null
  const v = Number(t)
  return Number.isFinite(v) ? v : null
}

/** ângulo de base → p, em graus, anti-horário a partir de +X, em (−180; 180] */
export function angleOf(base: Vec2, p: Vec2): number {
  const d = (Math.atan2(p.y - base.y, p.x - base.x) * 180) / Math.PI
  return d === -180 ? 180 : d
}

/**
 * ângulo do gesto de rotação: exato quando o cursor está preso a um ponto do
 * modelo; com ORTO, de 90 em 90°; solto, de grau em grau
 */
export function gestureAngle(base: Vec2, p: Vec2, snapped: boolean, ortho: boolean): number {
  const raw = angleOf(base, p)
  if (ortho) {
    const q = Math.round(raw / 90) * 90
    return q === -180 ? 180 : q
  }
  if (snapped) return Math.round(raw * 1e4) / 1e4
  return Math.round(raw)
}

/** deslocamento de comprimento `d` na direção base → cursor (sem cursor: +X) */
export function deltaAlong(base: Vec2 | null, cursor: Vec2 | null, d: number): Vec2 {
  const vx = base && cursor ? cursor.x - base.x : 1
  const vy = base && cursor ? cursor.y - base.y : 0
  const L = Math.hypot(vx, vy)
  const r6 = (v: number) => Math.round(v * 1e6) / 1e6 + 0
  return L < 1e-9 ? { x: r6(d), y: 0 } : { x: r6((vx / L) * d), y: r6((vy / L) * d) }
}

/** fantasmas dos elementos transladados */
export function shiftGhosts(ghosts: AiGhost[], delta: Vec2, label: string): AiGhost[] {
  return ghosts.map((g, i) => ({
    ...g,
    label: i === 0 ? label : '',
    pts: g.pts.map((q) => ({ x: q.x + delta.x, y: q.y + delta.y })),
  }))
}

/** fantasmas dos elementos girados em torno de `center` */
export function turnGhosts(ghosts: AiGhost[], center: Vec2, deg: number, label: string): AiGhost[] {
  return ghosts.map((g, i) => ({
    ...g,
    label: i === 0 ? label : '',
    pts: g.pts.map((q) => rotatePoint(q, center, deg)),
  }))
}

/** "1,25" — metros com duas casas e vírgula */
export const mTxt = (v: number) => (Math.abs(v) < 5e-4 ? 0 : v).toFixed(2).replace('.', ',')
/** "37" ou "37,5" — graus */
export const degTxt = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',')
