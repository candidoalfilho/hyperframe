/**
 * Planta de forma — desenho técnico do pavimento no estilo de prancha BR:
 * eixos tracejados com bolachas e cotas entre eixos, pilares preenchidos,
 * vigas em contorno duplo com eixo tracejado, lajes com nome/espessura e
 * regiões de carga em contorno tracejado.
 *
 * Coordenadas em METROS no plano do desenho, y para CIMA (mesmo sistema do
 * modelo). Zero dependências e zero DOM — consumido pelo SVG do app e pelo
 * gerador DXF.
 */

import { columnAxisInfo, columnIsInclined, columnTopPos, projectAtPlan } from '../model/columnAxis'
import { beamPlanOutlines, offsetPolyline } from '../geometry/beamOutline'
import { beamIsInclined, beamVertexDz } from '../model/beamAxis'
import type { DimCategory, Project, Vec2 } from '../model/types'
import type { Drawing, DrawingPrimitive } from './types'
import { polygonCentroid } from '../geometry/geometry'
import { dimStyleOf } from '../model/dimensions'
import { dimensionPrimitives } from './userDims'
import {
  columnFootprint,
  columnHalfExtents,
  columnSectionInfo,
} from '../model/columnSection'

// ---------------------------------------------------------------------------
// helpers de formatação (pt-BR) e geometria
// ---------------------------------------------------------------------------

/** metros → rótulo em cm: "25", "12,5" */
function cmTxt(m: number): string {
  const c = Math.round(m * 1000) / 10
  return Number.isInteger(c) ? String(c) : String(c).replace('.', ',')
}

/** número com 1 casa decimal e vírgula: "5,0" */
function fmt1(n: number): string {
  return n.toFixed(1).replace('.', ',')
}

