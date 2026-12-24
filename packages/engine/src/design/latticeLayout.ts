/**
 * Detalhamento de montagem das lajes TRELIÇADAS (issue #34): onde fica cada
 * armadura do painel, separada pela função — armação treliçada (banzo
 * superior, diagonais, banzo inferior), positiva adicional na sapata, negativa
 * sobre os apoios, armadura de distribuição (tela no meio da capa, nas duas
 * direções) e nervuras transversais de travamento.
 *
 * A fonte é o dimensionamento (`LatticeDesignOutput`): bitolas, passos,
 * alcances e comprimentos são os mesmos da aba de resultados. Aqui eles
 * ganham POSIÇÃO em planta e em altura, e viram a lista de armaduras do painel
 * (posição N, quantidade, comprimento, dobra, peso). O desenho da prancha e a
 * vista 3D leem o mesmo resultado.
 *
 * Simplificações: vigotas pelo eixo, de apoio a apoio (o contorno da laje é o
 * eixo das vigas); furos da laje não recortam as vigotas; a tela é lançada
 * fio a fio pela malha de catálogo, sem as emendas dos painéis.
 */

import type { SlabDesignResultItem } from '../analysis/types'
import type { FloorPlan, LatticeParams, Slab, Vec2 } from '../model/types'
import { LATTICE_DIAGONAL_PITCH, WELDED_MESHES } from '../model/presets'
import {
  trussLinearMass,
  type LatticeDesignOutput,
  type LatticeNegativeEnd,
} from '../nbr/nbr6118/latticeSlab'
import { pointInPolygon, polygonArea } from '../geometry/geometry'
import { slabInfoOf, slabNegativeRuns, type SlabInfo } from './slabNegatives'

export type LatticeRole = 'trelica' | 'positiva' | 'negativa' | 'distribuicao' | 'travamento'

/** direção da armadura em relação às vigotas */
export type LatticeOrientation = 'longitudinal' | 'transversal' | 'duas direções'

export interface LatticeSegment {
  a: Vec2
  b: Vec2
}

/** uma linha da lista de armaduras do painel */
export interface LatticeItem {
  /** N da posição no painel */
  pos: number
  role: LatticeRole
  /** "Negativa — apoio inicial" */
  label: string
  orientation: LatticeOrientation
  /** onde fica na seção: "sapata da vigota", "meio da capa"… */
  where: string
  steel: 'CA-50' | 'CA-60'
  /** bitola, m (na armação: o banzo inferior) */
  phi: number
  /** passo, m (null = por vigota / por nervura) */
  spacing: number | null
  /** quantidade de barras (na armação: vigotas; na tela: 1) */
  n: number
  /** comprimento de corte de cada barra, m — o maior, se variar (na tela: 0) */
  unitLength: number
  /** dobra na ponta, m (0 = barra reta) */
  hook: number
  /** comprimento total, m (na tela: área em m², com o traspasse) */
  total: number
  massKg: number
  /** "23 φ6,3 c/ 20 — C = 85 (70 + dobra 15)" */
  spec: string
}

export interface LatticeNegatives {
  end: 'inicio' | 'fim'
  /** lado do painel: o de menor ou o de maior coordenada no eixo das vigotas */
  side: 'min' | 'max'
  info: LatticeNegativeEnd
  /** `a` = ponta do lado do apoio (onde fica a dobra, se houver); `b` = dentro do vão */
  bars: LatticeSegment[]
  /** dobra para baixo na ponta `a`, m (0 = reta, cavalgando o apoio) */
  hook: number
  /** quanto as barras passam do eixo do apoio, m (0 = de borda; < alcance se a vizinha é curta) */
  outer: number
  /** apoio comum a duas treliçadas: as barras estão na laje vizinha (nome dela) */
  sharedWith?: string
}

