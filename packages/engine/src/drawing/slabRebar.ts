import type { Project, Slab, Vec2 } from '../model/types'
import type { SlabDesignResultItem, SlabOpeningDetail } from '../analysis/types'
import type { Drawing, DrawingPrimitive } from './types'
import { boundsOfPrimitives } from './formwork'
import { pointInPolygon, polygonCentroid, projectOnSegment } from '../geometry/geometry'
import { simplifyPolygon } from '../geometry/slabEdges'
import { slabOpenings } from '../analysis/buildModel'
import { coverFor } from '../nbr/nbr6118/materials'
import { buildLatticeLayouts, type LatticeLayout } from '../design/latticeLayout'
import { latticeDetailKey, latticeDetailPrims, latticeListPrims, latticePlanPrims } from './latticeSlab'

/**
 * ARMAÇÃO DE LAJES EM PLANTA (executiva, prática usual de escritório):
 *  - POSITIVA (face inferior): uma barra representativa por direção dentro de
 *    cada laje, com a malha do dimensionamento (φ c/ s) e o comprimento do vão;
 *  - NEGATIVA (face superior): sobre CADA apoio contínuo entre lajes vizinhas
 *    (bordas coincidentes), estendendo 0,25·ℓ p/ cada lado do eixo (ℓ = vão
 *    perpendicular de cada laje) — detalhe clássico NBR 6118/prática.
 * Fonte das armaduras: Marcus (spanSpec/supportSpec por direção), nervurada
 * (barras por nervura + negativa na capa) e grelha (malhas X/Y ± superiores).
 *
 * VAZIOS (issue #53): furos e vãos de escada aparecem com contorno, X e nome,
 * como na planta de forma. As barras representativas são desenhadas fora
 * deles — nenhuma atravessa a abertura — e, quando o dimensionamento traz o
 * reforço das bordas (grelha), ele é desenhado: barras paralelas a cada borda
 * e barras a 45° nos cantos (NBR 6118 §20.2). Onde o método não considera a
 * abertura, a prancha registra a pendência de verificação manual (§13.2.5.2).
 */

interface SlabInfo {
  slab: Slab
  item: SlabDesignResultItem
  /** direção dos ferros da faixa A = paralela à 1ª borda do polígono */
  uA: Vec2
  centroid: Vec2
}

const unit = (v: Vec2): Vec2 => {
  const l = Math.hypot(v.x, v.y) || 1
  return { x: v.x / l, y: v.y / l }
}
const perp = (v: Vec2): Vec2 => ({ x: -v.y, y: v.x })
const cmTxt = (m: number): string => String(Math.round(m * 100))

/** extensão do polígono na direção u (largura projetada), m */
function extentAlong(poly: Vec2[], u: Vec2): number {
  const ts = poly.map((p) => p.x * u.x + p.y * u.y)
  return Math.max(...ts) - Math.min(...ts)
}

/** specs de vão/apoio da direção que corre ao longo de u (barras ∥ u) */
function dirSpecs(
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
const isDesigned = (it: SlabDesignResultItem): boolean =>
  !!(it.design || it.gridDesign || it.ribbedDesign || it.latticeDesign)

/** folga da ponta da barra à borda livre, m */
const CANT_COVER = 0.03

/** comprimento do balanço da laje a partir da borda que passa em `mid` (0 = não é) */
function cantileverAt(info: SlabInfo, mid: Vec2): number {
  const c = info.item.cantilever
  return c && projectOnSegment(mid, c.a, c.b).d < 0.05 ? c.length : 0
}

// ---------------------------------------------------------------------------
// vazios: onde uma barra pode passar
// ---------------------------------------------------------------------------

interface Hole {
  detail: SlabOpeningDetail
  /** folga mínima entre barras/textos e a borda, m */
  margin: number
}

/** o ponto está dentro do polígono ou a menos de `margin` da sua borda? */
function nearOrInside(p: Vec2, poly: Vec2[], margin: number): boolean {
  if (pointInPolygon(p, poly)) return true
  for (let i = 0; i < poly.length; i++) {
    if (projectOnSegment(p, poly[i], poly[(i + 1) % poly.length]).d < margin) return true
  }
  return false
}
const hitsHole = (p: Vec2, holes: Hole[]): boolean => holes.some((h) => nearOrInside(p, h.detail.polygon, h.margin))

/** passo da amostragem ao longo de uma barra, m */
const STEP = 0.02

/** a polilinha encosta ou entra em algum vazio? */
function pathHitsHoles(points: Vec2[], holes: Hole[]): boolean {
  if (holes.length === 0) return false
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]
    const b = points[i + 1]
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / STEP))
    for (let k = 0; k <= n; k++) {
      if (hitsHole({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n }, holes)) return true
    }
  }
  return false
}

