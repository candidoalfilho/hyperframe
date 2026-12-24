import type { Project } from '../model/types'
import type {
  BeamSpanDesign,
  ColumnDesignResult,
  FireCheckItem,
  FireCheckResults,
  FireStatus,
  SlabDesignResultItem,
} from '../analysis/types'
import { polygonArea } from '../geometry/geometry'
import { coverFor } from '../nbr/nbr6118/materials'
import {
  OCCUPANCY_LABEL,
  checkBeamFire,
  checkColumnFire,
  checkSlabFire,
  requiredTRRF,
  trrfHeightClass,
} from '../nbr/nbr15200/fire'
import { columnSectionInfo } from '../model/columnSection'

const STIRRUP_PHI = 0.0063

/** área das lajes de todos os pavimentos, m² — estimativa da área construída */
export function estimatedBuiltArea(project: Project): number {
  let area = 0
  for (const level of project.levels) {
    const plan = level.planId ? project.plans.find((p) => p.id === level.planId) : null
    if (!plan) continue
    for (const s of plan.slabs) area += Math.abs(polygonArea(s.polygon))
  }
  return area
}

/**
 * Verificação em situação de incêndio de todos os elementos dimensionados
 * (NBR 14432 + NBR 15200). c1 = cobrimento + estribo + φ/2 do arranjo adotado;
 * revestimentos não são considerados (a favor da segurança).
 *
 * O TRRF vem da tabela (automático), do engenheiro (manual, por edificação ou
 * por grupo de elementos) ou não é exigido (isenção declarada — issue #31).
 * Edificação isenta não é verificada nem reprovada: os elementos saem
 * 'isento'. Elemento fora do alcance do método sai 'nao-verificado'.
 */
