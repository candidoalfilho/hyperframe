/**
 * Armaduras em 3D (issue #25): o eixo de cada barra do detalhamento, em
 * coordenadas do projeto (x, y em planta; z = cota), para a vista 3D.
 *
 * A fonte é o detalhamento (`results.detailing`) — as mesmas quantidades,
 * bitolas, comprimentos e passos das pranchas e do quadro de ferros. A posição
 * das barras ao longo do vão segue a regra da elevação da viga
 * (`drawing/beamDetail.ts`): positivo centrado no vão, negativo cavalgando o
 * apoio (ou entrando no vão, no apoio de extremidade), estribos trecho a trecho.
 *
 * É uma representação para CONFERÊNCIA VISUAL. Simplificações: as barras são
 * distribuídas na largura em camadas (§18.3.2.2), as pontas são limitadas ao
 * comprimento da viga (o gancho fica no cobrimento do extremo) e os traspasses
 * dos pilares ficam coincidentes com a barra do tramo seguinte.
 */

import type { AnalysisResults, BarEndAnchorage, BeamDetailSpan } from '../analysis/types'
import { beamDzAt, beamIsInclined } from '../model/beamAxis'
import { memberLevelIndex } from '../analysis/types'
import { columnSectionInfo, insetRectilinear } from '../model/columnSection'
import { columnFrame, columnFramePoint } from '../model/columnAxis'
import type { Project, Vec2 } from '../model/types'
import { coverFor } from '../nbr/nbr6118/materials'
import { NEG_EDGE_EMBED, columnStirrupOffsets } from './detailing'
import { beamAxisPath } from '../geometry/beamOutline'
import { barLayers } from './rebarCheck'
import { solidSlabGroups } from './solidSlabRebar'
import { buildLatticeLayouts, negativeLabel, trussZigzag, type LatticeLayout, type LatticeSegment } from './latticeLayout'

export type RebarCategory =
  | 'viga-positiva'
  | 'viga-negativa'
  | 'viga-montagem'
  | 'viga-estribo'
  | 'pilar-barra'
  | 'pilar-estribo'
  | 'laje-trelica'
  | 'laje-positiva'
  | 'laje-negativa'
  | 'laje-distribuicao'
  | 'laje-travamento'
  | 'laje-vigota'
  | 'laje-macica-positiva'
  | 'laje-macica-negativa'

export type RebarGroupName = 'Vigas' | 'Pilares' | 'Lajes maciças' | 'Lajes treliçadas'

/** categorias na ordem da legenda */
export const REBAR_CATEGORIES: { id: RebarCategory; label: string; group: RebarGroupName }[] = [
  { id: 'viga-positiva', label: 'Positivas (fundo)', group: 'Vigas' },
  { id: 'viga-negativa', label: 'Negativas (topo)', group: 'Vigas' },
  { id: 'viga-montagem', label: 'Porta-estribos', group: 'Vigas' },
  { id: 'viga-estribo', label: 'Estribos', group: 'Vigas' },
  { id: 'pilar-barra', label: 'Longitudinais', group: 'Pilares' },
  { id: 'pilar-estribo', label: 'Estribos', group: 'Pilares' },
  { id: 'laje-macica-positiva', label: 'Positivas (malha inferior)', group: 'Lajes maciças' },
  { id: 'laje-macica-negativa', label: 'Negativas e balanços (topo)', group: 'Lajes maciças' },
  { id: 'laje-trelica', label: 'Treliças (banzos e diagonais)', group: 'Lajes treliçadas' },
  { id: 'laje-positiva', label: 'Positivas adicionais', group: 'Lajes treliçadas' },
  { id: 'laje-negativa', label: 'Negativas (apoios)', group: 'Lajes treliçadas' },
  { id: 'laje-distribuicao', label: 'Distribuição (tela da capa)', group: 'Lajes treliçadas' },
  { id: 'laje-travamento', label: 'Nervuras de travamento', group: 'Lajes treliçadas' },
  { id: 'laje-vigota', label: 'Vigotas (contorno)', group: 'Lajes treliçadas' },
]

/** categorias que são só contorno de concreto (sem bitola; fora da escolha por clique) */
export const REBAR_OUTLINE_CATEGORIES: RebarCategory[] = ['laje-vigota']

