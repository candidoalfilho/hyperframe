import { columnFootprint, type Beam, type Column, type FloorPlan, type Grid, type Vec2 } from '@hyperframe/engine'

/**
 * Cotas temporárias (issue #44): as medidas que aparecem ao selecionar um
 * pilar ou uma viga — distância até a referência mais próxima de cada lado,
 * comprimento e seção — e que podem ser editadas ali mesmo. Só geometria,
 * sem React: a camada desenha e o store aplica.
 */

/** de onde se mede: entre eixos/centros ou entre faces */
export type TempDimMode = 'centro' | 'face'

export interface TempDimSettings {
  on: boolean
  mode: TempDimMode
}

export const TEMP_DIM_MODE_LABEL: Record<TempDimMode, { name: string; short: string; hint: string }> = {
  centro: { name: 'Eixos e centros', short: 'eixos', hint: 'centro do pilar e linha da viga até o eixo ou centro vizinho' },
  face: { name: 'Faces', short: 'faces', hint: 'face do elemento até a face vizinha (ou até o eixo)' },
}

/** o que muda quando o valor é editado */
export type TempDimEdit =
  /** o elemento anda ao longo de `dir` (unitário, apontando para a referência) */
  | { type: 'move'; dir: Vec2 }
  /** dimensão da seção do pilar */
  | { type: 'column-section'; key: 'bw' | 'h' | 'd' }
  /** largura da viga */
  | { type: 'beam-width' }
  /** comprimento do trecho `seg` da viga */
  | { type: 'beam-length'; seg: number }

export interface TempDim {
  id: string
  /** extremos da linha de cota, m */
  a: Vec2
  b: Vec2
  /** valor medido, m */
  value: number
  /** unidade de exibição e de digitação */
  unit: 'm' | 'cm'
  /** o que a cota mede, ex.: "até o eixo B" */
  title: string
  /**
   * afastamento da linha de cota em relação a a–b: sentido (unitário) e
   * distância em PIXELS — a camada aplica, para a cota não cobrir o elemento
   */
  normal?: Vec2
  offsetPx?: number
  edit: TempDimEdit
}

/** não mede até uma referência colada no elemento */
const MIN_GAP = 1e-3
/** folga para considerar dois elementos "na mesma faixa" */
const BAND_TOL = 0.25

