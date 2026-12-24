import { barPhisOf } from '../model/rebarSettings'
import { columnAxisInfo } from '../model/columnAxis'
import type { Project } from '../model/types'
import type {
  AnalysisModel,
  CaseId,
  CaseResult,
  ColumnDesignResult,
  LoadCombo,
} from '../analysis/types'
import { concreteProps, coverFor, fyd as fydOf } from '../nbr/nbr6118/materials'
import { columnSectionInfo } from '../model/columnSection'
import {
  designColumnSection,
  minimumMoment,
  slenderness,
  type ColumnDemandPoint,
  type ColumnSectionDef,
} from '../nbr/nbr6118/columnDesign'
import { designWallColumn, type WallColumnOutput } from '../nbr/nbr6118/wallColumn'

/**
 * Dimensionamento de todos os pilares: para cada tramo e combinação ELU,
 * monta a solicitação (Nd, Mu, Mv) já com momentos mínimos (§11.3.3.4.3) e
 * efeitos locais de 2ª ordem (pilar-padrão, §15.8.3.3.2); reduz ao conjunto
 * governante e dimensiona a flexo-compressão oblíqua.
 */
export function runColumnDesign(
  project: Project,
  model: AnalysisModel,
  combos: LoadCombo[],
  casesElu: Partial<Record<CaseId, CaseResult>>,
): ColumnDesignResult[] {
  const cp = concreteProps(
    project.settings.concrete.fck,
    project.settings.concrete.aggregate,
    project.settings.concrete.gammaC,
  )
  const fydV = fydOf(project.settings.steel)
  const cover = coverFor(project.settings.caa).column
  const eluCombos = combos.filter((c) => c.type === 'ELU')
  const out: ColumnDesignResult[] = []

  for (const col of project.columns) {
    const memberIds: number[] = []
    model.members.forEach((m, mi) => {
      if (m.ref.kind === 'column' && m.ref.sourceId === col.id) memberIds.push(mi)
    })
    if (memberIds.length === 0) continue

    const info = columnSectionInfo(col.section)
    const ac = info.A
    const colPhis = barPhisOf(project.settings, 'columns')
    const sec: ColumnSectionDef = {
      bw: info.bu,
      h: info.bv,
      cover,
      fcd: cp.fcd,
      fyd: fydV,
      es: project.settings.steel.Es,
      shape: info.kind,
      polygon: info.polygon,
      ac: info.A,
      minDim: info.minDim,
      stirrupPhi: project.settings.rebar?.columnStirrup,
    }
    // raios de giração por direção (esbeltez)
    const iU = Math.sqrt(info.Iu / info.A)
    const iV = Math.sqrt(info.Iv / info.A)

    interface RawDemand extends ColumnDemandPoint {
      lambdaU: number
      lambdaV: number
      needsRigorous: boolean
    }
    const raw: RawDemand[] = []
    let ndMax = 0
    // pilar inclinado: Nd (compressão +) na base e no topo de cada tramo, por combinação
    const axis = columnAxisInfo(col, project.levels)
    const nEnds = new Map<string, Map<number, { n0: number; nL: number }>>()

    // tramo dividido por viga inclinada (issue #37): cada parte entra com os
    // seus momentos de extremidade, mas o comprimento de flambagem é o do
    // tramo inteiro — a viga em cota intermediária não é contada como travamento
    const tramoLen = new Map<number, number>()
    for (const mi of memberIds) {
      const m = model.members[mi]
      tramoLen.set(m.ref.spanIndex, (tramoLen.get(m.ref.spanIndex) ?? 0) + m.length)
    }
    for (const mi of memberIds) {
      const member = model.members[mi]
      const le = member.ref.parts ? tramoLen.get(member.ref.spanIndex)! : member.length
      for (const combo of eluCombos) {
        // superpõe extremidades (estação 0 = base, última = topo)
        let n0 = 0
        let nL = 0
        let mz0 = 0
        let mzL = 0
        let my0 = 0
        let myL = 0
        for (const [caseId, factor] of Object.entries(combo.factors)) {
          const cr = casesElu[caseId as CaseId]
          if (!cr) continue
          const d = cr.memberDiagrams[mi]
          const last = d.x.length - 1
          n0 += factor * d.N[0]
          nL += factor * d.N[last]
          mz0 += factor * d.Mz[0]
          mzL += factor * d.Mz[last]
          my0 += factor * d.My[0]
          myL += factor * d.My[last]
        }
        if (axis.inclined && member.ref.spanIndex >= 0) {
          const byTramo = nEnds.get(combo.label) ?? new Map<number, { n0: number; nL: number }>()
          byTramo.set(member.ref.spanIndex, { n0: -n0, nL: -nL })
          nEnds.set(combo.label, byTramo)
        }
        const nd = Math.max(-n0, -nL, 0) // compressão +
        if (nd < 1e-6) continue
        ndMax = Math.max(ndMax, nd)

        // direção V: momentos Mz (gradiente ao longo de h)
        const mdV = directionMoment(nd, info.bv, iV, le, ac, cp.fcd, mz0, mzL)
        // direção U: momentos My (gradiente ao longo de bw)
        const mdU = directionMoment(nd, info.bu, iU, le, ac, cp.fcd, my0, myL)

        raw.push({
          label: combo.label,
          nd,
          mu: mdU.md,
          mv: mdV.md,
          lambdaU: mdU.lambda,
          lambdaV: mdV.lambda,
          needsRigorous: mdU.needsRigorous || mdV.needsRigorous,
        })
      }
    }

    if (raw.length === 0) continue

    const demands = selectColumnDemands(raw, info.kind !== 'L')
    const lambdaU = Math.max(...raw.map((d) => d.lambdaU))
    const lambdaV = Math.max(...raw.map((d) => d.lambdaV))
    const needsRigorous = raw.some((d) => d.needsRigorous)

    const asMin = Math.max((0.15 * ndMax) / fydV, 0.004 * ac)

    // ---- pilar-parede (§15.9): maior dimensão > 5× a espessura ----
    const isWallRect = info.kind === 'rect' && Math.max(info.bu, info.bv) / info.minDim > 5
    const leMax = Math.max(...memberIds.map((mi) => model.members[mi].length))
    let wall: WallColumnOutput | null = null
    if (isWallRect) {
      const longU = info.bu >= info.bv
      for (const d of demands) {
        const cand = designWallColumn({
          length: Math.max(info.bu, info.bv),
          thickness: info.minDim,
          le: leMax,
          nd: d.nd,
          mStrong: longU ? d.mu : d.mv,
          mWeak: longU ? d.mv : d.mu,
          cover,
          fcd: cp.fcd,
          fyd: fydV,
          es: project.settings.steel.Es,
          phis: colPhis,
          stirrupPhi: project.settings.rebar?.columnStirrup,
        })
        if (!wall || cand.asTotal > wall.asTotal) wall = cand
      }
    }

    const design = designColumnSection(sec, demands, Math.max(asMin, wall?.asTotal ?? 0), colPhis)

    const worst = demands.reduce((b, d) => (d.nd > b.nd ? d : b), demands[0])
    const notes = [...design.notes]
    if (wall) notes.push(...wall.notes)
    if (info.kind === 'L' && col.section.shape === 'L') {
      const legRatio = Math.max(
        col.section.b / col.section.th,
        col.section.h / col.section.tb,
      )
      if (legRatio > 5) {
        notes.push(
          'Núcleo em L com aba > 5× a espessura — verificação de lâminas (§15.9) aproximada não aplicada a seções L; conferir as abas como paredes isoladas.',
        )
      }
    }
    if (needsRigorous) {
      notes.push('λ > 90 — o pilar exige método rigoroso de 2ª ordem (fora do escopo v0.2).')
    }

    // ---- pilar inclinado (issue #37): empuxo horizontal nos níveis ----
    // A normal corre pelo eixo inclinado. Onde ela muda de valor (o pavimento
    // descarrega no pilar) ou termina (base, topo), sobra a componente
    // horizontal ΔN·sen θ, que o pavimento (laje e vigas, como tirante ou
    // escora) ou a fundação têm de equilibrar. O pórtico já a considera — o
    // diafragma a leva aos demais pilares; aqui ela é mostrada para o
    // engenheiro conferir a ligação. Tirante: As = Hd/fyd (tração simples).
    let inclination: ColumnDesignResult['inclination']
    if (axis.inclined) {
      const sin = axis.run / axis.length
      const levelsSorted = [...project.levels].sort((a, b) => a.elevation - b.elevation)
      const kBase = Math.max(levelsSorted.findIndex((l) => l.id === col.baseLevelId), 0)
      const nTramos = Math.max(...[...nEnds.values()].flatMap((m) => [...m.keys()]), -1) + 1
      const thrusts: NonNullable<ColumnDesignResult['inclination']>['thrusts'] = []
      for (let k = 0; k <= nTramos; k++) {
        // nível k: topo do tramo k−1 e base do tramo k
        let best: { dN: number; combo: string } | null = null
        for (const [label, byTramo] of nEnds) {
          const below = k > 0 ? (byTramo.get(k - 1)?.nL ?? 0) : 0
          const above = k < nTramos ? (byTramo.get(k)?.n0 ?? 0) : 0
          // o que o nível entrega ao pilar: normal que desce menos a que chega de cima
          const dN = k === 0 ? above : below - above
          if (!best || Math.abs(dN) > Math.abs(best.dN)) best = { dN, combo: label }
        }
        if (!best || Math.abs(best.dN) < 0.05) continue
        const lv = levelsSorted[kBase + k]
        const hd = Math.abs(best.dN) * sin
        thrusts.push({
          levelIndex: kBase + k,
          levelName: lv?.name ?? '?',
          where: k === 0 ? 'base' : k === nTramos ? 'topo' : 'pavimento',
          dNd: best.dN,
          hd,
          // compressão que nasce no nível empurra o pavimento para o lado do
          // topo; na base a reação empurra a fundação para o lado oposto
          sense: (k === 0 ? -1 : 1) * (best.dN >= 0 ? 1 : -1) === 1 ? 1 : -1,
          asTie: hd / fydV,
          combo: best.combo,
        })
      }
      inclination = {
        angleDeg: axis.angleDeg,
        run: axis.run,
        dirDeg: (Math.atan2(col.topOffset!.y, col.topOffset!.x) * 180) / Math.PI,
        length: axis.length,
        thrusts,
      }
      const worst = thrusts.filter((t) => t.where !== 'base').sort((a, b) => b.hd - a.hd)[0]
      const f1 = (v: number) => v.toFixed(1).replace('.', ',')
      const atBase = thrusts.find((t) => t.where === 'base')
      notes.push(
        `Pilar inclinado ${f1(axis.angleDeg)}° com a vertical (comprimento real ${axis.length.toFixed(2).replace('.', ',')} m): esforços, esbeltez e armadura nos eixos da barra inclinada.` +
          (worst
            ? ` Empuxo horizontal de até ${f1(worst.hd)} kN no nível ${worst.levelName} (ΔNd·sen θ) — o pavimento precisa equilibrá-lo; como tirante isolado pediria As = Hd/fyd = ${(worst.asTie * 1e4).toFixed(2).replace('.', ',')} cm².`
            : '') +
          (atBase
            ? ` Na base, a fundação recebe ${f1(atBase.hd)} kN na horizontal — confira a sapata ou o bloco (essa força não entra no dimensionamento deles).`
            : ''),
      )
    }

    let status: ColumnDesignResult['status'] = 'ok'
    if (!design.ok || (wall && !wall.ok)) status = 'falha'
    else if (
      needsRigorous ||
      design.utilization > 0.9 ||
      design.rho > 0.03 ||
      (wall && (wall.needsRigorous || wall.tensionEdge))
    )
      status = 'atencao'

    out.push({
      columnId: col.id,
      name: col.name,
      section: col.section,
      sectionLabel: info.label,
      nd: worst.nd,
      mdU: worst.mu,
      mdV: worst.mv,
      nu: worst.nd / (ac * cp.fcd),
      lambdaU,
      lambdaV,
      needsRigorous,
      as: design.arrangement?.as ?? 0,
      rho: design.rho,
      bars: design.arrangement?.spec ?? '—',
      barsN: design.arrangement?.n ?? 0,
      barsPhi: design.arrangement?.phi ?? 0,
      barPositions: design.arrangement?.positions ?? [],
      stirrupSpec: design.stirrups.spec,
      stirrupPhi: design.stirrups.phi,
      stirrupSpacing: design.stirrups.spacing,
      utilization: design.utilization,
      governing: design.governing,
      status,
      notes,
      ...(inclination ? { inclination } : {}),
      check: { sec, demands, asMin: Math.max(asMin, wall?.asTotal ?? 0) },
      wall: wall
        ? {
            length: Math.max(info.bu, info.bv),
            thickness: info.minDim,
            laminas: wall.laminas.length,
            lambdaMax: wall.lambdaMax,
            vSpec: wall.vSpec,
            hSpec: wall.hSpec,
            asTotal: wall.asTotal,
            tensionEdge: wall.tensionEdge,
          }
        : undefined,
    })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true }))
}