/** barras iguais de um elemento (uma posição do quadro de ferros, num pavimento) */
export interface RebarGroup3D {
  id: string
  category: RebarCategory
  elementKind: 'beam' | 'column' | 'slab'
  elementId: string
  elementName: string
  /**
   * índice em `project.levels`: o pavimento da viga; no pilar, o nível da BASE
   * do tramo (`levelTop` = o do topo)
   */
  levelIndex: number
  levelTop?: number
  /** vão da viga ou tramo do pilar (0 = primeiro) */
  spanIndex: number
  /** N da posição no quadro de ferros do elemento */
  pos?: number
  /** bitola, m */
  phi: number
  /** barras (ou estribos) deste grupo neste pavimento */
  n: number
  /** comprimento de corte de cada barra, m */
  unitLength: number
  /** o que é, ex.: "negativa — apoio esquerdo" */
  label: string
  /** eixo de cada barra: [x0, y0, z0, x1, y1, z1, …], m */
  paths: number[][]
}

// ---------------------------------------------------------------------------
// geometria ao longo da viga
// ---------------------------------------------------------------------------

export interface PathGeom {
  pts: Vec2[]
  /** estação acumulada de cada vértice */
  st: number[]
  total: number
}

export function pathGeom(path: Vec2[]): PathGeom {
  const pts: Vec2[] = []
  const st: number[] = []
  let total = 0
  for (const p of path) {
    const last = pts[pts.length - 1]
    if (last) {
      const d = Math.hypot(p.x - last.x, p.y - last.y)
      if (d < 1e-9) continue
      total += d
    }
    pts.push(p)
    st.push(total)
  }
  return { pts, st, total }
}

/** estação do ponto do eixo mais próximo de `p` */
function stationOf(g: PathGeom, p: Vec2): number {
  let best = 0
  let bestD = Infinity
  for (let i = 0; i + 1 < g.pts.length; i++) {
    const a = g.pts[i]
    const b = g.pts[i + 1]
    const L = g.st[i + 1] - g.st[i]
    const t = Math.min(1, Math.max(0, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (L * L)))
    const d = Math.hypot(p.x - (a.x + (b.x - a.x) * t), p.y - (a.y + (b.y - a.y) * t))
    if (d < bestD) {
      bestD = d
      best = g.st[i] + t * L
    }
  }
  return best
}

/** trecho do eixo que contém a estação (o último, se passar do fim) */
function segAt(g: PathGeom, s: number): number {
  for (let i = 0; i + 2 < g.pts.length; i++) if (s < g.st[i + 1]) return i
  return Math.max(0, g.pts.length - 2)
}

/** ponto e tangente unitária na estação `s` */
export function frameAt(g: PathGeom, s: number): { x: number; y: number; tx: number; ty: number } {
  const i = segAt(g, s)
  const a = g.pts[i]
  const b = g.pts[i + 1]
  const L = g.st[i + 1] - g.st[i]
  const tx = (b.x - a.x) / L
  const ty = (b.y - a.y) / L
  const d = s - g.st[i]
  return { x: a.x + tx * d, y: a.y + ty * d, tx, ty }
}

/**
 * Eixo de uma barra entre as estações `a` e `b`, deslocado `off` para a
 * esquerda do sentido da viga, na cota `z`. Acompanha os vértices da viga
 * (vigas curvas são polilinhas).
 */
function runPoints(g: PathGeom, a: number, b: number, off: number, z: number): number[] {
  const out: number[] = []
  const push = (s: number) => {
    const f = frameAt(g, s)
    out.push(f.x - f.ty * off, f.y + f.tx * off, z)
  }
  push(a)
  for (let i = 1; i + 1 < g.pts.length; i++) if (g.st[i] > a + 1e-6 && g.st[i] < b - 1e-6) push(g.st[i])
  push(b)
  return out
}

/** posições laterais (da esquerda para a direita) e a camada de cada barra */
function barSlots(n: number, phi: number, bw: number, cover: number, phiT: number): { off: number; layer: number }[] {
  const { perLayer } = barLayers(n, phi, bw, cover, phiT)
  const half = Math.max(bw / 2 - cover - phiT - phi / 2, 0)
  const out: { off: number; layer: number }[] = []
  let left = n
  for (let k = 0; left > 0; k++) {
    const nk = Math.min(perLayer, left)
    for (let i = 0; i < nk; i++) out.push({ off: nk === 1 ? 0 : -half + (2 * half * i) / (nk - 1), layer: k })
    left -= nk
  }
  return out
}

