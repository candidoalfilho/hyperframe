import { barPhisOf, phiRangeText } from '../model/rebarSettings'
import { SLAB_BARS_SHORT } from '../nbr/nbr6118/slabDesign'
import { RIB_BARS_NONE } from '../nbr/nbr6118/ribbedSlab'
import { columnPosAtLevel } from '../model/columnAxis'
import type { FloorPlan, Project, Slab, Vec2 } from '../model/types'
import type {
  SlabConcentratedCheck,
  SlabDesignResultItem,
  SlabGridDesign,
  SlabOpeningDetail,
} from '../analysis/types'
import { dist, pointInPolygon, projectOnSegment, TOL } from '../geometry/geometry'
import { concreteProps, coverFor, fyd as fydOf } from '../nbr/nbr6118/materials'
import { basicAnchorage, fbd } from '../nbr/nbr6118/anchorage'
import {
  CANTILEVER_MIN_THICKNESS,
  cantileverGammaN,
  designSlab,
  pickSlabBars,
  type EdgeCondition,
} from '../nbr/nbr6118/slabDesign'
import { checkFloorVibration, fcritForUse } from '../nbr/nbr6118/vibration'
import { designBeamFlexure } from '../nbr/nbr6118/beamDesign'
import { designRibbedSlab, ribbedSelfWeight } from '../nbr/nbr6118/ribbedSlab'
import {
  checkPunching,
  collapseReinforcement,
  designPunchingReinf,
  openingPerimeterReduction,
} from '../nbr/nbr6118/punching'
import { analyzeSlabGrid } from '../analysis/grid'
import { analyzeFloorGrid, type FloorGridOutput } from '../analysis/floorGrid'
import { columnSectionInfo } from '../model/columnSection'
import {
  classifySlabColumns,
  slabExtraLoads,
  slabOpeningPolygons,
  slabOpenings,
  slabOpeningsArea,
} from '../analysis/buildModel'
import { columnHalfExtents } from '../model/columnSection'
import { polygonArea } from '../geometry/geometry'
import { ONE_WAY_FIXED_SHARE, edgeContinuous, isRectangular, oneWaySpanStats, simplifyPolygon } from '../geometry/slabEdges'
import {
  restrainingSlabs,
  slabScheme,
  supportedSlabEdges,
  unsupportedRibEnds,
  type SlabCantilever,
} from '../geometry/slabSupport'
import { slabSelfWeight } from '../analysis/slabWeight'
import { designLatticeSlab } from '../nbr/nbr6118/latticeSlab'
import { crackLimit } from '../nbr/nbr6118/cracking'
import {
  assignSlabLoads,
  joistExtraEffects,
  slabConcentratedEffects,
  SLAB_LOAD_SIZE_DEFAULT,
  type SlabLoadSample,
} from '../analysis/slabLoads'

/** pressões características da laje (peso próprio + revest. + regiões, furos descontados) */
function slabPressures(
  project: Project,
  plan: FloorPlan,
  slab: Slab,
): { g: number; q: number } {
  const extras = slabExtraLoads(plan, slab)
  const area = polygonArea(slab.polygon)
  const openArea = Math.min(slabOpeningsArea(plan, slab), area)
  const netFactor = area > 1e-9 ? (area - openArea) / area : 1
  const g =
    (slab.thickness * project.settings.concreteUnitWeight + slab.finishLoad) * netFactor +
    extras.g
  const q = slab.liveLoad * netFactor + extras.q
  return { g, q }
}

const fmtN = (v: number, d = 1) => v.toFixed(d).replace('.', ',')

/**
 * Junta dois dimensionamentos da mesma laje: resistência com a carga
 * equivalente dos MOMENTOS e serviço (flecha) com a carga equivalente da FLECHA.
 */
function withServiceDeflection<
  T extends { deflection: number; deflectionOk: boolean; notes: string[] },
>(strength: T, service: T): T {
  const cracks = (n: string) => /fissura em serviço/.test(n)
  return {
    ...strength,
    deflection: service.deflection,
    deflectionOk: service.deflectionOk,
    notes: [...strength.notes.filter((n) => !cracks(n)), ...service.notes.filter(cracks)],
  }
}

/** resumo das cargas concentradas que atuam na laje (parcelas por carga) */
function concentratedBase(plan: FloorPlan, samples: SlabLoadSample[]): SlabConcentratedCheck {
  const by = new Map<string, { g: number; q: number }>()
  for (const s of samples) {
    const o = by.get(s.loadId) ?? { g: 0, q: 0 }
    o.g += s.g
    o.q += s.q
    by.set(s.loadId, o)
  }
  const loads = [...by].map(([id, o]) => {
    const l = plan.slabLoads?.find((x) => x.id === id)
    return { id, name: l?.name ?? '?', kind: l?.kind ?? ('point' as const), g: o.g, q: o.q }
  })
  return {
    totalG: samples.reduce((s, x) => s + x.g, 0),
    totalQ: samples.reduce((s, x) => s + x.q, 0),
    loads,
    factor: 1,
    punching: [],
  }
}

/**
 * Laje BIDIRECIONAL: amplificação dos momentos e da flecha pela grelha com e
 * sem as cargas concentradas. Devolve o resumo já com kx, ky, kw e `factor`.
 */
function twoWayConcentrated(
  project: Project,
  plan: FloorPlan,
  slab: Slab,
  samples: SlabLoadSample[],
  notes: string[],
): SlabConcentratedCheck {
  const base = concentratedBase(plan, samples)
  const polygon = simplifyPolygon(slab.polygon)
  const { g, q } = slabPressures(project, plan, slab)
  try {
    const eff = slabConcentratedEffects({
      polygon,
      holes: slabOpeningPolygons(plan, slab),
      supportedEdges: supportedSlabEdges(plan, polygon),
      thickness: slab.thickness,
      g,
      q,
      psi2: project.settings.psiLive.psi2,
      samples,
    })
    if (eff) {
      base.kx = eff.kx
      base.ky = eff.ky
      base.kw = eff.kw
      base.factor = Math.max(eff.kx, eff.ky)
      notes.push(
        `Cargas concentradas (${fmtN(base.totalG + base.totalQ)} kN): momentos da grelha com as cargas ÷ sem as cargas = ×${fmtN(eff.kx, 2)} em X e ×${fmtN(eff.ky, 2)} em Y; flecha ×${fmtN(eff.kw, 2)}.`,
      )
    }
  } catch {
    notes.push('Cargas concentradas: a laje não tem borda apoiada — efeito local NÃO verificado.')
  }
  return base
}

/**
 * Cargas concentradas numa laje em BALANÇO: momento no apoio e flecha da ponta
 * por metro de largura. Cada carga a uma distância x do apoio se espalha na
 * largura b = extensão dela ao longo do apoio + 1,5·x (Leonhardt/Heft 240),
 * limitada à laje; as parcelas das cargas são somadas (a favor da segurança).
 */