export interface LatticeLayout {
  slabId: string
  name: string
  /** "LT 16 (12+4)" */
  designation: string
  truss: string
  axis: 'x' | 'y'
  /** direção das vigotas e a transversal (90° anti-horário) */
  u: Vec2
  v: Vec2
  area: number
  /** seção, m */
  section: {
    h: number
    hf: number
    bw: number
    spacing: number
    baseWidth: number
    baseHeight: number
    fillerHeight: number
    fillerWidth: number
    filler: LatticeParams['filler']
    trussHeight: number
    phiTop: number
    phiDiag: number
    phiBottom: number
    /** meia distância entre os dois fios do banzo inferior */
    chordHalf: number
  }
  /** alturas dos eixos das barras acima do FUNDO da laje, m */
  z: {
    bottomChord: number
    topChord: number
    extra: number
    mesh: number
    negative: number
    bracingBottom: number
    bracingTop: number
  }
  /** eixo de cada vigota, de apoio a apoio (`a` = lado inicial do eixo) */
  joists: (LatticeSegment & { length: number })[]
  /** vigotas agrupadas pelo comprimento (arredondado a 5 cm), da maior à menor */
  joistGroups: { length: number; n: number }[]
  /** barras positivas adicionais por vigota (null = a treliça basta) */
  extra: { n: number; phi: number } | null
  negatives: LatticeNegatives[]
  mesh: {
    name: string
    phi: number
    spacing: number
    /** área de tela com 10% de traspasse, m² */
    area: number
    /** fios paralelos às vigotas e transversais */
    wiresU: LatticeSegment[]
    wiresV: LatticeSegment[]
  }
  bracing: {
    /** eixo de cada nervura de travamento */
    ribs: (LatticeSegment & { length: number })[]
    width: number
    height: number
    phiBottom: number
    phiTop: number
  }
  items: LatticeItem[]
  totalKg: number
  kgPerM2: number
}

const STEEL_DENSITY = 7850
const barArea = (phi: number) => (Math.PI * phi * phi) / 4
const r3 = (v: number) => Math.round(v * 1000) / 1000
const round5 = (v: number) => Math.round(v / 0.05) * 0.05
const fmtPhi = (phi: number) => String(Math.round(phi * 10000) / 10).replace('.', ',')
const cm = (m: number) => String(Math.round(m * 1000) / 10).replace('.', ',')

/**
 * Trechos de uma reta de varredura dentro do polígono. `axis` é a direção da
 * reta; `t` a coordenada transversal dela. Devolve os intervalos [início, fim]
 * na coordenada do eixo, em ordem.
 */
export function scanIntervals(poly: Vec2[], axis: 'x' | 'y', t: number): [number, number][] {
  const along = (p: Vec2) => (axis === 'x' ? p.x : p.y)
  const across = (p: Vec2) => (axis === 'x' ? p.y : p.x)
  const hits: number[] = []
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]
    const q = poly[(i + 1) % poly.length]
    const tp = across(p)
    const tq = across(q)
    // regra do meio-aberto: cada vértice conta numa aresta só
    if (tp <= t === tq <= t) continue
    hits.push(along(p) + ((t - tp) / (tq - tp)) * (along(q) - along(p)))
  }
  hits.sort((m, n) => m - n)
  const out: [number, number][] = []
  for (let i = 0; i + 1 < hits.length; i += 2) {
    if (hits[i + 1] - hits[i] > 1e-6) out.push([hits[i], hits[i + 1]])
  }
  return out
}

/** `n` posições com passo `s`, centradas no intervalo [lo, hi] */
function centered(lo: number, hi: number, s: number, n: number): number[] {
  const first = lo + (hi - lo - (n - 1) * s) / 2
  return Array.from({ length: n }, (_, i) => first + i * s)
}

const pt = (axis: 'x' | 'y', along: number, across: number): Vec2 =>
  axis === 'x' ? { x: r3(along), y: r3(across) } : { x: r3(across), y: r3(along) }

