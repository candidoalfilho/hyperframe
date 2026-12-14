/**
 * Alinhamento da viga pela FACE do pilar (issue #42).
 *
 * A viga é lançada pelo eixo, de pilar a pilar. Quando ela é mais estreita ou
 * mais larga que o pilar, ou quando o pilar está encostado na divisa, o
 * projetista quer a face da viga rente à face do pilar. Em vez de mover o
 * traçado (o que soltaria a viga das outras vigas e das lajes apoiadas nela), a
 * viga ganha um deslocamento do eixo (`Beam.offset`, positivo à esquerda de
 * quem percorre o traçado): as ligações ficam onde estão e só a seção se desloca.
 *
 * Aqui se calcula o deslocamento que encosta uma face da viga na face dos
 * pilares que ela cruza. Unidades em metros.
 */

import { projectAtPlan } from './columnAxis'
import type { Beam, Column, Project, Vec2 } from './types'
import { columnHalfExtents } from './columnSection'

export type BeamAlignSide = 'left' | 'right'

export interface BeamFaceAlign {
  /** deslocamento do eixo que deixa a face da viga rente à face dos pilares */
  offset: number
  /** pilares que ficam com a face rente à da viga */
  flush: string[]
  /** pilares sob a viga cuja face não coincide com a dos demais */
  others: string[]
}

/** folga para considerar que o traçado passa pela seção do pilar (a mesma da análise), m */
const CAPTURE = 0.02

/** pilares que existem em algum pavimento que usa a planta */
function columnsOfPlan(project: Pick<Project, 'levels' | 'columns'>, planId: string): Column[] {
  const sorted = [...project.levels].sort((a, b) => a.elevation - b.elevation)
  const idx = new Map(sorted.map((l, i) => [l.id, i]))
  const used = sorted.map((l, i) => (l.planId === planId ? i : -1)).filter((i) => i >= 0)
  if (used.length === 0) return project.columns
  // pilar inclinado (issue #37): na posição do nível de referência da planta
  return projectAtPlan(project, planId).columns.filter((c) => {
    const ib = idx.get(c.baseLevelId) ?? 0
    const it = idx.get(c.topLevelId) ?? sorted.length - 1
    return used.some((i) => i >= ib && i <= it)
  })
}

interface Crossing {
  name: string
  /** posição ao longo do traçado, m */
  s: number
  /** distância do centro do pilar ao traçado, positiva à esquerda, m */
  dn: number
  /** meia dimensão do pilar na direção transversal à viga, m */
  hn: number
  /** largura da viga no trecho, m */
  bw: number
}

/** pilares cuja seção o traçado da viga cruza, na ordem do traçado */
function crossings(project: Pick<Project, 'levels' | 'columns'>, planId: string, beam: Beam): Crossing[] {
  const out = new Map<string, Crossing>()
  let acc = 0
  for (let i = 0; i + 1 < beam.path.length; i++) {
    const a = beam.path[i]
    const b = beam.path[i + 1]
    const L = Math.hypot(b.x - a.x, b.y - a.y)
    if (L < 1e-6) continue
    const ux = (b.x - a.x) / L
    const uy = (b.y - a.y) / L
    const bw = (beam.segmentSections?.[i] ?? beam.section).bw
    for (const c of columnsOfPlan(project, planId)) {
      const he = columnHalfExtents(c)
      // ponto do trecho mais próximo do centro do pilar
      const t = Math.min(L, Math.max(0, (c.pos.x - a.x) * ux + (c.pos.y - a.y) * uy))
      const q: Vec2 = { x: a.x + ux * t, y: a.y + uy * t }
      if (Math.abs(q.x - c.pos.x) > he.dx + CAPTURE || Math.abs(q.y - c.pos.y) > he.dy + CAPTURE) continue
      const dn = -(c.pos.x - a.x) * uy + (c.pos.y - a.y) * ux
      const prev = out.get(c.id)
      if (prev && Math.abs(prev.dn) <= Math.abs(dn)) continue
      out.set(c.id, { name: c.name, s: acc + t, dn, hn: he.dx * Math.abs(uy) + he.dy * Math.abs(ux), bw })
    }
    acc += L
  }
  return [...out.values()].sort((p, q) => p.s - q.s)
}

