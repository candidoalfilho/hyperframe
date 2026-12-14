import type { Column, Level, Project, Vec2 } from './types'
import { columnWorldDirs } from './columnSection'

/**
 * Eixo do pilar no espaço (issue #37). O pilar é uma reta da base ao topo:
 * `pos` é a posição da BASE em planta e `topOffset` o deslocamento do topo em
 * relação à base. Sem `topOffset` o pilar é vertical e tudo aqui devolve `pos`
 * (o MESMO objeto — quem memoiza por referência não percebe diferença).
 *
 * Inclinação por tramo: dois pilares empilhados (o de cima nasce no nó do topo
 * do de baixo).
 */

const EPS = 1e-6

/** o topo sai da vertical da base? */
export function columnIsInclined(col: Pick<Column, 'topOffset'>): boolean {
  const o = col.topOffset
  return !!o && (Math.abs(o.x) > EPS || Math.abs(o.y) > EPS)
}

/**
 * Posição do eixo em planta na cota `z`, com a base em `zBase` e o topo em
 * `zTop`. Fora do intervalo prende na ponta mais próxima (o arranque abaixo da
 * base desce na vertical).
 */
export function columnPosAtElevation(
  col: Pick<Column, 'pos' | 'topOffset'>,
  zBase: number,
  zTop: number,
  z: number,
): Vec2 {
  if (!columnIsInclined(col)) return col.pos
  const h = zTop - zBase
  const t = h > EPS ? Math.min(1, Math.max(0, (z - zBase) / h)) : 0
  if (t === 0) return col.pos
  return { x: col.pos.x + col.topOffset!.x * t, y: col.pos.y + col.topOffset!.y * t }
}

/** cotas da base e do topo do pilar (níveis ausentes: primeiro e último) */
export function columnElevations(
  col: Pick<Column, 'baseLevelId' | 'topLevelId'>,
  levels: Level[],
): { zBase: number; zTop: number } {
  let lo = Infinity
  let hi = -Infinity
  let zBase: number | undefined
  let zTop: number | undefined
  for (const l of levels) {
    if (l.elevation < lo) lo = l.elevation
    if (l.elevation > hi) hi = l.elevation
    if (l.id === col.baseLevelId) zBase = l.elevation
    if (l.id === col.topLevelId) zTop = l.elevation
  }
  return { zBase: zBase ?? (Number.isFinite(lo) ? lo : 0), zTop: zTop ?? (Number.isFinite(hi) ? hi : 0) }
}

/** posição do eixo em planta no nível dado */
export function columnPosAtLevel(col: Column, levels: Level[], levelId: string): Vec2 {
  if (!columnIsInclined(col)) return col.pos
  const lv = levels.find((l) => l.id === levelId)
  if (!lv) return col.pos
  const { zBase, zTop } = columnElevations(col, levels)
  return columnPosAtElevation(col, zBase, zTop, lv.elevation)
}

/** posição do topo em planta */
export function columnTopPos(col: Pick<Column, 'pos' | 'topOffset'>): Vec2 {
  if (!columnIsInclined(col)) return col.pos
  return { x: col.pos.x + col.topOffset!.x, y: col.pos.y + col.topOffset!.y }
}

export interface ColumnAxisInfo {
  inclined: boolean
  zBase: number
  zTop: number
  /** altura (diferença de cotas), m */
  height: number
  /** comprimento real do eixo, m */
  length: number
  /** afastamento do topo em planta, m */
  run: number
  /** ângulo com a vertical, graus */
  angleDeg: number
  /** comprimento real ÷ altura (1 no pilar vertical) */
  lengthFactor: number
}

/** geometria do eixo: altura, comprimento real e ângulo com a vertical */
export function columnAxisInfo(col: Column, levels: Level[]): ColumnAxisInfo {
  const { zBase, zTop } = columnElevations(col, levels)
  const height = Math.max(zTop - zBase, 0)
  const inclined = columnIsInclined(col)
  const run = inclined ? Math.hypot(col.topOffset!.x, col.topOffset!.y) : 0
  const length = Math.hypot(height, run)
  return {
    inclined,
    zBase,
    zTop,
    height,
    length,
    run,
    angleDeg: height > EPS ? (Math.atan2(run, height) * 180) / Math.PI : run > EPS ? 90 : 0,
    lengthFactor: height > EPS ? length / height : 1,
  }
}

/**
 * Os pilares como estão num nível: cada pilar inclinado vem com `pos` na
 * posição em que o eixo cruza aquele nível. Pilares verticais são os mesmos
 * objetos; sem nenhum inclinado, devolve a própria lista do projeto.
 */
