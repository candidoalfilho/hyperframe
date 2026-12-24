import type { Slab, Vec2 } from '../model/types'
import type { SlabDesignResultItem } from '../analysis/types'
import { polygonCentroid, projectOnSegment } from '../geometry/geometry'
import { simplifyPolygon } from '../geometry/slabEdges'
import type { LatticeLayout } from './latticeLayout'

/**
 * NEGATIVAS SOBRE OS APOIOS CONTÍNUOS entre lajes vizinhas: onde existem, com que
 * armadura e até onde entram em cada laje. Fonte única da prancha de armação
 * (`drawing/slabRebar.ts`) e das armaduras no 3D (`design/solidSlabRebar.ts`).
 */

export interface SlabInfo {
  slab: Slab
  item: SlabDesignResultItem
  /** direção dos ferros da faixa A = paralela à 1ª borda do polígono */
  uA: Vec2
  centroid: Vec2
}

export const unit = (v: Vec2): Vec2 => {
  const l = Math.hypot(v.x, v.y) || 1
  return { x: v.x / l, y: v.y / l }
}
export const perp = (v: Vec2): Vec2 => ({ x: -v.y, y: v.x })

/** extensão do polígono na direção u (largura projetada), m */
export function extentAlong(poly: Vec2[], u: Vec2): number {
  const ts = poly.map((p) => p.x * u.x + p.y * u.y)
  return Math.max(...ts) - Math.min(...ts)
}

/** specs de vão/apoio da direção que corre ao longo de u (barras ∥ u) */
export function dirSpecs(
  info: SlabInfo,
  u: Vec2,
): { span: string; support: string; asSupport: number } {
  const it = info.item
  // barras ∥ u pertencem à faixa A se u ∥ uA (grelha usa eixos globais X/Y)
  if (it.gridDesign) {
    const g = it.gridDesign
    const alongX = Math.abs(u.x) >= Math.abs(u.y)
    return alongX
      ? { span: g.specX, support: g.specXSup, asSupport: g.asXSup }
      : { span: g.specY, support: g.specYSup, asSupport: g.asYSup }
  }
  const isA = Math.abs(u.x * info.uA.x + u.y * info.uA.y) >= 0.7
  if (it.latticeDesign) {
    // ∥ vigotas: armadura da vigota + negativa; ⟂: tela da capa (distribuição)
    const ld = it.latticeDesign
    return isA === ld.ribsAlongA
      ? {
          span: `${ld.bars} /vigota`,
          support: ld.fixedEnds > 0 ? ld.supportSpec : ld.negConstructiveSpec,
          asSupport: ld.fixedEnds > 0 ? ld.asSupportPerM : ld.asNegConstructivePerM,
        }
      : { span: `tela ${ld.mesh.name}`, support: '—', asSupport: 0 }
  }
  if (it.ribbedDesign) {
    const d = isA ? it.ribbedDesign.dirA : it.ribbedDesign.dirB
    return { span: `${d.ribBars} /nerv.`, support: d.supportSpec, asSupport: d.asSupportPerM }
  }
  if (it.design) {
    const d = isA ? it.design.dirA : it.design.dirB
    return { span: d.spanSpec, support: d.supportSpec, asSupport: d.asSupport }
  }
  return { span: '—', support: '—', asSupport: 0 }
}

/** a laje tem dimensionamento de algum método? */
export const isDesigned = (it: SlabDesignResultItem): boolean =>
  !!(it.design || it.gridDesign || it.ribbedDesign || it.latticeDesign)

/** folga da ponta da barra à borda livre, m */
export const CANT_COVER = 0.03

/** comprimento do balanço da laje a partir da borda que passa em `mid` (0 = não é) */
function cantileverAt(info: SlabInfo, mid: Vec2): number {
  const c = info.item.cantilever
  return c && projectOnSegment(mid, c.a, c.b).d < 0.05 ? c.length : 0
}

/** laje + dimensionamento + direção A (1ª borda do contorno sem vértices repetidos) */
export function slabInfoOf(slab: Slab, item: SlabDesignResultItem): SlabInfo {
  const p = simplifyPolygon(slab.polygon)
  return {
    slab,
    item,
    uA: unit({ x: p[1].x - p[0].x, y: p[1].y - p[0].y }),
    centroid: polygonCentroid(slab.polygon),
  }
}

/** apoio de treliçada cuja negativa sai pela regra geral, entre `lo` e `hi` (coordenada transversal às vigotas) */
export interface CededEnd {
  end: 'inicio' | 'fim'
  lo: number
  hi: number
  /** laje vizinha, dona da negativa do trecho */
  to: string
}

/** trecho de borda comum com negativa */
export interface SlabNegativeRun {
  s1: SlabInfo
  s2: SlabInfo
  /** início da borda de s1 e direção dela; o trecho comum vai de lo a hi */
  a: Vec2
  eDir: Vec2
  lo: number
  hi: number
  mid: Vec2
  /** normal à borda: as barras correm ∥ n */
  n: Vec2
  spec: string
  /** quanto a barra entra em cada laje, m */
  len1: number
  len2: number
  /** idem, com sinal, ao longo de n */
  ext1: number
  ext2: number
  /** é a armadura principal de um balanço */
  isCant: boolean
}