/**
 * Deslocamento do eixo que encosta a face `side` da viga na face dos pilares
 * que ela cruza. Se os pilares não estão alinhados entre si, vale a face da
 * maioria (no empate, a do primeiro pilar do traçado) e os demais vêm em
 * `others`. null = a viga não cruza nenhum pilar.
 */
export function beamFaceOffset(
  project: Pick<Project, 'levels' | 'columns'>,
  planId: string,
  beam: Beam,
  side: BeamAlignSide,
): BeamFaceAlign | null {
  const cs = crossings(project, planId, beam)
  if (cs.length === 0) return null
  const sg = side === 'left' ? 1 : -1
  // face do pilar em dn + sg·hn; face da viga em offset + sg·bw/2
  const want = cs.map((c) => Math.round((c.dn + sg * (c.hn - c.bw / 2)) * 1000) / 1000)
  let best = want[0]
  let bestN = 0
  for (const w of want) {
    const n = want.filter((v) => Math.abs(v - w) < 1e-9).length
    if (n > bestN) {
      best = w
      bestN = n
    }
  }
  return {
    offset: best,
    flush: cs.filter((_, i) => Math.abs(want[i] - best) < 1e-9).map((c) => c.name),
    others: cs.filter((_, i) => Math.abs(want[i] - best) >= 1e-9).map((c) => c.name),
  }
}

/**
 * Quanto a largura da viga passa da face de cada pilar que ela cruza, com o
 * deslocamento atual: lado esquerdo e lado direito, m (≤ 0 = dentro do pilar).
 */
export function beamOverhangs(
  project: Pick<Project, 'levels' | 'columns'>,
  planId: string,
  beam: Beam,
): { column: string; left: number; right: number }[] {
  const off = beam.offset ?? 0
  return crossings(project, planId, beam).map((c) => ({
    column: c.name,
    left: off + c.bw / 2 - (c.dn + c.hn),
    right: c.dn - c.hn - (off - c.bw / 2),
  }))
}

/**
 * Lado da viga voltado para FORA da planta: o oposto ao centro dos pilares.
 * Serve para alinhar de uma vez as vigas do contorno pela face externa.
 */
export function beamOuterSide(project: Pick<Project, 'levels' | 'columns'>, planId: string, beam: Beam): BeamAlignSide {
  const cols = columnsOfPlan(project, planId)
  if (cols.length === 0 || beam.path.length < 2) return 'left'
  const cx = cols.reduce((s, c) => s + c.pos.x, 0) / cols.length
  const cy = cols.reduce((s, c) => s + c.pos.y, 0) / cols.length
  // trecho mais longo decide
  let best = 0
  let a = beam.path[0]
  let b = beam.path[1]
  for (let i = 0; i + 1 < beam.path.length; i++) {
    const L = Math.hypot(beam.path[i + 1].x - beam.path[i].x, beam.path[i + 1].y - beam.path[i].y)
    if (L > best) {
      best = L
      a = beam.path[i]
      b = beam.path[i + 1]
    }
  }
  const mx = (a.x + b.x) / 2
  const my = (a.y + b.y) / 2
  // normal à esquerda · vetor do centro da planta ao meio da viga
  const dot = -(b.y - a.y) * (mx - cx) + (b.x - a.x) * (my - cy)
  return dot >= 0 ? 'left' : 'right'
}

/** para onde aponta o lado da viga na planta (y para cima): rótulo do botão */
export function beamSideLabel(beam: Pick<Beam, 'path'>, side: BeamAlignSide): 'de cima' | 'de baixo' | 'esquerda' | 'direita' {
  let best = 0
  let dx = 1
  let dy = 0
  for (let i = 0; i + 1 < beam.path.length; i++) {
    const ex = beam.path[i + 1].x - beam.path[i].x
    const ey = beam.path[i + 1].y - beam.path[i].y
    const L = Math.hypot(ex, ey)
    if (L > best) {
      best = L
      dx = ex / L
      dy = ey / L
    }
  }
  const sg = side === 'left' ? 1 : -1
  const nx = -dy * sg
  const ny = dx * sg
  if (Math.abs(ny) >= Math.abs(nx)) return ny > 0 ? 'de cima' : 'de baixo'
  return nx > 0 ? 'direita' : 'esquerda'
}