export function runFireCheck(
  project: Project,
  beamDesign: BeamSpanDesign[],
  columnDesign: ColumnDesignResult[],
  slabDesign: SlabDesignResultItem[],
): FireCheckResults {
  const fire = project.settings.fire
  const levels = [...project.levels].sort((a, b) => a.elevation - b.elevation)
  const buildingHeight = levels.length > 0 ? levels[levels.length - 1].elevation : 0
  const trrfSuggested = requiredTRRF(fire.occupancy, buildingHeight)
  const exempt = fire.exempt === true
  const mode: FireCheckResults['mode'] = exempt ? 'isento' : fire.trrf === 'auto' ? 'automatico' : 'manual'
  const trrfBuilding = fire.trrf === 'auto' ? trrfSuggested : fire.trrf
  // TRRF próprio por grupo de elementos só vale no modo manual
  const byKind = mode === 'manual' ? fire.byKind : undefined
  const trrfOf = (kind: FireCheckItem['kind']): number => byKind?.[kind] ?? trrfBuilding
  const trrf = exempt ? 0 : trrfBuilding
  const clean = (t?: string) => (t && t.trim() !== '' ? t.trim() : undefined)
  const estimated = estimatedBuiltArea(project)
  const builtGiven = fire.builtArea !== undefined && fire.builtArea > 0
  const head = {
    mode,
    trrf,
    trrfSuggested,
    ...(byKind && Object.values(byKind).some((v) => v !== undefined && v !== trrfBuilding)
      ? { trrfByKind: { ...byKind } }
      : {}),
    occupancy: fire.occupancy,
    occupancyLabel: OCCUPANCY_LABEL[fire.occupancy] ?? '',
    heightClass: trrfHeightClass(buildingHeight),
    buildingHeight,
    stories: project.levels.filter((l) => l.planId).length,
    builtArea: builtGiven ? fire.builtArea! : estimated,
    builtAreaEstimated: !builtGiven,
    ...(fire.fireLoad !== undefined && fire.fireLoad > 0 ? { fireLoad: fire.fireLoad } : {}),
    ...(clean(fire.regulation) ? { regulation: clean(fire.regulation) } : {}),
    ...(clean(fire.basisItem) ? { basisItem: clean(fire.basisItem) } : {}),
    ...(clean(fire.justification) ? { justification: clean(fire.justification) } : {}),
  }
  const emptySummary: Record<FireStatus, number> = { atende: 0, 'nao-atende': 0, isento: 0, 'nao-verificado': 0 }

  if (!fire.enabled) {
    return {
      enabled: false,
      ...head,
      items: [],
      summary: emptySummary,
      allOk: true,
      notes: ['Verificação de incêndio desativada nas configurações: os elementos não foram verificados.'],
    }
  }

  const cover = coverFor(project.settings.caa)
  const items: FireCheckItem[] = []

  // ------------------------------------------------------------------ vigas
  // o mesmo nome (V1) pode existir em plantas diferentes: aí a planta entra no rótulo
  const planOf = new Map<string, string>()
  const nameCount = new Map<string, number>()
  for (const pl of project.plans) {
    for (const b of pl.beams) {
      planOf.set(b.id, pl.name)
      nameCount.set(b.name, (nameCount.get(b.name) ?? 0) + 1)
    }
  }
  const beamLabel = (bd: BeamSpanDesign): string =>
    `Viga ${bd.beamName} vão ${bd.spanIndex + 1}` +
    ((nameCount.get(bd.beamName) ?? 0) > 1 && planOf.has(bd.beamId) ? ` (${planOf.get(bd.beamId)})` : '')
  for (const bd of beamDesign) {
    const bwMm = bd.section.bw * 1000
    const phi = bd.positive.barsPhi || 0.0125
    const c1 = (cover.beam + STIRRUP_PHI + phi / 2) * 1000
    const continuous = bd.negLeft !== null || bd.negRight !== null
    const r = checkBeamFire(bwMm, c1, trrfOf('viga'), continuous)
    items.push({
      element: beamLabel(bd),
      kind: 'viga',
      dim: bwMm,
      dimRequired: r.bMin,
      c1,
      c1Required: r.c1Required,
      trrf: trrfOf('viga'),
      status: r.ok ? 'atende' : 'nao-atende',
      ok: r.ok,
      notes: r.notes,
    })
  }

  // ------------------------------------------------------------------ lajes
  for (const sd of slabDesign) {
    const c1 = (cover.slab + 0.004) * 1000 // eixo da malha (φ8/2)
    const lambda =
      sd.rectangular && Math.min(sd.spanA, sd.spanB) > 0.01
        ? Math.max(sd.spanA, sd.spanB) / Math.min(sd.spanA, sd.spanB)
        : 2.5 // não retangular: trata como armada em uma direção (conservador)
    const tMean =
      sd.kind === 'nervurada' && sd.ribbedDesign
        ? sd.ribbedDesign.geometry.concreteThickness
        : sd.kind === 'trelicada' && sd.latticeDesign
          ? sd.latticeDesign.concreteThickness
          : null
    if (tMean !== null) {
      // simplificação conservadora: verifica o isolamento com a espessura
      // MÉDIA de concreto (capa + nervuras rateadas) como laje unidirecional
      const rSlab = checkSlabFire(
        Math.max(tMean * 1000, 40),
        c1,
        trrfOf('laje'),
        lambda,
        false,
      )
      items.push({
        element: `Laje ${sd.name} (${sd.levelName}) — capa`,
        kind: 'laje',
        dim: Math.round(tMean * 1000),
        dimRequired: rSlab.hMin,
        c1,
        c1Required: rSlab.c1Required,
        trrf: trrfOf('laje'),
        status: rSlab.ok ? 'atende' : 'nao-atende',
        ok: rSlab.ok,
        notes: [
          ...rSlab.notes,
          `${sd.kind === 'trelicada' ? 'Treliçada' : 'Nervurada'}: espessura média de concreto usada p/ isolamento (conservador vs tab. 10/11 da NBR 15200).`,
        ],
      })
      continue
    }
    const hMm = sd.thickness * 1000
    const continuous =
      // balanço não tem redistribuição: não conta como laje contínua
      sd.design !== null && !sd.design.cantilever && sd.design.dirA.fixedEnds + sd.design.dirB.fixedEnds > 0
    const r = checkSlabFire(hMm, c1, trrfOf('laje'), lambda, continuous)
    items.push({
      element: `Laje ${sd.name} (${sd.levelName})`,
      kind: 'laje',
      dim: hMm,
      dimRequired: r.hMin,
      c1,
      c1Required: r.c1Required,
      trrf: trrfOf('laje'),
      status: r.ok ? 'atende' : 'nao-atende',
      ok: r.ok,
      notes: r.notes,
    })
  }

  // ----------------------------------------------------------------- pilares
  let maxStory = 3
  for (let i = 1; i < levels.length; i++) {
    maxStory = Math.max(maxStory, levels[i].elevation - levels[i - 1].elevation)
  }
  for (const cd of columnDesign) {
    const info = columnSectionInfo(cd.section)
    // círculo: b = h = D; L: menor aba como largura efetiva (conservador)
    const isL = info.kind === 'L'
    const bMm = (isL ? info.minDim : Math.min(info.bu, info.bv)) * 1000
    const hMm = Math.max(info.bu, info.bv) * 1000
    const c1 = (cover.column + cd.stirrupPhi + cd.barsPhi / 2) * 1000
    // lef,fi = 0,7·lef do último pavimento (conservador p/ tramos intermediários: 0,5·lef)
    const lefFi = 0.7 * maxStory
    const muFi = Math.min(Math.max(0.7 * cd.utilization, 0.05), 1)
    const r = checkColumnFire(
      { b: bMm, h: hMm, c1, lefFi, muFi, nBars: cd.barsN },
      trrfOf('pilar'),
    )
    const notes = [...r.notes]
    if (info.kind === 'circle') notes.push('Seção circular: método analítico com b = h = D.')
    if (isL) notes.push('Seção em L: largura efetiva = menor aba (conservador).')
    items.push({
      element: `Pilar ${cd.name}`,
      kind: 'pilar',
      dim: bMm,
      dimRequired: 190,
      c1,
      c1Required: 25,
      trf: r.outOfRange ? undefined : r.trf,
      trrf: trrfOf('pilar'),
      // fora dos limites do método analítico não é reprovação: é falta de verificação
      status: r.outOfRange ? 'nao-verificado' : r.ok ? 'atende' : 'nao-atende',
      ok: r.ok,
      notes,
    })
  }

  // ---- edificação isenta: nada é exigido, nada é reprovado
  const finalItems: FireCheckItem[] = exempt
    ? items.map((i) => ({
        ...i,
        dimRequired: 0,
        c1Required: 0,
        trf: undefined,
        trrf: 0,
        status: 'isento' as const,
        ok: true,
        notes: [],
      }))
    : items
  const summary = { ...emptySummary }
  for (const i of finalItems) summary[i.status]++

  const hTxt = buildingHeight.toFixed(2).replace('.', ',')
  const table = `tabela de TRRF, ocupação ${fire.occupancy} (${head.occupancyLabel}), classe ${head.heightClass}, h = ${hTxt} m`
  const notes: string[] = []
  if (mode === 'isento') {
    notes.push(
      `Edificação considerada ISENTA de TRRF por declaração do responsável técnico${head.basisItem ? ` (${head.basisItem})` : ''}. Sem a isenção, a ${table} indicaria ${trrfSuggested} min.`,
    )
    if (!head.justification) notes.push('ATENÇÃO: isenção declarada sem justificativa — registre o enquadramento nas configurações do projeto.')
    if (!head.regulation && !head.basisItem) notes.push('ATENÇÃO: informe a norma ou regulamentação e o dispositivo que fundamentam a isenção.')
    notes.push('As hipóteses de isenção variam conforme a NBR 14432 e a regulamentação do Corpo de Bombeiros de cada estado; em geral não alcançam subsolos, escadas de segurança e elementos de compartimentação.')
  } else {
    notes.push(
      mode === 'automatico'
        ? `TRRF adotado: ${trrf} min — ${table}.`
        : `TRRF adotado: ${trrf} min, informado pelo engenheiro (a ${table} indicaria ${trrfSuggested} min).`,
    )
    if (head.trrfByKind) {
      const k = head.trrfByKind
      notes.push(
        `TRRF por grupo de elementos: vigas ${k.viga ?? trrf} min · pilares ${k.pilar ?? trrf} min · lajes ${k.laje ?? trrf} min.`,
      )
    }
    if (mode === 'manual' && trrfOfMin(head.trrfByKind, trrf) < trrfSuggested && !head.justification) {
      notes.push('ATENÇÃO: TRRF menor que o da tabela sem justificativa — registre a redução (norma, item e motivo) nas configurações do projeto.')
    }
    notes.push(
      'Altura considerada = cota do último nível estrutural. A tabela é uma sugestão: confirme a divisão de ocupação, as reduções e as exigências da regulamentação do Corpo de Bombeiros local.',
      'c1 calculado com o arranjo de armadura adotado; revestimentos desprezados (a favor da segurança).',
      'Pilares: método analítico da NBR 15200 §8.4 com μfi = 0,7·(aproveitamento) e lef,fi = 0,7·pé-direito.',
    )
    if (summary['nao-verificado'] > 0) {
      notes.push('"Não verificado": o elemento está fora dos limites do método (pilar com b′ < 190 mm) — verificar por outro método ou aumentar a seção.')
    }
  }

  return {
    enabled: true,
    ...head,
    items: finalItems,
    summary,
    allOk: summary['nao-atende'] === 0 && summary['nao-verificado'] === 0,
    notes,
  }
}

/** menor TRRF aplicado (edificação ou algum grupo de elementos) */
function trrfOfMin(byKind: { viga?: number; pilar?: number; laje?: number } | undefined, trrf: number): number {
  return Math.min(trrf, byKind?.viga ?? trrf, byKind?.pilar ?? trrf, byKind?.laje ?? trrf)
}
