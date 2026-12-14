import type { Vec2 } from '../model/types'
import type { LatticeItem, LatticeLayout, LatticeNegatives } from '../design/latticeLayout'
import { trussZigzag } from '../design/latticeLayout'
import type { DrawingLayer, DrawingPrimitive } from './types'

/**
 * LAJES TRELIÇADAS nas pranchas (issue #34): planta de montagem do painel
 * (vigotas, sentido, positiva adicional, negativas com comprimento e dobra,
 * nervuras de travamento, tela), cortes ampliados (transversal e longitudinal
 * junto ao apoio) e a lista de armaduras separada pela função.
 * Tudo sai de `LatticeLayout` — o mesmo que a vista 3D desenha.
 */

const cm = (m: number): string => String(Math.round(m * 1000) / 10).replace('.', ',')
const fmtPhi = (phi: number): string => String(Math.round(phi * 10000) / 10).replace('.', ',')
const kg = (v: number): string => v.toFixed(1).replace('.', ',')

const ln = (a: Vec2, b: Vec2, layer: DrawingLayer, dashed = false): DrawingPrimitive => ({
  kind: 'line',
  x1: a.x,
  y1: a.y,
  x2: b.x,
  y2: b.y,
  layer,
  ...(dashed ? { dashed: true } : {}),
})
const tx = (
  p: Vec2,
  text: string,
  height: number,
  opts: { rotation?: number; align?: 'left' | 'center' | 'right' } = {},
): DrawingPrimitive => ({ kind: 'text', x: p.x, y: p.y, text, height, layer: 'TEXTOS', ...opts })
const add = (p: Vec2, d: Vec2, k: number): Vec2 => ({ x: p.x + d.x * k, y: p.y + d.y * k })
const mid = (a: Vec2, b: Vec2): Vec2 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

const itemOf = (l: LatticeLayout, role: LatticeItem['role'], label?: string) =>
  l.items.find((it) => it.role === role && (label === undefined || it.label.includes(label)))
const N = (it: LatticeItem | undefined): string => (it ? `N${it.pos}` : 'N?')

/**
 * Planta de montagem de um painel. `skipEnds` = apoios cuja negativa é
 * desenhada por outra regra (laje maciça vizinha com armadura maior).
 */