/** vãos de cada viga ao longo do eixo: estação de início e fim, pelo modelo de análise */
export function beamSpanStations(project: Project, results: AnalysisResults): Map<string, Map<number, [number, number]>> {
  const geoms = new Map<string, PathGeom>()
  for (const pl of project.plans) for (const b of pl.beams) geoms.set(b.id, pathGeom(b.path))
  const { model } = results
  const firstLevel = new Map<string, number>()
  const out = new Map<string, Map<number, [number, number]>>()
  for (const m of model.members) {
    if (m.ref.kind !== 'beam') continue
    const g = geoms.get(m.ref.sourceId)
    if (!g || g.pts.length < 2) continue
    // os pavimentos que repetem a planta têm os mesmos vãos: basta o primeiro
    const li = memberLevelIndex(model, m)
    if (!firstLevel.has(m.ref.sourceId)) firstLevel.set(m.ref.sourceId, li)
    if (firstLevel.get(m.ref.sourceId) !== li) continue
    const spans = out.get(m.ref.sourceId) ?? new Map<number, [number, number]>()
    out.set(m.ref.sourceId, spans)
    const ends = m.axis ? [m.axis.a, m.axis.b] : [model.nodes[m.ni], model.nodes[m.nj]]
    const sa = stationOf(g, ends[0])
    const sb = stationOf(g, ends[1])
    const cur = spans.get(m.ref.spanIndex)
    spans.set(m.ref.spanIndex, [
      Math.min(cur?.[0] ?? Infinity, sa, sb),
      Math.max(cur?.[1] ?? -Infinity, sa, sb),
    ])
  }
  return out
}

// ---------------------------------------------------------------------------
// vigas
// ---------------------------------------------------------------------------

