import type { Project } from '../model/types'
import type { RetainingWallResult } from '../analysis/types'
import type { WallSectionDesign } from '../geotech/retainingWall'
import { A4, textWidth } from './pdf'
import { CW, Layout, MB, ML, MR, cm2, cmDim, fmt, mm } from './layout'

const STATUS_TXT: Record<'ok' | 'atencao' | 'falha', string> = {
  ok: 'OK',
  atencao: 'atenção',
  falha: 'FALHA',
}

const PASSIVE_TXT = {
  nao: 'não considerado',
  dente: 'só na altura do dente',
  total: 'em toda a altura enterrada',
} as const

const GOVERNS_TXT: Record<WallSectionDesign['governs'], string> = {
  flexao: 'flexão',
  minima: 'mínima',
  fissuracao: 'fissuração',
}

/** linha da tabela de dimensionamento de uma seção do muro */
function sectionRow(name: string, face: string, s: WallSectionDesign): string[] {
  return [
    name,
    face,
    fmt(s.md, 1),
    cm2(s.asCalc),
    cm2(s.asMin),
    `${s.spec} (${cm2(s.asProv)})`,
    GOVERNS_TXT[s.governs],
    `${fmt(s.vd, 1)} / ${fmt(s.vrd1, 1)}`,
    mm(s.wk),
    s.ok ? 'OK' : 'FALHA',
  ]
}

/**
 * Memória de cálculo dos muros de arrimo: dados, empuxos, quadro de forças,
 * estabilidade, tensões na base, dimensionamento do concreto e quadro de
 * ferros. Usada no memorial do edifício e no memorial avulso do muro.
 */