export function latticePlanPrims(l: LatticeLayout, skipEnds: Set<LatticeNegatives['end']> = new Set()): DrawingPrimitive[] {
  const prims: DrawingPrimitive[] = []
  if (l.joists.length === 0) return prims
  const { u, v } = l
  const ang = l.axis === 'x' ? 0 : 90
  const H = 0.11

  // vigotas: o eixo de cada uma, tracejado fino
  for (const j of l.joists) prims.push(ln(j.a, j.b, 'LAJES', true))

  // vigota de referência: a do meio
  const jm = l.joists[Math.floor(l.joists.length / 2)]
  const c = mid(jm.a, jm.b)
  const half = l.section.spacing / 2

  // identificação e sentido das vigotas (seta dupla)
  const groups = l.joistGroups.map((g) => `${g.n}×${cm(g.length)}`).join(' + ')
  prims.push(
    tx(add(c, v, half * 0.45), `${l.name} — ${l.designation} · ${l.truss}`, 0.15, { rotation: ang, align: 'center' }),
    tx(
      add(c, v, -half * 0.55),
      `${l.joists.length} vigotas c/ ${cm(l.section.spacing)} (${groups} cm) — ${N(itemOf(l, 'trelica'))}`,
      H,
      { rotation: ang, align: 'center' },
    ),
  )
  const arrowLen = Math.min(jm.length * 0.3, 1.2)
  const a0 = add(add(c, v, half * 2.0), u, -arrowLen / 2)
  const a1 = add(a0, u, arrowLen)
  prims.push(ln(a0, a1, 'COTAS'))
  for (const [p, sgn] of [
    [a0, 1],
    [a1, -1],
  ] as const) {
    prims.push(ln(p, add(add(p, u, sgn * 0.12), v, 0.05), 'COTAS'), ln(p, add(add(p, u, sgn * 0.12), v, -0.05), 'COTAS'))
  }
  prims.push(tx(add(mid(a0, a1), v, 0.08), 'sentido das vigotas', 0.09, { rotation: ang, align: 'center' }))

  // positiva adicional: uma barra representativa ao lado da vigota do meio
  const pos = itemOf(l, 'positiva')
  if (l.extra && pos) {
    const o = -half * 1.9
    const pa = add(add(jm.a, u, 0.08), v, o)
    const pb = add(add(jm.b, u, -0.08), v, o)
    prims.push(ln(pa, pb, 'ARMADURA'))
    prims.push(
      tx(
        add(mid(pa, pb), v, 0.06),
        `${N(pos)} — ${l.extra.n} φ${fmtPhi(l.extra.phi)} por vigota · C = ${cm(pos.unitLength)} (positiva adicional, na sapata)`,
        H,
        { rotation: ang, align: 'center' },
      ),
    )
  }

  // negativas: a barra do meio em verdadeira grandeza (dobra rebatida) e a faixa de distribuição
  for (const ng of l.negatives) {
    if (ng.bars.length === 0 || skipEnds.has(ng.end) || !ng.info.phi || !ng.info.spacing) continue
    const it = itemOf(l, 'negativa', `apoio ${ng.end === 'inicio' ? 'inicial' : 'final'}`)
    // barra representativa a 1/4 (apoio do lado menor) ou 3/4 da largura: longe do título
    const bar = ng.bars[Math.floor(ng.bars.length * (ng.side === 'min' ? 0.25 : 0.75))]
    const pts: Vec2[] = [bar.a, bar.b]
    if (ng.hook > 0) pts.unshift(add(bar.a, v, -ng.hook))
    prims.push({ kind: 'polyline', points: pts, closed: false, layer: 'ARMADURA' })
    // faixa em que as barras se repetem
    const f0 = mid(ng.bars[0].a, ng.bars[0].b)
    const f1 = mid(ng.bars[ng.bars.length - 1].a, ng.bars[ng.bars.length - 1].b)
    prims.push(ln(f0, f1, 'COTAS'))
    for (const p of [f0, f1]) prims.push(ln(add(p, u, -0.06), add(p, u, 0.06), 'COTAS'))
    // o texto corre para dentro do painel, a partir do eixo do apoio
    const inward = ng.side === 'min' ? 1 : -1
    const axisPt = ng.hook > 0 ? bar.a : mid(bar.a, bar.b)
    prims.push(
      tx(
        add(add(axisPt, u, inward * 0.08), v, 0.06),
        `${N(it)} — ${ng.bars.length} φ${fmtPhi(ng.info.phi)} c/ ${cm(ng.info.spacing)} · C = ${cm(ng.info.length)}${ng.hook > 0 ? ` (dobra ${cm(ng.hook)})` : ''}`,
        H,
        { rotation: ang, align: ng.side === 'min' ? 'left' : 'right' },
      ),
    )
  }

  // nervuras de travamento: as duas faces, tracejadas
  const brInf = itemOf(l, 'travamento', 'inferior')
  const brSup = itemOf(l, 'travamento', 'superior')
  l.bracing.ribs.forEach((r, i) => {
    const w = l.bracing.width / 2
    prims.push(ln(add(r.a, u, w), add(r.b, u, w), 'VIGAS', true), ln(add(r.a, u, -w), add(r.b, u, -w), 'VIGAS', true))
    // texto ao longo da nervura, começando junto à ponta de menor coordenada
    const q = l.axis === 'x' ? { x: r.a.x - w - 0.05, y: r.a.y + 0.2 } : { x: r.a.x + 0.2, y: r.a.y + w + 0.05 }
    // o rótulo é curto: as barras da nervura estão na lista (posições abaixo)
    prims.push(
      tx(q, `NT${i + 1} ${cm(l.bracing.width)}×${cm(l.bracing.height)} (${N(brInf)}, ${N(brSup)})`, 0.1, {
        rotation: l.axis === 'x' ? 90 : 0,
      }),
    )
  })

  // tela da capa
  const dist = itemOf(l, 'distribuicao')
  prims.push(
    tx(
      add(c, v, -half * 3.1),
      `${N(dist)} — tela ${l.mesh.name} (φ${fmtPhi(l.mesh.phi)} c/ ${cm(l.mesh.spacing)}) no meio da capa, nas duas direções`,
      0.09,
      { rotation: ang, align: 'center' },
    ),
  )
  return prims
}