export function slabNegativeRuns(
  infos: SlabInfo[],
  layoutOf: Map<string, LatticeLayout>,
): { runs: SlabNegativeRun[]; ceded: Map<string, CededEnd[]> } {
  const runs: SlabNegativeRun[] = []
  /** trechos em que a negativa da treliçada sai pela regra geral (vizinha maciça mais armada) */
  const ceded = new Map<string, CededEnd[]>()
  /** o painel treliçado detalha a própria negativa nesta borda? (vigotas ⟂ à borda) */
  const latticeEnd = (info: SlabInfo, n: Vec2, mid: Vec2) => {
    const l = layoutOf.get(info.slab.id)
    if (!l || Math.abs(n.x * l.u.x + n.y * l.u.y) < 0.7) return null
    const s = (q: Vec2) => q.x * l.u.x + q.y * l.u.y
    const side = s(mid) < s(info.centroid) ? 'min' : 'max'
    return l.negatives.find((ng) => ng.side === side) ?? null
  }

  const TOL = 0.03
  for (let i = 0; i < infos.length; i++) {
    for (let j = i + 1; j < infos.length; j++) {
      const s1 = infos[i]
      const s2 = infos[j]
      // vizinha sem cálculo: a barra sugeriria uma armadura que ninguém verificou
      if (!isDesigned(s1.item) || !isDesigned(s2.item)) continue
      const p1 = s1.slab.polygon
      const p2 = s2.slab.polygon
      for (let e1 = 0; e1 < p1.length; e1++) {
        const a = p1[e1]
        const b = p1[(e1 + 1) % p1.length]
        const eDir = unit({ x: b.x - a.x, y: b.y - a.y })
        const eLen = Math.hypot(b.x - a.x, b.y - a.y)
        if (eLen < 0.2) continue
        for (let e2 = 0; e2 < p2.length; e2++) {
          const r = p2[e2]
          const q = p2[(e2 + 1) % p2.length]
          // colinearidade: r e q na reta (a,b)
          const dist = (p: Vec2) =>
            Math.abs((p.x - a.x) * -eDir.y + (p.y - a.y) * eDir.x)
          if (dist(r) > TOL || dist(q) > TOL) continue
          // sobreposição dos intervalos projetados
          const t = (p: Vec2) => (p.x - a.x) * eDir.x + (p.y - a.y) * eDir.y
          const lo = Math.max(Math.min(t(r), t(q)), 0)
          const hi = Math.min(Math.max(t(r), t(q)), eLen)
          if (hi - lo < 0.25) continue

          const mid = {
            x: a.x + eDir.x * ((lo + hi) / 2),
            y: a.y + eDir.y * ((lo + hi) / 2),
          }
          const n = perp(eDir)
          // vão perpendicular de cada laje e lado em que ela está
          const l1 = extentAlong(p1, n)
          const l2 = extentAlong(p2, n)
          const side1 =
            (s1.centroid.x - mid.x) * n.x + (s1.centroid.y - mid.y) * n.y >= 0 ? 1 : -1
          const sp1 = dirSpecs(s1, n)
          const sp2 = dirSpecs(s2, n)
          let spec = sp1.asSupport >= sp2.asSupport ? sp1.support : sp2.support
          if (spec === '—') spec = sp1.support !== '—' ? sp1.support : sp2.support
          if (spec === '—') continue // sem negativa (ambas biapoiadas no método)
          // treliçada com vigotas chegando nesta borda: a negativa é a do
          // detalhamento do painel, salvo se a vizinha pedir armadura maior
          const ng1 = latticeEnd(s1, n, mid)
          const ng2 = latticeEnd(s2, n, mid)
          if (ng1 || ng2) {
            if (ng1 && ng2) continue
            const lat = ng1 ? sp1 : sp2
            const oth = ng1 ? sp2 : sp1
            if (oth.asSupport <= lat.asSupport + 1e-12) continue
            const owner = ng1 ? s1 : s2
            const across = (s: number) =>
              layoutOf.get(owner.slab.id)!.axis === 'x' ? a.y + eDir.y * s : a.x + eDir.x * s
            const list = ceded.get(owner.slab.id) ?? []
            list.push({
              end: (ng1 ?? ng2)!.end,
              lo: Math.min(across(lo), across(hi)),
              hi: Math.max(across(lo), across(hi)),
              to: (ng1 ? s2 : s1).slab.name,
            })
            ceded.set(owner.slab.id, list)
          }

          // balanço: a principal vai até a ponta livre e entra na vizinha 1,5·L
          // (≥ 0,25·ℓ), para ancorar além do trecho de momento negativo
          const c1 = cantileverAt(s1, mid)
          const c2 = cantileverAt(s2, mid)
          const reachOf = (own: number, l: number, oth: number) =>
            own > 0 ? own - CANT_COVER : oth > 0 ? Math.min(l - CANT_COVER, Math.max(0.25 * l, 1.5 * oth)) : 0.25 * l
          const len1 = reachOf(c1, l1, c2)
          const len2 = reachOf(c2, l2, c1)
          const ext1 = len1 * side1
          const ext2 = len2 * -side1
          runs.push({ s1, s2, a, eDir, lo, hi, mid, n, spec, len1, len2, ext1, ext2, isCant: c1 > 0 || c2 > 0 })
        }
      }
    }
  }
  return { runs, ceded }
}