/**
 * O apoio "inicial" do dimensionamento fica do lado de menor coordenada do
 * eixo? No painel retangular o início é a origem do lado das vigotas (1ª borda
 * do polígono, ou a 2ª); nos demais os dois apoios são iguais.
 */
function startAtMin(slab: Slab, ld: LatticeDesignOutput, rectangular: boolean, axis: 'x' | 'y'): boolean {
  const p = slab.polygon
  if (!rectangular || p.length !== 4) return true
  const d = ld.ribsAlongA
    ? { x: p[1].x - p[0].x, y: p[1].y - p[0].y }
    : { x: p[2].x - p[1].x, y: p[2].y - p[1].y }
  return (axis === 'x' ? d.x : d.y) >= 0
}

const round5up = (v: number) => Math.ceil(v / 0.05 - 1e-9) * 0.05
/** dobra da negativa na borda sem laje vizinha, m */
const EDGE_HOOK = 0.15
/** cobrimento da ponta da barra na borda livre da vizinha, m */
const END_COVER = 0.03

/** até onde a barra pode ir na laje vizinha (0 = não há laje), limitado a `reach` */
function neighborReach(has: (p: Vec2) => boolean, at: (d: number) => Vec2, reach: number): number {
  if (!has(at(0.05))) return 0
  for (let k = 6; k / 100 < reach + END_COVER; k++) {
    // última posição com laje, menos o cobrimento da ponta, em múltiplos de 5 cm
    if (!has(at(k / 100))) return Math.max(Math.floor(((k - 1) / 100 - END_COVER) / 0.05 + 1e-9) * 0.05, 0)
  }
  return reach
}

/** função e apoio de um grupo de negativas: rótulo da lista, da planta e do 3D */
export function negativeLabel(ng: LatticeNegatives): string {
  const kind =
    ng.info.kind === 'continuidade' ? 'de continuidade' : ng.info.kind === 'construtiva' ? 'construtiva' : 'de borda'
  return `Negativa ${kind} — apoio ${ng.end === 'inicio' ? 'inicial' : 'final'}`
}

/** ponto da barra sobre o eixo do apoio */
export function supportPoint(ng: LatticeNegatives, bar: LatticeSegment): Vec2 {
  const L = Math.hypot(bar.b.x - bar.a.x, bar.b.y - bar.a.y) || 1
  const k = ng.outer / L
  return { x: bar.a.x + (bar.b.x - bar.a.x) * k, y: bar.a.y + (bar.b.y - bar.a.y) * k }
}

/** linha da lista de armaduras de um grupo de negativas (null = sem barras) */
function negativeItem(ng: LatticeNegatives): Omit<LatticeItem, 'pos'> | null {
  const info = ng.info
  const n = ng.bars.length
  if (!info.phi || !info.spacing || n === 0) return null
  const where =
    ng.hook > 0
      ? `${cm(info.reach)} + dobra ${cm(ng.hook)}`
      : ng.outer < info.reach - 1e-9
        ? `${cm(info.reach)} no painel + ${cm(ng.outer)} na vizinha`
        : `${cm(info.reach)} p/ cada lado do eixo`
  return {
    role: 'negativa',
    label: negativeLabel(ng),
    orientation: 'longitudinal',
    where: 'capa, sobre o apoio, por cima da tela',
    steel: info.phi <= 0.006 + 1e-9 ? 'CA-60' : 'CA-50',
    phi: info.phi,
    spacing: info.spacing,
    n,
    unitLength: info.length,
    hook: ng.hook,
    total: r3(n * info.length),
    massKg: barArea(info.phi) * STEEL_DENSITY * n * info.length,
    spec: `${n} φ${fmtPhi(info.phi)} c/ ${cm(info.spacing)} — C = ${cm(info.length)} (${where})`,
  }
}

/**
 * Monta o detalhamento de um painel. `cover` = cobrimento nominal da laje (m).
 */