/** uma chave por composição da seção: painéis iguais dividem o mesmo detalhe */
export function latticeDetailKey(l: LatticeLayout): string {
  const sec = l.section
  return [l.designation, l.truss, l.mesh.name, sec.filler, sec.baseWidth, sec.baseHeight, sec.fillerWidth].join('/')
}

/**
 * Cortes ampliados `k`× de uma composição, com o canto inferior esquerdo em
 * `o`: transversal (duas vigotas e o enchimento) e longitudinal junto ao
 * apoio (negativa com alcance e dobra). Devolve as primitivas e o tamanho.
 */
export function latticeDetailPrims(
  l: LatticeLayout,
  o: Vec2,
  names: string[],
  k = 5,
  /** o detalhe vale para vários painéis com armaduras diferentes: chamadas sem número */
  generic = false,
): { prims: DrawingPrimitive[]; width: number; height: number } {
  const prims: DrawingPrimitive[] = []
  const sec = l.section
  const z = l.z
  const P = (x: number, y: number): Vec2 => ({ x: o.x + x * k, y: o.y + y * k })
  const H = 0.11
  const filler = sec.filler === 'eps' ? 'EPS' : sec.filler === 'ceramico' ? 'cerâmico' : 'concreto'

  // ---------------- corte transversal: 2 vigotas + enchimento
  const s = sec.spacing
  const W = 2 * s
  const yTop = 0.62 // folga para o título, em m do desenho
  prims.push(
    tx({ x: o.x, y: o.y + sec.h * k + yTop }, `CORTE TRANSVERSAL — ${l.designation} · ${names.join(', ')}  (ampliado ${k}×, medidas em cm)`, 0.14),
  )
  // contorno da laje
  prims.push(ln(P(0, 0), P(W, 0), 'CONTORNO'), ln(P(0, sec.h), P(W, sec.h), 'CONTORNO'))
  prims.push(ln(P(0, 0), P(0, sec.h), 'CONTORNO', true), ln(P(W, 0), P(W, sec.h), 'CONTORNO', true))
  // topo do enchimento = fundo da capa
  prims.push(ln(P(0, sec.fillerHeight), P(W, sec.fillerHeight), 'LAJES', true))
  const centers = [s / 2, s * 1.5]
  for (const cx of centers) {
    const b = sec.baseWidth / 2
    const w = sec.bw / 2
    // sapata e nervura
    prims.push({
      kind: 'polyline',
      closed: false,
      layer: 'VIGAS',
      points: [P(cx - w, sec.fillerHeight), P(cx - w, sec.baseHeight), P(cx - b, sec.baseHeight), P(cx - b, 0)],
    })
    prims.push({
      kind: 'polyline',
      closed: false,
      layer: 'VIGAS',
      points: [P(cx + w, sec.fillerHeight), P(cx + w, sec.baseHeight), P(cx + b, sec.baseHeight), P(cx + b, 0)],
    })
    // treliça: banzos e diagonais
    const r = (phi: number) => Math.max((phi / 2) * k, 0.012)
    const topP = P(cx, z.topChord)
    prims.push({ kind: 'circle', cx: topP.x, cy: topP.y, r: r(sec.phiTop), layer: 'ARMADURA', filled: true })
    for (const sg of [-1, 1]) {
      const bp = P(cx + sg * sec.chordHalf, z.bottomChord)
      prims.push({ kind: 'circle', cx: bp.x, cy: bp.y, r: r(sec.phiBottom), layer: 'ARMADURA', filled: true })
      prims.push(ln(bp, topP, 'ESTRIBOS'))
    }
    // positiva adicional
    if (l.extra) {
      const n = l.extra.n
      for (let i = 0; i < n; i++) {
        const off = n === 1 ? 0 : ((i / (n - 1)) * 2 - 1) * sec.chordHalf * 0.6
        const ep = P(cx + off, z.extra)
        prims.push({ kind: 'circle', cx: ep.x, cy: ep.y, r: r(l.extra.phi), layer: 'ARMADURA', filled: true })
      }
    }
  }
  // enchimento: nome no vão entre as nervuras
  prims.push(tx(P(s, sec.fillerHeight * 0.45), `enchimento ${filler}`, 0.1, { align: 'center' }))
  // tela (linha) e seus fios transversais (pontos)
  prims.push(ln(P(0.01, z.mesh), P(W - 0.01, z.mesh), 'ARMADURA'))
  for (let x = l.mesh.spacing / 2; x < W; x += l.mesh.spacing) {
    const mp = P(x, z.mesh + l.mesh.phi)
    prims.push({ kind: 'circle', cx: mp.x, cy: mp.y, r: 0.012, layer: 'ARMADURA', filled: true })
  }
  // negativa (em corte: pontos no passo)
  const ng = l.negatives.find((n) => n.info.phi && n.info.spacing)
  if (ng?.info.phi && ng.info.spacing) {
    for (let x = ng.info.spacing / 2; x < W; x += ng.info.spacing) {
      const np = P(x, z.negative)
      prims.push({ kind: 'circle', cx: np.x, cy: np.y, r: Math.max((ng.info.phi / 2) * k, 0.015), layer: 'ARMADURA', filled: true })
    }
  }
  // chamadas
  const trel = itemOf(l, 'trelica')
  const posIt = itemOf(l, 'positiva')
  const dist = itemOf(l, 'distribuicao')
  const negIt = l.items.find((it) => it.role === 'negativa')
  const xr = W * k + 0.25
  const calls: [number, string][] = generic
    ? [
        [z.negative, negIt ? 'negativa — sobre os apoios, por cima da tela (bitola e passo na lista de cada painel)' : ''],
        [z.mesh, `tela ${l.mesh.name} — meio da capa, nas duas direções`],
        [z.topChord, `treliça ${l.truss}: banzo sup. φ${fmtPhi(sec.phiTop)}, diagonais φ${fmtPhi(sec.phiDiag)}, banzo inf. 2 φ${fmtPhi(sec.phiBottom)}`],
        [z.extra, l.extra ? 'positiva adicional — na sapata, entre os fios do banzo inferior (ver lista)' : ''],
      ]
    : [
        [z.negative, negIt ? `${N(negIt)} negativa φ${fmtPhi(negIt.phi)} c/ ${cm(negIt.spacing ?? 0)} — sobre os apoios, por cima da tela` : ''],
        [z.mesh, `${N(dist)} tela ${l.mesh.name} — meio da capa`],
        [z.topChord, `${N(trel)} treliça ${l.truss}: banzo sup. φ${fmtPhi(sec.phiTop)}, diagonais φ${fmtPhi(sec.phiDiag)}, banzo inf. 2 φ${fmtPhi(sec.phiBottom)}`],
        [z.extra, posIt && l.extra ? `${N(posIt)} positiva adicional ${l.extra.n} φ${fmtPhi(l.extra.phi)} — na sapata` : ''],
      ]
  let yCall = o.y + sec.h * k + 0.1
  for (const [zz, text] of calls) {
    if (!text) continue
    const from = P(W - 0.02, zz)
    prims.push(ln(from, { x: o.x + xr - 0.05, y: yCall + 0.04 }, 'COTAS'))
    prims.push(tx({ x: o.x + xr, y: yCall }, text, H))
    yCall -= 0.24
  }
  // cotas (texto explícito em cm: o desenho está ampliado)
  const dim = (a: Vec2, b: Vec2, offset: number, text: string): DrawingPrimitive => ({
    kind: 'dim',
    x1: a.x,
    y1: a.y,
    x2: b.x,
    y2: b.y,
    offset,
    height: 0.1,
    text,
    layer: 'COTAS',
  })
  prims.push(
    dim(P(centers[0], 0), P(centers[1], 0), -0.3, `intereixo ${cm(s)}`),
    dim(P(centers[0] - sec.baseWidth / 2, 0), P(centers[0] + sec.baseWidth / 2, 0), -0.12, cm(sec.baseWidth)),
    dim(P(0, 0), P(0, sec.fillerHeight), 0.2, `he ${cm(sec.fillerHeight)}`),
    dim(P(0, sec.fillerHeight), P(0, sec.h), 0.2, `capa ${cm(sec.hf)}`),
    dim(P(0, 0), P(0, sec.h), 0.5, `h ${cm(sec.h)}`),
  )
  const widthT = xr + 7.2
  const heightT = sec.h * k + yTop + 0.3 + 0.45

  // ---------------- corte longitudinal junto ao apoio
  const oy = -(sec.h * k + 1.5) // abaixo do transversal
  const Q = (x: number, y: number): Vec2 => ({ x: o.x + 0.9 + x * k, y: o.y + oy + y * k })
  // de preferência o apoio de borda: é onde há dobra a mostrar
  const edge =
    l.negatives.find((n) => n.hook > 0 && n.bars.length > 0) ??
    l.negatives.find((n) => n.info.phi && n.info.spacing) ??
    l.negatives[0]
  const reach = edge.info.reach
  const span = Math.max(reach + 0.3, 0.9)
  const back = edge.hook > 0 ? 0.12 : Math.min(reach, 0.6)
  prims.push(
    tx(
      { x: o.x, y: o.y + oy + sec.h * k + 0.62 },
      edge.hook > 0
        ? 'CORTE LONGITUDINAL — apoio de borda: negativa com dobra'
        : 'CORTE LONGITUDINAL — apoio com laje vizinha: negativa cavalgando o eixo',
      0.14,
    ),
  )
  prims.push(ln(Q(-back, sec.h), Q(span, sec.h), 'CONTORNO'), ln(Q(-back, 0), Q(span, 0), 'CONTORNO'))
  prims.push(ln(Q(span, 0), Q(span, sec.h), 'CONTORNO', true))
  // eixo do apoio
  prims.push(ln(Q(0, -0.08), Q(0, sec.h + 0.05), 'EIXOS', true))
  prims.push(tx(Q(0, -0.13), 'eixo do apoio', 0.09, { align: 'center' }))
  // sapata da vigota e fundo da capa
  prims.push(ln(Q(0, sec.baseHeight), Q(span, sec.baseHeight), 'VIGAS'))
  prims.push(ln(Q(0, sec.fillerHeight), Q(span, sec.fillerHeight), 'LAJES', true))
  // treliça em vista: banzos e o zigue-zague das diagonais
  prims.push(ln(Q(0.02, z.bottomChord), Q(span, z.bottomChord), 'ARMADURA'), ln(Q(0.02, z.topChord), Q(span, z.topChord), 'ARMADURA'))
  const zig = trussZigzag(span - 0.02).map((nd) => Q(0.02 + nd.s, nd.top ? z.topChord : z.bottomChord))
  prims.push({ kind: 'polyline', points: zig, closed: false, layer: 'ESTRIBOS' })
  // tela
  prims.push(ln(Q(-back + 0.02, z.mesh), Q(span, z.mesh), 'ARMADURA', true))
  // negativa
  if (edge.info.phi) {
    const pts = edge.hook > 0
      ? [Q(-back + 0.03, z.negative - Math.min(edge.hook, sec.h + 0.1)), Q(-back + 0.03, z.negative), Q(reach, z.negative)]
      : [Q(-back, z.negative), Q(reach, z.negative)]
    prims.push({ kind: 'polyline', points: pts, closed: false, layer: 'ARMADURA' })
    prims.push(dim(Q(0, sec.h), Q(reach, sec.h), 0.22, generic ? 'alcance (ver lista)' : `alcance ${cm(reach)}`))
    if (edge.hook > 0) {
      prims.push(tx(Q(-back - 0.02, z.negative - edge.hook / 2), `dobra ${cm(edge.hook)}`, 0.1, { align: 'right' }))
    }
    prims.push(
      tx(
        Q(span + 0.04, z.negative - 0.01),
        generic
          ? 'negativa (bitola, passo e comprimento na lista de cada painel)'
          : `${N(l.items.find((it) => it.role === 'negativa' && it.label.endsWith(edge.end === 'inicio' ? 'inicial' : 'final')))} φ${fmtPhi(edge.info.phi)} c/ ${cm(edge.info.spacing ?? 0)} · C = ${cm(edge.info.length)}`,
        H,
      ),
    )
  }
  prims.push(tx(Q(span + 0.04, z.mesh - 0.035), `${generic ? '' : N(dist) + ' '}tela ${l.mesh.name}`, H))
  prims.push(
    tx(
      Q(span + 0.04, (z.bottomChord + z.topChord) / 2 - 0.02),
      `${generic ? '' : N(trel) + ' '}treliça ${l.truss} (passo das diagonais ${cm(0.2)})`,
      H,
    ),
  )
  const heightL = sec.h * k + 1.5

  return { prims, width: widthT, height: heightT + heightL }
}

