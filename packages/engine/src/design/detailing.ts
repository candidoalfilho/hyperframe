import { STOCK_BAR_LENGTH, maxBarLengthOf, minBarLengthOf } from '../model/rebarSettings'
import { columnAxisInfo } from '../model/columnAxis'
import type { BarAnchorage, Project, RebarOverride } from '../model/types'
import type {
  BarEndAnchorage,
  BeamDetailSpan,
  BeamTopBar,
  BeamRebarCheck,
  BeamServiceResult,
  BeamSpanDesign,
  ColumnDesignResult,
  ColumnRebarCheck,
  ColumnDetailInfo,
  DetailingResults,
  RebarItem,
  SteelSummary,
} from '../analysis/types'
import { concreteProps, coverFor, fyd as fydOf } from '../nbr/nbr6118/materials'
import {
  basicAnchorage,
  fbd,
  goodBondZone,
  HOOK_LABEL,
  requiredAnchorage,
  shiftAl,
  supportTieForce,
} from '../nbr/nbr6118/anchorage'
import { edgeTopAnchorage, endFace, positiveEndAnchorage } from './beamAnchorage'
import { columnSectionInfo, insetRectilinear } from '../model/columnSection'
import { columnStirrups, placeBars } from '../nbr/nbr6118/columnDesign'
import { checkBeamSpan, checkColumn } from './rebarCheck'
import { planHangers, planTopBars, supportStations, TOP_EDGE_EMBED } from './topBars'
import type { HangerPlan, TopBarGroup } from './topBars'

/**
 * Detalhamento de vigas e pilares + tabela de aço por posição.
 * Vigas: positivos com ancoragem §9.4 e gancho vertical nas pontas extremas
 * (α=0,7); negativos cobrindo 0,25·ℓ + decalagem al (§17.4.2.2) p/ cada lado
 * do apoio, com ganchos; numeração N reinicia por elemento (casa com a
 * prancha). Revisão de engenheiro continua obrigatória.
 */

const STEEL_DENSITY = 7850
const round5 = (v: number) => Math.ceil(v / 0.05 - 1e-9) * 0.05

export { STOCK_BAR_LENGTH }

/** entrada horizontal da negativa de EXTREMIDADE p/ dentro do apoio, m —
 *  aproximação (até a face externa − cobrimento num pilar usual); a ancoragem
 *  é completada pelo gancho vertical. Pilar estreito/largo: ajustar no editor. */
export const NEG_EDGE_EMBED = TOP_EDGE_EMBED

/**
 * Emenda por traspasse — NBR 6118 §9.5.2. Barras acima do comprimento
 * comercial são divididas em peças IGUAIS com traspasse
 * l0t = α0t·lb,nec (α0t = 2,0 — todas emendadas na mesma seção, a favor da
 * segurança) ≥ l0t,mín = máx(0,6·lb; 15φ; 0,2 m).
 */
export function planSplices(
  devLength: number,
  lb: number,
  lbNec: number,
  phi: number,
  stock = STOCK_BAR_LENGTH,
): { pieces: number; pieceLength: number; lap: number } {
  if (devLength <= stock + 1e-9) return { pieces: 1, pieceLength: devLength, lap: 0 }
  const lap = Math.max(2 * lbNec, 0.6 * lb, 15 * phi, 0.2)
  const pieces = Math.max(2, Math.ceil((devLength - lap) / (stock - lap) - 1e-9))
  const pieceLength = round5((devLength + (pieces - 1) * lap) / pieces)
  return { pieces, pieceLength, lap }
}

/**
 * Trechos de estribo (da esquerda para a direita) nos campos do editor de
 * armaduras: passo do trecho central e, se houver, os trechos junto aos apoios.
 * Com dois trechos, o "central" é o de maior passo (empate: o mais comprido).
 */
export function stirrupFieldsOf(zones: { length: number; spacing: number }[]): {
  spacing: number
  left?: { length: number; spacing: number }
  right?: { length: number; spacing: number }
} {
  const z = zones.map((x) => ({ length: x.length, spacing: x.spacing }))
  if (z.length === 0) return { spacing: 0.15 }
  if (z.length === 1) return { spacing: z[0].spacing }
  if (z.length === 2) {
    const firstIsCentral =
      z[0].spacing > z[1].spacing + 1e-9 || (Math.abs(z[0].spacing - z[1].spacing) <= 1e-9 && z[0].length >= z[1].length)
    return firstIsCentral ? { spacing: z[0].spacing, right: z[1] } : { spacing: z[1].spacing, left: z[0] }
  }
  // mais de três: as pontas ficam, o miolo vira um trecho com o menor passo
  const mid = z.slice(1, -1)
  return { spacing: Math.min(...mid.map((m) => m.spacing)), left: z[0], right: z[z.length - 1] }
}

/**
 * Posições dos estribos de um tramo de pilar (m a partir da base do tramo):
 * passo corrente `spacing` e, se informado, passo `jointSpacing` nos trechos de
 * comprimento `jointLength` junto aos dois nós. Usado pelo quadro de ferros e
 * pela elevação — a contagem é a mesma nos dois.
 */
export function columnStirrupOffsets(
  height: number,
  spacing: number,
  jointLength?: number,
  jointSpacing?: number,
): number[] {
  const out: number[] = []
  const lo = 0.05
  const hi = Math.max(height - 0.05, lo)
  const jl = jointLength && jointSpacing ? Math.min(jointLength, height / 2) : 0
  const step = (y: number) => (jl > 0 && (y < lo + jl - 1e-9 || y >= hi - jl - 1e-9) ? jointSpacing! : spacing)
  let y = lo
  // limite de segurança: nunca mais de 1 estribo por centímetro
  for (let guard = 0; y <= hi + 1e-9 && guard < 5000; guard++) {
    out.push(Math.min(y, hi))
    y += Math.max(step(y), 0.01)
  }
  if (out.length < 2) out.push(hi)
  return out
}