function cantileverConcentrated(
  plan: FloorPlan,
  c: { a: Vec2; b: Vec2; length: number },
  samples: SlabLoadSample[],
  psi2: number,
): { m: number; d: number } {
  const l = dist(c.a, c.b)
  const ux = (c.b.x - c.a.x) / l
  const uy = (c.b.y - c.a.y) / l
  const by = new Map<string, SlabLoadSample[]>()
  for (const s of samples) by.set(s.loadId, [...(by.get(s.loadId) ?? []), s])
  let m = 0
  let d = 0
  for (const [id, list] of by) {
    const load = plan.slabLoads?.find((x) => x.id === id)
    const size = load?.kind === 'point' ? load.size ?? SLAB_LOAD_SIZE_DEFAULT : null
    // projeção do lado da área carregada na direção do apoio
    const half = size ? (Math.abs(ux) * size.bx + Math.abs(uy) * size.by) / 2 : 0
    let t0 = Infinity
    let t1 = -Infinity
    let mTot = 0
    let dTot = 0
    let pTot = 0
    for (const s of list) {
      const t = (s.pos.x - c.a.x) * ux + (s.pos.y - c.a.y) * uy
      const x = Math.min(Math.abs((s.pos.x - c.a.x) * uy - (s.pos.y - c.a.y) * ux), c.length)
      const p = s.g + s.q
      t0 = Math.min(t0, t - half)
      t1 = Math.max(t1, t + half)
      pTot += p
      mTot += p * x
      dTot += ((s.g + psi2 * s.q) * x * x * (3 * c.length - x)) / 6
    }
    if (pTot < 1e-9) continue
    const spread = (0.75 * mTot) / pTot
    const width = Math.max(0.1, Math.min(l, t1 + spread) - Math.max(0, t0 - spread))
    m += mTot / width
    d += dTot / width
  }
  return { m, d }
}

/** avisos do balanço que não dependem do método de cálculo */
function cantileverNotes(plan: FloorPlan, slab: Slab, c: SlabCantilever, md: number): string[] {
  const out: string[] = []
  if (!c.continuous) {
    out.push(
      `Balanço SEM laje do outro lado do apoio: o momento de ${fmtN(md, 2)} kN·m/m vai para a viga como TORÇÃO de equilíbrio, que o pórtico não recebe — verificar a viga à torção (§17.5) ou dar continuidade à laje.`,
    )
  } else {
    const soft = plan.slabs.filter(
      (s) => s.id !== slab.id && s.ribbed && edgeContinuous(c.a, c.b, [s]),
    )
    if (soft.length > 0)
      out.push(
        `A negativa do balanço ancora na laje ${soft.map((s) => s.name).join(', ')} (${soft[0].ribbed!.lattice ? 'treliçada' : 'nervurada'}): prever faixa maciça junto ao apoio p/ a compressão embaixo — verificação manual.`,
      )
  }
  return out
}

/** punção sob as cargas PONTUAIS de laje maciça (§19.5, contornos C e C′) */
function pointLoadPunching(
  project: Project,
  plan: FloorPlan,
  slab: Slab,
  check: SlabConcentratedCheck,
  asX: number,
  asY: number,
  cover: number,
  fck: number,
): { fail: boolean; reinf: boolean; notes: string[] } {
  const notes: string[] = []
  let fail = false
  let reinf = false
  const h = slab.thickness
  const d = Math.max(h - cover - 0.015, 0.5 * h)
  for (const l of check.loads) {
    if (l.kind !== 'point') continue
    const load = plan.slabLoads?.find((x) => x.id === l.id)
    const size = load?.size ?? SLAB_LOAD_SIZE_DEFAULT
    const fsd = 1.4 * (l.g + l.q)
    if (fsd < 1e-6) continue
    const out = checkPunching({
      fsd,
      column: { shape: 'rect', c1: size.bx, c2: size.by },
      d,
      rhoX: Math.min(asX / d, 0.02),
      rhoY: Math.min(asY / d, 0.02),
      fck,
      gammaC: project.settings.concrete.gammaC,
    })
    check.punching.push({ loadId: l.id, name: l.name, fsd, bx: size.bx, by: size.by, check: out })
    if (!out.okC) {
      fail = true
      notes.push(
        `Punção sob ${l.name}: τSd = ${fmtN(out.tauSd0, 0)} > τRd2 = ${fmtN(out.tauRd2, 0)} kPa na face da área carregada (${fmtN(size.bx * 100, 0)}×${fmtN(size.by * 100, 0)} cm) — aumentar a área de apoio ou a espessura.`,
      )
    } else if (out.needsShearReinf) {
      reinf = true
      notes.push(
        `Punção sob ${l.name}: τSd = ${fmtN(out.tauSd1, 0)} > τRd1 = ${fmtN(out.tauRd1, 0)} kPa no contorno a 2d — prever armadura de punção, área de apoio maior ou laje mais espessa.`,
      )
    } else {
      notes.push(
        `Punção sob ${l.name} (FSd = ${fmtN(fsd)} kN): τSd = ${fmtN(out.tauSd1, 0)} ≤ τRd1 = ${fmtN(out.tauRd1, 0)} kPa — OK (§19.5).`,
      )
    }
  }
  return { fail, reinf, notes }
}

/**
 * Laje UNIDIRECIONAL (treliçada / nervurada em uma direção): esforços das
 * concentradas na vigota crítica. Carga que atravessa o painel amplifica o
 * dimensionamento de todas as vigotas (`factor`); carga localizada pede
 * vigotas justapostas sob ela (fechado em `oneWayFinish`).
 */
function oneWayConcentrated(
  plan: FloorPlan,
  slab: Slab,
  samples: SlabLoadSample[],
  axis: 'x' | 'y',
  span: number,
  gq: number,
  psi2: number,
): SlabConcentratedCheck {
  const base = concentratedBase(plan, samples)
  const spacing = slab.ribbed?.spacing ?? 0
  const eff = joistExtraEffects({
    polygon: simplifyPolygon(slab.polygon),
    axis,
    spacing,
    psi2,
    samples,
  })
  if (!eff || !(span > 0)) return base
  // carga uniforme por vigota, biapoiada no vão de cálculo (referência)
  const wu = gq * spacing
  const mUniform = (wu * span * span) / 8
  const vUniform = (wu * span) / 2
  const k = Math.max(
    mUniform > 1e-9 ? (mUniform + eff.m) / mUniform : 1,
    vUniform > 1e-9 ? (vUniform + eff.v) / vUniform : 1,
  )
  base.joist = {
    m: eff.m,
    v: eff.v,
    mUniform,
    vUniform,
    span: eff.span,
    spread: eff.spread,
    juxtaposed: eff.spread ? 1 : Math.max(1, Math.ceil(k - 1e-6)),
  }
  if (eff.spread) base.factor = k
  return base
}

/**
 * Fecha a verificação unidirecional depois do dimensionamento: com a folga
 * real da vigota (`cap`, valores de cálculo por vigota) refina quantas
 * justapostas são necessárias e escreve as notas.
 */
function oneWayFinish(
  cc: SlabConcentratedCheck,
  what: 'vigota' | 'nervura',
  notes: string[],
  cap?: { md: number; mRd: number; vd: number; vRd: number },
): 'ok' | 'atencao' | 'falha' {
  const j = cc.joist
  if (!j) return 'ok'
  if (j.spread) {
    notes.push(
      `Carga linear atravessando as ${what}s: cada ${what} recebe +${fmtN(j.m, 2)} kN·m e +${fmtN(j.v, 2)} kN — painel dimensionado com carga uniforme equivalente ×${fmtN(cc.factor, 2)}.`,
    )
    return 'ok'
  }
  if (cap && cap.mRd > 1e-9 && cap.vRd > 1e-9) {
    // n vigotas justapostas dividem o esforço da faixa: n ≥ solicitação ÷ resistência de uma
    const need = Math.max((cap.md + 1.4 * j.m) / cap.mRd, (cap.vd + 1.4 * j.v) / cap.vRd)
    j.juxtaposed = Math.max(1, Math.ceil(need - 1e-6))
  }
  if (j.juxtaposed > 1) {
    notes.push(
      `Carga concentrada sobre a laje: a ${what} sob a carga recebe +${fmtN(j.m, 2)} kN·m e +${fmtN(j.v, 2)} kN característicos (a carga uniforme dá ${fmtN(j.mUniform, 2)} kN·m e ${fmtN(j.vUniform, 2)} kN) — prever ${j.juxtaposed} ${what}s JUSTAPOSTAS sob a carga${j.juxtaposed > 4 ? ', ou viga/nervura moldada no local' : ''}.`,
    )
  } else {
    notes.push(
      `Carga concentrada sobre a laje: +${fmtN(j.m, 2)} kN·m e +${fmtN(j.v, 2)} kN na ${what} crítica — a ${what} dimensionada resiste sem reforço.`,
    )
  }
  if (cc.loads.some((l) => l.kind === 'point')) {
    notes.push(
      `Carga pontual em laje com ${what}s: a capa não é verificada à punção — apoiar a carga sobre ${what} ou prever região maciça.`,
    )
  }
  return j.juxtaposed > 4 ? 'falha' : j.juxtaposed > 1 ? 'atencao' : 'ok'
}