export function columnsAtLevel(project: Pick<Project, 'columns' | 'levels'>, levelId: string): Column[] {
  if (!project.columns.some(columnIsInclined)) return project.columns
  return project.columns.map((c) => {
    if (!columnIsInclined(c)) return c
    const pos = columnPosAtLevel(c, project.levels, levelId)
    return pos === c.pos ? c : { ...c, pos }
  })
}

/**
 * O projeto visto de um nível (para desenhos e verificações por pavimento):
 * igual ao projeto, com os pilares inclinados na posição daquele nível. Sem
 * pilar inclinado devolve o MESMO projeto.
 */
export function projectAtLevel<P extends Pick<Project, 'columns' | 'levels'>>(project: P, levelId: string): P {
  const columns = columnsAtLevel(project, levelId)
  return columns === project.columns ? project : { ...project, columns }
}

/**
 * Nível de referência de uma planta de forma: o mais baixo que a usa (é
 * também o pavimento em que as vigas da planta são dimensionadas). null =
 * nenhuma cota usa a planta.
 */
export function planLevelId(project: Pick<Project, 'levels'>, planId: string): string | null {
  let best: Level | null = null
  for (const l of project.levels) {
    if (l.planId !== planId) continue
    if (!best || l.elevation < best.elevation) best = l
  }
  return best ? best.id : null
}

/**
 * O projeto visto de uma planta de forma: pilares inclinados na posição do
 * nível de referência da planta. Sem pilar inclinado devolve o MESMO projeto.
 */
export function projectAtPlan<P extends Pick<Project, 'columns' | 'levels'>>(project: P, planId: string): P {
  if (!project.columns.some(columnIsInclined)) return project
  const id = planLevelId(project, planId)
  return id ? projectAtLevel(project, id) : project
}

/** vetor no espaço: [x, y, z] */
export type Axis3 = [number, number, number]

/**
 * Referencial do pilar no espaço: origem no eixo, na cota da base; `x` ao
 * longo do eixo (da base ao topo); `y` = direção da dimensão h da seção,
 * projetada no plano perpendicular ao eixo; `z` = x × y (direção de bw). No
 * pilar vertical: x = (0, 0, 1), y = vDir, z = uDir. É o mesmo referencial
 * local da barra no pórtico — a seção é perpendicular ao eixo.
 */
export interface ColumnFrame {
  origin: Axis3
  x: Axis3
  y: Axis3
  z: Axis3
  /** comprimento real do eixo, m */
  length: number
}

export function columnFrame(col: Column, levels: Level[]): ColumnFrame {
  const { zBase, zTop } = columnElevations(col, levels)
  const dirs = columnWorldDirs(col.rotationDeg)
  const origin: Axis3 = [col.pos.x, col.pos.y, zBase]
  const dz = Math.max(zTop - zBase, 0)
  if (!columnIsInclined(col) || dz < EPS) {
    return {
      origin,
      x: [0, 0, 1],
      y: [dirs.vDir.x, dirs.vDir.y, 0],
      z: [dirs.uDir.x, dirs.uDir.y, 0],
      length: dz,
    }
  }
  const o = col.topOffset!
  const len = Math.hypot(o.x, o.y, dz)
  const x: Axis3 = [o.x / len, o.y / len, dz / len]
  // h projetada no plano da seção (Gram–Schmidt). O eixo nunca é horizontal
  // (dz > 0), então a projeção de um vetor horizontal não se anula.
  const dot = dirs.vDir.x * x[0] + dirs.vDir.y * x[1]
  const py: Axis3 = [dirs.vDir.x - dot * x[0], dirs.vDir.y - dot * x[1], -dot * x[2]]
  const pn = Math.hypot(py[0], py[1], py[2])
  const y: Axis3 = [py[0] / pn, py[1] / pn, py[2] / pn]
  const z: Axis3 = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]]
  return { origin, x, y, z, length: len }
}

/**
 * Ponto do pilar no espaço: `p` em coordenadas da seção (x ao longo de bw, y
 * ao longo de h, a partir do centróide) e `s` a distância ao longo do eixo a
 * partir da base.
 */
export function columnFramePoint(f: ColumnFrame, p: Vec2, s: number): Axis3 {
  return [
    f.origin[0] + s * f.x[0] + p.y * f.y[0] + p.x * f.z[0],
    f.origin[1] + s * f.x[1] + p.y * f.y[1] + p.x * f.z[1],
    f.origin[2] + s * f.x[2] + p.y * f.y[2] + p.x * f.z[2],
  ]
}