function beamGroups(
  g: PathGeom,
  spans: { d: BeamDetailSpan; sa: number; sb: number }[],
  zTop: number,
  cover: number,
  base: Pick<RebarGroup3D, 'elementKind' | 'elementId' | 'elementName' | 'levelIndex'>,
  idPrefix: string,
): RebarGroup3D[] {
  const out: RebarGroup3D[] = []
  // pontas das barras ficam dentro do concreto: até o cobrimento dos extremos
  const lo = Math.min(cover, g.total / 2)
  const hi = g.total - lo
  spans.forEach(({ d, sa, sb }, k) => {
    const { bw, h } = d.section
    const phiT = d.stirrup.phi
    const Lg = sb - sa
    const mid = (sa + sb) / 2
    const zBot = zTop - h
    const gapOf = (phi: number) => Math.max(0.02, phi)
    const add = (
      slot: string,
      category: RebarCategory,
      label: string,
      phi: number,
      unitLength: number,
      pos: number | undefined,
      paths: number[][],
      n = paths.length,
    ) => {
      if (paths.length === 0) return
      out.push({
        ...base,
        id: `${idPrefix}:${d.spanIndex}:${slot}`,
        category,
        spanIndex: d.spanIndex,
        pos,
        phi,
        n,
        unitLength,
        label,
        paths,
      })
    }

    /** barras retas entre a e b com pernas verticais (dir +1 sobe, −1 desce) nas pontas */
    const straight = (
      n: number,
      phi: number,
      a: number,
      b: number,
      face: 'bottom' | 'top',
      legA: number,
      legB: number,
      drop = 0,
      /** ancoragem de cada ponta (issue #25): a barra entra no apoio e o gancho segue o tipo */
      ends?: { a?: BarEndAnchorage; b?: BarEndAnchorage },
    ): number[][] => {
      // a ponta ancorada no apoio de extremidade passa do eixo, para dentro do pilar
      const xa = ends?.a ? a : Math.max(a, lo)
      const xb = ends?.b ? b : Math.min(b, hi)
      if (xb - xa < 0.05) return []
      const edge = cover + phiT + phi / 2
      return barSlots(n, phi, bw, cover, phiT).map(({ off, layer }) => {
        const inset = edge + layer * (phi + gapOf(phi)) + drop
        const z = face === 'bottom' ? zBot + inset : zTop - inset
        const dir = face === 'bottom' ? 1 : -1
        // a perna do gancho para dentro do estribo da face oposta
        const maxLeg = Math.max(h - inset - edge, 0)
        const pts = runPoints(g, xa, xb, off, z)
        const la = Math.min(legA, maxLeg)
        const lb = Math.min(legB, maxLeg)
        /** gancho de 135° ou 180°: sobe a dobra e volta a ponta reta ao longo da barra */
        const curl = (e: BarEndAnchorage, x: number, back: 1 | -1): number[] => {
          const half = e.kind === 'g135'
          const rise = Math.min(half ? (e.pinD / 2 + phi / 2) * (1 + Math.SQRT1_2) : e.pinD + phi, maxLeg)
          const run = half ? e.tail * Math.SQRT1_2 : e.tail
          const tip = runPoints(g, x + back * run, x + back * run, off, z + dir * (rise + (half ? run : 0)))
          return [tip[0], tip[1], Math.min(Math.max(tip[2], zBot + edge), zTop - edge), pts[back === 1 ? 0 : pts.length - 3], pts[back === 1 ? 1 : pts.length - 2], z + dir * rise]
        }
        const bent = (e?: BarEndAnchorage) => !!e && (e.kind === 'g135' || e.kind === 'g180')
        const head = bent(ends?.a)
          ? curl(ends!.a!, xa, 1)
          : la > 0
            ? [pts[0], pts[1], z + dir * la]
            : []
        const tailRaw = bent(ends?.b) ? curl(ends!.b!, xb, -1) : []
        const tail = bent(ends?.b)
          ? [tailRaw[3], tailRaw[4], tailRaw[5], tailRaw[0], tailRaw[1], tailRaw[2]]
          : lb > 0
            ? [pts[pts.length - 3], pts[pts.length - 2], z + dir * lb]
            : []
        return [...head, ...pts, ...tail]
      })
    }

    // ---- positivas: centradas no vão, ganchos para cima nas pontas da viga
    const p = d.positive
    if (p.n > 0 && !p.shared) {
      const legS = p.legStart ?? 0
      const legE = p.legEnd ?? 0
      const run = Math.max(p.length - legS - legE, 0.1)
      // com a geometria gravada (issue #25), a barra vai de apoio a apoio
      const [pa, pb] = p.x0 !== undefined && p.x1 !== undefined ? [sa + p.x0, sa + p.x1] : [mid - run / 2, mid + run / 2]
      const ext = (e?: BarEndAnchorage) => (e && (e.support === 'extremo' || e.kind === 'g135' || e.kind === 'g180') ? e : undefined)
      add('positive', 'viga-positiva', 'positiva', p.phi, p.length, p.pos, straight(p.n, p.phi, pa, pb, 'bottom', legS, legE, 0, { a: ext(p.anchorStart), b: ext(p.anchorEnd) }))
    }

    // ---- negativas: uma armadura por apoio, com o trecho reto que o
    //      detalhamento gravou (a referência no outro lado do apoio não é barra)
    const neg = (f: NonNullable<BeamDetailSpan['negLeft']>, side: 'left' | 'right') => {
      if (f.shared) return
      const xc = side === 'left' ? sa : sb
      const leg = f.leg ?? 0
      const legA = f.legStart ?? leg
      const legB = f.legEnd ?? leg
      const range = (len: number, x0?: number, x1?: number): [number, number] => {
        if (x0 !== undefined && x1 !== undefined) return [sa + x0, sa + x1]
        // dados sem a geometria gravada: regra antiga
        const run = Math.max(len - 2 * leg, 0.1)
        if (f.edge) return side === 'left' ? [xc - NEG_EDGE_EMBED, xc - NEG_EDGE_EMBED + run] : [xc + NEG_EDGE_EMBED - run, xc + NEG_EDGE_EMBED]
        if (f.through) {
          const over = Math.max(run - Lg, 0) / 2
          return side === 'left' ? [xc - over, xc - over + run] : [xc + over - run, xc + over]
        }
        return [xc - run / 2, xc + run / 2]
      }
      const where = side === 'left' ? 'apoio esquerdo' : 'apoio direito'
      const slot = side === 'left' ? 'negLeft' : 'negRight'
      const [a, b] = range(f.length, f.x0, f.x1)
      const ends = { a: f.anchorStart?.support === 'extremo' ? f.anchorStart : undefined, b: f.anchorEnd?.support === 'extremo' ? f.anchorEnd : undefined }
      const full = straight(f.n + (f.cut?.n ?? 0), f.phi, a, b, 'top', legA, legB, 0, ends)
      if (!f.cut) {
        add(slot, 'viga-negativa', `negativa — ${where}${f.through ? ' (prolongada)' : ''}`, f.phi, f.length, f.pos, full)
        return
      }
      // escalonadas: as barras de dentro são as curtas (corte a 50% do momento)
      const [ca, cb] = range(f.cut.length, f.cut.x0, f.cut.x1)
      const short = straight(f.n + f.cut.n, f.phi, ca, cb, 'top', legA, legB, 0, ends)
      const isShort = (i: number) => i % 2 === 1 && Math.floor(i / 2) < f.cut!.n
      add(slot, 'viga-negativa', `negativa — ${where}`, f.phi, f.length, f.pos, full.filter((_, i) => !isShort(i)))
      add(`${slot}-cut`, 'viga-negativa', `negativa escalonada — ${where}`, f.phi, f.cut.length, f.cut.pos, short.filter((_, i) => isShort(i)))
    }
    if (d.negLeft) neg(d.negLeft, 'left')
    if (d.negRight) neg(d.negRight, 'right')

    // ---- porta-estribos: nos cantos do estribo, sob as negativas onde traspassam
    const t = d.top
    if (t && t.n > 0) {
      const under = Math.max(d.negLeft?.phi ?? 0, d.negRight?.phi ?? 0)
      add(
        'top',
        'viga-montagem',
        'porta-estribo',
        t.phi,
        t.length,
        t.pos,
        straight(t.n, t.phi, sa + t.x0, sa + t.x1, 'top', 0, 0, under > 0 ? under + gapOf(under) : 0),
      )
    }

    // ---- estribos: um laço por posição, trecho a trecho
    const st = d.stirrup
    const zones = st.zones ?? [{ length: Lg, spacing: st.spacing, count: st.count }]
    const scale = Lg / Math.max(zones.reduce((acc, z) => acc + z.length, 0), 1e-9)
    const halfW = Math.max(bw / 2 - cover - st.phi / 2, 0.01)
    const z0 = zBot + cover + st.phi / 2
    const z1 = zTop - cover - st.phi / 2
    const legs = Math.max(2, st.legs ?? 2)
    const loops: number[][] = []
    let nStations = 0
    let zx = sa
    let lastS: number | null = null
    let lastStep = 0
    for (const z of zones) {
      const step = Math.max(z.spacing, 0.03)
      // o trecho seguinte continua do último estribo, no menor dos dois passos
      const za: number = Math.max(zx, sa + 0.05, lo, lastS === null ? -Infinity : lastS + Math.min(lastStep, step))
      const zb = Math.min(zx + z.length * scale, sb - 0.05, hi)
      for (let s = za; s <= zb + 1e-9; s += step) {
        lastS = s
        lastStep = step
        const f = frameAt(g, s)
        const at = (off: number, zz: number) => [f.x - f.ty * off, f.y + f.tx * off, zz]
        loops.push([...at(-halfW, z0), ...at(halfW, z0), ...at(halfW, z1), ...at(-halfW, z1), ...at(-halfW, z0)])
        // ramos internos (4 ou 6 ramos): pernas verticais entre as faces
        for (let j = 1; j < legs - 1; j++) {
          const off = -halfW + (2 * halfW * j) / (legs - 1)
          loops.push([...at(off, z0), ...at(off, z1)])
        }
        nStations++
      }
      zx += z.length * scale
    }
    const legsTxt = legs > 2 ? ` (${legs} ramos)` : ''
    add('stirrup', 'viga-estribo', `estribos${legsTxt}`, st.phi, st.unitLength, st.pos, loops, nStations * Math.ceil(legs / 2))
  })
  return out
}