interface Box {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

function boxOf(col: Pick<Column, 'section' | 'rotationDeg' | 'pos'>): Box {
  const fp = columnFootprint(col)
  return {
    minX: Math.min(...fp.map((p) => p.x)),
    maxX: Math.max(...fp.map((p) => p.x)),
    minY: Math.min(...fp.map((p) => p.y)),
    maxY: Math.max(...fp.map((p) => p.y)),
  }
}

interface Candidate {
  /** distância medida no modo corrente, m (> 0) */
  d: number
  /** coordenada onde a linha de cota termina (na direção medida) */
  at: number
  title: string
}

const better = (a: Candidate | null, b: Candidate): Candidate => (!a || b.d < a.d - 1e-9 ? b : a)

/**
 * Cotas de um pilar: nos quatro sentidos, a distância até o eixo ou o pilar
 * mais próximo que esteja na mesma faixa, e as dimensões da seção.
 */
export function columnTempDims(
  col: Pick<Column, 'id' | 'name' | 'section' | 'rotationDeg' | 'pos'>,
  columns: Pick<Column, 'id' | 'name' | 'section' | 'rotationDeg' | 'pos'>[],
  grid: Grid,
  mode: TempDimMode,
  opts: { section?: boolean } = {},
): TempDim[] {
  const out: TempDim[] = []
  const me = boxOf(col)
  const others = columns.filter((c) => c.id !== col.id).map((c) => ({ c, box: boxOf(c) }))

  for (const axis of ['x', 'y'] as const) {
    for (const sign of [-1, 1] as const) {
      // tudo é escrito para o eixo x; em y os papéis trocam
      const pos = axis === 'x' ? col.pos.x : col.pos.y
      const lo = axis === 'x' ? me.minX : me.minY
      const hi = axis === 'x' ? me.maxX : me.maxY
      const start = mode === 'centro' ? pos : sign > 0 ? hi : lo
      let best: Candidate | null = null
      for (const ax of axis === 'x' ? grid.xAxes : grid.yAxes) {
        const d = (ax.pos - start) * sign
        if (d > MIN_GAP) best = better(best, { d, at: ax.pos, title: `até o eixo ${ax.label}` })
      }
      for (const { c, box } of others) {
        // só pilares na mesma faixa (as projeções se sobrepõem, com folga)
        const overlap =
          axis === 'x'
            ? box.minY <= me.maxY + BAND_TOL && box.maxY >= me.minY - BAND_TOL
            : box.minX <= me.maxX + BAND_TOL && box.maxX >= me.minX - BAND_TOL
        if (!overlap) continue
        const oPos = axis === 'x' ? c.pos.x : c.pos.y
        const oNear = axis === 'x' ? (sign > 0 ? box.minX : box.maxX) : sign > 0 ? box.minY : box.maxY
        const at = mode === 'centro' ? oPos : oNear
        const d = (at - start) * sign
        if (d > MIN_GAP)
          best = better(best, { d, at, title: mode === 'centro' ? `até o centro do ${c.name}` : `até a face do ${c.name}` })
      }
      if (!best) continue
      const a = axis === 'x' ? { x: start, y: col.pos.y } : { x: col.pos.x, y: start }
      const b = axis === 'x' ? { x: best.at, y: col.pos.y } : { x: col.pos.x, y: best.at }
      out.push({
        id: `${axis}${sign > 0 ? '+' : '-'}`,
        a,
        b,
        value: best.d,
        unit: 'm',
        title: best.title,
        edit: { type: 'move', dir: axis === 'x' ? { x: sign, y: 0 } : { x: 0, y: sign } },
      })
    }
  }

  if (opts.section !== false) {
    const s = col.section
    if (s.shape === 'circle') {
      out.push({
        id: 'sec-d',
        a: { x: me.minX, y: me.maxY },
        b: { x: me.maxX, y: me.maxY },
        value: s.d,
        unit: 'cm',
        title: 'diâmetro',
        normal: { x: 0, y: 1 },
        offsetPx: 16,
        edit: { type: 'column-section', key: 'd' },
      })
    } else if (s.shape !== 'L') {
      // rotação 0/180: `h` ao longo de X; 90/270: ao longo de Y
      const hAlongX = col.rotationDeg === 0 || col.rotationDeg === 180
      out.push({
        id: 'sec-x',
        a: { x: me.minX, y: me.maxY },
        b: { x: me.maxX, y: me.maxY },
        value: me.maxX - me.minX,
        unit: 'cm',
        title: hAlongX ? 'seção — h' : 'seção — bw',
        normal: { x: 0, y: 1 },
        offsetPx: 16,
        edit: { type: 'column-section', key: hAlongX ? 'h' : 'bw' },
      })
      out.push({
        id: 'sec-y',
        a: { x: me.maxX, y: me.minY },
        b: { x: me.maxX, y: me.maxY },
        value: me.maxY - me.minY,
        unit: 'cm',
        title: hAlongX ? 'seção — bw' : 'seção — h',
        normal: { x: 1, y: 0 },
        offsetPx: 16,
        edit: { type: 'column-section', key: hAlongX ? 'bw' : 'h' },
      })
    }
  }
  return out
}

const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y })
const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y
const cross = (a: Vec2, b: Vec2): number => a.x * b.y - a.y * b.x
const len = (a: Vec2): number => Math.hypot(a.x, a.y)

/** direção de uma polilinha reta (todos os trechos alinhados), ou null */
export function straightDir(path: Vec2[]): Vec2 | null {
  if (path.length < 2) return null
  const d = sub(path[path.length - 1], path[0])
  const L = len(d)
  if (L < 1e-6) return null
  const u = { x: d.x / L, y: d.y / L }
  for (const p of path) if (Math.abs(cross(u, sub(p, path[0]))) > 1e-4) return null
  return u
}

/**
 * Cotas de uma viga: comprimento de cada trecho, largura e — na viga reta —
 * a distância, de cada lado, até o eixo ou a viga paralela mais próxima.
 */