/**
 * Solicitações que o dimensionamento do pilar precisa verificar.
 *
 * TODAS as combinações × tramos têm de ser atendidas (NBR 6118 §11.8.2 e
 * NBR 8681 §4.3.3 — a segurança é verificada para cada combinação última).
 * Para não integrar a seção centenas de vezes, saem só as solicitações
 * DOMINADAS: as que têm outra com a mesma normal (degraus de 25 kN, os mesmos
 * da curva de interação) e momentos maiores ou iguais nas duas direções — a
 * utilização dessas nunca é a maior. A dominância vale para seções com dois
 * eixos de simetria (retangular e circular), em que a utilização cresce com
 * cada momento; `symmetric = false` (seção em L) mantém todas.
 *
 * Até a 0.2.76 entravam só sete escolhas (maior Nd, menor Nd, maior Mu, maior
 * Mv…). Num empate de momento entre duas combinações, a de menor normal — a
 * pior abaixo do ponto balanceado — podia ficar de fora, e a utilização saía
 * menor que a real. As sete continuam na frente: são as que mais reprovam um
 * arranjo insuficiente, e a busca descarta o arranjo cedo.
 */
export function selectColumnDemands<T extends ColumnDemandPoint>(raw: T[], symmetric: boolean): T[] {
  if (raw.length === 0) return []
  const keyOf = (d: T) => `${d.label}|${d.nd.toFixed(1)}|${d.mu.toFixed(1)}|${d.mv.toFixed(1)}`
  const pick = (score: (d: T) => number): T => raw.reduce((best, d) => (score(d) > score(best) ? d : best), raw[0])
  const governing = new Map<string, T>()
  for (const d of [
    pick((x) => x.nd),
    pick((x) => -x.nd),
    pick((x) => x.mu),
    pick((x) => x.mv),
    pick((x) => x.mu + x.mv),
    pick((x) => x.mu / (x.nd + 1)),
    pick((x) => x.mv / (x.nd + 1)),
  ]) {
    governing.set(keyOf(d), d)
  }
  const byN = new Map<number, T[]>()
  for (const d of raw) {
    const k = Math.round(d.nd / 25)
    const list = byN.get(k)
    if (list) list.push(d)
    else byN.set(k, [d])
  }
  for (const list of byN.values()) {
    list.forEach((d, i) => {
      const dominated =
        symmetric &&
        list.some((o, j) => j !== i && o.mu >= d.mu && o.mv >= d.mv && (o.mu > d.mu || o.mv > d.mv || j < i))
      if (!dominated) governing.set(keyOf(d), d)
    })
  }
  return [...governing.values()]
}