// ---------------------------------------------------------------------------
// tudo
// ---------------------------------------------------------------------------

/**
 * Grupos de barras de vigas e pilares em 3D. `levels` restringe aos índices de
 * nível dados (viga: o pavimento; pilar: tramos que tocam o nível).
 */
export function buildRebar3D(
  project: Project,
  results: AnalysisResults,
  opts: { levels?: number[] } = {},
): RebarGroup3D[] {
  const out: RebarGroup3D[] = []
  const cover = coverFor(project.settings.caa)
  const wanted = opts.levels ? new Set(opts.levels) : null

  // ---- vigas: o detalhamento é por planta e vale em cada pavimento que a usa
  const stations = beamSpanStations(project, results)
  const detailByBeam = new Map<string, BeamDetailSpan[]>()
  for (const d of results.detailing.beams) {
    const l = detailByBeam.get(d.beamId) ?? []
    l.push(d)
    detailByBeam.set(d.beamId, l)
  }
  project.levels.forEach((level, li) => {
    if (!level.planId || (wanted && !wanted.has(li))) return
    const plan = project.plans.find((pl) => pl.id === level.planId)
    if (!plan) return
    for (const beam of plan.beams) {
      const details = detailByBeam.get(beam.id)
      const sts = stations.get(beam.id)
      if (!details || !sts) continue
      // as barras acompanham o eixo real da seção (viga alinhada pela face, issue #42)
      const g = pathGeom(beamAxisPath(beam))
      if (g.pts.length < 2) continue
      const spans = [...details]
        .sort((a, b) => a.spanIndex - b.spanIndex)
        .flatMap((d) => {
          const r = sts.get(d.spanIndex)
          return r && r[1] - r[0] > 0.05 ? [{ d, sa: r[0], sb: r[1] }] : []
        })
      const groups = beamGroups(
        g,
        spans,
        level.elevation,
        cover.beam,
        { elementKind: 'beam', elementId: beam.id, elementName: beam.name, levelIndex: li },
        `b:${beam.id}:${li}`,
      )
      // VIGA INCLINADA (issue #37): as barras são geradas no plano do pavimento
      // e sobem ou descem com o eixo — cada ponto ganha o desnível da viga na
      // sua posição em planta (os estribos ficam a prumo, não normais ao eixo)
      if (beamIsInclined(beam)) {
        const dzAtPoint = (x: number, y: number): number => {
          let best = Infinity
          let dz = 0
          for (let i = 0; i + 1 < beam.path.length; i++) {
            const a = beam.path[i]
            const b = beam.path[i + 1]
            const L2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2
            if (L2 < 1e-12) continue
            const t = Math.min(1, Math.max(0, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / L2))
            const d = Math.hypot(x - (a.x + (b.x - a.x) * t), y - (a.y + (b.y - a.y) * t))
            if (d < best - 1e-9) {
              best = d
              dz = beamDzAt(beam, i, t)
            }
          }
          return dz
        }
        for (const gr of groups) {
          for (const path of gr.paths) {
            for (let k = 0; k + 2 < path.length; k += 3) path[k + 2] += dzAtPoint(path[k], path[k + 1])
          }
        }
      }
      out.push(...groups)
    }
  })

  // ---- pilares: um grupo de barras e um de estribos por tramo
  const sorted = project.levels.map((l, i) => ({ l, i })).sort((a, b) => a.l.elevation - b.l.elevation)
  const rank = new Map(sorted.map((x, k) => [x.l.id, k]))
  for (const det of results.detailing.columns) {
    const col = project.columns.find((c) => c.id === det.columnId)
    if (!col || det.barsN <= 0) continue
    const kBase = rank.get(col.baseLevelId) ?? 0
    const info = columnSectionInfo(col.section)
    // referencial do pilar: no inclinado (issue #37) as barras seguem o eixo
    // real e os estribos ficam no plano da seção, perpendicular a ele
    const frame = columnFrame(col, project.levels)
    const at = (p: Vec2, s: number) => columnFramePoint(frame, p, s)
    // estribo: contorno recuado até o eixo do fio
    const inset = 0.025 + det.stirrupPhi / 2
    let outline: Vec2[]
    if (info.kind === 'circle') {
      const r = Math.max(info.bu / 2 - inset, 0.01)
      outline = Array.from({ length: 24 }, (_, i) => ({
        x: r * Math.cos((2 * Math.PI * i) / 24),
        y: r * Math.sin((2 * Math.PI * i) / 24),
      }))
    } else {
      outline = insetRectilinear(info.polygon, inset)
    }
    let perim = 0
    outline.forEach((p, i) => {
      const q = outline[(i + 1) % outline.length]
      perim += Math.hypot(q.x - p.x, q.y - p.y)
    })
    const ring = [...outline, outline[0]]
    const steel = results.detailing.steel.items.filter((it) => it.elementId === det.columnId)
    const rowOf = (pos: number, phi: number) => steel.find((it) => it.pos === pos && Math.abs(it.phi - phi) < 1e-9)
    const nT = det.storyHeights.length
    // distância ao longo do eixo a partir da base do pilar (comprimento real)
    let z = 0
    for (let t = 0; t < nT; t++) {
      const h = det.storyLengths?.[t] ?? det.storyHeights[t]
      const liBase = sorted[kBase + t]?.i ?? 0
      const liTop = sorted[kBase + t + 1]?.i ?? liBase
      const zb = z
      z += h
      if (wanted && !wanted.has(liBase) && !wanted.has(liTop)) continue
      const last = t === nT - 1
      // a barra sobe o traspasse no tramo de cima; no último, para no cobrimento
      const top = last ? zb + h - cover.column : zb + h + det.lapLength
      const base = {
        elementKind: 'column' as const,
        elementId: col.id,
        elementName: col.name,
        levelIndex: liBase,
        levelTop: liTop,
        spanIndex: t,
      }
      out.push({
        ...base,
        id: `c:${col.id}:${t}:bars`,
        category: 'pilar-barra',
        pos: rowOf(2 * t + 1, det.barsPhi)?.pos,
        phi: det.barsPhi,
        n: det.barPositions.length,
        // comprimento de corte: o do quadro de ferros (arredondado a 5 cm)
        unitLength: rowOf(2 * t + 1, det.barsPhi)?.unitLength ?? h + det.lapLength,
        label: last ? 'longitudinais' : 'longitudinais (com traspasse acima do piso)',
        paths: det.barPositions.map((p) => [...at(p, zb), ...at(p, top)]),
      })
      // mesma contagem do quadro de ferros: com trecho junto aos nós, as posições
      // reais; sem, altura ÷ passo, distribuídos por igual
      const nEven = Math.max(2, Math.ceil(h / det.stirrupSpacing))
      const offs =
        det.jointLength !== undefined && det.jointSpacing !== undefined
          ? columnStirrupOffsets(h, det.stirrupSpacing, det.jointLength, det.jointSpacing)
          : Array.from({ length: nEven }, (_, i) => 0.05 + ((Math.max(h - 0.1, 0.05)) * i) / (nEven - 1))
      out.push({
        ...base,
        id: `c:${col.id}:${t}:stirrup`,
        category: 'pilar-estribo',
        pos: rowOf(2 * t + 2, det.stirrupPhi)?.pos,
        phi: det.stirrupPhi,
        n: offs.length,
        unitLength: rowOf(2 * t + 2, det.stirrupPhi)?.unitLength ?? perim + 0.15,
        label: det.jointLength ? 'estribos (passo menor junto aos nós)' : 'estribos',
        paths: offs.map((o) => ring.flatMap((p) => at(p, zb + o))),
      })
    }
  }

  // ---- lajes: maciças (issue #17) e treliçadas (issue #34), por pavimento
  project.levels.forEach((level, li) => {
    if (!level.planId || (wanted && !wanted.has(li))) return
    const plan = project.plans.find((pl) => pl.id === level.planId)
    if (!plan || plan.slabs.length === 0) return
    const layouts = buildLatticeLayouts(plan, results.slabDesign, cover.slab, level.name)
    out.push(...solidSlabGroups(plan, results.slabDesign, layouts, cover.slab, level.elevation, li, level.name))
    for (const layout of layouts) out.push(...latticeGroups(layout, level.elevation - layout.section.h, li))
  })
  return out
}