export function writeRetainingWalls(L: Layout, items: RetainingWallResult[]): void {
  L.para(
    'Muros de flexão calculados por metro. Empuxo no plano vertical pela extremidade do talão ' +
      '(Rankine): o solo sobre o talão trabalha com o muro. Estabilidade com valores característicos e ' +
      'fatores de segurança globais (NBR 11682: tombamento ≥ 2,0 e deslizamento ≥ 1,5); a sobrecarga ' +
      'entra no empuxo e não como peso estabilizante. Tensões na base pela NBR 6122 §7.6.2 (tensão máxima ≤ tensão admissível ' +
      'e pelo menos 2/3 da base comprimida). Concreto pela NBR 6118 com coeficiente de majoração 1,4: flexão (§17.2), ' +
      'armadura mínima (tab. 19.1), cortante sem estribos (§19.4.1) e fissuração na combinação ' +
      'frequente (§17.3.3.2).',
    7.8,
    'I',
    0.3,
  )
  for (const r of items) {
    const i = r.input
    const d = r.design
    L.h2(
      `${r.name} — H = ${fmt(i.hStem, 2)} m · base ${fmt(i.baseB, 2)} m · ${fmt(r.length, 2)} m de muro · ${STATUS_TXT[r.status]}`,
    )
    L.kv(
      [
        [
          'Geometria (cm)',
          `fuste ${cmDim(i.stemT)} × ${cmDim(i.hStem)} · base ${cmDim(i.baseB)} × ${cmDim(i.baseH)} (ponta ${cmDim(i.toe)} · talão ${cmDim(Math.max(d.heel, 0))})` +
            (i.key ? ` · dente ${cmDim(i.key.width)} × ${cmDim(i.key.depth)} a ${cmDim(i.key.x)} da ponta` : '') +
            (i.frontFill > 0 ? ` · terra na frente ${cmDim(i.frontFill)}` : ''),
        ],
        [
          'Terrapleno',
          `peso específico ${fmt(i.gammaSoil, 1)} kN/m³ · φ = ${fmt(i.phiDeg, 0)}° · inclinação ${fmt(i.betaDeg, 0)}° · sobrecarga ${fmt(i.q, 1)} kN/m²`,
        ],
        [
          'Empuxo',
          `${i.state === 'repouso' ? `em repouso, K0 = ${fmt(d.k0, 3)}` : `ativo, Ka = ${fmt(d.ka, 3)}`} · plano de ${fmt(d.planeHeight, 2)} m de altura`,
        ],
        [
          'Água',
          i.waterHeight > 1e-6
            ? `nível d'água a ${fmt(i.waterHeight, 2)} m da face inferior da base · solo saturado ${fmt(i.gammaSat, 1)} kN/m³ · subpressão ${fmt(d.uplift, 1)} kN/m`
            : 'sem pressão de água — drenagem obrigatória (barbacãs e colchão drenante)',
        ],
        [
          'Solo de apoio',
          `tensão admissível ${fmt(i.sigmaAdm, 0)} kPa · atrito base–solo ${fmt(i.mu, 2)} · passivo ${PASSIVE_TXT[i.passive]}` +
            (i.passive !== 'nao' ? ` (Kp = ${fmt(d.kp, 2)}, dividido por ${fmt(i.passiveReduction, 1)})` : ''),
        ],
      ],
      110,
    )
    L.table(
      [
        { t: 'Força (por metro)', w: 40 },
        { t: 'V (kN/m)', w: 14, align: 'r' },
        { t: 'H (kN/m)', w: 14, align: 'r' },
        { t: 'Braço (m)', w: 14, align: 'r' },
        { t: 'M na ponta (kN·m/m)', w: 22, align: 'r' },
      ],
      [
        ...d.forces.map((f) => [
          f.label,
          f.v !== 0 ? fmt(f.v, 1) : '—',
          f.h !== 0 ? fmt(f.h, 1) : '—',
          fmt(f.arm, 2),
          fmt(f.m, 1),
        ]),
        ['Soma', fmt(d.sumV, 1), fmt(d.eh, 1), '—', fmt(d.mResist - d.mOverturn, 1)],
      ],
    )
    L.para(
      'V positivo para baixo; H positivo empurrando o muro; momento positivo = estabilizante. ' +
        'Braço: distância horizontal à extremidade da ponta (forças verticais) ou altura acima da face ' +
        'inferior da base (forças horizontais).',
      7,
      'I',
      0.35,
    )
    const sem = d.bearing.semSobrecarga
    const com = d.bearing.comSobrecarga
    L.table(
      [
        { t: 'Verificação', w: 26 },
        { t: 'Cálculo', w: 58 },
        { t: 'Limite', w: 18, align: 'c' },
        { t: 'Situação', w: 14, align: 'c' },
      ],
      [
        [
          'Tombamento',
          `FS = ${fmt(d.mResist, 1)} / ${fmt(d.mOverturn, 1)} = ${fmt(d.fsOverturn, 2)}`,
          `≥ ${fmt(i.fsOverturnMin, 2)}`,
          d.fsOverturn >= i.fsOverturnMin ? 'OK' : 'FALHA',
        ],
        [
          'Deslizamento',
          `FS = (${fmt(i.mu, 2)} × ${fmt(d.sumV, 1)} + ${fmt(d.passiveUsed, 1)}) / ${fmt(d.eh, 1)} = ${fmt(d.fsSliding, 2)}`,
          `≥ ${fmt(i.fsSlidingMin, 2)}`,
          d.fsSliding >= i.fsSlidingMin ? 'OK' : 'FALHA',
        ],
        [
          'Tensão na base',
          `sem q no talão ${fmt(sem.sigmaToe, 0)} / ${fmt(sem.sigmaHeel, 0)} kPa · com q ${fmt(com.sigmaToe, 0)} / ${fmt(com.sigmaHeel, 0)} kPa · e = ${cmDim(Math.max(Math.abs(sem.e), Math.abs(com.e)))} cm`,
          `≤ ${fmt(i.sigmaAdm, 0)} kPa`,
          d.sigmaMax <= i.sigmaAdm ? 'OK' : 'FALHA',
        ],
        [
          'Base comprimida',
          `${fmt(d.contactRatio * 100, 0)}% da largura · terço central: e ≤ ${cmDim(i.baseB / 6)} cm`,
          '≥ 67%',
          d.contactRatio >= 2 / 3 ? (d.insideKern ? 'OK' : 'atenção') : 'FALHA',
        ],
      ],
    )
    // diagrama do empuxo horizontal ao longo da altura do plano
    const dg = d.thrust.diagram
    L.plot({
      title: `${r.name} — pressão horizontal no plano do talão`,
      unit: 'kPa',
      x: dg.map((p) => p.z),
      max: dg.map((p) => p.soil + p.surcharge + p.water),
      min: dg.map(() => 0),
      note: `profundidade a partir do terrapleno, m · Eh = ${fmt(d.eh, 1)} kN/m (solo ${fmt(d.thrust.soil.h, 1)} · sobrecarga ${fmt(d.thrust.surcharge.h, 1)} · água ${fmt(d.thrust.water.h, 1)})`,
      height: 70,
    })
    L.table(
      [
        { t: 'Peça', w: 12 },
        { t: 'Face tracionada', w: 20 },
        { t: 'Md (kN·m/m)', w: 14, align: 'r' },
        { t: 'As calc', w: 11, align: 'r' },
        { t: 'As mín', w: 11, align: 'r' },
        { t: 'Adotado (cm²/m)', w: 26 },
        { t: 'Governa', w: 13 },
        { t: 'VSd / VRd1', w: 17, align: 'r' },
        { t: 'wk (mm)', w: 10, align: 'r' },
        { t: 'Sit.', w: 9, align: 'c' },
      ],
      [
        sectionRow('Fuste', 'do terrapleno', d.stem),
        sectionRow('Talão', 'superior', d.heelDesign),
        sectionRow('Ponta', 'inferior', d.toeDesign),
        ...(d.keyDesign ? [sectionRow('Dente', 'da frente', d.keyDesign)] : []),
      ],
      7,
    )
    L.para(
      `Distribuição: fuste ${d.stemDist.spec} (face do terrapleno) e ${d.stemFront.spec} nas duas direções da face externa; ` +
        `base ${d.baseTopDist.spec} em cima e ${d.baseBottomDist.spec} embaixo. Limite de wk: ${mm(i.wkLimit)} mm. ` +
        `Ancoragem da armadura do fuste na base: ${cmDim(r.anchorage.available)} cm disponíveis para ${cmDim(r.anchorage.needed)} cm necessários.`,
      7.6,
      'R',
      0.2,
    )
    L.table(
      [
        { t: 'Pos.', w: 8 },
        { t: 'Onde', w: 50 },
        { t: 'φ (mm)', w: 10, align: 'r' },
        { t: 'Passo (cm)', w: 12, align: 'r' },
        { t: 'Quant.', w: 10, align: 'r' },
        { t: 'Comp. (cm)', w: 12, align: 'r' },
        { t: 'Peso (kg)', w: 12, align: 'r' },
      ],
      [
        ...r.bars.map((b) => [
          `N${b.pos}`,
          b.label,
          fmt(b.phi * 1000, Number.isInteger(Math.round(b.phi * 10000) / 10) ? 0 : 1),
          b.spacing ? cmDim(b.spacing) : '—',
          String(b.n),
          cmDim(b.unitLength),
          fmt(b.kg, 1),
        ]),
        ['', `Total — concreto ${fmt(r.concrete, 2)} m³ · fôrma ${fmt(r.formwork, 1)} m²`, '', '', '', '', fmt(r.steelKg, 1)],
      ],
      7,
    )
    for (const n of r.notes) L.para(`• ${n}`, 7.6, 'R', 0.2)
    L.vspace(4)
  }
  L.para(
    'Não verificados pelo programa: estabilidade global do talude (ruptura passando por baixo do muro), ' +
      'recalques, ação sísmica e juntas. Os parâmetros do solo devem vir de investigação geotécnica (NBR 6122 / NBR 11682).',
    7.8,
    'I',
    0.3,
  )
}