export function runDetailing(
  project: Project,
  beamDesign: BeamSpanDesign[],
  columnDesign: ColumnDesignResult[],
  /** flechas/fissuração das vigas — p/ reverificar wk com a armadura adotada */
  beamService?: BeamServiceResult[],
): DetailingResults {
  // "solução do programa": os ajustes ficam guardados, mas não são aplicados
  const useOverrides = !project.rebarOverridesOff
  const cp = concreteProps(
    project.settings.concrete.fck,
    project.settings.concrete.aggregate,
    project.settings.concrete.gammaC,
  )
  const fydV = fydOf(project.settings.steel)
  const coverBeam = coverFor(project.settings.caa).beam
  const fbdGood = fbd(cp.fctd, true)

  // multiplicador: nº de pavimentos que usam a planta de cada viga
  const levelsPerPlan = new Map<string, number>()
  for (const level of project.levels) {
    if (level.planId) levelsPerPlan.set(level.planId, (levelsPerPlan.get(level.planId) ?? 0) + 1)
  }
  const planOfBeam = new Map<string, string>()
  for (const plan of project.plans) {
    for (const b of plan.beams) planOfBeam.set(b.id, plan.id)
  }

  const items: RebarItem[] = []
  // numeração N reinicia por elemento (viga/pilar) p/ casar com a prancha
  const posByGroup = new Map<string, number>()
  const pushItem = (
    group: string,
    elementId: string | undefined,
    phi: number,
    n: number,
    unitLength: number,
    element: string,
    reps: number,
    note?: string,
  ): number => {
    if (n <= 0 || phi <= 0 || unitLength <= 0) return 0
    const pos = (posByGroup.get(group) ?? 0) + 1
    posByGroup.set(group, pos)
    const total = unitLength * n * reps
    const kg = total * ((Math.PI * phi * phi) / 4) * STEEL_DENSITY
    items.push({
      pos,
      phi,
      n: n * reps,
      unitLength,
      totalLength: total,
      kg,
      element,
      elementId,
      note,
      reps,
    })
    return pos
  }

  // ---------------------------------------------------------------- vigas
  // vãos de cada viga em ordem: a armadura superior é tratada na viga inteira
  const spansByBeam = new Map<string, BeamSpanDesign[]>()
  for (const bd of beamDesign) {
    const l = spansByBeam.get(bd.beamId) ?? []
    l.push(bd)
    spansByBeam.set(bd.beamId, l)
  }
  for (const l of spansByBeam.values()) l.sort((x, y) => x.spanIndex - y.spanIndex)

  const aPhi = (phi: number) => (Math.PI * phi * phi) / 4
  const lbBasic = (phi: number) => basicAnchorage(phi, fydV, fbdGood)
  const lbOf = (phi: number, asCalc: number, asEf: number, hook: boolean) =>
    requiredAnchorage(lbBasic(phi), asCalc, asEf, phi, hook)
  const ovFind = (beamId: string, spanIndex: number, slot: RebarOverride['slot']) =>
    useOverrides
      ? project.rebarOverrides?.find((o) => o.beamId === beamId && o.spanIndex === spanIndex && o.slot === slot)
      : undefined
  /** perna do gancho vertical: altura da viga menos os cobrimentos */
  const legOf = (bd: BeamSpanDesign) => round5(Math.max(bd.section.h - 2 * coverBeam, 0.1))
  /** decalagem al do diagrama (§17.4.2.2, modelo I) com o VSd da envoltória */
  const alOf = (bd: BeamSpanDesign) => {
    const posPhi = ovFind(bd.beamId, bd.spanIndex, 'positive')?.phi ?? bd.positive.barsPhi
    const dUtil = Math.max(bd.section.h - coverBeam - 0.005 - posPhi / 2, 0.5 * bd.section.h)
    return shiftAl(dUtil, bd.shear.vd, bd.shear.vc)
  }
  /** bitola do estribo adotada no vão (editor ou dimensionamento) */
  const stirrupPhiOf = (bd: BeamSpanDesign) => {
    const m = /φ\s*([\d.,]+)/.exec(bd.shear.spec)
    const auto = bd.shear.phi ?? (m ? Number(m[1].replace(',', '.')) / 1000 : 0.005)
    return ovFind(bd.beamId, bd.spanIndex, 'stirrup')?.phi ?? auto
  }
  /** porta-estribo: 2 barras, nunca mais finas que o estribo (mínimo φ6,3) */
  const hangerOf = (bd: BeamSpanDesign) => {
    const ov = ovFind(bd.beamId, bd.spanIndex, 'top')
    const st = stirrupPhiOf(bd)
    const phi = ov?.phi ?? (st <= 0.0063 + 1e-9 ? 0.0063 : st <= 0.008 + 1e-9 ? 0.008 : 0.01)
    return { ov, n: Math.max(0, Math.round(ov?.n ?? 2)), phi, lap: Math.max(15 * phi, 0.2) }
  }
  // ---- ancoragem nos apoios (issue #25)
  const fyk = project.settings.steel.fyk
  /** barras superiores: zona de aderência pela altura da viga (§9.3.1) */
  const topGood = (bd: BeamSpanDesign, phi: number) =>
    goodBondZone(bd.section.h, bd.section.h - coverBeam - stirrupPhiOf(bd) - phi / 2)
  const lbTopBasic = (bd: BeamSpanDesign, phi: number) => basicAnchorage(phi, fydV, fbd(cp.fctd, topGood(bd, phi), phi))
  const faceAt = (bd: BeamSpanDesign, side: 'start' | 'end') =>
    endFace({
      support: side === 'start' ? bd.supports?.start : bd.supports?.end,
      face: side === 'start' ? bd.shear.faceStart : bd.shear.faceEnd,
    })
  /** negativa no apoio de extremidade da viga: `bd` = 1º vão (início) ou último (fim) */
  const edgeTop = (
    bd: BeamSpanDesign,
    side: 'start' | 'end',
    phi: number,
    asCalc: number,
    asEf: number,
  ): BarEndAnchorage => {
    const ov = ovFind(bd.beamId, bd.spanIndex, side === 'start' ? 'negLeft' : 'negRight')
    const stPhi = stirrupPhiOf(bd)
    return edgeTopAnchorage({
      support: side === 'start' ? bd.supports?.start : bd.supports?.end,
      face: side === 'start' ? bd.shear.faceStart : bd.shear.faceEnd,
      phi,
      asEf,
      asCalc,
      cover: coverBeam,
      coverNormal: coverBeam + stPhi,
      fyd: fydV,
      fyk,
      fctd: cp.fctd,
      h: bd.section.h,
      yBar: bd.section.h - coverBeam - stPhi - phi / 2,
      legacyLeg: legOf(bd),
      legacyEmbed: TOP_EDGE_EMBED,
      override: side === 'start' ? ov?.anchorStart : ov?.anchorEnd,
    })
  }

  // armadura superior da viga inteira: uma negativa por apoio + porta-estribos
  const topPlans = new Map<string, { groups: TopBarGroup[]; hangers: HangerPlan[]; x: number[]; pos: Map<TopBarGroup, { pos: number; cut?: number }> }>()
  for (const [beamId, list] of spansByBeam) {
    const inputs = list.map((bd) => ({
      length: bd.length,
      leg: legOf(bd),
      al: alOf(bd),
      negLeft: bd.negLeft,
      negRight: bd.negRight,
      ovLeft: ovFind(beamId, bd.spanIndex, 'negLeft'),
      ovRight: ovFind(beamId, bd.spanIndex, 'negRight'),
    }))
    const first = list[0]
    const last = list[list.length - 1]
    const groups = planTopBars(inputs, {
      lb: (phi, asCalc, asEf, hook, span) =>
        requiredAnchorage(
          lbTopBasic(list[Math.min(Math.max(span ?? 0, 0), list.length - 1)], phi),
          asCalc,
          asEf,
          phi,
          hook,
        ),
      edge: {
        start: {
          embed: edgeTop(first, 'start', 0.01, 0, 1).embed - faceAt(first, 'start'),
          leg: (phi) => edgeTop(first, 'start', phi, 0, 1).hookLength,
        },
        end: {
          embed: edgeTop(last, 'end', 0.01, 0, 1).embed - faceAt(last, 'end'),
          leg: (phi) => edgeTop(last, 'end', phi, 0, 1).hookLength,
        },
      },
    })
    const hangers = planHangers(list, groups, (i) => hangerOf(list[i]).lap)
    topPlans.set(beamId, { groups, hangers, x: supportStations(list), pos: new Map() })
  }

  /** positiva de um vão: barras, ancoragens e trecho reto (medido da ponta esquerda do vão) */
  const positiveOf = (bd: BeamSpanDesign, k: number, last: number) => {
    const { h } = bd.section
    const L = bd.length
    const leg = legOf(bd)
    const ovP = ovFind(bd.beamId, bd.spanIndex, 'positive')
    const posPhi = ovP?.phi ?? bd.positive.barsPhi
    const posN = ovP?.n ?? bd.positive.barsN

    // positivos: de apoio a apoio, com a ancoragem de cada ponta (issue #25) —
    // no apoio de extremidade a barra vai até a face externa menos o cobrimento,
    // reta se lb,nec cabe e com gancho se não cabe (§18.3.2.4.1); no apoio
    // interno passa lb,nec além do eixo. Acima de 12 m, emenda por traspasse (§9.5.2)
    const hookStart = k === 0
    const hookEnd = k === last
    const asEfPos = ovP ? posN * aPhi(posPhi) : bd.positive.asProvided || bd.positive.as
    const stPhiPos = stirrupPhiOf(bd)
    const yPos = coverBeam + stPhiPos + posPhi / 2
    const dPos = Math.max(h - yPos, 0.5 * h)
    const env = bd.shearEnv && bd.shearEnv.v.length > 0 ? bd.shearEnv.v : null
    /** cortante de cálculo junto a cada ponta do vão */
    const vAt = (side: 'start' | 'end'): number => {
      if (!env) return bd.shear.vd
      const nE = env.length
      return side === 'start'
        ? Math.max(env[0], env[Math.min(1, nE - 1)])
        : Math.max(env[nE - 1], env[Math.max(nE - 2, 0)])
    }
    const posEnd = (side: 'start' | 'end', anchor: BarAnchorage | undefined): BarEndAnchorage =>
      positiveEndAnchorage({
        extreme: side === 'start' ? hookStart : hookEnd,
        support: side === 'start' ? bd.supports?.start : bd.supports?.end,
        face: side === 'start' ? bd.shear.faceStart : bd.shear.faceEnd,
        phi: posPhi,
        asEf: asEfPos,
        // força a ancorar no apoio: RSd = (al/d)·Vd (§18.3.2.4-b)
        asCalc: supportTieForce(alOf(bd), dPos, vAt(side)) / fydV,
        asSpan: bd.positive.as,
        cover: coverBeam,
        coverNormal: coverBeam + stPhiPos,
        fyd: fydV,
        fyk,
        fctd: cp.fctd,
        h,
        yBar: yPos,
        // sem a envoltória não dá para saber se a ponta é livre: admite reação
        loaded: env ? vAt(side) > 0.1 * Math.max(bd.shear.vd, 1e-6) : true,
        legacyLeg: leg,
        override: anchor,
      })
    const ancS = posEnd('start', ovP?.anchorStart)
    const ancE = posEnd('end', ovP?.anchorEnd)
    // a barra acompanha a geometria do apoio (corte ao centímetro); na regra
    // sem apoio identificado, o corte arredonda a 5 cm
    const bound = (a: BarEndAnchorage) => a.support === 'extremo' || a.support === 'livre' || !!a.manual
    const geometric = bound(ancS) || bound(ancE)
    let posX0 = faceAt(bd, 'start') - ancS.embed
    let posX1 = L - faceAt(bd, 'end') + ancE.embed
    const hooksPos = ancS.hookLength + ancE.hookLength
    // (para baixo: a barra não pode passar do que cabe no apoio)
    const posLenAuto = geometric
      ? Math.floor((posX1 - posX0 + hooksPos) * 100 + 1e-6) / 100
      : round5(posX1 - posX0 + hooksPos)
    // comprimento de corte informado no editor (ao centímetro)
    const posLen = ovP?.length && ovP.length > 0 ? Math.round(ovP.length * 100) / 100 : posLenAuto
    {
      // o trecho reto que sobra do corte, centrado no que a ancoragem define
      const run = Math.max(posLen - hooksPos, 0.1)
      const midPos = (posX0 + posX1) / 2
      posX0 = midPos - run / 2
      posX1 = midPos + run / 2
    }
    return { ovP, posPhi, posN, asEfPos, ancS, ancE, geometric, hooksPos, posX0, posX1, posLen, posLenAuto }
  }

  // positivas contínuas (issue #63): a barra menor que o mínimo pedido é unida à
  // do vão vizinho quando as duas têm a mesma quantidade e bitola, sem ajuste
  // manual, e o conjunto cabe numa peça
  const stock = maxBarLengthOf(project.settings)
  const minBar = minBarLengthOf(project.settings)
  type PosGeom = ReturnType<typeof positiveOf>
  interface PosRun {
    from: number
    to: number
    x0: number
    x1: number
    length: number
  }
  const posPlans = new Map<string, { geoms: PosGeom[]; runs: PosRun[] }>()
  for (const [beamId, list] of spansByBeam) {
    const x = topPlans.get(beamId)!.x
    const geoms = list.map((bd, k) => positiveOf(bd, k, list.length - 1))
    const runs: PosRun[] = []
    const join = (r: PosRun, k: number): PosRun => {
      const a = geoms[r.from]
      const b = geoms[k]
      const x1 = x[k] - x[r.from] + b.posX1
      const raw = x1 - r.x0 + a.ancS.hookLength + b.ancE.hookLength
      const length = a.geometric || b.geometric ? Math.floor(raw * 100 + 1e-6) / 100 : round5(raw)
      return { from: r.from, to: k, x0: r.x0, x1, length }
    }
    geoms.forEach((g, k) => {
      const own: PosRun = { from: k, to: k, x0: g.posX0, x1: g.posX1, length: g.posLen }
      const prev = runs[runs.length - 1]
      const p = prev && geoms[prev.to]
      const same =
        p &&
        !p.ovP &&
        !g.ovP &&
        // ancoragem escolhida à mão no apoio entre os dois: a barra termina ali
        !p.ancE.manual &&
        !g.ancS.manual &&
        // fundo no mesmo nível: com alturas diferentes a barra reta não passa
        Math.abs(list[k].section.h - list[prev.to].section.h) < 1e-6 &&
        !list[k].inclined &&
        !list[prev.to].inclined &&
        g.posN > 0 &&
        p.posN === g.posN &&
        Math.abs(p.posPhi - g.posPhi) < 1e-9
      if (same && (prev.length < minBar - 1e-9 || own.length < minBar - 1e-9)) {
        const both = join(prev, k)
        if (both.length <= stock + 1e-9) {
          runs[runs.length - 1] = both
          return
        }
      }
      runs.push(own)
    })
    posPlans.set(beamId, { geoms, runs })
  }

  const beams: BeamDetailSpan[] = []
  /** N da positiva contínua, pelo vão em que ela foi gravada */
  const posOfRun = new Map<string, number>()
  const pendingRefs: { ref: BeamTopBar; plan: { pos: Map<TopBarGroup, { pos: number }> }; g: TopBarGroup }[] = []
  for (const bd of [...spansByBeam.values()].flat()) {
    const reps = levelsPerPlan.get(planOfBeam.get(bd.beamId) ?? '') ?? 1
    const { bw, h } = bd.section
    const L = bd.length
    // numeração por beamId: o mesmo NOME (V1) pode repetir em plantas distintas
    const group = bd.beamId
    const el = `Viga ${bd.beamName} vão ${bd.spanIndex + 1}`
    const leg = legOf(bd)
    const siblings = spansByBeam.get(bd.beamId)!
    /** posição deste vão na viga (0 = primeiro) */
    const k = siblings.indexOf(bd)
    const plan = topPlans.get(bd.beamId)!

    // ajustes do editor de armaduras (n/φ/passo manuais por posição)
    const ovOf = (slot: RebarOverride['slot']) => ovFind(bd.beamId, bd.spanIndex, slot)
    const manualNote = (asCalc: number, n: number, phi: number): string =>
      n * aPhi(phi) + 1e-12 < asCalc
        ? 'AJUSTE MANUAL — As efetivo MENOR que o calculado!'
        : 'ajuste manual do engenheiro'

    const posPlan = posPlans.get(bd.beamId)!
    const own = posPlan.geoms[k]
    const { ovP, posPhi, posN, asEfPos } = own
    const run = posPlan.runs.find((r) => k >= r.from && k <= r.to)!
    const joined = run.to > run.from
    /** a barra contínua é gravada no 1º vão; nos outros fica só a referência */
    const posShared = joined && run.from !== k
    const ancS = own.ancS
    const ancE = joined && !posShared ? posPlan.geoms[run.to].ancE : own.ancE
    const posLen = run.length
    const posLenAuto = joined ? run.length : own.posLenAuto
    const shift = plan.x[run.from] - plan.x[k]
    const posX0 = run.x0 + shift
    const posX1 = run.x1 + shift
    const spPos = planSplices(
      posLen,
      lbBasic(posPhi),
      lbOf(posPhi, bd.positive.as, asEfPos, false),
      posPhi,
      stock,
    )
    const posNotes: string[] = []
    const ancTxt = (a: BarEndAnchorage) =>
      a.kind === 'reta' ? 'reta' : `${HOOK_LABEL[a.kind]} (ponta ${Math.round(a.tail * 100)} cm)`
    if (ancS.kind !== 'reta' || ancE.kind !== 'reta') {
      posNotes.push(
        ancS.kind === ancE.kind && Math.abs(ancS.tail - ancE.tail) < 0.005
          ? `ancoragem: ${ancTxt(ancS)} nas duas pontas`
          : `ancoragem: ${ancTxt(ancS)} à esquerda, ${ancTxt(ancE)} à direita`,
      )
    }
    if (spPos.pieces > 1) {
      posNotes.push(
        `${spPos.pieces - 1} emenda(s) por traspasse l0t=${Math.round(spPos.lap * 100)} cm (§9.5.2)`,
      )
    }
    if (ovP?.length && ovP.length > 0) posNotes.push('comprimento de corte ajustado manualmente')
    if (ovP) posNotes.push(manualNote(bd.positive.as, posN, posPhi))
    if (joined) {
      posNotes.push(`barra contínua: vãos ${siblings[run.from].spanIndex + 1} a ${siblings[run.to].spanIndex + 1}`)
    } else if (posLen < minBar - 1e-9) {
      posNotes.push(
        `menor que o mínimo pedido (${String(minBar).replace('.', ',')} m): sem vão vizinho de mesma armadura e altura que caiba no comprimento máximo`,
      )
    }
    const posPos = posShared ? (posOfRun.get(`${bd.beamId}|${run.from}`) ?? 0) : pushItem(
      group,
      bd.beamId,
      posPhi,
      posN * spPos.pieces,
      spPos.pieces > 1 ? spPos.pieceLength : posLen,
      el,
      reps,
      posNotes.join(' · ') || undefined,
    )

    if (!posShared) posOfRun.set(`${bd.beamId}|${k}`, posPos)

    // negativas: UMA armadura por apoio, cortada de cada lado pelo DIAGRAMA
    // REAL daquele vão — x do momento nulo + al + lb,nec (§18.3.2.4); com ≥ 4
    // barras, metade escalona no ponto de 50% do momento. Apoio de EXTREMIDADE:
    // a barra entra só p/ o lado do vão e ANCORA no apoio com gancho. O plano
    // da viga inteira vem de `planTopBars`; aqui cada barra é gravada no vão
    // que guarda o registro, e os outros lados atendidos levam a referência.
    const x0Span = plan.x[k]
    const negOf = (slot: 'negLeft' | 'negRight'): BeamTopBar | null => {
      const isHome = (g: TopBarGroup) => g.home.span === k && g.home.slot === slot
      const g = plan.groups.find((x) => isHome(x) || x.refs.some((r) => r.span === k && r.slot === slot))
      if (!g) return null
      const nTot = g.n + (g.cut?.n ?? 0)
      const ownThrough = !!ovOf(slot)?.through
      if (!isHome(g)) {
        const home = siblings[g.home.span]
        const ref: BeamTopBar = {
          n: nTot,
          phi: g.phi,
          length: g.length,
          manual: g.manual || undefined,
          through: ownThrough || undefined,
          shared: true,
          home: { spanIndex: home.spanIndex, slot: g.home.slot },
        }
        // o N da posição só existe depois de a barra ser gravada no seu vão
        pendingRefs.push({ ref, plan, g })
        return ref
      }
      const asEf = nTot * aPhi(g.phi)
      const lbTop = lbTopBasic(bd, g.phi)
      const sp = planSplices(g.length, lbTop, requiredAnchorage(lbTop, g.asRequired, asEf, g.phi, false), g.phi, stock)
      const ancStart = g.edgeStart ? edgeTop(siblings[0], 'start', g.phi, g.asRequired, asEf) : undefined
      const ancEnd = g.edgeEnd
        ? edgeTop(siblings[siblings.length - 1], 'end', g.phi, g.asRequired, asEf)
        : undefined
      const baseNote = g.through
        ? g.supports.length > 1
          ? `negativo corrido: atende ${g.supports.length} apoios (continuidade)`
          : 'negativo prolongado pelo vão inteiro (continuidade entre apoios)'
        : g.edge
          ? 'negativo de extremidade: corte no momento nulo + al + lb, ancorado no apoio com gancho (§18.3.2.4/§9.4 — confira a entrada no pilar)'
          : g.byDiagram
            ? 'negativo: corte no momento nulo da envoltória + al + lb, de cada lado do apoio (§18.3.2.4)'
            : 'negativo: 0,25·ℓ + al de cada lado do apoio + ganchos — envoltória sem tração definida'
      const notes = (more?: string) =>
        [
          baseNote,
          more,
          sp.pieces > 1
            ? `${sp.pieces - 1} emenda(s) por traspasse l0t=${Math.round(sp.lap * 100)} cm (§9.5.2)`
            : undefined,
          g.manualLength ? 'comprimento de corte ajustado manualmente' : undefined,
          g.manual ? manualNote(g.asRequired, nTot, g.phi) : undefined,
        ]
          .filter(Boolean)
          .join(' · ')
      const pFull = pushItem(
        group,
        bd.beamId,
        g.phi,
        g.n * sp.pieces,
        sp.pieces > 1 ? sp.pieceLength : g.length,
        el,
        reps,
        notes(),
      )
      const pShort = g.cut
        ? pushItem(
            group,
            bd.beamId,
            g.phi,
            g.cut.n,
            g.cut.length,
            el,
            reps,
            notes('escalonada (corte a 50% do momento do apoio)'),
          )
        : undefined
      plan.pos.set(g, { pos: pFull, cut: pShort })
      const legMax = Math.max(g.legStart, g.legEnd)
      return {
        n: g.n,
        phi: g.phi,
        length: g.length,
        lengthAuto: g.lengthAuto,
        manual: g.manual || undefined,
        through: g.through || undefined,
        pos: pFull,
        leg: legMax > 0 ? legMax : undefined,
        edge: g.edge || undefined,
        cut: g.cut
          ? { n: g.cut.n, length: g.cut.length, pos: pShort, x0: g.cut.x0 - x0Span, x1: g.cut.x1 - x0Span }
          : undefined,
        x0: g.x0 - x0Span,
        x1: g.x1 - x0Span,
        legStart: g.legStart,
        legEnd: g.legEnd,
        splices: sp.pieces > 1 ? sp.pieces - 1 : undefined,
        spliceLap: sp.pieces > 1 ? sp.lap : undefined,
        anchorStart: ancStart,
        anchorEnd: ancEnd,
      }
    }
    const negLeft = negOf('negLeft')
    const negRight = negOf('negRight')

    // porta-estribos: 2 barras de montagem no trecho da face superior sem
    // negativas, traspassadas com elas (traspasse construtivo: 15φ ≥ 20 cm,
    // os mínimos do §9.5.2.2.1). Não entram em nenhuma verificação.
    const hg = plan.hangers.find((x) => x.span === k)
    let top: BeamDetailSpan['top'] = null
    if (hg) {
      const hp = hangerOf(bd)
      const lenAuto = round5(hg.x1 - hg.x0)
      const manualLen = hp.ov?.length && hp.ov.length > 0 ? Math.round(hp.ov.length * 100) / 100 : null
      const len = manualLen ?? lenAuto
      // comprimento informado: barra centrada no trecho sem negativas
      const hx0 = manualLen === null ? hg.x0 : hg.center - len / 2
      // emenda construtiva acima do comprimento da peça: 15φ ≥ 20 cm (§9.5.2.2.1)
      const hs = planSplices(len, 0, 0, hp.phi, stock)
      const hPos = pushItem(
        group,
        bd.beamId,
        hp.phi,
        hp.n * hs.pieces,
        hs.pieces > 1 ? hs.pieceLength : len,
        el,
        reps,
        ['porta-estribo (armadura de montagem, não entra no cálculo)', hs.pieces > 1 ? `${hs.pieces - 1} emenda(s) de ${Math.round(hs.lap * 100)} cm` : undefined, hp.ov ? 'ajuste manual do engenheiro' : undefined]
          .filter(Boolean)
          .join(' · '),
      )
      if (hPos > 0) {
        top = {
          n: hp.n,
          phi: hp.phi,
          length: len,
          lengthAuto: lenAuto,
          manual: hp.ov ? true : undefined,
          pos: hPos,
          x0: hx0 - x0Span,
          x1: hx0 + len - x0Span,
        }
      }
    }

    // estribos: bitola, ramos, passo e trechos junto aos apoios vêm do editor;
    // sem ajuste, o que o dimensionamento escolheu — bitola e trechos (um só,
    // ou as faixas da issue #38)
    const ovSt = ovOf('stirrup')
    const spacingMatch = /c\/ (\d+)/.exec(bd.shear.spec)
    // passo seguro para o vão inteiro: o menor que o dimensionamento adotou
    const spacingAuto = bd.shear.spacing ?? (spacingMatch ? Number(spacingMatch[1]) / 100 : 0.15)
    const stPhi = stirrupPhiOf(bd)
    const legs = Math.max(2, Math.round(ovSt?.legs ?? 2))
    const zoneOk = (z?: { length: number; spacing: number }) =>
      z && z.length > 0.01 && z.spacing > 0.01 ? z : undefined
    let zonesRaw: { length: number; spacing: number }[]
    let spacing: number
    const autoZones = bd.shear.zones
    if (!ovSt && autoZones && autoZones.length > 1) {
      zonesRaw = autoZones.map((z) => ({ length: z.length, spacing: z.spacing }))
      spacing = stirrupFieldsOf(zonesRaw).spacing
    } else {
      spacing = ovSt?.spacing ?? spacingAuto
      let zl = zoneOk(ovSt?.left)
      let zr = zoneOk(ovSt?.right)
      // os trechos de extremidade não podem cobrir o vão inteiro
      if ((zl?.length ?? 0) + (zr?.length ?? 0) > L - 0.1) {
        zl = undefined
        zr = undefined
      }
      zonesRaw = [
        ...(zl ? [{ length: zl.length, spacing: zl.spacing }] : []),
        { length: L - (zl?.length ?? 0) - (zr?.length ?? 0), spacing },
        ...(zr ? [{ length: zr.length, spacing: zr.spacing }] : []),
      ]
    }
    // estribos por posição: 2 ramos = 1 estribo; 4 ramos = 2 estribos
    const perPos = Math.ceil(legs / 2)
    const zones = zonesRaw.map((z, i) => ({
      ...z,
      count: Math.max(1, Math.ceil((z.length - (zonesRaw.length === 1 ? 0.1 : 0)) / z.spacing) + (i === 0 ? 1 : 0)) * perPos,
    }))
    const count = Math.max(2, zones.reduce((acc, z) => acc + z.count, 0))
    const stirrupUnit = round5(2 * (bw - 2 * coverBeam + (h - 2 * coverBeam)) + 0.15)
    const stNote = ovSt
      ? [
          'estribo ajustado manualmente',
          legs !== 2 ? `${legs} ramos` : '',
          zones.length > 1
            ? zones.map((z) => `${z.count} c/ ${Math.round(z.spacing * 100)} em ${Math.round(z.length * 100)} cm`).join(' + ')
            : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : zones.length > 1
        ? `por faixas: ${zones.map((z) => `${z.count} c/ ${Math.round(z.spacing * 100)} em ${Math.round(z.length * 100)} cm`).join(' + ')}`
        : undefined
    const stPos = pushItem(group, bd.beamId, stPhi, count, stirrupUnit, el, reps, stNote)

    beams.push({
      beamId: bd.beamId,
      beamName: bd.beamName,
      spanIndex: bd.spanIndex,
      length: L,
      section: bd.section,
      ...(bd.inclined
        ? {
            inclined: {
              planLength: bd.inclined.planLength,
              dzStart: bd.inclined.dzStart,
              dzEnd: bd.inclined.dzEnd,
              angleDeg: bd.inclined.angleDeg,
            },
          }
        : {}),
      positive: {
        n: posN,
        phi: posPhi,
        length: posLen,
        lengthAuto: posLenAuto,
        manual: ovP ? true : undefined,
        pos: posPos,
        legStart: ancS.hookLength > 0 ? ancS.hookLength : undefined,
        legEnd: ancE.hookLength > 0 ? ancE.hookLength : undefined,
        splices: spPos.pieces > 1 ? spPos.pieces - 1 : undefined,
        spliceLap: spPos.pieces > 1 ? spPos.lap : undefined,
        x0: posX0,
        x1: posX1,
        ...(joined ? { continuous: { from: siblings[run.from].spanIndex, to: siblings[run.to].spanIndex } } : {}),
        ...(posShared ? { shared: true } : {}),
        anchorStart: ancS,
        anchorEnd: ancE,
      },
      negLeft,
      negRight,
      top,
      stirrup: {
        phi: stPhi,
        spacing,
        count,
        unitLength: stirrupUnit,
        pos: stPos,
        legs: legs !== 2 ? legs : undefined,
        zones: zones.length > 1 ? zones : undefined,
        manual: ovSt ? true : undefined,
      },
    })
  }

  for (const { ref, plan, g } of pendingRefs) ref.pos = plan.pos.get(g)?.pos

  // ---------------------------------------------------------------- pilares
  const columns: ColumnDetailInfo[] = []
  const levelsSorted = [...project.levels].sort((a, b) => a.elevation - b.elevation)
  const idxOf = new Map(levelsSorted.map((l, i) => [l.id, i]))
  for (const cd of columnDesign) {
    const ov = useOverrides
      ? project.columnRebarOverrides?.find((o) => o.columnId === cd.columnId)
      : undefined
    const barsN = ov?.n ?? cd.barsN
    const barsPhi = ov?.phi ?? cd.barsPhi
    if (barsN <= 0 || barsPhi <= 0) continue
    const col = project.columns.find((c) => c.id === cd.columnId)
    if (!col) continue
    const iBase = idxOf.get(col.baseLevelId) ?? 0
    const iTop = idxOf.get(col.topLevelId) ?? levelsSorted.length - 1
    const storyHeights: number[] = []
    for (let i = iBase; i < iTop; i++) {
      storyHeights.push(levelsSorted[i + 1].elevation - levelsSorted[i].elevation)
    }
    // bitola longitudinal trocada no editor: o estribo acompanha a barra
    // adotada (NBR 6118 §18.4.3: φt ≥ φ/4 e passo ≤ 12φ), a menos que o
    // engenheiro também tenha informado o estribo
    const stAuto =
      cd.check && Math.abs(barsPhi - cd.barsPhi) > 1e-9 ? columnStirrups(cd.check.sec, barsPhi) : null
    const stirrupPhi = ov?.stirrupPhi ?? stAuto?.phi ?? cd.stirrupPhi
    const stirrupSpacing = ov?.stirrupSpacing ?? stAuto?.spacing ?? cd.stirrupSpacing
    const stFollows =
      !!stAuto &&
      ((ov?.stirrupPhi === undefined && Math.abs(stirrupPhi - cd.stirrupPhi) > 1e-9) ||
        (ov?.stirrupSpacing === undefined && Math.abs(stirrupSpacing - cd.stirrupSpacing) > 1e-9))
    // trecho junto aos nós com passo menor (acima e abaixo de cada pavimento)
    const joint =
      ov?.jointLength && ov.jointLength > 0.01 && ov.jointSpacing && ov.jointSpacing > 0.01
        ? { length: ov.jointLength, spacing: ov.jointSpacing }
        : null
    const lap = round5(basicAnchorage(barsPhi, fydV, fbdGood))
    const el = `Pilar ${cd.name}`
    const info = columnSectionInfo(col.section)
    // comprimento do estribo: contorno recuado do cobrimento + gancho
    let stirrupPerim: number
    if (info.kind === 'circle') {
      stirrupPerim = Math.PI * Math.max(info.bu - 2 * 0.025, 0.05)
    } else {
      const inset = insetRectilinear(info.polygon, 0.025)
      stirrupPerim = 0
      for (let i = 0; i < inset.length; i++) {
        const q = inset[(i + 1) % inset.length]
        stirrupPerim += Math.hypot(q.x - inset[i].x, q.y - inset[i].y)
      }
    }
    // pilar inclinado (issue #37): barras e estribos seguem o comprimento
    // REAL do tramo (altura ÷ cos θ); os estribos são perpendiculares ao eixo
    const axis = columnAxisInfo(col, project.levels)
    const storyLengths = axis.inclined ? storyHeights.map((h) => h * axis.lengthFactor) : storyHeights
    for (const hs of storyLengths) {
      pushItem(el, cd.columnId, barsPhi, barsN, round5(hs + lap), el, 1, ov?.n || ov?.phi ? 'ajuste manual do engenheiro' : undefined)
      const jl = joint ? Math.min(joint.length, hs / 2) : 0
      // sem trecho junto aos nós a contagem é a de sempre (altura / passo)
      const nStirrups = joint
        ? columnStirrupOffsets(hs, stirrupSpacing, joint.length, joint.spacing).length
        : Math.max(2, Math.ceil(hs / stirrupSpacing))
      const su = round5(stirrupPerim + 0.15)
      pushItem(
        el,
        cd.columnId,
        stirrupPhi,
        Math.max(2, nStirrups),
        su,
        el,
        1,
        joint
          ? `c/ ${Math.round(joint.spacing * 100)} em ${Math.round(jl * 100)} cm junto aos nós; c/ ${Math.round(stirrupSpacing * 100)} no restante`
          : ov?.stirrupPhi || ov?.stirrupSpacing
            ? 'estribo ajustado manualmente'
            : stFollows
              ? 'estribo acompanha a bitola adotada (§18.4.3)'
              : undefined,
      )
    }
    // posições das barras do arranjo adotado (se não couber, mantém as do programa)
    const positions =
      ov && cd.check ? (placeBars(cd.check.sec, barsN, barsPhi) ?? cd.barPositions) : cd.barPositions
    columns.push({
      columnId: cd.columnId,
      name: cd.name,
      section: cd.section,
      sectionLabel: info.label,
      barsN,
      barsPhi,
      barPositions: positions,
      stirrupPhi,
      stirrupSpacing,
      ...(joint ? { jointLength: joint.length, jointSpacing: joint.spacing } : {}),
      manual: ov ? true : undefined,
      storyHeights,
      ...(axis.inclined ? { storyLengths, inclinationDeg: axis.angleDeg } : {}),
      lapLength: lap,
    })
  }

  // ---------------------------------------------------------------- resumo
  const byPhiMap = new Map<number, number>()
  let totalKg = 0
  for (const it of items) {
    byPhiMap.set(it.phi, (byPhiMap.get(it.phi) ?? 0) + it.kg)
    totalKg += it.kg
  }
  const steel: SteelSummary = {
    items,
    byPhi: [...byPhiMap.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([phi, kg]) => ({ phi, kg })),
    totalKg,
    totalWithWaste: totalKg * 1.1,
  }

  // ------------------------------------------ verificação da armadura adotada
  const cover = coverFor(project.settings.caa)
  const ctx = {
    cover: cover.beam,
    fcd: cp.fcd,
    fyd: fydV,
    fywd: Math.min(fydV, 435_000),
    fctm: cp.fctm,
    alphaE: project.settings.steel.Es / cp.ecs,
    es: project.settings.steel.Es,
    caa: project.settings.caa,
  }
  const beamChecks: BeamRebarCheck[] = []
  for (const det of beams) {
    const bd = beamDesign.find((b) => b.beamId === det.beamId && b.spanIndex === det.spanIndex)
    if (!bd) continue
    const sv = beamService?.find((b) => b.beamId === det.beamId && b.spanIndex === det.spanIndex)
    beamChecks.push(checkBeamSpan(bd, det, sv, ctx))
  }
  const columnChecks: ColumnRebarCheck[] = []
  for (const det of columns) {
    const cd = columnDesign.find((c) => c.columnId === det.columnId)
    if (cd) columnChecks.push(checkColumn(cd, det))
  }

  return { beams, columns, steel, checks: { beams: beamChecks, columns: columnChecks } }
}