/** grupos 3D de um painel treliçado; `z0` = cota do fundo da laje */
export function latticeGroups(l: LatticeLayout, z0: number, levelIndex: number): RebarGroup3D[] {
  const out: RebarGroup3D[] = []
  const base = {
    elementKind: 'slab' as const,
    elementId: l.slabId,
    elementName: l.name,
    levelIndex,
    spanIndex: 0,
  }
  const id = (k: string) => `sl:${l.slabId}:${levelIndex}:${k}`
  const { u, v, section: sec, z } = l
  /** ponto do segmento deslocado `off` na transversal às vigotas */
  const line = (g: LatticeSegment, zz: number, offU = 0, offV = 0): number[] => [
    g.a.x + u.x * offU + v.x * offV,
    g.a.y + u.y * offU + v.y * offV,
    z0 + zz,
    g.b.x + u.x * offU + v.x * offV,
    g.b.y + u.y * offU + v.y * offV,
    z0 + zz,
  ]
  const item = (role: string, label?: string) =>
    l.items.find((it) => it.role === role && (label === undefined || it.label.includes(label)))
  const longest = l.joistGroups[0]?.length ?? 0
  const truss = item('trelica')

  // armação treliçada: banzo superior, banzo inferior (2 fios) e as 2 sinusoides
  if (l.joists.length > 0) {
    out.push({
      ...base,
      id: id('tsup'),
      category: 'laje-trelica',
      pos: truss?.pos,
      phi: sec.phiTop,
      n: l.joists.length,
      unitLength: longest,
      label: `treliça ${l.truss} — banzo superior`,
      paths: l.joists.map((j) => line(j, z.topChord)),
    })
    out.push({
      ...base,
      id: id('tinf'),
      category: 'laje-trelica',
      pos: truss?.pos,
      phi: sec.phiBottom,
      n: 2 * l.joists.length,
      unitLength: longest,
      label: `treliça ${l.truss} — banzo inferior (2 fios, na sapata)`,
      paths: l.joists.flatMap((j) => [line(j, z.bottomChord, 0, sec.chordHalf), line(j, z.bottomChord, 0, -sec.chordHalf)]),
    })
    out.push({
      ...base,
      id: id('tdiag'),
      category: 'laje-trelica',
      pos: truss?.pos,
      phi: sec.phiDiag,
      n: 2 * l.joists.length,
      unitLength: longest,
      label: `treliça ${l.truss} — diagonais (2 sinusoides)`,
      paths: l.joists.flatMap((j) => {
        const nodes = trussZigzag(j.length)
        const dx = (j.b.x - j.a.x) / (j.length || 1)
        const dy = (j.b.y - j.a.y) / (j.length || 1)
        return [1, -1].map((side) =>
          nodes.flatMap((nd) => {
            const off = nd.top ? 0 : side * sec.chordHalf
            return [
              j.a.x + dx * nd.s + v.x * off,
              j.a.y + dy * nd.s + v.y * off,
              z0 + (nd.top ? z.topChord : z.bottomChord),
            ]
          }),
        )
      }),
    })
    // contorno da vigota: sapata (fundo e topo) e as faces da nervura no topo do enchimento
    const rect = (j: LatticeSegment, half: number, zz: number): number[] => {
      const p = (g: Vec2, o: number): number[] => [g.x + v.x * o, g.y + v.y * o, z0 + zz]
      return [...p(j.a, half), ...p(j.b, half), ...p(j.b, -half), ...p(j.a, -half), ...p(j.a, half)]
    }
    out.push({
      ...base,
      id: id('vig'),
      category: 'laje-vigota',
      phi: 0,
      n: l.joists.length,
      unitLength: longest,
      label: `vigotas c/ ${Math.round(sec.spacing * 1000) / 10} cm — sapata ${Math.round(sec.baseWidth * 100)}×${Math.round(sec.baseHeight * 100)} cm; o enchimento fica entre as nervuras`,
      paths: l.joists.flatMap((j) => [
        rect(j, sec.baseWidth / 2, 0.002),
        rect(j, sec.baseWidth / 2, sec.baseHeight),
        rect(j, sec.bw / 2, sec.fillerHeight),
      ]),
    })
  }

  // positiva adicional: na sapata, entre os fios do banzo inferior
  if (l.extra && l.joists.length > 0) {
    const n = l.extra.n
    const offs = Array.from({ length: n }, (_, i) => (n === 1 ? 0 : ((i / (n - 1)) * 2 - 1) * sec.chordHalf * 0.6))
    const it = item('positiva')
    out.push({
      ...base,
      id: id('pos'),
      category: 'laje-positiva',
      pos: it?.pos,
      phi: l.extra.phi,
      n: n * l.joists.length,
      unitLength: longest,
      label: `positiva adicional — ${n} por vigota, na sapata`,
      paths: l.joists.flatMap((j) => offs.map((o) => line(j, z.extra, 0, o))),
    })
  }

  // negativas: na capa, sobre o apoio; a de borda dobra para baixo na ponta
  for (const ng of l.negatives) {
    if (ng.bars.length === 0 || !ng.info.phi) continue
    const where = ng.end === 'inicio' ? 'inicial' : 'final'
    out.push({
      ...base,
      id: id(`neg:${ng.end}${ng.hook > 0 ? ':borda' : ''}`),
      category: 'laje-negativa',
      pos: item('negativa', negativeLabel(ng))?.pos,
      phi: ng.info.phi,
      n: ng.bars.length,
      unitLength: ng.info.length,
      label:
        ng.hook > 0
          ? `negativa de borda — apoio ${where}, com dobra`
          : `negativa — apoio ${where}, cavalgando o eixo`,
      paths: ng.bars.map((b) => {
        const flat = line(b, z.negative)
        return ng.hook > 0 ? [flat[0], flat[1], flat[2] - ng.hook, ...flat] : flat
      }),
    })
  }

  // distribuição: fios da tela nas duas direções, no meio da capa
  const dist = item('distribuicao')
  const wires: [string, LatticeSegment[], number, string][] = [
    ['u', l.mesh.wiresU, 0, 'longitudinais (∥ vigotas)'],
    ['v', l.mesh.wiresV, l.mesh.phi, 'transversais'],
  ]
  for (const [k, list, dz, name] of wires) {
    if (list.length === 0) continue
    out.push({
      ...base,
      id: id(`dist:${k}`),
      category: 'laje-distribuicao',
      pos: dist?.pos,
      phi: l.mesh.phi,
      n: list.length,
      unitLength: Math.max(...list.map((w) => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y))),
      label: `tela ${l.mesh.name} — fios ${name}, no meio da capa`,
      paths: list.map((w) => line(w, z.mesh + dz)),
    })
  }

  // nervuras de travamento: 2 barras embaixo e 1 em cima, transversais às vigotas
  if (l.bracing.ribs.length > 0) {
    const off = Math.max(l.bracing.width / 2 - 0.03, 0.01)
    const longRib = Math.max(...l.bracing.ribs.map((r) => r.length))
    out.push({
      ...base,
      id: id('trav:inf'),
      category: 'laje-travamento',
      pos: item('travamento', 'inferior')?.pos,
      phi: l.bracing.phiBottom,
      n: 2 * l.bracing.ribs.length,
      unitLength: longRib,
      label: 'nervura de travamento — 2 barras inferiores',
      paths: l.bracing.ribs.flatMap((r) => [line(r, z.bracingBottom, off), line(r, z.bracingBottom, -off)]),
    })
    out.push({
      ...base,
      id: id('trav:sup'),
      category: 'laje-travamento',
      pos: item('travamento', 'superior')?.pos,
      phi: l.bracing.phiTop,
      n: l.bracing.ribs.length,
      unitLength: longRib,
      label: 'nervura de travamento — barra superior',
      paths: l.bracing.ribs.map((r) => line(r, z.bracingTop)),
    })
  }
  return out
}

/** comprimento do eixo desenhado de uma barra, m */
export function rebarPathLength(path: number[]): number {
  let L = 0
  for (let i = 3; i + 2 < path.length; i += 3) {
    L += Math.hypot(path[i] - path[i - 3], path[i + 1] - path[i - 2], path[i + 2] - path[i - 1])
  }
  return L
}