/**
 * Lista de armaduras dos painéis treliçados, com o canto superior esquerdo em
 * `o`: uma tabela por painel, linhas separadas pela função da armadura. Com
 * mais de três painéis a lista se divide em duas colunas.
 */
export function latticeListPrims(layouts: LatticeLayout[], o: Vec2): { prims: DrawingPrimitive[]; width: number; height: number } {
  const prims: DrawingPrimitive[] = []
  const cols = [0, 0.6, 4.6, 6.6, 14.2] // N · função · direção · descrição · peso
  const colW = 15.4
  const gap = 1.2
  const rowH = 0.26
  prims.push(tx({ x: o.x, y: o.y }, 'LAJES TRELIÇADAS — LISTA DE ARMADURAS POR FUNÇÃO', 0.16))
  const top = o.y - 0.45
  const nCols = layouts.length > 3 ? 2 : 1
  const perCol = Math.ceil(layouts.length / nCols)
  let grand = 0
  let lowest = top
  for (let c = 0; c < nCols; c++) {
    const x0 = o.x + c * (colW + gap)
    let y = top
    const row = (cells: string[], h = 0.11) => {
      cells.forEach((cell, i) => {
        if (cell) prims.push(tx({ x: x0 + cols[i], y }, cell, h))
      })
      y -= rowH
    }
    for (const l of layouts.slice(c * perCol, (c + 1) * perCol)) {
      prims.push(
        tx({ x: x0, y }, `${l.name} — ${l.designation} · ${l.truss} · ${l.area.toFixed(2).replace('.', ',')} m²`, 0.13),
      )
      y -= 0.3
      row(['N', 'FUNÇÃO', 'DIREÇÃO', 'ARMADURA — POSIÇÃO NA SEÇÃO', 'PESO (kg)'], 0.09)
      prims.push(ln({ x: x0, y: y + rowH - 0.07 }, { x: x0 + colW, y: y + rowH - 0.07 }, 'COTAS'))
      for (const it of l.items) {
        row([`N${it.pos}`, it.label, it.orientation, `${it.spec} — ${it.where}`, kg(it.massKg)])
      }
      for (const ng of l.negatives) {
        if (ng.sharedWith) {
          row(['', `Negativa — apoio ${ng.end === 'inicio' ? 'inicial' : 'final'}`, 'longitudinal', `ver ${ng.sharedWith}: a barra cavalga o apoio comum`, '—'])
        }
      }
      row(['', '', '', `total do painel: ${kg(l.totalKg)} kg · ${kg(l.kgPerM2)} kg/m²`, ''], 0.1)
      grand += l.totalKg
      y -= 0.12
    }
    lowest = Math.min(lowest, y)
  }
  let y = lowest
  if (layouts.length > 1) {
    prims.push(tx({ x: o.x, y }, `Total das lajes treliçadas desta planta: ${kg(grand)} kg`, 0.12))
    y -= rowH
  }
  return { prims, width: nCols * colW + (nCols - 1) * gap, height: o.y - y }
}