/** maior trecho livre de vazios na reta c + u·t, t ∈ [−half, half] */
function longestFreeRun(c: Vec2, u: Vec2, half: number, holes: Hole[]): { t0: number; t1: number } | null {
  let best: { t0: number; t1: number } | null = null
  let start: number | null = null
  const n = Math.max(1, Math.ceil((2 * half) / STEP))
  for (let k = 0; k <= n + 1; k++) {
    const t = -half + (2 * half * k) / n
    const free = k <= n && !hitsHole({ x: c.x + u.x * t, y: c.y + u.y * t }, holes)
    if (free && start === null) start = t
    if (!free && start !== null) {
      const end = -half + (2 * half * (k - 1)) / n
      if (!best || end - start > best.t1 - best.t0) best = { t0: start, t1: end }
      start = null
    }
  }
  return best
}

/** barra com ganchos (ticks) nas pontas, ∥ u, centrada em c */
function barPrims(
  c: Vec2,
  u: Vec2,
  len: number,
  hook: number,
  hookSign: 1 | -1,
): DrawingPrimitive[] {
  const n = perp(u)
  const a = { x: c.x - (u.x * len) / 2, y: c.y - (u.y * len) / 2 }
  const b = { x: c.x + (u.x * len) / 2, y: c.y + (u.y * len) / 2 }
  const ha = { x: a.x + n.x * hook * hookSign, y: a.y + n.y * hook * hookSign }
  const hb = { x: b.x + n.x * hook * hookSign, y: b.y + n.y * hook * hookSign }
  return [
    { kind: 'polyline', points: [ha, a, b, hb], closed: false, layer: 'ARMADURA' },
  ]
}