/** grelha de pavimento unificada da planta (null = indisponível ⇒ método por laje) */
function tryFloorGrid(
  project: Project,
  plan: FloorPlan,
  levels: { id: string }[],
  levelIndex: number,
  ecs: number,
): FloorGridOutput | null {
  const macicas = plan.slabs.filter((s) => !s.ribbed)
  if (macicas.length === 0) return null
  const levelIdxById = new Map(levels.map((l, i) => [l.id, i]))
  const columns = project.columns
    .filter((col) => {
      const ib = levelIdxById.get(col.baseLevelId) ?? 0
      const it = levelIdxById.get(col.topLevelId) ?? levels.length - 1
      return levelIndex >= ib && levelIndex <= it
    })
    .map((col) => ({ id: col.id, pos: columnPosAtLevel(col, project.levels, levels[levelIndex].id) }))
  try {
    return analyzeFloorGrid({
      slabs: macicas.map((sl) => {
        const { g, q } = slabPressures(project, plan, sl)
        return {
          id: sl.id,
          polygon: sl.polygon,
          holes: slabOpeningPolygons(plan, sl),
          thickness: sl.thickness,
          pTot: g + q,
          pQp: g + project.settings.psiLive.psi2 * q,
        }
      }),
      beams: plan.beams.map((b) => ({
        path: b.path,
        sections: b.path.slice(0, -1).map((_, si) => b.segmentSections?.[si] ?? b.section),
      })),
      columns,
      e: ecs,
    })
  } catch {
    return null
  }
}