/** momento de cálculo por direção com mínimo + 2ª ordem local */
function directionMoment(
  nd: number,
  hDir: number,
  iDir: number,
  le: number,
  ac: number,
  fcd: number,
  mEnd0: number,
  mEndL: number,
): { md: number; lambda: number; needsRigorous: boolean } {
  const abs0 = Math.abs(mEnd0)
  const absL = Math.abs(mEndL)
  const maRaw = Math.max(abs0, absL)
  const mbRaw = Math.min(abs0, absL)
  // sinal relativo p/ αb (curvatura simples → mesmo sinal de flexão nas pontas
  // significa curvatura reversa no tramo; convenção: ratio = -m2/m1 do pilar
  // biapoiado → usamos sinais dos momentos de extremidade diretamente)
  // diagrama interno sem troca de sinal ⇒ curvatura simples ⇒ MB/MA > 0 (norma)
  const sameSign = mEnd0 * mEndL >= 0
  const mMin = minimumMoment(nd, hDir)
  const m1dA = Math.max(maRaw, mMin)
  const mbSigned = maRaw <= mMin ? m1dA : (sameSign ? 1 : -1) * mbRaw
  const sl = slenderness({
    le,
    hDir,
    i: iDir,
    nd,
    ac,
    fcd,
    ma: m1dA,
    mb: mbSigned,
  })
  const md = Math.max(m1dA, sl.alphaB * m1dA + sl.m2)
  return { md, lambda: sl.lambda, needsRigorous: sl.needsRigorous }
}