export function buildSlabRebarDrawing(
  project: Project,
  planId: string,
  slabDesign: SlabDesignResultItem[],
): Drawing {
  const plan = project.plans.find((p) => p.id === planId)
  const title = `ARMAÇÃO DE LAJES — ${plan?.name ?? '?'}`
  const prims: DrawingPrimitive[] = []
  if (!plan) return { title, primitives: prims, bounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 } }

  // eixos das vigas (contexto)
  for (const beam of plan.beams) {
    prims.push({ kind: 'polyline', points: beam.path, closed: false, layer: 'VIGAS' })
  }

  const infos: SlabInfo[] = []
  for (const slab of plan.slabs) {
    const item = slabDesign.find((d) => d.slabId === slab.id)
    prims.push({ kind: 'polyline', points: slab.polygon, closed: true, layer: 'LAJES' })
    if (!item) continue
    const uA = unit({
      // direção A do dimensionamento = 1ª borda do contorno sem vértices repetidos
      x: simplifyPolygon(slab.polygon)[1].x - simplifyPolygon(slab.polygon)[0].x,
      y: simplifyPolygon(slab.polygon)[1].y - simplifyPolygon(slab.polygon)[0].y,
    })
    infos.push({ slab, item, uA, centroid: polygonCentroid(slab.polygon) })
  }

  // ---- vazios (furos, vãos de escada): contorno, X e nome, como na forma.
  //      A geometria vem do modelo; o reforço, do dimensionamento (se houver)
  const holesOf = new Map<string, Hole[]>()
  for (const slab of plan.slabs) {
    const item = slabDesign.find((d) => d.slabId === slab.id)
    const holes: Hole[] = slabOpenings(plan, slab).map((op) => {
      const fromDesign = item?.openings?.find((o) => o.regionId === op.regionId)
      const detail: SlabOpeningDetail = fromDesign ?? {
        regionId: op.regionId,
        name: op.name,
        polygon: op.polygon,
        box: boxOf(op.polygon),
        reinforcement: null,
      }
      return { detail, margin: 0.2 }
    })
    if (holes.length === 0) continue
    holesOf.set(slab.id, holes)
    for (const h of holes) prims.push(...holePrims(h, slab, item ?? null))
  }
  const anyHole = holesOf.size > 0
  const anyManual = [...holesOf.values()].some((hs) => hs.some((h) => !h.detail.reinforcement))

  // ---- treliçadas: detalhamento de montagem (issue #34)
  const layouts = buildLatticeLayouts(plan, slabDesign, coverFor(project.settings.caa).slab)
  const layoutOf = new Map<string, LatticeLayout>(layouts.map((l) => [l.slabId, l]))
  /** apoios da treliçada cuja negativa sai pela regra geral (vizinha maciça mais armada) */
  const skipEnds = new Map<string, Set<'inicio' | 'fim'>>()
  /** o painel treliçado detalha a própria negativa nesta borda? (vigotas ⟂ à borda) */
  const latticeEnd = (info: SlabInfo, n: Vec2, mid: Vec2) => {
    const l = layoutOf.get(info.slab.id)
    if (!l || Math.abs(n.x * l.u.x + n.y * l.u.y) < 0.7) return null
    const s = (q: Vec2) => q.x * l.u.x + q.y * l.u.y
    const side = s(mid) < s(info.centroid) ? 'min' : 'max'
    return l.negatives.find((ng) => ng.side === side) ?? null
  }

  // ---- positivas: uma barra representativa por direção ----
  for (const info of infos) {
    const { slab, item, centroid } = info
    if (layoutOf.has(slab.id)) continue // a treliçada tem planta de montagem própria
    const uA = item.gridDesign ? { x: 1, y: 0 } : info.uA
    const uB = perp(uA)
    const extA = extentAlong(slab.polygon, uA)
    const extB = extentAlong(slab.polygon, uB)
    const angA = (Math.atan2(uA.y, uA.x) * 180) / Math.PI

    const holes = holesOf.get(slab.id) ?? []

    // nome da laje: no lugar de sempre; se cair num vazio, no primeiro lugar livre
    const namePos =
      (
        [
          [0, 0.34],
          [0.3, 0.34],
          [-0.3, 0.34],
          [0, -0.44],
          [0.3, -0.44],
          [-0.3, -0.44],
        ] as const
      )
        .map(([fa, fb]) => ({
          x: centroid.x + uA.x * extA * fa + uB.x * extB * fb,
          y: centroid.y + uA.y * extA * fa + uB.y * extB * fb,
        }))
        .find((q, k) => k === 0 ? !textHitsHoles(q, 0.7, holes) : !textHitsHoles(q, 0.7, holes) && pointInPolygon(q, slab.polygon)) ??
      { x: centroid.x, y: centroid.y + extB * 0.34 }
    prims.push({
      kind: 'text',
      x: namePos.x,
      y: namePos.y,
      text: `${slab.name} h=${cmTxt(slab.thickness)}${item.kind === 'nervurada' ? ' (nerv.)' : ''}`,
      height: 0.16,
      layer: 'TEXTOS',
      align: 'center',
    })

    if (!isDesigned(item)) {
      prims.push({
        kind: 'text',
        x: centroid.x,
        y: centroid.y,
        text: 'NÃO DIMENSIONADA',
        height: 0.14,
        layer: 'TEXTOS',
        align: 'center',
        ...(extentAlong(slab.polygon, { x: 1, y: 0 }) < 1.6 ? { rotation: 90 } : {}),
      })
      continue
    }

    const specA = dirSpecs(info, uA)
    const specB = dirSpecs(info, uB)

    /**
     * Barra representativa ∥ u, deslocada do centro na direção n. O primeiro
     * lugar é o de sempre (16% do vão para o lado `side`); com vazio no
     * caminho, tenta as outras faixas da laje e, se nenhuma estiver livre, fica
     * o maior trecho livre — a barra é interrompida na borda do vazio.
     */
    const positive = (u: Vec2, n: Vec2, extU: number, extN: number, side: 1 | -1, spec: string, ang: number) => {
      if (spec === '—') return
      const len = extU * 0.62
      const hook = 0.1
      let chosen: { c: Vec2; len: number; clipped: boolean } | null = null
      let fallback: { c: Vec2; len: number; clipped: boolean } | null = null
      for (const f of [0.16, -0.16, 0.3, -0.3, 0.42, -0.42]) {
        const c = { x: centroid.x + n.x * extN * f * side, y: centroid.y + n.y * extN * f * side }
        if (f !== 0.16 && !pointInPolygon(c, slab.polygon)) continue
        const pts = (barPrims(c, u, len, hook, 1)[0] as Extract<DrawingPrimitive, { kind: 'polyline' }>).points
        if (!pathHitsHoles(pts, holes)) {
          chosen = { c, len, clipped: false }
          break
        }
        // trecho livre nesta faixa (com folga para os ganchos)
        const run = longestFreeRun(c, u, (extU * 0.94) / 2, holes)
        if (run && run.t1 - run.t0 > Math.max(0.5, fallback?.len ?? 0)) {
          const mid = (run.t0 + run.t1) / 2
          fallback = { c: { x: c.x + u.x * mid, y: c.y + u.y * mid }, len: run.t1 - run.t0 - 0.1, clipped: true }
        }
      }
      const bar = chosen ?? fallback
      if (!bar) return
      prims.push(...barPrims(bar.c, u, bar.len, hook, 1))
      // rótulo do lado de fora da barra (o de sempre); se cair num vazio, do outro
      let lab = { x: bar.c.x + n.x * 0.16 * side, y: bar.c.y + n.y * 0.16 * side }
      if (textHitsHoles(lab, 0, holes)) lab = { x: bar.c.x - n.x * 0.22 * side, y: bar.c.y - n.y * 0.22 * side }
      prims.push({
        kind: 'text',
        x: lab.x,
        y: lab.y,
        text: bar.clipped
          ? `inf. ${spec} · interrompida no vazio`
          : `inf. ${spec} · L≈${cmTxt(extU * 0.94)}`,
        height: 0.12,
        layer: 'TEXTOS',
        align: 'center',
        rotation: ang,
      })
    }
    positive(uA, uB, extA, extB, -1, specA.span, angA)
    positive(uB, uA, extB, extA, 1, specB.span, angA + 90)
  }

  // ---- negativas: bordas coincidentes entre lajes vizinhas ----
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
            const set = skipEnds.get(owner.slab.id) ?? new Set()
            set.add((ng1 ?? ng2)!.end)
            skipEnds.set(owner.slab.id, set)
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
          const isCant = c1 > 0 || c2 > 0
          const hook = 0.12
          const negHoles = [...(holesOf.get(s1.slab.id) ?? []), ...(holesOf.get(s2.slab.id) ?? [])]
          const negAt = (at: Vec2, e1: number, e2: number): Vec2[] => {
            const pA = { x: at.x + n.x * e1, y: at.y + n.y * e1 }
            const pB = { x: at.x + n.x * e2, y: at.y + n.y * e2 }
            return [
              { x: pA.x - eDir.x * hook, y: pA.y - eDir.y * hook },
              pA,
              pB,
              { x: pB.x - eDir.x * hook, y: pB.y - eDir.y * hook },
            ]
          }
          // no meio da borda comum; com vazio no caminho, noutro ponto da mesma
          // borda; se a borda toda dá no vazio, a barra para na beira dele
          let at = mid
          let negPts = negAt(mid, ext1, ext2)
          let negClipped = false
          if (pathHitsHoles(negPts, negHoles)) {
            // outro ponto da mesma borda: o livre mais afastado dos vazios
            let found = false
            let bestD = -1
            for (const f of [0.12, 0.88, 0.25, 0.75]) {
              const q = { x: a.x + eDir.x * (lo + (hi - lo) * f), y: a.y + eDir.y * (lo + (hi - lo) * f) }
              const pts = negAt(q, ext1, ext2)
              if (pathHitsHoles(pts, negHoles)) continue
              const d = Math.min(
                ...negHoles.map((h) => {
                  const c = polygonCentroid(h.detail.polygon)
                  return Math.hypot(c.x - q.x, c.y - q.y)
                }),
              )
              if (d > bestD) {
                bestD = d
                at = q
                negPts = pts
                found = true
              }
            }
            if (!found) {
              // encurta cada lado até a beira do vazio
              const reach = (e: number): number => {
                const sgn = Math.sign(e)
                let r = 0
                while (r + STEP <= Math.abs(e) && !hitsHole({ x: mid.x + n.x * sgn * (r + STEP), y: mid.y + n.y * sgn * (r + STEP) }, negHoles))
                  r += STEP
                return sgn * Math.max(0, r - hook)
              }
              const e1 = reach(ext1)
              const e2 = reach(ext2)
              if (Math.abs(e1) + Math.abs(e2) < 0.3) continue
              negPts = negAt(mid, e1, e2)
              if (pathHitsHoles(negPts, negHoles)) continue
              negClipped = true
            }
          }
          prims.push({ kind: 'polyline', points: negPts, closed: false, layer: 'ARMADURA' })
          // texto ao lado da barra; se esse lado dá num vazio, vai para o outro
          const sideHits = (d: number) =>
            negHoles.length > 0 &&
            [-1.2, -0.8, -0.4, 0, 0.4, 0.8, 1.2].some((t) =>
              negHoles.some((h) =>
                nearOrInside(
                  { x: at.x + eDir.x * d + n.x * t, y: at.y + eDir.y * d + n.y * t },
                  h.detail.polygon,
                  h.margin,
                ),
              ),
            )
          const tOff = sideHits(0.2) && !sideHits(-0.32) ? -0.32 : 0.2
          prims.push({
            kind: 'text',
            x: at.x + eDir.x * tOff,
            y: at.y + eDir.y * tOff,
            text: negClipped
              ? `sup. ${spec} · até o vazio`
              : isCant
                ? `sup. ${spec} · balanço L=${cmTxt(len1 + len2)}`
                : `sup. ${spec} · 0,25·ℓ`,
            height: 0.12,
            layer: 'TEXTOS',
            rotation: (Math.atan2(n.y, n.x) * 180) / Math.PI,
          })
        }
      }
    }
  }

  // ---- balanço sem laje do outro lado: a principal ancora na própria viga
  for (const info of infos) {
    const c = info.item.cantilever
    if (!c || c.continuous) continue
    const eDir = unit({ x: c.b.x - c.a.x, y: c.b.y - c.a.y })
    const mid = { x: (c.a.x + c.b.x) / 2, y: (c.a.y + c.b.y) / 2 }
    const n0 = perp(eDir)
    const s = (info.centroid.x - mid.x) * n0.x + (info.centroid.y - mid.y) * n0.y >= 0 ? 1 : -1
    const n = { x: n0.x * s, y: n0.y * s }
    const spec = dirSpecs(info, n).support
    if (spec === '—') continue
    const tip = { x: mid.x + n.x * (c.length - CANT_COVER), y: mid.y + n.y * (c.length - CANT_COVER) }
    const hook = (q: Vec2): Vec2 => ({ x: q.x - eDir.x * 0.12, y: q.y - eDir.y * 0.12 })
    prims.push({ kind: 'polyline', points: [hook(mid), mid, tip, hook(tip)], closed: false, layer: 'ARMADURA' })
    prims.push({
      kind: 'text',
      x: mid.x + eDir.x * 0.2,
      y: mid.y + eDir.y * 0.2,
      text: `sup. ${spec} · ancorar na viga (torção)`,
      height: 0.12,
      layer: 'TEXTOS',
      rotation: (Math.atan2(n.y, n.x) * 180) / Math.PI,
    })
  }

  for (const l of layouts) prims.push(...latticePlanPrims(l, skipEnds.get(l.slabId)))

  const b0 = boundsOfPrimitives(prims, 0)
  const notes = [
    `${title} — armadura POSITIVA na face inferior (barra representativa por direção; distribuir no vão inteiro com o passo indicado);`,
    'NEGATIVA na face superior sobre apoios contínuos, estendendo 0,25·ℓ p/ cada lado do eixo (ℓ = vão perpendicular de cada laje);',
    'ganchos/ancoragem conforme §9.4; emendas fora das seções de máximo momento; L≈ indica comprimento aproximado — conferir na obra.',
  ]
  if (infos.some((x) => x.item.cantilever)) {
    notes.push(
      'BALANÇO: armadura principal na face SUPERIOR, da ponta livre até 1,5·L (≥ 0,25·ℓ) dentro da laje vizinha; manter a posição com caranguejos na concretagem.',
    )
  }
  if (infos.some((x) => !isDesigned(x.item))) {
    notes.push('NÃO DIMENSIONADA: laje sem cálculo automático — definir a armadura antes de executar.')
  }
  if (anyHole) {
    notes.push(
      'VAZIOS: as barras que chegam à abertura são interrompidas na borda (a barra representativa é desenhada fora do vazio); reforço das bordas e dos cantos conforme indicado (§20.2).' +
        (anyManual
          ? ' Onde constar "verificação manual", o método de cálculo não considera a abertura (§13.2.5.2): definir o reforço antes de executar.'
          : ''),
    )
  }
  notes.forEach((t, i) => {
    prims.push({
      kind: 'text',
      x: b0.minX,
      y: b0.minY - 0.5 - i * 0.3,
      text: t,
      height: 0.16,
      layer: 'TEXTOS',
    })
  })
  // ---- treliçadas: cortes ampliados ao lado da planta e, embaixo, a lista por função
  if (layouts.length > 0) {
    // um detalhe por composição da seção (painéis iguais dividem o mesmo corte)
    const byKey = new Map<string, LatticeLayout[]>()
    for (const l of layouts) {
      const k = latticeDetailKey(l)
      byKey.set(k, [...(byKey.get(k) ?? []), l])
    }
    const xDet = boundsOfPrimitives(prims, 0).maxX + 2.2
    let yDet = b0.maxY
    for (const group of byKey.values()) {
      // o corte mostra o painel mais armado do grupo
      const l = [...group].sort((m, n) => n.kgPerM2 - m.kgPerM2)[0]
      const names = group.map((g) => g.name)
      const det = latticeDetailPrims(l, { x: xDet, y: yDet - 0.82 - l.section.h * 5 }, names, 5, group.length > 1)
      prims.push(...det.prims)
      yDet -= det.height + 0.8
    }
    let y = Math.min(b0.minY - 0.5 - notes.length * 0.3, yDet) - 0.5
    prims.push({
      kind: 'text',
      x: b0.minX,
      y,
      text: 'Lajes treliçadas: vigotas pelo eixo, de apoio a apoio; escoramento e contraflecha conforme o fabricante. Nervura de travamento (NT): transversal às vigotas, concretada com a capa.',
      height: 0.13,
      layer: 'TEXTOS',
    })
    y -= 0.7
    prims.push(...latticeListPrims(layouts, { x: b0.minX, y }).prims)
  }
  return { title, primitives: prims, bounds: boundsOfPrimitives(prims, 1) }
}