export function runSlabDesign(
  project: Project,
  /** momento desbalanceado ELU laje→pilar por `${columnId}|${levelIndex}` */
  jointMoments?: Map<string, { m1: number; m2: number }>,
): SlabDesignResultItem[] {
  const cp = concreteProps(
    project.settings.concrete.fck,
    project.settings.concrete.aggregate,
    project.settings.concrete.gammaC,
  )
  const fydV = fydOf(project.settings.steel)
  const cover = coverFor(project.settings.caa).slab
  const out: SlabDesignResultItem[] = []

  const levels = [...project.levels].sort((x, y) => x.elevation - y.elevation)
  const seenPlans = new Set<string>()
  for (const level of levels) {
    if (!level.planId || seenPlans.has(level.planId)) continue
    seenPlans.add(level.planId)
    const plan: FloorPlan | undefined = project.plans.find((p) => p.id === level.planId)
    if (!plan) continue

    const floor =
      project.settings.slabMethod === 'grelha'
        ? tryFloorGrid(project, plan, levels, levels.indexOf(level), cp.ecs)
        : null

    // cargas concentradas/lineares por laje (issue #8)
    const slabAsg =
      plan.slabLoads && plan.slabLoads.length > 0
        ? assignSlabLoads(plan, (sl) => slabOpeningPolygons(plan, sl))
        : null

    for (const slab of plan.slabs) {
      const scheme = slabScheme(plan, slab)
      const rect = scheme.rectangular
      const restraining = restrainingSlabs(plan, slab)
      const extras = slabExtraLoads(plan, slab)
      const notes: string[] = []
      const samples = slabAsg?.bySlab.get(slab.id) ?? []
      const psi2 = project.settings.psiLive.psi2
      let openWarn = false
      // nota da abertura: a do Marcus só vale quando a grelha não é usada (issue #53)
      let openNote = ''
      let openRatio = 0
      if (extras.g > 1e-9 || extras.q > 1e-9) {
        notes.push(
          `Inclui carga de região (escada/reservatório): +${extras.g.toFixed(1)} kN/m² (g), +${extras.q.toFixed(1)} kN/m² (q).`,
        )
      }
      const openArea = slabOpeningsArea(plan, slab)
      if (openArea > 1e-6) {
        const ratio = openArea / Math.max(polygonArea(slab.polygon), 1e-9)
        openWarn = ratio > 0.15
        openNote = `Furo/abertura de ${(100 * ratio).toFixed(0)}% da área — o método de Marcus não considera aberturas; prever reforço nas bordas do furo (verificação manual).`
        openRatio = ratio
      }
      const kind = slab.ribbed?.lattice ? 'trelicada' : slab.ribbed ? 'nervurada' : 'macica'

      // ------------------------------ método da GRELHA (maciças, qualquer forma)
      if (!slab.ribbed && project.settings.slabMethod === 'grelha') {
        const ccNotes: string[] = []
        const cc = samples.length > 0 ? twoWayConcentrated(project, plan, slab, samples, ccNotes) : null
        const item = designSlabByGrid(
          project,
          plan,
          slab,
          level.name,
          levels.indexOf(level),
          {
            cover,
            fcd: cp.fcd,
            fck: cp.fck,
            fyd: fydV,
            fctm: cp.fctm,
            ecs: cp.ecs,
          },
          floor,
          jointMoments,
          cc ? { kx: cc.kx ?? 1, ky: cc.ky ?? 1, kw: cc.kw ?? 1 } : undefined,
        )
        if (item) {
          item.notes.unshift(
            ...notes,
            ...(openNote
              ? [
                  `Abertura de ${(100 * openRatio).toFixed(0)}% da área considerada na grelha: as barras são interrompidas no vazio e as bordas recebem o reforço indicado abaixo.`,
                ]
              : []),
          )
          if (openWarn && item.status === 'ok') item.status = 'atencao'
          if (cc && item.gridDesign) {
            const pp = pointLoadPunching(project, plan, slab, cc, item.gridDesign.asX, item.gridDesign.asY, cover, cp.fck)
            item.concentrated = cc
            item.notes.push(...ccNotes, ...pp.notes)
            if (pp.fail) item.status = 'falha'
            else if (pp.reinf && item.status === 'ok') item.status = 'atencao'
          }
          out.push(item)
          continue
        }
        notes.push(
          scheme.cantilever?.pure
            ? 'Laje em balanço calculada como faixa engastada no apoio (a grelha isolada, com a borda rotulada, não a equilibra).'
            : 'Grelha indisponível p/ esta laje (sem apoios) — caindo p/ Marcus.',
        )
      }
      if (openNote) notes.push(openNote)

      /** laje que o método não sabe calcular: sem números, com o motivo */
      const undesigned = (why: string) =>
        out.push({
          slabId: slab.id,
          name: slab.name,
          levelName: level.name,
          spanA: rect ? dist(scheme.polygon[0], scheme.polygon[1]) : 0,
          spanB: rect ? dist(scheme.polygon[1], scheme.polygon[2]) : 0,
          thickness: slab.thickness,
          rectangular: rect,
          kind,
          design: null,
          ribbedDesign: null,
          gridDesign: null,
          status: 'atencao',
          notes: [...notes, why],
        })
      if (scheme.supported.length === 0) {
        undesigned(
          'Laje sem viga ou parede em nenhuma borda — NÃO dimensionada. Lance os apoios ou, se ela apoia direto nos pilares, use o método da grelha.',
        )
        continue
      }

      const others = plan.slabs.filter((s) => s.id !== slab.id)
      // contorno sem vértices colineares (nó de viga em "T" na borda): 4 cantos
      const p = simplifyPolygon(slab.polygon)
      const gSelf = slabSelfWeight(slab, project.settings.concreteUnitWeight)
      // nervuras/vigotas unidirecionais: vencem o vão da faixa A (1ª borda)?
      const e0 = { x: p[1].x - p[0].x, y: p[1].y - p[0].y }
      const edge0AlongX = Math.abs(e0.x) >= Math.abs(e0.y)
      const ribsAlongA =
        slab.ribbed && slab.ribbed.dirs !== 'xy'
          ? (slab.ribbed.dirs === 'x') === edge0AlongX
          : undefined

      // nervuras e vigotas são calculadas de apoio a apoio: com ponta sem apoio
      // (beiral, balanço) o cálculo de biapoiada seria contra a segurança
      if (slab.ribbed) {
        const twoWay = slab.ribbed.dirs === 'xy'
        const free = twoWay
          ? rect && (scheme.a !== 'vao' || scheme.b !== 'vao')
          : unsupportedRibEnds(scheme, slab.ribbed.dirs === 'y' ? 'y' : 'x') > 0.1
        if (free) {
          const what = slab.ribbed.lattice ? 'vigotas' : 'nervuras'
          undesigned(
            `Há ${what} com ponta em borda SEM viga (balanço ou borda livre) — laje NÃO dimensionada: o cálculo de ${what} é de apoio a apoio. Em beiral, use laje maciça (calculada em balanço) ou dimensione à parte, com a armadura principal em cima.`,
          )
          continue
        }
      }

      // ------------------- TRELIÇADA: por vigota, em painel de qualquer forma
      if (slab.ribbed?.lattice) {
        const lat = slab.ribbed.lattice
        const axis = slab.ribbed.dirs === 'y' ? 'y' : 'x'
        const alongA = ribsAlongA ?? true
        const stats = oneWaySpanStats(slab.polygon, axis)
        const area = polygonArea(slab.polygon)
        let fixedStart = false
        let fixedEnd = false
        let neighborStart = false
        let neighborEnd = false
        if (rect) {
          // as vigotas apoiam nas bordas PERPENDICULARES ao vão
          const endEdges: [number, number] = alongA ? [3, 1] : [0, 2]
          neighborStart = edgeContinuous(p[endEdges[0]], p[(endEdges[0] + 1) % 4], others)
          neighborEnd = edgeContinuous(p[endEdges[1]], p[(endEdges[1] + 1) % 4], others)
          const holds = (e: number) =>
            edgeContinuous(p[e], p[(e + 1) % 4], restraining(p[e], p[(e + 1) % 4]), ONE_WAY_FIXED_SHARE)
          fixedStart = !!lat.continuous && neighborStart && holds(endEdges[0])
          fixedEnd = !!lat.continuous && neighborEnd && holds(endEdges[1])
        } else {
          notes.push(
            `Painel não retangular: vigotas dimensionadas pelo MAIOR vão (${stats.max.toFixed(2)} m; vãos de ${stats.min.toFixed(2)} a ${stats.max.toFixed(2)} m), como biapoiadas — as vigotas mais curtas ficam a favor da segurança.`,
          )
        }
        const span = rect ? (alongA ? dist(p[0], p[1]) : dist(p[1], p[2])) : stats.max
        if (!(span > 0.05)) {
          out.push({
            slabId: slab.id,
            name: slab.name,
            levelName: level.name,
            spanA: 0,
            spanB: 0,
            thickness: slab.thickness,
            rectangular: false,
            kind,
            design: null,
            ribbedDesign: null,
            gridDesign: null,
            status: 'atencao',
            notes: [...notes, 'Laje treliçada sem vão definido no sentido das vigotas — confira o contorno.'],
          })
          continue
        }
        // largura do painel transversal às vigotas (média, p/ contar vigotas)
        const width = area / Math.max(stats.mean, 1e-6)
        const openFactor = 1 - Math.min(openArea, area) / Math.max(area, 1e-9)
        const gLat = (gSelf + slab.finishLoad) * openFactor + extras.g
        const qLat = slab.liveLoad * openFactor + extras.q
        const cc =
          samples.length > 0
            ? oneWayConcentrated(plan, slab, samples, axis, span, gLat + qLat, psi2)
            : null
        const kLat = cc?.factor ?? 1
        const latticeDesign = designLatticeSlab({
          barPhis: barPhisOf(project.settings, 'slabs'),
          lattice: lat,
          topping: slab.ribbed.topping,
          span,
          fixedStart,
          fixedEnd,
          neighborStart,
          neighborEnd,
          width,
          g: gLat * kLat,
          q: qLat * kLat,
          g0: gSelf,
          psi1: project.settings.psiLive.psi1,
          psi2: project.settings.psiLive.psi2,
          fck: cp.fck,
          fcd: cp.fcd,
          fctm: cp.fctm,
          fctd: cp.fctd,
          ecs: cp.ecs,
          fyd: fydV,
          gammaS: project.settings.steel.gammaS,
          es: project.settings.steel.Es,
          wkLimit: crackLimit(project.settings.caa),
          ribsAlongA: alongA,
        })
        let status: SlabDesignResultItem['status'] = 'ok'
        if (!latticeDesign.ok) status = 'falha'
        else if (
          !latticeDesign.deflectionOk ||
          !latticeDesign.crackOk ||
          !latticeDesign.mesh.ok ||
          latticeDesign.solidStrip ||
          latticeDesign.bracing.count < latticeDesign.bracing.recommended ||
          openWarn
        )
          status = 'atencao'
        const ccNotes: string[] = []
        if (cc) {
          // folga real da vigota: MRd ∝ As efetiva; VRd com ou sem diagonais
          const st = oneWayFinish(cc, 'vigota', ccNotes, {
            md: latticeDesign.mdSpan,
            mRd:
              latticeDesign.asReq > 1e-12
                ? (latticeDesign.mdSpan * latticeDesign.asProvided) / latticeDesign.asReq
                : latticeDesign.mdSpan,
            vd: latticeDesign.vd,
            vRd: Math.max(latticeDesign.vrd1, latticeDesign.usesDiagonals ? latticeDesign.vrd3 : 0),
          })
          if (st === 'falha') status = 'falha'
          else if (st === 'atencao' && status === 'ok') status = 'atencao'
        }
        out.push({
          slabId: slab.id,
          name: slab.name,
          levelName: level.name,
          spanA: alongA ? span : width,
          spanB: alongA ? width : span,
          thickness: slab.thickness,
          rectangular: rect,
          kind,
          design: null,
          ribbedDesign: null,
          gridDesign: null,
          latticeDesign,
          ...(cc ? { concentrated: cc } : {}),
          status,
          notes: [...notes, ...latticeDesign.notes, ...ccNotes],
        })
        continue
      }

      if (!rect) {
        out.push({
          slabId: slab.id,
          name: slab.name,
          levelName: level.name,
          spanA: 0,
          spanB: 0,
          thickness: slab.thickness,
          rectangular: false,
          kind,
          design: null,
          ribbedDesign: null,
          gridDesign: null,
          status: 'atencao',
          notes: [
            ...notes,
            'Laje não retangular — dimensionar manualmente ou use o método da GRELHA nas configurações.',
          ],
        })
        continue
      }

      const oneWay = !!slab.ribbed && slab.ribbed.dirs !== 'xy'
      const cont = [0, 1, 2, 3].map((i) => {
        const q = p[(i + 1) % 4]
        if (!scheme.supported.includes(i)) return false // borda livre não engasta
        // o próprio balanço conta com a vizinha para se equilibrar; o vão, só
        // com vizinha que não esteja em balanço a partir da mesma borda
        const own = !scheme.supported.includes((i + 2) % 4)
        return edgeContinuous(p[i], q, own ? others : restraining(p[i], q), oneWay ? ONE_WAY_FIXED_SHARE : undefined)
      })
      const spanA = dist(p[0], p[1])
      const spanB = dist(p[1], p[2])
      // faixa na direção A (vão = |e0|) apoia nas bordas 1 e 3
      const fixedA = ((cont[1] ? 1 : 0) + (cont[3] ? 1 : 0)) as EdgeCondition
      const fixedB = ((cont[0] ? 1 : 0) + (cont[2] ? 1 : 0)) as EdgeCondition

      // cargas concentradas: carga uniforme equivalente (×factor) no dimensionamento
      const gMar = gSelf + slab.finishLoad + extras.g
      const qMar = slab.liveLoad + extras.q
      const ccNotes: string[] = []
      let cc: SlabConcentratedCheck | null = null
      let ccStatus: 'ok' | 'atencao' | 'falha' = 'ok'
      if (samples.length > 0) {
        if (slab.ribbed && slab.ribbed.dirs !== 'xy') {
          const axis = slab.ribbed.dirs
          const spanRib = ribsAlongA ? spanA : spanB
          cc = oneWayConcentrated(plan, slab, samples, axis, spanRib, gMar + qMar, psi2)
          ccStatus = oneWayFinish(cc, 'nervura', ccNotes)
        } else if (scheme.cantilever?.pure) {
          cc = concentratedBase(plan, samples) // entra no momento do balanço
        } else {
          cc = twoWayConcentrated(project, plan, slab, samples, ccNotes)
          if (cc.factor > 1 + 1e-9) {
            ccNotes.push(
              `Dimensionamento com carga uniforme equivalente: ×${fmtN(cc.factor, 2)} p/ os momentos (maior das duas direções — a armadura de toda a laje atende ao pico sob a carga; a alternativa é reforço local) e ×${fmtN(cc.kw ?? 1, 2)} p/ a flecha.`,
            )
          }
        }
      }
      const kCc = cc?.factor ?? 1
      // bidirecional: a flecha usa a sua própria razão (menor que a dos momentos)
      const kSvc = cc && !cc.joist && cc.kw !== undefined ? cc.kw : kCc

      if (slab.ribbed) {
        const ribbedAt = (k: number) =>
          designRibbedSlab({
          barPhis: barPhisOf(project.settings, 'slabs'),
          a: { span: spanA, fixedEnds: fixedA },
          b: { span: spanB, fixedEnds: fixedB },
          h: slab.thickness,
          ribbed: slab.ribbed!,
          g: gMar * k,
          q: qMar * k,
          psi2: project.settings.psiLive.psi2,
          cover,
          fcd: cp.fcd,
          fck: cp.fck,
          fyd: fydV,
          fctm: cp.fctm,
          fctd: cp.fctd,
          ecs: cp.ecs,
          fywk: project.settings.steel.fyk,
          gammaC: project.settings.concreteUnitWeight,
          ribsAlongA,
        })
        const ribbedDesign =
          Math.abs(kSvc - kCc) > 1e-9
            ? withServiceDeflection(ribbedAt(kCc), ribbedAt(kSvc))
            : ribbedAt(kCc)
        const geomOk = ribbedDesign.geometry.checks.every((c) => c.ok)
        let status: SlabDesignResultItem['status'] = 'ok'
        if (!ribbedDesign.dirA.ok || !ribbedDesign.dirB.ok || !geomOk) status = 'falha'
        else if (!ribbedDesign.deflectionOk || openWarn || ribbedDesign.geometry.asTBeams)
          status = 'atencao'
        if (ccStatus === 'falha') status = 'falha'
        else if (ccStatus === 'atencao' && status === 'ok') status = 'atencao'
        if (cc && slab.ribbed.dirs === 'xy' && cc.loads.some((l) => l.kind === 'point')) {
          ccNotes.push(
            'Carga pontual em laje nervurada: a capa não é verificada à punção — apoiar a carga sobre nervura ou prever região maciça.',
          )
        }
        out.push({
          slabId: slab.id,
          name: slab.name,
          levelName: level.name,
          spanA,
          spanB,
          thickness: slab.thickness,
          rectangular: true,
          kind,
          design: null,
          ribbedDesign,
          gridDesign: null,
          ...(cc ? { concentrated: cc } : {}),
          status,
          notes: [...notes, ...ribbedDesign.notes, ...ccNotes],
        })
        continue
      }

      // faixa em balanço: as cargas concentradas entram direto no momento
      const strip = (dir: 'a' | 'b') => {
        const support = scheme[dir]!
        const span = dir === 'a' ? spanA : spanB
        const fixedEnds = dir === 'a' ? fixedA : fixedB
        if (support !== 'balanco') return { span, fixedEnds, support }
        const isMain = !!scheme.cantilever && Math.abs(scheme.cantilever.length - span) < 1e-9
        const loadFactor = isMain ? scheme.cantilever!.loadFactor : 1
        if (samples.length === 0) return { span, fixedEnds, support, loadFactor }
        const edges = dir === 'a' ? [1, 3] : [0, 2]
        const e = edges.find((x) => scheme.supported.includes(x))!
        const conc = cantileverConcentrated(plan, { a: p[e], b: p[(e + 1) % 4], length: span }, samples, psi2)
        return { span, fixedEnds, support, loadFactor, mConc: conc.m, dConc: conc.d }
      }
      const solidAt = (k: number) =>
        designSlab({
          barPhis: barPhisOf(project.settings, 'slabs'),
        a: strip('a'),
        b: strip('b'),
        thickness: slab.thickness,
        g: gMar * k,
        q: qMar * k,
        psi2: project.settings.psiLive.psi2,
        cover,
        fcd: cp.fcd,
        fck: cp.fck,
        fyd: fydV,
        fctm: cp.fctm,
        ecs: cp.ecs,
      })
      const design =
        Math.abs(kSvc - kCc) > 1e-9
          ? withServiceDeflection(solidAt(kCc), solidAt(kSvc))
          : solidAt(kCc)

      let status: SlabDesignResultItem['status'] = 'ok'
      if (!design.dirA.ok || !design.dirB.ok || !design.minThicknessOk) status = 'falha'
      else if (!design.deflectionOk || openWarn) status = 'atencao'
      const cant = design.cantilever ? scheme.cantilever : null
      const edgeNotes: string[] = []
      if (cant) {
        const md = Math.max(design.dirA.mSupportD, design.dirB.mSupportD)
        const extra = cantileverNotes(plan, slab, cant, md)
        edgeNotes.push(...extra)
        if (extra.length > 0 && status === 'ok') status = 'atencao'
      } else if (scheme.supported.length < 4) {
        edgeNotes.push(
          `${4 - scheme.supported.length} borda(s) sem viga: a direção apoiada nas duas pontas leva toda a carga (a favor da segurança).`,
        )
      }
      // no beiral, a divisa lateral com o beiral vizinho não muda o cálculo
      if (scheme.sharedFreeEdge && !cant) {
        edgeNotes.push(
          'Divisa com outra laje SEM viga: cada painel foi calculado como se terminasse ali. Una os painéis ou use o método da grelha, que considera a continuidade.',
        )
        if (status === 'ok') status = 'atencao'
      }
      if (cc) {
        // direções A/B → X/Y: a armadura de vão nas duas direções entra em ρ
        const pp = pointLoadPunching(project, plan, slab, cc, design.dirA.asSpan, design.dirB.asSpan, cover, cp.fck)
        ccNotes.push(...pp.notes)
        if (pp.fail) status = 'falha'
        else if (pp.reinf && status === 'ok') status = 'atencao'
      }

      out.push({
        slabId: slab.id,
        name: slab.name,
        levelName: level.name,
        spanA,
        spanB,
        thickness: slab.thickness,
        rectangular: true,
        kind,
        design,
        ribbedDesign: null,
        gridDesign: null,
        ...(cc ? { concentrated: cc } : {}),
        ...(cant ? { cantilever: { ...cant, gammaN: design.cantilever!.gammaN } } : {}),
        status,
        notes: [...notes, ...design.notes, ...edgeNotes, ...ccNotes],
      })
    }
  }
  // ---- vibração de piso §23.3 (f1 = 18/√δ,imediata ≥ 1,2·fcrit) ----
  const labelBySlab = new Map<string, string | undefined>()
  for (const pl of project.plans) {
    for (const sl of pl.slabs) labelBySlab.set(sl.id, sl.liveLoadLabel)
  }
  for (const item of out) {
    const defl =
      item.design?.deflection ??
      item.gridDesign?.deflection ??
      item.ribbedDesign?.deflection ??
      item.latticeDesign?.deflection
    if (defl === undefined || defl <= 1e-9) continue
    // flecha armazenada inclui fluência (×(1+1,32)) — vibração usa a imediata
    const vib = checkFloorVibration({
      deltaQpImmediate: defl / (1 + 1.32),
      fcrit: fcritForUse(labelBySlab.get(item.slabId)),
    })
    item.vibration = vib
    if (!vib.ok) {
      if (item.status === 'ok') item.status = 'atencao'
      item.notes.push(
        `Vibração (§23.3): f1 = ${vib.f1.toFixed(1)} Hz < 1,2·fcrit = ${vib.limit.toFixed(1)} Hz — piso sujeito a vibração perceptível; aumentar espessura/rigidez ou travar o vão.`,
      )
    } else {
      item.notes.push(
        `Vibração (§23.3): f1 = ${vib.f1.toFixed(1)} Hz ≥ 1,2·fcrit = ${vib.limit.toFixed(1)} Hz — OK.`,
      )
    }
  }
  // armadura que nem a maior bitola permitida cobre com passo ≥ 7,5 cm
  const phis = barPhisOf(project.settings, 'slabs')
  for (const item of out) {
    const g = item.gridDesign
    const m = item.design
    const r = item.ribbedDesign
    const specs = [
      ...(g ? [g.specX, g.specXSup, g.specY, g.specYSup] : []),
      ...(m ? [m.dirA.spanSpec, m.dirA.supportSpec, m.dirB.spanSpec, m.dirB.supportSpec] : []),
      ...(r ? [r.dirA.supportSpec, r.dirB.supportSpec, r.dirA.ribBars, r.dirB.ribBars] : []),
      ...(item.latticeDesign ? [item.latticeDesign.supportSpec, item.latticeDesign.negConstructiveSpec] : []),
    ]
    if (!specs.some((x) => x?.includes(SLAB_BARS_SHORT) || x === RIB_BARS_NONE)) continue
    if (item.status === 'ok') item.status = 'atencao'
    item.notes.push(
      phis
        ? `As bitolas escolhidas para lajes (${phiRangeText(phis)}) não cobrem a armadura calculada com espaçamento executável — amplie a faixa ou aumente a espessura.`
        : 'A armadura calculada não cabe com espaçamento executável — aumente a espessura.',
    )
  }
  // aberturas das lajes dimensionadas por métodos que não as consideram
  // (Marcus, nervurada, treliçada): entram sem reforço — verificação manual
  for (const item of out) {
    if (item.openings) continue
    for (const plan of project.plans) {
      const slab = plan.slabs.find((sl) => sl.id === item.slabId)
      if (!slab) continue
      const ops = slabOpenings(plan, slab)
      if (ops.length > 0)
        item.openings = ops.map((op) => ({
          regionId: op.regionId,
          name: op.name,
          polygon: op.polygon,
          box: openingBox(op.polygon),
          reinforcement: null,
        }))
      break
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true }))
}