export function buildLatticeLayout(
  slab: Slab,
  ld: LatticeDesignOutput,
  opts: {
    rectangular: boolean
    cover: number
    /** há laje vizinha neste ponto? Decide barra a barra; sem ela vale o apoio inteiro */
    neighborAt?: (p: Vec2) => boolean
  },
): LatticeLayout | null {
  const lat = slab.ribbed?.lattice
  if (!lat || !slab.ribbed || slab.polygon.length < 3) return null
  const axis: 'x' | 'y' = slab.ribbed.dirs === 'y' ? 'y' : 'x'
  const u: Vec2 = axis === 'x' ? { x: 1, y: 0 } : { x: 0, y: 1 }
  const v: Vec2 = axis === 'x' ? { x: 0, y: 1 } : { x: -1, y: 0 }
  const poly = slab.polygon
  const across = (p: Vec2) => (axis === 'x' ? p.y : p.x)
  const along = (p: Vec2) => (axis === 'x' ? p.x : p.y)
  const tMin = Math.min(...poly.map(across))
  const tMax = Math.max(...poly.map(across))
  const sMin = Math.min(...poly.map(along))
  const sMax = Math.max(...poly.map(along))
  const W = tMax - tMin
  const s = ld.spacing
  const area = polygonArea(poly)

  // ---- vigotas: uma a cada intereixo, centradas na largura do painel
  const nJ = Math.max(1, Math.round(W / s))
  const joists: LatticeLayout['joists'] = []
  for (const t of centered(tMin, tMax, s, nJ)) {
    for (const [a, b] of scanIntervals(poly, axis, t)) {
      if (b - a < 0.1) continue
      joists.push({ a: pt(axis, a, t), b: pt(axis, b, t), length: r3(b - a) })
    }
  }
  const groupMap = new Map<number, number>()
  for (const j of joists) {
    const L = Math.round(round5(j.length) * 100) / 100
    groupMap.set(L, (groupMap.get(L) ?? 0) + 1)
  }
  const joistGroups = [...groupMap.entries()]
    .map(([length, n]) => ({ length, n }))
    .sort((m, n) => n.length - m.length)
  const joistTotal = joists.reduce((acc, j) => acc + j.length, 0)

  // ---- alturas (acima do fundo da laje)
  const h = ld.h
  const hf = ld.hf
  const bottomChord = 0.015 + lat.phiBottom / 2
  const topChord = Math.min(bottomChord + lat.trussHeight, h - opts.cover - lat.phiTop / 2)
  const mesh = WELDED_MESHES.find((m) => m.name === ld.mesh.name) ?? WELDED_MESHES[0]
  const zMesh = h - hf / 2
  const negPhi = Math.max(ld.detail.negStart.phi ?? 0, ld.detail.negEnd.phi ?? 0)
  // a negativa fica por cima da tela, respeitado o cobrimento da face superior
  const zNeg = Math.max(Math.min(h - opts.cover - negPhi / 2, h - 0.01), zMesh + mesh.phi)
  // alturas ao décimo de milímetro (as bitolas têm frações de mm)
  const r4 = (val: number) => Math.round(val * 1e4) / 1e4
  const z = {
    bottomChord: r4(bottomChord),
    topChord: r4(topChord),
    extra: r4(0.015 + (ld.extra?.phi ?? 0) / 2),
    mesh: r4(zMesh),
    negative: r4(zNeg),
    // as barras da nervura passam por cima das sapatas das vigotas
    bracingBottom: r4(lat.baseHeight + 0.01 + ld.bracing.phiBottom / 2),
    bracingTop: r4(Math.max(lat.fillerHeight - 0.02, lat.baseHeight + 0.04)),
  }

  // ---- negativas: barras paralelas às vigotas, na capa, sobre cada apoio
  const minIsStart = startAtMin(slab, ld, opts.rectangular, axis)
  const negatives: LatticeNegatives[] = []
  const ends: ['inicio' | 'fim', LatticeNegativeEnd][] = [
    ['inicio', ld.detail.negStart],
    ['fim', ld.detail.negEnd],
  ]
  for (const [end, info] of ends) {
    const side = (end === 'inicio') === minIsStart ? 'min' : 'max'
    const inward = side === 'min' ? 1 : -1
    const straight: { edge: number; t: number; outer: number }[] = []
    const hooked: { edge: number; t: number }[] = []
    if (info.phi && info.spacing && info.spacing > 0) {
      const n = Math.max(1, Math.ceil(W / info.spacing - 1e-9))
      for (const t of centered(tMin, tMax, info.spacing, n)) {
        const iv = scanIntervals(poly, axis, t)
        if (iv.length === 0) continue
        const edge = side === 'min' ? iv[0][0] : iv[iv.length - 1][1]
        // a barra só cavalga o apoio onde há laje do outro lado (issue #17), e
        // até onde ela vai
        const outer = opts.neighborAt
          ? neighborReach(opts.neighborAt, (d) => pt(axis, edge - inward * d, t), info.reach)
          : info.kind === 'borda'
            ? 0
            : info.reach
        if (outer > 0) straight.push({ edge, t, outer })
        else hooked.push({ edge, t })
      }
    }
    const inner = (b: { edge: number; t: number }) => pt(axis, b.edge + inward * info.reach, b.t)
    if (straight.length > 0) {
      // comprimento único por apoio: o maior alcance que cabe em todas
      const outer = Math.min(...straight.map((b) => b.outer))
      const full = outer >= info.reach - 1e-9
      negatives.push({
        end,
        side,
        info: {
          ...info,
          kind: info.kind === 'borda' ? 'construtiva' : info.kind,
          length: full ? round5up(2 * info.reach) : r3(info.reach + outer),
        },
        bars: straight.map((b) => ({ a: pt(axis, b.edge - inward * outer, b.t), b: inner(b) })),
        hook: 0,
        outer,
      })
    }
    if (hooked.length > 0 || straight.length === 0) {
      const length = info.kind === 'borda' ? info.length : round5up(info.reach + EDGE_HOOK)
      const kind = hooked.length > 0 ? 'borda' : info.kind
      negatives.push({
        end,
        side,
        info: hooked.length > 0 ? { ...info, kind, length } : info,
        bars: hooked.map((b) => ({ a: pt(axis, b.edge, b.t), b: inner(b) })),
        hook: kind === 'borda' ? Math.max(r3(length - info.reach), 0) : 0,
        outer: 0,
      })
    }
  }

  // ---- tela da capa: fios nas duas direções, pela malha de catálogo
  const wiresU: LatticeSegment[] = []
  const wiresV: LatticeSegment[] = []
  const nU = Math.max(1, Math.round(W / mesh.spacing))
  for (const t of centered(tMin, tMax, mesh.spacing, nU)) {
    for (const [a, b] of scanIntervals(poly, axis, t)) wiresU.push({ a: pt(axis, a, t), b: pt(axis, b, t) })
  }
  const other: 'x' | 'y' = axis === 'x' ? 'y' : 'x'
  const nV = Math.max(1, Math.round((sMax - sMin) / mesh.spacing))
  for (const c of centered(sMin, sMax, mesh.spacing, nV)) {
    for (const [a, b] of scanIntervals(poly, other, c)) wiresV.push({ a: pt(other, a, c), b: pt(other, b, c) })
  }
  const meshArea = area * 1.1

  // ---- nervuras de travamento: transversais, nas posições do dimensionamento
  const ribs: LatticeLayout['bracing']['ribs'] = []
  for (const x of ld.bracing.positions) {
    const c = minIsStart ? sMin + x : sMax - x
    for (const [a, b] of scanIntervals(poly, other, c)) {
      ribs.push({ a: pt(other, a, c), b: pt(other, b, c), length: r3(b - a) })
    }
  }

  // ---- lista de armaduras
  const items: LatticeItem[] = []
  let pos = 0
  const push = (it: Omit<LatticeItem, 'pos'>) => items.push({ pos: ++pos, ...it })
  const longest = joistGroups[0]?.length ?? 0
  push({
    role: 'trelica',
    label: `Armação treliçada ${ld.truss}`,
    orientation: 'longitudinal',
    where: 'vigota: banzo inferior na sapata, banzo superior na capa',
    steel: 'CA-60',
    phi: lat.phiBottom,
    spacing: s,
    n: joists.length,
    unitLength: longest,
    hook: 0,
    total: r3(joistTotal),
    massKg: trussLinearMass(lat) * joistTotal,
    spec: `${joists.length} vigotas c/ ${cm(s)} — banzo sup. 1 φ${fmtPhi(lat.phiTop)}, diagonais 2 φ${fmtPhi(lat.phiDiag)}, banzo inf. 2 φ${fmtPhi(lat.phiBottom)}`,
  })
  if (ld.extra) {
    const n = ld.extra.n * joists.length
    const total = ld.extra.n * joistTotal
    push({
      role: 'positiva',
      label: 'Positiva adicional',
      orientation: 'longitudinal',
      where: 'sapata da vigota, entre os fios do banzo inferior',
      steel: ld.extra.phi <= 0.006 + 1e-9 ? 'CA-60' : 'CA-50',
      phi: ld.extra.phi,
      spacing: null,
      n,
      unitLength: longest,
      hook: 0,
      total: r3(total),
      massKg: barArea(ld.extra.phi) * STEEL_DENSITY * total,
      spec: `${ld.extra.n} φ${fmtPhi(ld.extra.phi)} por vigota — ${n} barras, C = ${cm(longest)}`,
    })
  }
  for (const ng of negatives) {
    const it = negativeItem(ng)
    if (it) push(it)
  }
  push({
    role: 'distribuicao',
    label: `Distribuição — tela ${mesh.name}`,
    orientation: 'duas direções',
    where: 'meio da capa',
    steel: 'CA-60',
    phi: mesh.phi,
    spacing: mesh.spacing,
    n: 1,
    unitLength: 0,
    hook: 0,
    total: r3(meshArea),
    massKg: 2 * mesh.as * STEEL_DENSITY * meshArea,
    spec: `tela ${mesh.name} (φ${fmtPhi(mesh.phi)} c/ ${cm(mesh.spacing)} nas duas direções) — ${meshArea.toFixed(1).replace('.', ',')} m² com traspasse`,
  })
  if (ribs.length > 0) {
    const total = ribs.reduce((acc, r) => acc + r.length, 0)
    const longRib = Math.max(...ribs.map((r) => r.length))
    push({
      role: 'travamento',
      label: 'Nervura de travamento — inferior',
      orientation: 'transversal',
      where: 'fundo da nervura transversal, por cima das sapatas',
      steel: 'CA-50',
      phi: ld.bracing.phiBottom,
      spacing: null,
      n: 2 * ribs.length,
      unitLength: r3(longRib),
      hook: 0,
      total: r3(2 * total),
      massKg: barArea(ld.bracing.phiBottom) * STEEL_DENSITY * 2 * total,
      spec: `2 φ${fmtPhi(ld.bracing.phiBottom)} por nervura — ${ribs.length} ${ribs.length === 1 ? 'nervura' : 'nervuras'} de ${cm(ld.bracing.width)}×${cm(ld.bracing.height)}, C = ${cm(longRib)}`,
    })
    push({
      role: 'travamento',
      label: 'Nervura de travamento — superior',
      orientation: 'transversal',
      where: 'topo da nervura transversal, sob a capa',
      steel: 'CA-50',
      phi: ld.bracing.phiTop,
      spacing: null,
      n: ribs.length,
      unitLength: r3(longRib),
      hook: 0,
      total: r3(total),
      massKg: barArea(ld.bracing.phiTop) * STEEL_DENSITY * total,
      spec: `1 φ${fmtPhi(ld.bracing.phiTop)} por nervura, C = ${cm(longRib)}`,
    })
  }
  const totalKg = items.reduce((acc, it) => acc + it.massKg, 0)

  return {
    slabId: slab.id,
    name: slab.name,
    designation: ld.designation,
    truss: ld.truss,
    axis,
    u,
    v,
    area,
    section: {
      h,
      hf,
      bw: ld.bw,
      spacing: s,
      baseWidth: lat.baseWidth,
      baseHeight: lat.baseHeight,
      fillerHeight: lat.fillerHeight,
      fillerWidth: lat.fillerWidth,
      filler: lat.filler,
      trussHeight: lat.trussHeight,
      phiTop: lat.phiTop,
      phiDiag: lat.phiDiag,
      phiBottom: lat.phiBottom,
      chordHalf: Math.max(Math.min(0.04, lat.baseWidth / 2 - 0.02), 0.015),
    },
    z,
    joists,
    joistGroups,
    extra: ld.extra ? { n: ld.extra.n, phi: ld.extra.phi } : null,
    negatives,
    mesh: { name: mesh.name, phi: mesh.phi, spacing: mesh.spacing, area: meshArea, wiresU, wiresV },
    bracing: {
      ribs,
      width: ld.bracing.width,
      height: ld.bracing.height,
      phiBottom: ld.bracing.phiBottom,
      phiTop: ld.bracing.phiTop,
    },
    items,
    totalKg,
    kgPerM2: area > 1e-9 ? totalKg / area : 0,
  }
}