export function beamTempDims(
  beam: Pick<Beam, 'id' | 'name' | 'path' | 'section' | 'offset'>,
  plan: Pick<FloorPlan, 'beams'>,
  grid: Grid,
  mode: TempDimMode,
): TempDim[] {
  const out: TempDim[] = []
  const path = beam.path

  // comprimento de cada trecho, do lado esquerdo do traçado
  for (let i = 0; i + 1 < path.length; i++) {
    const d = sub(path[i + 1], path[i])
    const L = len(d)
    if (L < 1e-6) continue
    out.push({
      id: `len:${i}`,
      a: path[i],
      b: path[i + 1],
      value: L,
      unit: 'm',
      title: path.length > 2 ? `comprimento do trecho ${i + 1}` : 'comprimento',
      normal: { x: -d.y / L, y: d.x / L },
      offsetPx: 18,
      edit: { type: 'beam-length', seg: i },
    })
  }

  // largura: atravessando a viga, a 1/4 do trecho mais longo
  let longest = 0
  for (let i = 1; i + 1 < path.length; i++)
    if (len(sub(path[i + 1], path[i])) > len(sub(path[longest + 1], path[longest]))) longest = i
  {
    const d = sub(path[longest + 1], path[longest])
    const L = len(d)
    if (L > 1e-6) {
      const u = { x: d.x / L, y: d.y / L }
      const n = { x: -u.y, y: u.x }
      const off = beam.offset ?? 0
      const c = { x: path[longest].x + u.x * L * 0.25 + n.x * off, y: path[longest].y + u.y * L * 0.25 + n.y * off }
      const hw = beam.section.bw / 2
      out.push({
        id: 'bw',
        a: { x: c.x - n.x * hw, y: c.y - n.y * hw },
        b: { x: c.x + n.x * hw, y: c.y + n.y * hw },
        value: beam.section.bw,
        unit: 'cm',
        title: 'largura (bw)',
        edit: { type: 'beam-width' },
      })
    }
  }

  // posição: só na viga reta (na quebrada não há "um lado")
  const u = straightDir(path)
  if (!u) return out
  // `+ 0` tira o zero negativo (a direção vai para o store e para os testes)
  const n = { x: -u.y + 0, y: u.x + 0 }
  const p0 = path[0]
  const L = dot(sub(path[path.length - 1], p0), u)
  const mid = { x: p0.x + (u.x * L) / 2, y: p0.y + (u.y * L) / 2 }
  const off = beam.offset ?? 0
  const hw = beam.section.bw / 2

  for (const sign of [-1, 1] as const) {
    // de onde sai a medida, ao longo de n (0 = linha de lançamento)
    const start = mode === 'centro' ? 0 : off + sign * hw
    let best: Candidate | null = null
    // eixos paralelos à viga
    const horizontal = Math.abs(u.y) < 1e-6
    const vertical = Math.abs(u.x) < 1e-6
    if (horizontal || vertical) {
      for (const ax of horizontal ? grid.yAxes : grid.xAxes) {
        const t = horizontal ? (ax.pos - p0.y) * n.y : (ax.pos - p0.x) * n.x
        const d = (t - start) * sign
        if (d > MIN_GAP) best = better(best, { d, at: t, title: `até o eixo ${ax.label}` })
      }
    }
    // vigas paralelas que correm ao lado (as projeções se sobrepõem)
    for (const o of plan.beams) {
      if (o.id === beam.id) continue
      const ou = straightDir(o.path)
      if (!ou || Math.abs(cross(u, ou)) > 1e-3) continue
      const s0 = dot(sub(o.path[0], p0), u)
      const s1 = dot(sub(o.path[o.path.length - 1], p0), u)
      if (Math.min(Math.max(s0, s1), L) - Math.max(Math.min(s0, s1), 0) < 0.1) continue
      const t0 = dot(sub(o.path[0], p0), n)
      // o deslocamento da outra viga é medido no sentido DELA
      const oOff = (o.offset ?? 0) * (dot(u, ou) > 0 ? 1 : -1)
      const t = mode === 'centro' ? t0 : t0 + oOff - sign * (o.section.bw / 2)
      const d = (t - start) * sign
      if (d > MIN_GAP)
        best = better(best, { d, at: t, title: mode === 'centro' ? `até a linha da ${o.name}` : `até a face da ${o.name}` })
    }
    if (!best) continue
    out.push({
      id: `side${sign > 0 ? '+' : '-'}`,
      a: { x: mid.x + n.x * start, y: mid.y + n.y * start },
      b: { x: mid.x + n.x * best.at, y: mid.y + n.y * best.at },
      value: best.d,
      unit: 'm',
      title: best.title,
      edit: { type: 'move', dir: { x: n.x * sign + 0, y: n.y * sign + 0 } },
    })
  }
  return out
}

/** valor como aparece na cota: m com 2 casas (3 quando faz falta), cm sem zeros à toa */
export function tempDimText(value: number, unit: 'm' | 'cm'): string {
  if (unit === 'cm') {
    const v = Math.round(value * 1000) / 10
    return v.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 1 })
  }
  const mm = Math.round(value * 1000)
  return (mm / 1000).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: mm % 10 === 0 ? 2 : 3,
  })
}

/** texto digitado → metros (vírgula ou ponto); null se não for um número positivo */
export function parseTempDim(text: string, unit: 'm' | 'cm'): number | null {
  const t = text.trim().replace(/\s/g, '').replace(',', '.')
  if (!/^\d*\.?\d+$|^\d+\.$/.test(t)) return null
  const v = Number(t)
  if (!Number.isFinite(v) || v <= 0) return null
  return unit === 'cm' ? v / 100 : v
}