/** memorial avulso dos muros de arrimo — não depende da análise do pórtico */
export function buildRetainingWallPdf(
  project: Project,
  items: RetainingWallResult[],
  opts: { generatedAt: string; appVersion?: string },
): Uint8Array {
  const L = new Layout()
  const version = opts.appVersion ?? ''
  L.vspace(6)
  L.doc.text(ML, L.y - 16, 'Memorial de Cálculo — Muros de Arrimo', 17, 'B', 0)
  L.y -= 24
  L.doc.text(ML, L.y - 10, project.name, 11.5, 'R', 0.15)
  L.y -= 18
  L.doc.line(ML, L.y, ML + CW, L.y, 1.2, 0.2)
  L.y -= 10
  const st = project.settings
  L.kv(
    [
      ['Autor / responsável', project.author || '—'],
      ['Cidade', project.city || '—'],
      ['Gerado em', `${opts.generatedAt}${version ? ` · HyperFrame v${version}` : ''}`],
      [
        'Materiais',
        `concreto C${fmt(st.concrete.fck / 1000, 0)} · aço fyk = ${fmt(st.steel.fyk / 1000, 0)} MPa · classe de agressividade ${st.caa}`,
      ],
      ['Normas aplicadas', 'NBR 6118:2023 · NBR 6122:2019 · NBR 11682:2009'],
    ],
    150,
  )
  L.h1('Muros de arrimo')
  writeRetainingWalls(L, items)
  L.doc.forEachPage((i, total) => {
    if (i > 0) {
      L.doc.text(ML, A4.height - 34, project.name, 7.5, 'R', 0.4)
      const right = 'Muros de arrimo'
      L.doc.text(A4.width - MR - textWidth(right, 7.5, 'R'), A4.height - 34, right, 7.5, 'R', 0.4)
      L.doc.line(ML, A4.height - 40, A4.width - MR, A4.height - 40, 0.5, 0.75)
    }
    L.doc.line(ML, MB - 14, A4.width - MR, MB - 14, 0.5, 0.75)
    L.doc.text(
      ML,
      MB - 24,
      `HyperFrame${version ? ` v${version}` : ''} — os resultados não substituem o engenheiro responsável`,
      7,
      'R',
      0.45,
    )
    const pg = `página ${i + 1} de ${total}`
    L.doc.text(A4.width - MR - textWidth(pg, 7, 'R'), MB - 24, pg, 7, 'R', 0.45)
  })
  return L.doc.build()
}
