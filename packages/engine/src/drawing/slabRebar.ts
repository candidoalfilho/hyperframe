import type { Project, Slab, Vec2 } from '../model/types'
import type { SlabDesignResultItem } from '../analysis/types'
import type { Drawing, DrawingPrimitive } from './types'
import { boundsOfPrimitives } from './formwork'
import { polygonCentroid } from '../geometry/geometry'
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
      x: slab.polygon[1].x - slab.polygon[0].x,
      y: slab.polygon[1].y - slab.polygon[0].y,
    })
    infos.push({ slab, item, uA, centroid: polygonCentroid(slab.polygon) })
  }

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

    prims.push({
      kind: 'text',
      x: centroid.x,
      y: centroid.y + extB * 0.34,
      text: `${slab.name} h=${cmTxt(slab.thickness)}${item.kind === 'nervurada' ? ' (nerv.)' : ''}`,
      height: 0.16,
      layer: 'TEXTOS',
      align: 'center',
    })

    const specA = dirSpecs(info, uA)
    const specB = dirSpecs(info, uB)
    const offA = { x: centroid.x - uB.x * extB * 0.16, y: centroid.y - uB.y * extB * 0.16 }
    const offB = { x: centroid.x + uA.x * extA * 0.16, y: centroid.y + uA.y * extA * 0.16 }

    if (specA.span !== '—') {
      prims.push(...barPrims(offA, uA, extA * 0.62, 0.1, 1))
      prims.push({
        kind: 'text',
        x: offA.x - uB.x * 0.16,
        y: offA.y - uB.y * 0.16,
        text: `inf. ${specA.span} · L≈${cmTxt(extA * 0.94)}`,
        height: 0.12,
        layer: 'TEXTOS',
        align: 'center',
        rotation: angA,
      })
    }
    if (specB.span !== '—') {
      prims.push(...barPrims(offB, uB, extB * 0.62, 0.1, 1))
      prims.push({
        kind: 'text',
        x: offB.x + uA.x * 0.16,
        y: offB.y + uA.y * 0.16,
        text: `inf. ${specB.span} · L≈${cmTxt(extB * 0.94)}`,
        height: 0.12,
        layer: 'TEXTOS',
        align: 'center',
        rotation: angA + 90,
      })
    }
  }

  // ---- negativas: bordas coincidentes entre lajes vizinhas ----
  const TOL = 0.03
  for (let i = 0; i < infos.length; i++) {
    for (let j = i + 1; j < infos.length; j++) {
      const s1 = infos[i]
      const s2 = infos[j]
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

          const ext1 = 0.25 * l1 * side1
          const ext2 = 0.25 * l2 * -side1
          const pA = { x: mid.x + n.x * ext1, y: mid.y + n.y * ext1 }
          const pB = { x: mid.x + n.x * ext2, y: mid.y + n.y * ext2 }
          const hook = 0.12
          prims.push({
            kind: 'polyline',
            points: [
              { x: pA.x - eDir.x * hook, y: pA.y - eDir.y * hook },
              pA,
              pB,
              { x: pB.x - eDir.x * hook, y: pB.y - eDir.y * hook },
            ],
            closed: false,
            layer: 'ARMADURA',
          })
          prims.push({
            kind: 'text',
            x: mid.x + eDir.x * 0.2,
            y: mid.y + eDir.y * 0.2,
            text: `sup. ${spec} · 0,25·ℓ`,
            height: 0.12,
            layer: 'TEXTOS',
            rotation: (Math.atan2(n.y, n.x) * 180) / Math.PI,
          })
        }
      }
    }
  }

  for (const l of layouts) prims.push(...latticePlanPrims(l, skipEnds.get(l.slabId)))

  const b0 = boundsOfPrimitives(prims, 0)
  const notes = [
    `${title} — armadura POSITIVA na face inferior (barra representativa por direção; distribuir no vão inteiro com o passo indicado);`,
    'NEGATIVA na face superior sobre apoios contínuos, estendendo 0,25·ℓ p/ cada lado do eixo (ℓ = vão perpendicular de cada laje);',
    'ganchos/ancoragem conforme §9.4; emendas fora das seções de máximo momento; L≈ indica comprimento aproximado — conferir na obra.',
  ]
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