// ---------------------------------------------------------------------------
// vazios: desenho
// ---------------------------------------------------------------------------

function boxOf(poly: Vec2[]): SlabOpeningDetail['box'] {
  let x0 = Infinity
  let x1 = -Infinity
  let y0 = Infinity
  let y1 = -Infinity
  for (const p of poly) {
    x0 = Math.min(x0, p.x)
    x1 = Math.max(x1, p.x)
    y0 = Math.min(y0, p.y)
    y1 = Math.max(y1, p.y)
  }
  return { x0, x1, y0, y1 }
}

/** um texto horizontal de largura `width` centrado em p encosta em algum vazio? */
function textHitsHoles(p: Vec2, width: number, holes: Hole[]): boolean {
  if (holes.length === 0) return false
  return [-0.5, 0, 0.5].some((f) =>
    holes.some((h) => nearOrInside({ x: p.x + width * f, y: p.y }, h.detail.polygon, Math.max(h.margin, 0.1))),
  )
}

/**
 * Contorno, X e identificação de um vazio e, quando o dimensionamento traz o
 * reforço (NBR 6118 §20.2), as barras dele: duas faixas paralelas a cada
 * direção, rentes às bordas, e uma barra a 45° por canto (cada uma representa
 * as `diagonalsPerCorner` do canto). Sem reforço dimensionado, fica a pendência
 * de verificação manual escrita dentro do vazio.
 */