// ---------------------------------------------------------------------------
// método da grelha — dimensionamento por faixas + punção nos pilares internos
// ---------------------------------------------------------------------------

/** retângulo envolvente de uma abertura */
function openingBox(poly: Vec2[]): SlabOpeningDetail['box'] {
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

interface GridMat {
  cover: number
  fcd: number
  fck: number
  fyd: number
  fctm: number
  ecs: number
}

function designSlabByGrid(
  project: Project,
  plan: FloorPlan,
  slab: Slab,
  levelName: string,
  levelIndex: number,
  mat: GridMat,
  floor: FloorGridOutput | null,
  jointMoments?: Map<string, { m1: number; m2: number }>,
  /** amplificação das cargas concentradas (momentos X/Y e flecha) */
  amp?: { kx: number; ky: number; kw: number },
): SlabDesignResultItem | null {
  const notes: string[] = []
  const levels = [...project.levels].sort((a, b) => a.elevation - b.elevation)
  const levelIdxById = new Map(levels.map((l, i) => [l.id, i]))

  // bordas apoiadas: amostras da borda perto de algum segmento de viga
  const nearPath = (p: Vec2, path: Vec2[]): boolean => {
    for (let i = 0; i + 1 < path.length; i++) {
      if (projectOnSegment(p, path[i], path[i + 1]).d <= TOL * 3) return true
    }
    return false
  }
  // vigas OU paredes de alvenaria estrutural apoiam a laje (Fase 4)
  const nearBeam = (p: Vec2): boolean =>
    plan.beams.some((b) => nearPath(p, b.path)) ||
    (plan.masonryWalls ?? []).some((w) => nearPath(p, w.path))
  // contorno sem vértices repetidos/colineares: aresta nula não é apoio
  const polygon = simplifyPolygon(slab.polygon)
  const n = polygon.length
  const supportedEdges: number[] = []
  for (let e = 0; e < n; e++) {
    const a = polygon[e]
    const b = polygon[(e + 1) % n]
    const samples = [0.25, 0.5, 0.75].map((t) => ({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    }))
    if (samples.filter(nearBeam).length >= 2) supportedEdges.push(e)
  }

  // pilares que apoiam a laje direto: internos, de borda livre e de canto
  const supportedSet = new Set(supportedEdges)
  const candidates = project.columns
    .filter((col) => {
      const ib = levelIdxById.get(col.baseLevelId) ?? 0
      const it = levelIdxById.get(col.topLevelId) ?? levels.length - 1
      return levelIndex >= ib && levelIndex <= it
    })
    .map((col) => {
      const info = columnSectionInfo(col.section)
      return {
        id: col.id,
        pos: columnPosAtLevel(col, project.levels, levels[levelIndex].id),
        half: Math.hypot(info.bu, info.bv) / 2,
      }
    })
  const interior = classifySlabColumns(
    candidates,
    polygon,
    (e) => supportedSet.has(e),
    nearBeam,
  )
  const classById = new Map(interior.map((c) => [c.id, c]))

  if (supportedEdges.length + interior.length === 0) return null

  // balanço: a grelha só o equilibra se for a do pavimento, com laje maciça
  // do outro lado do apoio; senão vai para a faixa engastada (runSlabDesign)
  const scheme = slabScheme(plan, slab)
  const cant = interior.length === 0 ? scheme.cantilever : null
  if (cant?.pure) {
    const solid = plan.slabs.filter((s) => s.id !== slab.id && !s.ribbed)
    if (amp || !floor?.slabs.has(slab.id) || !edgeContinuous(cant.a, cant.b, solid)) return null
  }
  const gammaN = cant ? cantileverGammaN(slab.thickness) : 1

  const extras = slabExtraLoads(plan, slab)
  const area = polygonArea(slab.polygon)
  const openArea = Math.min(slabOpeningsArea(plan, slab), area)
  const netFactor = area > 1e-9 ? (area - openArea) / area : 1
  const g =
    (slab.thickness * project.settings.concreteUnitWeight + slab.finishLoad) * netFactor +
    extras.g
  const q = slab.liveLoad * netFactor + extras.q
  const wQp = g + project.settings.psiLive.psi2 * q

  const holes = slabOpeningPolygons(plan, slab)
  const wChar = g + q
  const fr = floor?.slabs.get(slab.id) ?? null

  // grelha de PAVIMENTO unificada (continuidade + vigas flexíveis) quando
  // disponível; senão, grelha por laje com bordas rotuladas (como antes)
  let mxSpanChar: number
  let mxSupChar: number
  let mySpanChar: number
  let mySupChar: number
  let wQpDefl: number
  let colLoadsChar: Map<string, number>
  let statsG: { nodes: number; members: number }
  if (fr && wChar > 1e-9) {
    mxSpanChar = fr.mxSpanMax
    mxSupChar = fr.mxSupportMax
    mySpanChar = fr.mySpanMax
    mySupChar = fr.mySupportMax
    wQpDefl = fr.wRelQp
    // punção só nos pilares que apoiam a LAJE diretamente (não os de viga)
    colLoadsChar = new Map([...fr.columnLoads].filter(([id]) => classById.has(id)))
    statsG = floor!.stats
    notes.push(
      'Grelha de PAVIMENTO unificada: continuidade entre lajes vizinhas e flexibilidade real das vigas (torção fissurada 0,15·GJ), apoios verticais nos pilares.',
    )
    for (const nt of floor!.notes) if (!notes.includes(nt)) notes.push(nt)
  } else {
    let grid
    try {
      grid = analyzeSlabGrid({
        polygon,
        holes,
        supportedEdges,
        interiorColumns: interior,
        thickness: slab.thickness,
        e: mat.ecs,
        q: 1, // pressão unitária — momentos/reações escalam linearmente
      })
    } catch (err) {
      notes.push(`Grelha falhou: ${err instanceof Error ? err.message : 'erro'}.`)
      return null
    }
    mxSpanChar = grid.result.mxSpanMax * wChar
    mxSupChar = grid.result.mxSupportMax * wChar
    mySpanChar = grid.result.mySpanMax * wChar
    mySupChar = grid.result.mySupportMax * wChar
    wQpDefl = grid.result.wMax * wQp
    colLoadsChar = new Map([...grid.columnLoads].map(([id, f]) => [id, f * wChar]))
    statsG = grid.stats
  }

  if (amp) {
    mxSpanChar *= amp.kx
    mxSupChar *= amp.kx
    mySpanChar *= amp.ky
    mySupChar *= amp.ky
    wQpDefl *= amp.kw
  }

  const h = slab.thickness
  const d = Math.max(h - mat.cover - 0.015, 0.5 * h) // d médio (2 camadas φ10)
  const asMin = 0.0015 * h
  const flex = (mdPerM: number): { as: number; ok: boolean } => {
    if (mdPerM < 0.1) return { as: asMin, ok: true }
    const r = designBeamFlexure({
      md: mdPerM,
      bw: 1,
      h,
      d,
      fcd: mat.fcd,
      fyd: mat.fyd,
      fck: mat.fck,
    })
    return { as: Math.max(r.as, asMin), ok: r.ok }
  }

  // γn (tab. 13.2) majora os esforços finais da laje em balanço
  const mxSpan = mxSpanChar * 1.4 * gammaN
  const mxSup = mxSupChar * 1.4 * gammaN
  const mySpan = mySpanChar * 1.4 * gammaN
  const mySup = mySupChar * 1.4 * gammaN
  const fX = flex(mxSpan)
  const fXSup = flex(mxSup)
  const fY = flex(mySpan)
  const fYSup = flex(mySup)

  // flecha QP com fissuração (Branson aproximado, como no método de Marcus)
  const maQp =
    wChar > 1e-9
      ? (Math.max(mxSpanChar, mySpanChar, ...(cant ? [mxSupChar, mySupChar] : [])) * wQp) / wChar
      : 0
  const mr = 0.25 * mat.fctm * h * h
  let ieqRatio = 1
  if (maQp > mr) {
    const r3 = (mr / maQp) ** 3
    ieqRatio = 1 / Math.min(1, r3 + (1 - r3) * 0.3)
    notes.push('Laje fissura em serviço — flecha ampliada por Branson (III≈0,3·Ic).')
  }
  const deflection = wQpDefl * ieqRatio * (1 + 1.32)
  // vão de referência p/ o limite: menor dimensão da caixa envolvente
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const p of slab.polygon) {
    minX = Math.min(minX, p.x)
    maxX = Math.max(maxX, p.x)
    minY = Math.min(minY, p.y)
    maxY = Math.max(maxY, p.y)
  }
  const lx = Math.min(maxX - minX, maxY - minY)
  // tab. 13.3: no balanço, o vão equivalente é o dobro do comprimento
  const deflectionLimit = (cant ? 2 * cant.length : lx) / 250

  // punção nos pilares internos com a reação REAL da grelha
  const punching: SlabGridDesign['punching'] = []
  for (const [colId, fChar] of colLoadsChar) {
    const col = project.columns.find((c) => c.id === colId)
    if (!col) continue
    const fsd = fChar * 1.4
    const info = columnSectionInfo(col.section)
    const rho = Math.min(Math.max(fXSup.as, fYSup.as) / d, 0.02)
    // furo a menos de 8d do pilar desconta o trecho entre tangentes (§19.5.1)
    const openingFraction = openingPerimeterReduction(
      columnPosAtLevel(col, project.levels, levels[levelIndex].id),
      holes,
      d,
    )
    // posição (§19.5.2): borda/canto orientam c1 PERPENDICULAR à borda livre
    const cls = classById.get(colId)
    const position = cls?.position ?? 'internal'
    const he = columnHalfExtents(col)
    const dimAlong = (v: Vec2): number => 2 * (Math.abs(v.x) * he.dx + Math.abs(v.y) * he.dy)
    let column: Parameters<typeof checkPunching>[0]['column']
    if (info.kind === 'circle') {
      column = { shape: 'circle', d: info.bu }
    } else if (position === 'edge' && cls?.inward) {
      column = {
        shape: 'rect',
        c1: dimAlong(cls.inward),
        c2: dimAlong({ x: -cls.inward.y, y: cls.inward.x }),
      }
    } else if (position === 'corner' && cls?.inward && cls?.inward2) {
      column = { shape: 'rect', c1: dimAlong(cls.inward), c2: dimAlong(cls.inward2) }
    } else {
      column = { shape: 'rect', c1: info.bu, c2: info.bv }
    }
    // momento desbalanceado laje→pilar da envoltória do pórtico (K·MSd)
    const jm = jointMoments?.get(`${colId}|${levelIndex}`)
    const punchInput = {
      fsd,
      column,
      d,
      rhoX: rho,
      rhoY: rho,
      fck: mat.fck,
      gammaC: project.settings.concrete.gammaC,
      openingFraction,
      position,
      msd1: jm?.m1,
      msd2: jm?.m2,
    }
    const check = checkPunching(punchInput)
    // τSd1 > τRd1: dimensiona os conectores (studs) até o contorno C″
    const reinf =
      check.needsShearReinf && check.okC
        ? designPunchingReinf({ ...punchInput, h: slab.thickness })
        : undefined
    if (position !== 'internal') {
      notes.push(
        `Punção de ${col.name}: pilar de ${position === 'edge' ? 'BORDA' : 'CANTO'} — perímetro reduzido u*${jm ? ` e MSd = ${jm.m1.toFixed(1)} kN·m` : ''} (§19.5.2).`,
      )
    }
    if (openingFraction > 1e-9) {
      notes.push(
        `Punção de ${col.name}: abertura a menos de 8d — perímetros reduzidos em ${Math.round(openingFraction * 100)}% (§19.5.1).`,
      )
    }
    if (reinf) {
      notes.push(
        `Punção de ${col.name}: armadura dimensionada — ${reinf.spec}; contorno C″ ${reinf.ok ? 'dispensa' : 'NÃO dispensa'} (τSd = ${reinf.tauSdC2.toFixed(0)} × τRd1 = ${check.tauRd1.toFixed(0)} kPa, §19.5.3.4).`,
      )
    }
    // colapso progressivo (§19.5.4): fyd·As,ccp ≥ 1,5·FSd na face inferior
    const collapse = collapseReinforcement(fsd, mat.fyd)
    punching.push({ columnId: colId, name: col.name, fsd, check, reinf, collapse })
  }
  if (punching.length > 0) {
    notes.push(
      `Colapso progressivo (§19.5.4) — armadura INFERIOR atravessando cada pilar (ancorar além de C′): ` +
        punching
          .map((p) => `${p.name} ≥ ${(p.collapse.as * 1e4).toFixed(1)} cm²`)
          .join(' · ') +
        '.',
    )
  }

  // Reforço de borda das aberturas (NBR 6118 §20.2; a verificação da laje
  // com a abertura é a da própria grelha, §13.2.5.2): repõe a armadura
  // interrompida — metade de cada lado, em barras paralelas à borda, ancoradas
  // lb além do vazio (§9.4.2.4, boa aderência: laje com h < 30 cm, §9.3.1) —
  // mais 2 barras a 45° por canto, de 2·lb, contra a fissuração de canto.
  const PHI_REINF = 0.01
  const aPhi10 = (Math.PI * PHI_REINF * PHI_REINF) / 4
  const fctd = concreteProps(
    project.settings.concrete.fck,
    project.settings.concrete.aggregate,
    project.settings.concrete.gammaC,
  ).fctd
  const lbReinf = basicAnchorage(PHI_REINF, mat.fyd, fbd(fctd, true, PHI_REINF))
  const cmOf = (m: number) => Math.round(m * 100)
  const openings: SlabOpeningDetail[] = []
  slabOpenings(plan, slab).forEach((op) => {
    const box = openingBox(op.polygon)
    const wx = box.x1 - box.x0
    const wy = box.y1 - box.y0
    if (wx < 0.05 || wy < 0.05) {
      openings.push({ regionId: op.regionId, name: op.name, polygon: op.polygon, box, reinforcement: null })
      return
    }
    const nX = Math.max(2, Math.ceil((fX.as * wy) / 2 / aPhi10))
    const nY = Math.max(2, Math.ceil((fY.as * wx) / 2 / aPhi10))
    const reinforcement = {
      phi: PHI_REINF,
      nAlongX: nX,
      nAlongY: nY,
      lb: lbReinf,
      lengthX: wx + 2 * lbReinf,
      lengthY: wy + 2 * lbReinf,
      diagonalsPerCorner: 2,
      diagonalLength: 2 * lbReinf,
    }
    openings.push({ regionId: op.regionId, name: op.name, polygon: op.polygon, box, reinforcement })
    notes.push(
      `${op.name} (${wx.toFixed(2).replace('.', ',')}×${wy.toFixed(2).replace('.', ',')} m): ` +
        `repor ${nX} φ 10 por borda paralela a X (L = ${cmOf(reinforcement.lengthX)} cm) e ${nY} φ 10 por borda paralela a Y ` +
        `(L = ${cmOf(reinforcement.lengthY)} cm) — vazio + 2·lb, lb = ${cmOf(lbReinf)} cm (§9.4.2.4) — ` +
        `+ 2 φ 10 a 45° por canto, L = ${cmOf(reinforcement.diagonalLength)} cm (§20.2).`,
    )
  })

  const flexOk = fX.ok && fXSup.ok && fY.ok && fYSup.ok
  const punchFail = punching.some((p) => !p.check.okC || (p.reinf && !p.reinf.ok))
  const punchReinf = punching.some((p) => p.check.needsShearReinf)
  const deflectionOk = deflection <= deflectionLimit
  let status: SlabDesignResultItem['status'] = 'ok'
  const thinCantilever = !!cant && h < CANTILEVER_MIN_THICKNESS - 1e-9
  if (!flexOk || punchFail || thinCantilever) status = 'falha'
  else if (!deflectionOk || punchReinf) status = 'atencao'
  if (cant) {
    notes.push(
      `Laje em BALANÇO (L = ${fmtN(cant.length, 2)} m): esforços da grelha majorados por γn = ${fmtN(gammaN, 2)} (§13.2.4.1, tab. 13.2).`,
    )
    if (thinCantilever)
      notes.push('Espessura < 10 cm — mínimo da NBR 6118 §13.2.4.1 p/ laje maciça em balanço.')
    const extra = cantileverNotes(plan, slab, cant, Math.max(mxSup, mySup))
    notes.push(...extra)
    if (extra.length > 0 && status === 'ok') status = 'atencao'
  }
  notes.push(
    `Grelha${fr ? ' unificada (pavimento)' : ''}: ${statsG.nodes} nós, ${statsG.members} barras; ` +
      `${supportedEdges.length} borda(s) apoiada(s)${interior.length > 0 ? `, ${interior.length} pilar(es) interno(s)` : ''}.`,
  )

  const slabPhis = barPhisOf(project.settings, 'slabs')
  const gridDesign: SlabGridDesign = {
    mxSpan,
    mxSupport: mxSup,
    mySpan,
    mySupport: mySup,
    asX: fX.as,
    asXSup: fXSup.as,
    asY: fY.as,
    asYSup: fYSup.as,
    specX: pickSlabBars(fX.as, h, slabPhis),
    specXSup: mxSup > 0.1 ? pickSlabBars(fXSup.as, h, slabPhis) : '—',
    specY: pickSlabBars(fY.as, h, slabPhis),
    specYSup: mySup > 0.1 ? pickSlabBars(fYSup.as, h, slabPhis) : '—',
    deflection,
    deflectionLimit,
    deflectionOk,
    punching,
    stats: statsG,
    ok: flexOk,
    notes: [],
  }

  return {
    slabId: slab.id,
    name: slab.name,
    levelName,
    spanA: maxX - minX,
    spanB: maxY - minY,
    thickness: slab.thickness,
    rectangular: isRectangular(slab.polygon),
    kind: 'macica',
    design: null,
    ribbedDesign: null,
    gridDesign,
    status,
    notes,
    ...(cant ? { cantilever: { ...cant, gammaN } } : {}),
    ...(openings.length > 0 ? { openings } : {}),
  }
}