/** refaz as linhas das negativas, as posições e os totais depois de tirar barras */
function relist(layout: LatticeLayout): void {
  const items = layout.items.flatMap((it): Omit<LatticeItem, 'pos'>[] => {
    if (it.role !== 'negativa') return [it]
    const ng = layout.negatives.find((n) => negativeLabel(n) === it.label)
    const row = ng && negativeItem(ng)
    return row ? [row] : []
  })
  layout.items = items.map((it, i) => ({ ...it, pos: i + 1 }))
  layout.totalKg = layout.items.reduce((acc, it) => acc + it.massKg, 0)
  layout.kgPerM2 = layout.area > 1e-9 ? layout.totalKg / layout.area : 0
}

/** entrega à laje vizinha as barras do trecho que ela já arma */
function cede(layout: LatticeLayout, ng: LatticeNegatives, covered: (bar: LatticeSegment) => boolean, to: string): void {
  const left = ng.bars.filter((b) => !covered(b))
  if (left.length === ng.bars.length) return
  ng.bars = left
  if (!ng.sharedWith?.split(' e ').includes(to)) ng.sharedWith = ng.sharedWith ? `${ng.sharedWith} e ${to}` : to
  relist(layout)
}

/**
 * Detalhamento de todas as treliçadas de uma planta. No apoio comum a dois
 * painéis de vigotas no mesmo sentido a negativa é UMA só (cavalga o apoio):
 * fica com o painel de maior armadura e o outro aponta para ele — sem isso o
 * aço sobre o apoio entraria em dobro na lista e no 3D. Vale barra a barra, só
 * no trecho em que os dois painéis se encontram; e também com a vizinha maciça
 * ou nervurada que peça negativa maior (regra geral, `slabNegatives.ts`).
 */