function holePrims(hole: Hole, slab: Slab, item: SlabDesignResultItem | null): DrawingPrimitive[] {
  const prims: DrawingPrimitive[] = []
  const { detail } = hole
  const { x0, x1, y0, y1 } = detail.box
  const wx = x1 - x0
  const wy = y1 - y0
  prims.push({
    kind: 'polyline',
    points: detail.polygon.map((p) => ({ ...p })),
    closed: true,
    layer: 'CONTORNO',
    dashed: true,
  })
  prims.push({ kind: 'line', x1: x0, y1: y0, x2: x1, y2: y1, layer: 'CONTORNO' })
  prims.push({ kind: 'line', x1: x0, y1: y1, x2: x1, y2: y0, layer: 'CONTORNO' })

  // textos ao longo do lado maior, para caberem dentro do vazio
  const c = polygonCentroid(detail.polygon)
  const tall = wy > wx
  const rotation = tall ? 90 : 0
  const shift = (d: number): Vec2 => (tall ? { x: c.x + d, y: c.y } : { x: c.x, y: c.y - d })
  const r = detail.reinforcement
  const pend = r
    ? null
    : item?.kind === 'trelicada'
      ? 'vigotas e reforço de borda: verificação manual'
      : 'reforço de borda: verificação manual'
  const namePos = pend ? shift(-0.11) : c
  prims.push({
    kind: 'text',
    x: namePos.x,
    y: namePos.y,
    text: `${detail.name} — VAZIO`,
    height: 0.14,
    layer: 'CONTORNO',
    align: 'center',
    rotation,
  })
  if (pend) {
    const q = shift(0.13)
    prims.push({ kind: 'text', x: q.x, y: q.y, text: pend, height: 0.1, layer: 'CONTORNO', align: 'center', rotation })
  }
  if (!r) return prims

  const cmL = (m: number) => Math.round(m * 100)
  const phi = `φ ${Math.round(r.phi * 1000)}`
  const off = 0.07 // barra rente à borda, do lado de fora
  const inSlab = (p: Vec2) => pointInPolygon(p, slab.polygon)
  const bar = (a: Vec2, b: Vec2) =>
    prims.push({ kind: 'polyline', points: [a, b], closed: false, layer: 'ARMADURA' })
  const label = (p: Vec2, text: string, rot: number) =>
    prims.push({ kind: 'text', x: p.x, y: p.y, text, height: 0.1, layer: 'TEXTOS', align: 'center', rotation: rot })
  const xc = (x0 + x1) / 2
  const yc = (y0 + y1) / 2
  const roomy = wx >= 1 && wy >= 1
  // bordas ∥ X (abaixo e acima do vazio)
  for (const [y, sgn] of [
    [y0 - off, -1],
    [y1 + off, 1],
  ] as const) {
    if (!inSlab({ x: xc, y })) continue // borda do vazio na borda da laje
    bar({ x: xc - r.lengthX / 2, y }, { x: xc + r.lengthX / 2, y })
    // rótulo do lado de dentro do vazio (espaço livre); em furo pequeno, por fora
    const ly = roomy ? y - sgn * (off + 0.16) - 0.04 : y + sgn * 0.13 - 0.04
    label({ x: xc, y: ly }, `ref. ${r.nAlongX} ${phi} L=${cmL(r.lengthX)}`, 0)
  }
  // bordas ∥ Y (à esquerda e à direita)
  for (const [x, sgn] of [
    [x0 - off, -1],
    [x1 + off, 1],
  ] as const) {
    if (!inSlab({ x, y: yc })) continue
    bar({ x, y: yc - r.lengthY / 2 }, { x, y: yc + r.lengthY / 2 })
    const lx = roomy ? x - sgn * (off + 0.16) + 0.04 : x + sgn * 0.13 + 0.04
    label({ x: lx, y: yc }, `ref. ${r.nAlongY} ${phi} L=${cmL(r.lengthY)}`, 90)
  }
  // cantos: barra a 45°, perpendicular à bissetriz, logo fora do canto
  const k = Math.SQRT1_2
  let labeled = false
  for (const [cx, cy, dx, dy] of [
    [x1, y1, 1, 1],
    [x0, y1, -1, 1],
    [x1, y0, 1, -1],
    [x0, y0, -1, -1],
  ] as const) {
    const m = { x: cx + dx * k * 0.12, y: cy + dy * k * 0.12 }
    if (!inSlab(m)) continue
    const h = r.diagonalLength / 2
    // direção perpendicular à bissetriz (dx, dy)/√2
    bar({ x: m.x - -dy * k * h, y: m.y - dx * k * h }, { x: m.x + -dy * k * h, y: m.y + dx * k * h })
    if (!labeled) {
      labeled = true
      label(
        { x: m.x + dx * 0.9, y: m.y + dy * 0.42 },
        `${r.diagonalsPerCorner} ${phi} a 45° L=${cmL(r.diagonalLength)} (cada canto)`,
        0,
      )
    }
  }
  return prims
}