/** bbox de todas as primitivas (com estimativa de extensão dos textos) */
export function boundsOfPrimitives(
  prims: DrawingPrimitive[],
  margin: number,
): Drawing['bounds'] {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const add = (x: number, y: number): void => {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  for (const p of prims) {
    switch (p.kind) {
      case 'line':
        add(p.x1, p.y1)
        add(p.x2, p.y2)
        break
      case 'polyline':
        for (const pt of p.points) add(pt.x, pt.y)
        break
      case 'circle':
        add(p.cx - p.r, p.cy - p.r)
        add(p.cx + p.r, p.cy + p.r)
        break
      case 'text': {
        // estimativa: fonte mono ≈ 0,62·altura por caractere (rotação ignorada)
        const w = p.text.length * p.height * 0.62
        const a = p.align ?? 'left'
        const x0 = a === 'left' ? p.x : a === 'center' ? p.x - w / 2 : p.x - w
        add(x0, p.y)
        add(x0 + w, p.y + p.height)
        break
      }
      case 'dim': {
        add(p.x1, p.y1)
        add(p.x2, p.y2)
        const dx = p.x2 - p.x1
        const dy = p.y2 - p.y1
        const l = Math.hypot(dx, dy) || 1
        // linha de cota + texto alcançam ~1,5·offset na perpendicular
        const nx = (-dy / l) * p.offset * 1.5
        const ny = (dx / l) * p.offset * 1.5
        add(p.x1 + nx, p.y1 + ny)
        add(p.x2 + nx, p.y2 + ny)
        break
      }
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    minX = 0
    minY = 0
    maxX = 1
    maxY = 1
  }
  if (maxX - minX < 1e-6) {
    minX -= 0.5
    maxX += 0.5
  }
  if (maxY - minY < 1e-6) {
    minY -= 0.5
    maxY += 0.5
  }
  return {
    minX: minX - margin,
    minY: minY - margin,
    maxX: maxX + margin,
    maxY: maxY + margin,
  }
}

// offset paralelo com esquadria: vive em geometry/beamOutline (usado também no contorno das vigas)
export { offsetPolyline }

// ---------------------------------------------------------------------------
// planta de forma
// ---------------------------------------------------------------------------

/** extensão dos eixos além do conteúdo (m) e raio da bolacha */
const AXIS_EXT = 1.5
const BUBBLE_R = 0.25

export function buildFormworkDrawing(
  source: Project,
  planId: string,
  opts: {
    /**
     * cotas do usuário não ocultas: todas (padrão), nenhuma (false) ou só as
     * finalidades listadas (cota sem finalidade conta como 'geral')
     */
    userDims?: boolean | DimCategory[]
    /** cotas automáticas entre eixos da grelha (padrão: sim) */
    axisDims?: boolean
  } = {},
): Drawing {
  // pilar inclinado (issue #37): na planta ele aparece onde cruza o nível
  const project = projectAtPlan(source, planId)
  const plan = project.plans.find((p) => p.id === planId)
  if (!plan) throw new Error(`Planta de forma não encontrada: ${planId}`)

  const prims: DrawingPrimitive[] = []

  // ---- extensão do conteúdo (pilares, vigas, lajes, regiões e eixos) ----
  let cMinX = Infinity
  let cMinY = Infinity
  let cMaxX = -Infinity
  let cMaxY = -Infinity
  const addPt = (x: number, y: number): void => {
    if (x < cMinX) cMinX = x
    if (x > cMaxX) cMaxX = x
    if (y < cMinY) cMinY = y
    if (y > cMaxY) cMaxY = y
  }
  for (const c of project.columns) {
    const { dx, dy } = columnHalfExtents(c)
    addPt(c.pos.x - dx, c.pos.y - dy)
    addPt(c.pos.x + dx, c.pos.y + dy)
  }
  for (const b of plan.beams) for (const p of b.path) addPt(p.x, p.y)
  for (const s of plan.slabs) for (const p of s.polygon) addPt(p.x, p.y)
  for (const r of plan.loadRegions) for (const p of r.polygon) addPt(p.x, p.y)
  for (const a of project.grid.xAxes) {
    if (a.pos < cMinX) cMinX = a.pos
    if (a.pos > cMaxX) cMaxX = a.pos
  }
  for (const a of project.grid.yAxes) {
    if (a.pos < cMinY) cMinY = a.pos
    if (a.pos > cMaxY) cMaxY = a.pos
  }
  if (!Number.isFinite(cMinX)) {
    cMinX = 0
    cMaxX = 10
  }
  if (!Number.isFinite(cMinY)) {
    cMinY = 0
    cMaxY = 10
  }
  if (cMaxX - cMinX < 1e-6) cMaxX = cMinX + 1
  if (cMaxY - cMinY < 1e-6) cMaxY = cMinY + 1

  // ---- eixos com bolachas nas DUAS pontas ----
  const bubble = (cx: number, cy: number, label: string): void => {
    prims.push({ kind: 'circle', cx, cy, r: BUBBLE_R, layer: 'EIXOS' })
    prims.push({
      kind: 'text',
      x: cx,
      y: cy - 0.07, // baseline ≈ centro óptico da bolacha
      text: label,
      height: 0.2,
      layer: 'EIXOS',
      align: 'center',
    })
  }
  for (const a of project.grid.xAxes) {
    const yLo = cMinY - AXIS_EXT
    const yHi = cMaxY + AXIS_EXT
    prims.push({ kind: 'line', x1: a.pos, y1: yLo, x2: a.pos, y2: yHi, layer: 'EIXOS', dashed: true })
    bubble(a.pos, yLo - BUBBLE_R, a.label)
    bubble(a.pos, yHi + BUBBLE_R, a.label)
  }
  for (const a of project.grid.yAxes) {
    const xLo = cMinX - AXIS_EXT
    const xHi = cMaxX + AXIS_EXT
    prims.push({ kind: 'line', x1: xLo, y1: a.pos, x2: xHi, y2: a.pos, layer: 'EIXOS', dashed: true })
    bubble(xLo - BUBBLE_R, a.pos, a.label)
    bubble(xHi + BUBBLE_R, a.pos, a.label)
  }

  // ---- cotas entre eixos adjacentes, afastadas para fora do conteúdo ----
  const withAxisDims = opts.axisDims !== false
  const xs = [...project.grid.xAxes].sort((a, b) => a.pos - b.pos)
  for (let i = 0; withAxisDims && i + 1 < xs.length; i++) {
    const a = xs[i]
    const b = xs[i + 1]
    prims.push({
      kind: 'dim',
      x1: a.pos,
      y1: cMinY,
      x2: b.pos,
      y2: cMinY,
      offset: -1.0, // linha de cota abaixo do conteúdo (normal +y → offset negativo)
      height: 0.3, // m de modelo — escala junto com o conteúdo na prancha
      text: String(Math.round((b.pos - a.pos) * 100)),
      layer: 'COTAS',
    })
  }
  const ys = [...project.grid.yAxes].sort((a, b) => a.pos - b.pos)
  for (let i = 0; withAxisDims && i + 1 < ys.length; i++) {
    const a = ys[i]
    const b = ys[i + 1]
    prims.push({
      kind: 'dim',
      x1: cMinX,
      y1: a.pos,
      x2: cMinX,
      y2: b.pos,
      offset: 1.0, // segmento p/ +y tem normal −x → offset positivo joga p/ a esquerda
      height: 0.3,
      text: String(Math.round((b.pos - a.pos) * 100)),
      layer: 'COTAS',
    })
  }

  // ---- lajes: cruz diagonal + nome + espessura no centróide ----
  for (const s of plan.slabs) {
    const c = polygonCentroid(s.polygon)
    const t = 0.3 // meia-dimensão da cruz
    prims.push({ kind: 'line', x1: c.x - t, y1: c.y - t, x2: c.x + t, y2: c.y + t, layer: 'LAJES' })
    prims.push({ kind: 'line', x1: c.x - t, y1: c.y + t, x2: c.x + t, y2: c.y - t, layer: 'LAJES' })
    prims.push({
      kind: 'text',
      x: c.x,
      y: c.y + t + 0.08,
      text: s.name,
      height: 0.18,
      layer: 'LAJES',
      align: 'center',
    })
    prims.push({
      kind: 'text',
      x: c.x,
      y: c.y - t - 0.23,
      text: `h=${cmTxt(s.thickness)}`,
      height: 0.15,
      layer: 'LAJES',
      align: 'center',
    })
  }

  // ---- regiões (escada, reservatório, furo…): contorno tracejado; furos
  //      levam X de vazio (convenção de planta de forma) ----
  for (const r of plan.loadRegions) {
    prims.push({
      kind: 'polyline',
      points: r.polygon.map((p) => ({ ...p })),
      closed: true,
      layer: 'CONTORNO',
      dashed: true,
    })
    const c = polygonCentroid(r.polygon)
    const isOpening = r.kind === 'furo' || (r.kind === 'escada' && (r.stair?.opening ?? true))
    if (isOpening) {
      let minX = Infinity
      let minY = Infinity
      let maxX = -Infinity
      let maxY = -Infinity
      for (const p of r.polygon) {
        minX = Math.min(minX, p.x)
        minY = Math.min(minY, p.y)
        maxX = Math.max(maxX, p.x)
        maxY = Math.max(maxY, p.y)
      }
      prims.push({ kind: 'line', x1: minX, y1: minY, x2: maxX, y2: maxY, layer: 'CONTORNO' })
      prims.push({ kind: 'line', x1: minX, y1: maxY, x2: maxX, y2: minY, layer: 'CONTORNO' })
    }
    prims.push({
      kind: 'text',
      x: c.x,
      y: c.y,
      text:
        r.kind === 'furo'
          ? `${r.name} (furo)`
          : `${r.name} g=${fmt1(r.g)} q=${fmt1(r.q)} kN/m²`,
      height: 0.15,
      layer: 'CONTORNO',
      align: 'center',
    })
  }

  // ---- vigas: contorno + eixo tracejado + nome no 1º trecho ----
  const outlines = beamPlanOutlines(plan.beams, project.columns.map((c) => columnFootprint(c)))
  for (const b of plan.beams) {
    // remove vértices repetidos p/ não degenerar o offset
    const path: Vec2[] = []
    const segOf: number[] = [] // índice do segmento original de cada vértice
    for (let i = 0; i < b.path.length; i++) {
      const p = b.path[i]
      const last = path[path.length - 1]
      if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 1e-6) {
        path.push(p)
        segOf.push(Math.min(i, b.path.length - 2))
      }
    }
    if (path.length < 2) continue
    const hasOverrides = (b.segmentSections ?? []).some((s) => s != null)
    // contorno com os encontros fechados: cantos completos, sem linhas dentro
    // dos nós, e a viga parando na face do pilar (issue #32)
    for (const [x1, y1, x2, y2] of outlines.get(b.id) ?? []) {
      prims.push({ kind: 'line', x1, y1, x2, y2, layer: 'VIGAS' })
    }
    // eixo da seção: o traçado, ou a paralela a ele na viga alinhada pela face (issue #42)
    prims.push({
      kind: 'polyline',
      points: (b.offset ? offsetPolyline(path, b.offset) : path).map((p) => ({ ...p })),
      layer: 'VIGAS',
      dashed: true,
    })

    // rótulo ao longo do PRIMEIRO trecho, mantido em pé
    const dx = path[1].x - path[0].x
    const dy = path[1].y - path[0].y
    const l = Math.hypot(dx, dy) || 1
    let nx = -dy / l
    let ny = dx / l
    // rótulo sempre acima (ou à esquerda em vigas verticais)
    if (ny < -1e-9 || (Math.abs(ny) <= 1e-9 && nx > 0)) {
      nx = -nx
      ny = -ny
    }
    let ang = (Math.atan2(dy, dx) * 180) / Math.PI
    if (ang > 90 || ang <= -90) ang += 180
    if (ang > 180) ang -= 360
    const firstSec = b.segmentSections?.[segOf[0]] ?? b.section
    const off = firstSec.bw / 2 + 0.12
    const sectionsTxt = hasOverrides
      ? [...new Set((path.slice(0, -1).map((_, i) => b.segmentSections?.[segOf[i]] ?? b.section)).map((s) => `${cmTxt(s.bw)}x${cmTxt(s.h)}`))].join(' / ')
      : `${cmTxt(b.section.bw)}x${cmTxt(b.section.h)}`
    prims.push({
      kind: 'text',
      x: (path[0].x + path[1].x) / 2 + nx * off,
      y: (path[0].y + path[1].y) / 2 + ny * off,
      text: `${b.name} ${sectionsTxt}${beamIsInclined(b) ? ' (inclinada)' : ''}`,
      height: 0.15,
      layer: 'TEXTOS',
      rotation: ang,
      align: 'center',
    })
    // viga inclinada (issue #37): desnível de cada vértice em relação ao pavimento, cm
    if (beamIsInclined(b)) {
      b.path.forEach((q, i) => {
        const dz = beamVertexDz(b, i)
        const v = (Math.abs(dz) * 100).toFixed(1).replace(/\.0$/, '').replace('.', ',')
        prims.push({
          kind: 'text',
          x: q.x + 0.12,
          y: q.y - 0.28,
          text: dz === 0 ? '(±0)' : `(${dz > 0 ? '+' : '−'}${v})`,
          height: 0.11,
          layer: 'TEXTOS',
        })
      })
    }

    // ---- furos na alma: marca tracejada sobre o eixo + rótulo ----
    for (const op of b.openings ?? []) {
      // ponto no eixo na posição op.x
      let acc = 0
      let px = path[0].x
      let py = path[0].y
      let tx = 1
      let ty = 0
      for (let i = 0; i + 1 < path.length; i++) {
        const sl = Math.hypot(path[i + 1].x - path[i].x, path[i + 1].y - path[i].y)
        if (op.x <= acc + sl || i + 2 === path.length) {
          const t = sl < 1e-9 ? 0 : Math.min(Math.max((op.x - acc) / sl, 0), 1)
          px = path[i].x + (path[i + 1].x - path[i].x) * t
          py = path[i].y + (path[i + 1].y - path[i].y) * t
          tx = (path[i + 1].x - path[i].x) / (sl || 1)
          ty = (path[i + 1].y - path[i].y) / (sl || 1)
          break
        }
        acc += sl
      }
      const hw = op.width / 2
      const hb = (b.section.bw / 2) * 1.0
      const nx2 = -ty
      const ny2 = tx
      prims.push({
        kind: 'polyline',
        points: [
          { x: px - tx * hw - nx2 * hb, y: py - ty * hw - ny2 * hb },
          { x: px + tx * hw - nx2 * hb, y: py + ty * hw - ny2 * hb },
          { x: px + tx * hw + nx2 * hb, y: py + ty * hw + ny2 * hb },
          { x: px - tx * hw + nx2 * hb, y: py - ty * hw + ny2 * hb },
        ],
        closed: true,
        layer: 'CONTORNO',
        dashed: true,
      })
      prims.push({
        kind: 'text',
        x: px + nx2 * (hb + 0.1),
        y: py + ny2 * (hb + 0.1),
        text: `FURO ${cmTxt(op.width)}x${cmTxt(op.height)}`,
        height: 0.12,
        layer: 'CONTORNO',
        align: 'center',
      })
    }
  }

  // ---- pilares por último (aspecto preenchido sobre as vigas) ----
  // rótulos: pilares no mesmo ponto (tramos empilhados, issue #37) dividem o
  // canto — mesmo texto junta os nomes, textos diferentes vão em linhas
  const labels = new Map<string, { x: number; y: number; lines: { names: string[]; rest: string }[] }>()
  for (const c of project.columns) {
    const info = columnSectionInfo(c.section)
    if (info.kind === 'circle') {
      prims.push({
        kind: 'circle',
        cx: c.pos.x,
        cy: c.pos.y,
        r: info.bu / 2,
        layer: 'PILARES',
        filled: true,
      })
    } else {
      prims.push({
        kind: 'polyline',
        points: columnFootprint(c),
        closed: true,
        layer: 'PILARES',
      })
    }
    // pilar inclinado: projeção do eixo, da base ao topo, e o ângulo no rótulo
    const base = source.columns.find((o) => o.id === c.id) ?? c
    let rest = info.label
    if (columnIsInclined(base)) {
      const top = columnTopPos(base)
      prims.push({ kind: 'line', x1: base.pos.x, y1: base.pos.y, x2: top.x, y2: top.y, layer: 'PILARES', dashed: true })
      const ang = columnAxisInfo(base, source.levels).angleDeg
      rest += ` (inclinado ${ang.toFixed(1).replace('.', ',')}°)`
    }
    const { dx, dy } = columnHalfExtents(c)
    const x = c.pos.x + dx + 0.06
    const y = c.pos.y + dy + 0.06
    const key = `${Math.round(c.pos.x * 100)}:${Math.round(c.pos.y * 100)}`
    const at = labels.get(key) ?? { x, y, lines: [] }
    const same = at.lines.find((l) => l.rest === rest)
    if (same) same.names.push(c.name)
    else at.lines.push({ names: [c.name], rest })
    labels.set(key, at)
  }
  for (const at of labels.values()) {
    at.lines.forEach((l, i) => {
      prims.push({
        kind: 'text',
        x: at.x,
        y: at.y + i * 0.22,
        text: `${l.names.join('/')} ${l.rest}`,
        height: 0.15,
        layer: 'TEXTOS',
      })
    })
  }

  // ---- cotas do usuário (issue #10): as mesmas do editor, exceto as ocultas ----
  if (opts.userDims !== false) {
    const style = dimStyleOf(project)
    const only = Array.isArray(opts.userDims) ? opts.userDims : null
    for (const d of plan.dimensions ?? []) {
      if (d.hidden) continue
      if (only && !only.includes(d.category ?? 'geral')) continue
      prims.push(...dimensionPrimitives(d, style))
    }
  }

  // ---- título no canto inferior esquerdo ----
  const b0 = boundsOfPrimitives(prims, 0)
  const title = `PLANTA DE FORMA — ${plan.name}` // escala real fica no carimbo da prancha
  prims.push({
    kind: 'text',
    x: b0.minX,
    y: b0.minY - 0.6,
    text: title,
    height: 0.25,
    layer: 'TEXTOS',
  })

  return { title, primitives: prims, bounds: boundsOfPrimitives(prims, 2) }
}