export function buildLatticeLayouts(
  plan: FloorPlan,
  slabDesign: SlabDesignResultItem[],
  cover: number,
  levelName?: string,
): LatticeLayout[] {
  const out: { layout: LatticeLayout; slab: Slab }[] = []
  for (const slab of plan.slabs) {
    const item = slabDesign.find(
      (d) => d.slabId === slab.id && d.latticeDesign && (levelName === undefined || d.levelName === levelName),
    )
    if (!item?.latticeDesign) continue
    const others = plan.slabs.filter((s) => s.id !== slab.id && s.polygon.length >= 3)
    const layout = buildLatticeLayout(slab, item.latticeDesign, {
      rectangular: item.rectangular,
      cover,
      neighborAt: (p) => others.some((s) => pointInPolygon(p, s.polygon)),
    })
    if (layout) out.push({ layout, slab })
  }
  const asOf = (ng: LatticeNegatives) =>
    ng.info.phi && ng.info.spacing ? barArea(ng.info.phi) / ng.info.spacing : 0
  for (let i = 0; i < out.length; i++) {
    for (let j = i + 1; j < out.length; j++) {
      const A = out[i].layout
      const B = out[j].layout
      if (A.axis !== B.axis) continue
      const along = (p: Vec2) => (A.axis === 'x' ? p.x : p.y)
      const across = (p: Vec2) => (A.axis === 'x' ? p.y : p.x)
      // só as que cavalgam o apoio (as de borda são de cada painel)
      for (const na of A.negatives) {
        for (const nb of B.negatives) {
          if (na.hook > 0 || nb.hook > 0 || na.side === nb.side) continue
          const aWins = asOf(na) >= asOf(nb)
          const [win, winner, lose, loser] = aWins ? [na, out[i], nb, B] : [nb, out[j], na, A]
          const gap = (win.info.spacing ?? 0) + 1e-6
          const at = win.bars.map((b) => supportPoint(win, b))
          cede(
            loser,
            lose,
            (bar) => {
              const p = supportPoint(lose, bar)
              // do outro lado do apoio tem de estar a própria laje que assume a
              // barra, e não a que só encosta em diagonal
              const L = Math.hypot(bar.b.x - bar.a.x, bar.b.y - bar.a.y) || 1
              const over = { x: p.x + ((bar.a.x - bar.b.x) / L) * 0.05, y: p.y + ((bar.a.y - bar.b.y) / L) * 0.05 }
              if (!pointInPolygon(over, winner.slab.polygon)) return false
              return at.some((q) => Math.abs(along(q) - along(p)) < 0.03 && Math.abs(across(q) - across(p)) <= gap)
            },
            winner.layout.name,
          )
        }
      }
    }
  }
  // vizinha de outro tipo com negativa maior: o trecho é dela
  const infos: SlabInfo[] = plan.slabs.flatMap((slab) => {
    const item =
      slabDesign.find((d) => d.slabId === slab.id && d.levelName === levelName) ??
      slabDesign.find((d) => d.slabId === slab.id)
    return item ? [slabInfoOf(slab, item)] : []
  })
  const { ceded } = slabNegativeRuns(infos, new Map(out.map((o) => [o.layout.slabId, o.layout])))
  for (const { layout } of out) {
    const across = (p: Vec2) => (layout.axis === 'x' ? p.y : p.x)
    for (const c of ceded.get(layout.slabId) ?? []) {
      for (const ng of layout.negatives) {
        if (ng.end !== c.end || ng.hook > 0) continue
        cede(layout, ng, (b) => across(b.a) >= c.lo - 1e-6 && across(b.a) <= c.hi + 1e-6, c.to)
      }
    }
  }
  return out.map((o) => o.layout)
}

/** nós do zigue-zague de uma sinusoide: embaixo a cada passo, em cima no meio do passo */
export function trussZigzag(length: number): { s: number; top: boolean }[] {
  const half = LATTICE_DIAGONAL_PITCH / 2
  const n = Math.max(2, Math.round(length / half))
  const step = length / n
  return Array.from({ length: n + 1 }, (_, i) => ({ s: i * step, top: i % 2 === 1 }))
}
