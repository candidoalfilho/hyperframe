import {
  Fragment,
  useMemo,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import {
  CONCRETE_CLASSES,
  COVER_BY_CAA,
  buildMemorialPdf,
  comboReactions,
  polygonArea,
  type AnalysisResults,
  type BeamSpanDesign,
  type GammaZResult,
  type Project,
  type Reaction,
  type SlabDesignOutput,
  type FireStatus,
} from '@hyperframe/engine'
import { selectedRefs, useStore, type ResultsTab } from '../store'
import { exportFile } from '../io/fileio'
import { cm, cm2, fmt, fmtCmDim, ROMAN } from './format'
import LatticeSlabsResults from './LatticeResults'
import { LatticeSteelListView, latticePlanLists } from './LatticeSteelList'
import SlabLoadsResults from './SlabLoadsResults'
import SteelSchedule from './SteelSchedule'
import LoadPathTab from './LoadPathTab'
import MemorialDialog from './MemorialDialog'
import { panelHeightFromPointer, readPanelHeight, writePanelHeight } from './panelHeight'
import { getUiZoom } from '../ui/zoom'
import { IconClose, IconPrint } from '../components/Icons'
import PranchasPanel from '../drawings/PranchasPanel'
import { RetainingWallsTab } from './RetainingWall'

// ---------------------------------------------------------------------------
// helpers compartilhados do painel
// ---------------------------------------------------------------------------

const TABS: [ResultsTab, string][] = [
  ['estabilidade', 'Estabilidade'],
  ['vigas', 'Vigas'],
  ['pilares', 'Pilares'],
  ['lajes', 'Lajes'],
  ['escadas', 'Escadas'],
  ['reservatorios', 'Reservatórios'],
  ['fundacoes', 'Fundações'],
  ['alvenaria', 'Alvenaria'],
  ['muros', 'Muros de arrimo'],
  ['incendio', 'Incêndio'],
  ['cargas', 'Caminho das cargas'],
  ['reacoes', 'Reações'],
  ['quantitativos', 'Quantitativos'],
  ['pranchas', 'Pranchas'],
  ['relatorio', 'Relatório'],
]

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        fontSize: 11,
        fontWeight: 700,
        textTransform: 'uppercase',
        letterSpacing: 0.8,
        color: 'var(--text-dim)',
        margin: '16px 0 8px',
      }}
    >
      {children}
    </div>
  )
}

function Footnote({ children }: { children: ReactNode }) {
  return (
    <div className="faint" style={{ fontSize: 11, margin: '12px 0 4px', lineHeight: 1.5 }}>
      {children}
    </div>
  )
}

function Empty({ text }: { text: string }) {
  return (
    <div className="faint" style={{ padding: '8px 0', fontSize: 12 }}>
      {text}
    </div>
  )
}

function StatusChip({ s }: { s: 'ok' | 'atencao' | 'falha' }) {
  if (s === 'ok') return <span className="chip ok">OK</span>
  if (s === 'atencao') return <span className="chip warn">Atenção</span>
  return <span className="chip err">Falha</span>
}

const STATUS_TEXT: Record<'ok' | 'atencao' | 'falha', string> = {
  ok: 'OK',
  atencao: 'Atenção',
  falha: 'FALHA',
}

const GAMMAZ_TEXT: Record<GammaZResult['classification'], string> = {
  'nos-fixos': 'Nós fixos (γz ≤ 1,10)',
  'nos-moveis': 'Nós móveis — majorar esforços horizontais por γz',
  invalido: 'γz > 1,30 — estrutura instável/rever',
}

function GammaZChip({ c }: { c: GammaZResult['classification'] }) {
  const cls = c === 'nos-fixos' ? 'chip ok' : c === 'nos-moveis' ? 'chip warn' : 'chip err'
  return <span className={cls}>{GAMMAZ_TEXT[c]}</span>
}

/** ordena por nome em ordem natural pt-BR (P1, P2, … P10) */
function byName<T extends { name: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true }))
}

/** φ em m → rótulo em mm ("8", "12,5") */
function fmtPhi(phiM: number): string {
  const mm = Math.round(phiM * 10000) / 10
  return fmt(mm, Number.isInteger(mm) ? 0 : 1)
}

/** utilização em % → cor do texto */
function utilColor(pct: number): string {
  return pct <= 80 ? 'var(--ok)' : pct <= 100 ? 'var(--warn)' : 'var(--err)'
}

/** armaduras negativas de laje (só onde há engaste) */
function slabNegatives(d: SlabDesignOutput): string {
  const parts: string[] = []
  if (d.dirA.mSupportD > 0) parts.push(`A: ${d.dirA.supportSpec}`)
  if (d.dirB.mSupportD > 0) parts.push(`B: ${d.dirB.supportSpec}`)
  return parts.length > 0 ? parts.join(' · ') : '—'
}

/** condição de apoio das faixas ("A: 2 engastes · B: 1") */
function slabSupports(d: SlabDesignOutput): string {
  const a = d.dirA.fixedEnds
  const b = d.dirB.fixedEnds
  if (d.dirA.support || d.dirB.support) {
    const txt = (r: SlabDesignOutput['dirA']) =>
      r.support === 'balanco' ? 'balanço' : r.support === 'livre' ? 'livre' : String(r.fixedEnds)
    return `A: ${txt(d.dirA)} · B: ${txt(d.dirB)}`
  }
  return `A: ${a} ${a === 1 ? 'engaste' : 'engastes'} · B: ${b}`
}

/** Md da faixa: no vão ou, em balanço, no apoio (negativo) */
function slabMoment(r: SlabDesignOutput['dirA']): string {
  return r.support === 'balanco' ? `−${fmt(r.mSupportD, 1)} (apoio)` : fmt(r.mSpanD, 1)
}

/** agrupa vãos por viga, em ordem natural (V1, V2, … V10) */
function beamGroups(results: AnalysisResults): [string, BeamSpanDesign[]][] {
  const map = new Map<string, BeamSpanDesign[]>()
  for (const d of results.beamDesign) {
    const arr = map.get(d.beamName)
    if (arr) arr.push(d)
    else map.set(d.beamName, [d])
  }
  const groups = [...map.entries()]
  groups.sort((a, b) => a[0].localeCompare(b[0], 'pt-BR', { numeric: true }))
  for (const [, spans] of groups) spans.sort((x, y) => x.spanIndex - y.spanIndex)
  return groups
}

// ---------------------------------------------------------------------------
// aba: estabilidade
// ---------------------------------------------------------------------------

const RULE_TEXT: Record<string, string> = {
  'somente-vento': 'somente vento (0,3·Mvento ≥ Mdesaprumo)',
  'somente-desaprumo': 'somente desaprumo (Mvento < 0,3·Mdesaprumo)',
  'vento+desaprumo': 'vento + desaprumo somados',
}

function EstabilidadeTab({ results, project }: { results: AnalysisResults; project: Project }) {
  const st = results.stability
  const sr = project.settings.stiffnessReduction
  const imp = results.model.imperfections
  const so = st.secondOrder

  return (
    <>
      <SectionTitle>Imperfeições globais — desaprumo (§11.3.3.4.1)</SectionTitle>
      {!imp ? (
        <Empty text="Desaprumo não aplicado (vento desabilitado ou opção desativada)." />
      ) : (
        <>
          <div style={{ fontSize: 12.5, margin: '4px 0 8px' }}>
            θ1 = 1/{fmt(1 / imp.theta1, 0)} · θa = 1/{fmt(1 / imp.thetaA, 0)} · momento de
            tombamento do desaprumo = {fmt(imp.baseMoment, 1)} kN·m
          </div>
          <table className="table">
            <thead>
              <tr>
                <th>Direção</th>
                <th>Mvento (kN·m)</th>
                <th>Mdesaprumo (kN·m)</th>
                <th>Regra aplicada (§11.3.3.4.1 c)</th>
              </tr>
            </thead>
            <tbody>
              {imp.rules.map((r) => (
                <tr key={r.dir}>
                  <td>{r.dir.replace('P', '+').replace('N', '−')}</td>
                  <td>{fmt(r.mWind, 1)}</td>
                  <td>{fmt(imp.baseMoment, 1)}</td>
                  <td>{RULE_TEXT[r.rule]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <SectionTitle>2ª ordem global aproximada — 0,95·γz (§15.7.2)</SectionTitle>
      {so.factors.length === 0 ? (
        <Empty text="Sem majoração de 2ª ordem (sem ação lateral)." />
      ) : (
        <>
          <table className="table">
            <thead>
              <tr>
                <th>Direção</th>
                <th>γz</th>
                <th>Fator no vento (ELU)</th>
              </tr>
            </thead>
            <tbody>
              {so.factors.map((f) => (
                <tr key={f.dir}>
                  <td>{f.dir}</td>
                  <td>{fmt(f.gammaZ, 3)}</td>
                  <td style={{ fontWeight: 700 }}>
                    {f.factor > 1 ? `×${fmt(f.factor, 3)}` : '— (nós fixos)'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {so.notes.map((n, i) => (
            <div key={i} className="faint" style={{ fontSize: 11.5, marginTop: 4 }}>
              {n}
            </div>
          ))}
        </>
      )}

      <ModalSeismicSection results={results} />

      <SectionTitle>Coeficiente γz (NBR 6118 §15.5.3)</SectionTitle>
      {st.gammaZ.length === 0 ? (
        <Empty text="Sem resultados de γz — ação horizontal (vento) desabilitada?" />
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Direção</th>
              <th>Combinação</th>
              <th>M1,d (kN·m)</th>
              <th>ΔM,d (kN·m)</th>
              <th>γz</th>
              <th>Classificação</th>
            </tr>
          </thead>
          <tbody>
            {st.gammaZ.map((g) => (
              <tr key={`${g.dir}-${g.comboId}`}>
                <td>{g.dir}</td>
                <td style={{ fontFamily: 'var(--sans)' }}>{g.comboLabel}</td>
                <td>{fmt(g.m1, 1)}</td>
                <td>{fmt(g.deltaM, 1)}</td>
                <td style={{ fontWeight: 700 }}>{fmt(g.value, 3)}</td>
                <td>
                  <GammaZChip c={g.classification} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <SectionTitle>Parâmetro de instabilidade α (§15.5.2)</SectionTitle>
      {st.alpha.length === 0 ? (
        <Empty text="Sem resultados do parâmetro α." />
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Direção</th>
              <th>α</th>
              <th>α1 (limite)</th>
              <th>EI equivalente (kN·m²)</th>
              <th>Verificação</th>
            </tr>
          </thead>
          <tbody>
            {st.alpha.map((a) => (
              <tr key={a.dir}>
                <td>{a.dir.toUpperCase()}</td>
                <td style={{ fontWeight: 700 }}>{fmt(a.value, 3)}</td>
                <td>{fmt(a.limit, 3)}</td>
                <td>{fmt(a.eiEq, 0)}</td>
                <td>
                  {a.ok ? (
                    <span className="chip ok">α ≤ α1 — nós fixos</span>
                  ) : (
                    <span className="chip err">α &gt; α1 — efeitos de 2ª ordem</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <SectionTitle>Deslocamentos laterais (ELS vento — tab. 13.3)</SectionTitle>
      {st.drift.length === 0 ? (
        <Empty text="Sem resultados de deslocamento lateral." />
      ) : (
        st.drift.map((d) => (
          <div key={`${d.comboId}-${d.dir}`} style={{ marginBottom: 18 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '4px 0 6px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12.5, fontWeight: 600 }}>
                {d.comboLabel} — direção {d.dir}
              </span>
              {d.topDisp <= d.topLimit ? (
                <span className="chip ok">
                  topo δ = {fmt(d.topDisp * 100, 2)} cm ≤ H/1700 = {fmt(d.topLimit * 100, 2)} cm
                </span>
              ) : (
                <span className="chip err">
                  topo δ = {fmt(d.topDisp * 100, 2)} cm &gt; H/1700 = {fmt(d.topLimit * 100, 2)} cm
                </span>
              )}
            </div>
            <table className="table">
              <thead>
                <tr>
                  <th>Pavimento</th>
                  <th>δ (cm)</th>
                  <th>δ relativo (cm)</th>
                  <th>Limite hi/850 (cm)</th>
                  <th>Verificação</th>
                </tr>
              </thead>
              <tbody>
                {d.stories.map((s) => (
                  <tr key={s.levelIndex}>
                    <td style={{ fontFamily: 'var(--sans)' }}>{s.levelName}</td>
                    <td>{fmt(s.disp * 100, 2)}</td>
                    <td>{fmt(s.rel * 100, 2)}</td>
                    <td>{fmt(s.relLimit * 100, 2)}</td>
                    <td>
                      {s.ok ? (
                        <span className="chip ok">OK</span>
                      ) : (
                        <span className="chip err">excede</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))
      )}

      <Footnote>
        Análise ELU com rigidez reduzida (vigas {fmt(sr.beams, 1)}·EI, pilares {fmt(sr.columns, 1)}
        ·EI) conforme §15.7.3; ELS com EI integral.
      </Footnote>
    </>
  )
}

// ---------------------------------------------------------------------------
// aba: vigas
// ---------------------------------------------------------------------------

function VigasTab({ results }: { results: AnalysisResults }) {
  const groups = useMemo(() => beamGroups(results), [results])
  const service = useMemo(
    () =>
      [...results.beamService].sort(
        (a, b) =>
          a.beamName.localeCompare(b.beamName, 'pt-BR', { numeric: true }) ||
          a.spanIndex - b.spanIndex,
      ),
    [results],
  )

  if (groups.length === 0) return <Empty text="Nenhuma viga dimensionada." />

  return (
    <>
      <table className="table">
        <thead>
          <tr>
            <th>Vão</th>
            <th>L (m)</th>
            <th>Seção (cm)</th>
            <th>Md+ (kN·m)</th>
            <th>As+ (cm²)</th>
            <th>Barras +</th>
            <th>Md− esq</th>
            <th>As− esq</th>
            <th>Barras − esq</th>
            <th>Md− dir</th>
            <th>As− dir</th>
            <th>Barras − dir</th>
            <th>Vd (kN)</th>
            <th>Estribos</th>
            <th title="Torção §17.5 — envoltória de T e interação Vd/VRd2 + Td/TRd2">Td (kN·m)</th>
            <th title="Armadura de pele §17.3.5.2.3 (h &gt; 60 cm)">Pele</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {groups.map(([name, spans]) => (
            <Fragment key={name}>
              <tr>
                <td
                  colSpan={17}
                  style={{
                    background: 'var(--bg-2)',
                    color: 'var(--accent)',
                    fontWeight: 700,
                    fontFamily: 'var(--sans)',
                  }}
                >
                  {name} · {spans.length} {spans.length === 1 ? 'vão' : 'vãos'}
                </td>
              </tr>
              {spans.map((d) => {
                const notes = [d.positive.note, d.negLeft?.note, d.negRight?.note, d.shear.note]
                  .filter(Boolean)
                  .join(' · ')
                const inc = d.inclined
                const dzCm = (v: number) =>
                  Math.abs(v) < 5e-4 ? '±0' : `${v > 0 ? '+' : '−'}${fmt(Math.abs(v) * 100, 0)}`
                return (
                  <Fragment key={`${d.beamId}-${d.spanIndex}`}>
                  <tr title={notes || undefined}>
                    <td>{d.spanIndex + 1}</td>
                    <td title={inc ? `comprimento real; ${fmt(inc.planLength, 2)} m em planta` : undefined}>
                      {fmt(d.length, 2)}
                      {inc && <span style={{ color: 'var(--accent)', marginLeft: 4 }}>∠</span>}
                    </td>
                    <td>
                      {fmtCmDim(d.section.bw)}×{fmtCmDim(d.section.h)}
                    </td>
                    <td>{fmt(d.positive.md, 1)}</td>
                    <td>{fmt(cm2(d.positive.as), 2)}</td>
                    <td>{d.positive.bars || '—'}</td>
                    <td>{d.negLeft ? fmt(d.negLeft.md, 1) : '—'}</td>
                    <td>{d.negLeft ? fmt(cm2(d.negLeft.as), 2) : '—'}</td>
                    <td>{d.negLeft?.bars ?? '—'}</td>
                    <td>{d.negRight ? fmt(d.negRight.md, 1) : '—'}</td>
                    <td>{d.negRight ? fmt(cm2(d.negRight.as), 2) : '—'}</td>
                    <td>{d.negRight?.bars ?? '—'}</td>
                    <td>{fmt(d.shear.vd, 1)}</td>
                    <td title={stirrupBandsText(d)}>{d.shear.spec}</td>
                    <td
                      title={
                        d.torsion.negligible
                          ? 'Torção de compatibilidade desprezível'
                          : `interação biela = ${fmt(d.torsion.interaction, 2)} · A90/s = ${fmt(cm2(d.torsion.a90S), 2)} cm²/m · ΔAsl = ${fmt(cm2(d.torsion.asl), 2)} cm²`
                      }
                    >
                      {d.torsion.negligible ? '—' : fmt(d.torsion.td, 1)}
                      {!d.torsion.ok && (
                        <span style={{ color: 'var(--err)', marginLeft: 4 }}>⚠</span>
                      )}
                    </td>
                    <td
                      title={
                        d.skin.required
                          ? `As/face ${fmt(cm2(d.skin.asPerFace), 2)} cm² · espaçamento vertical ${fmt((d.skin.spacing ?? 0) * 100, 1)} cm · comprimento ${fmt(d.length, 2)} m + ancoragem`
                          : 'Dispensada (h ≤ 60 cm)'
                      }
                    >
                      {d.skin.required
                        ? `${d.skin.spec} c/ ${fmt((d.skin.spacing ?? 0) * 100, 0)}`
                        : '—'}
                    </td>
                    <td>
                      <StatusChip s={d.status} />
                    </td>
                  </tr>
                  {inc && (
                    <tr data-testid="beam-inclined-row">
                      <td colSpan={17} style={{ color: 'var(--text-dim)', fontSize: 11.5, textAlign: 'left' }}>
                        ∠ Vão inclinado {fmt(Math.abs(inc.angleDeg), 1)}° · {fmt(inc.planLength, 2)} m em planta ·
                        desnível de {dzCm(inc.dzStart)} a {dzCm(inc.dzEnd)} cm · Nd de {fmt(inc.ndMin, 1)} a{' '}
                        {fmt(inc.ndMax, 1)} kN (tração +) · ν = {fmt(inc.nu, 2)}
                        {inc.nu > 0.02 &&
                          ' — a força normal não entra na armadura: verificar à flexão composta (§17.2.5)'}
                        {inc.asTension > 0 &&
                          ` · a maior tração pede ${fmt(cm2(inc.asTension), 2)} cm² a mais (Nd/fyd)`}
                      </td>
                    </tr>
                  )}
                  </Fragment>
                )
              })}
            </Fragment>
          ))}
        </tbody>
      </table>
      <Footnote>
        Flexão simples + cisalhamento (modelo I) + torção (§17.5, seção vazada equivalente) por
        vão, envoltória ELU. Estribos já somam cisalhamento + torção. Passe o mouse sobre a linha
        para ver as observações do dimensionamento.
      </Footnote>

      <SectionTitle>Serviço: flechas (QP) e fissuração ELS-W (frequente)</SectionTitle>
      {service.length === 0 ? (
        <Empty text="Sem verificação de flechas em serviço." />
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Viga</th>
              <th>Vão</th>
              <th>L (m)</th>
              <th>δ elástica (mm)</th>
              <th>Fator fissuração</th>
              <th>δ total (mm)</th>
              <th>Limite L/250 (mm)</th>
              <th title="Abertura característica de fissura na combinação frequente (§17.3.3.2)">
                wk (mm)
              </th>
              <th>wk lim (mm)</th>
              <th>Verificação</th>
            </tr>
          </thead>
          <tbody>
            {service.map((b) => (
              <tr key={`${b.beamId}-${b.spanIndex}`}>
                <td style={{ fontWeight: 600 }}>{b.beamName}</td>
                <td>{b.spanIndex + 1}</td>
                <td>{fmt(b.length, 2)}</td>
                <td>{fmt(b.deltaElastic * 1000, 2)}</td>
                <td>{fmt(b.crackFactor, 2)}</td>
                <td style={{ fontWeight: 700 }}>{fmt(b.deltaTotal * 1000, 2)}</td>
                <td>{fmt(b.limit * 1000, 2)}</td>
                <td
                  title={
                    b.crack
                      ? `σs = ${fmt(b.crack.sigmaS / 1000, 0)} MPa (M,freq = ${fmt(b.crack.mFreq, 1)} kN·m)`
                      : undefined
                  }
                >
                  {b.crack ? fmt(b.crack.wk * 1000, 2) : '—'}
                </td>
                <td>{b.crack ? fmt(b.crack.wkLimit * 1000, 1) : '—'}</td>
                <td>
                  {b.ok ? (
                    <span className="chip ok">OK</span>
                  ) : (
                    <span className="chip err">excede</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Footnote>
        Flecha total = elástica (ELS quase-permanente, EI íntegro) × fator de fissuração (Branson)
        × (1 + αf de fluência). wk estimado no estádio II (combinação frequente) vs limite da tab.
        13.4 por CAA.
      </Footnote>

      {results.beamOpenings.length > 0 && <BeamOpeningsSection items={results.beamOpenings} />}
    </>
  )
}

/** furos em vigas (NBR 6118 §13.2.5) */
function ModalSeismicSection({ results }: { results: AnalysisResults }) {
  const modal = results.modal
  const seismic = results.seismic

  return (
    <>
      <SectionTitle>Análise modal — períodos e formas (mestres do diafragma)</SectionTitle>
      {!modal ? (
        <Empty text="Sem modos extraídos (estrutura sem diafragma rígido)." />
      ) : (
        <>
          <table className="table">
            <thead>
              <tr>
                <th>Modo</th>
                <th>T (s)</th>
                <th>f (Hz)</th>
                <th>massa ef. X</th>
                <th>massa ef. Y</th>
              </tr>
            </thead>
            <tbody>
              {modal.modes.slice(0, 6).map((m) => (
                <tr key={m.n}>
                  <td>{m.n}</td>
                  <td style={{ fontWeight: m.n === 1 ? 700 : 400 }}>{fmt(m.T, 3)}</td>
                  <td>{fmt(m.freq, 2)}</td>
                  <td>{fmt(100 * m.effMassX, 1)}%</td>
                  <td>{fmt(100 * m.effMassY, 1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="faint" style={{ fontSize: 11.5, marginTop: 4 }}>
            Massa considerada {fmt(modal.totalMass, 1)} t (G + {fmt(100 * modal.liveFraction, 0)}%
            Q) · capturado ΣX {fmt(100 * modal.sumEffX, 0)}% · ΣY {fmt(100 * modal.sumEffY, 0)}%
            (critério espectral: ≥ 90%). Rigidez ELS (Ecs).
          </div>
        </>
      )}

      <SectionTitle>Sismo — forças horizontais equivalentes (NBR 15421 §9)</SectionTitle>
      {!seismic ? (
        <Empty text="Ação sísmica desabilitada — habilite em Configurações → Sismo (NBR 15421)." />
      ) : seismic.method === 'isento' ? (
        <Empty text="Zona sísmica 0: nenhum requisito de resistência sísmica é exigido (§4)." />
      ) : (
        <>
          <div style={{ fontSize: 12.5, margin: '4px 0 8px' }}>
            ag = {fmt(seismic.ag, 3)}g (zona {seismic.zone}, terreno {seismic.soilClass}) · ags0 ={' '}
            {fmt(seismic.ags0, 3)}g · ags1 = {fmt(seismic.ags1, 3)}g · {seismic.systemLabel} (R ={' '}
            {fmt(seismic.R, 1)}; Cd = {fmt(seismic.Cd, 1)}) · I = {fmt(seismic.I, 2)} · W ={' '}
            {fmt(seismic.W, 0)} kN · Ta = {fmt(seismic.Ta, 3)} s
            {seismic.method === 'simplificado' && ' · processo simplificado (zona 1)'}
          </div>
          {seismic.dirs.map((d) => (
            <div key={d.dir} style={{ marginBottom: 10 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, margin: '6px 0 4px' }}>
                Direção {d.dir} — T = {fmt(d.T, 3)} s (
                {d.periodSource === 'modal'
                  ? 'modal'
                  : d.periodSource === 'limitado-cup'
                    ? 'modal limitado a Cup·Ta'
                    : 'Ta aproximado'}
                ) · Cs = {fmt(d.cs, 4)} · H = {fmt(d.H, 1)} kN · k = {fmt(d.k, 2)} · e ={' '}
                {fmt(d.eTor, 2)} m{' '}
                {d.spectral && (
                  <>
                    · espectral: {d.spectral.modesUsed} modo(s),{' '}
                    {fmt(100 * d.spectral.massSum, 0)}% da massa, Ht ={' '}
                    {fmt(d.spectral.Ht, 1)} kN
                    {d.spectral.scale > 1 && ` (×${fmt(d.spectral.scale, 3)} p/ 0,85·H — §10.4)`}{' '}
                  </>
                )}
                {d.allDriftsOk ? (
                  <span className="chip ok">drifts OK</span>
                ) : (
                  <span className="chip err">drift excedido</span>
                )}{' '}
                {d.allThetaOk ? (
                  <span className="chip ok">θ OK</span>
                ) : (
                  <span className="chip warn">θ &gt; limite (§9.6)</span>
                )}
              </div>
              <table className="table">
                <thead>
                  <tr>
                    <th>Pavimento</th>
                    <th>Fx (kN)</th>
                    <th>V (kN)</th>
                    <th>δx (cm)</th>
                    <th>Δx (cm)</th>
                    <th>limite (cm)</th>
                    <th>θ</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {[...d.rows].reverse().map((r) => (
                    <tr key={r.levelIndex}>
                      <td>{r.levelName}</td>
                      <td>{fmt(r.force, 1)}</td>
                      <td>{fmt(r.shear, 1)}</td>
                      <td>{fmt(100 * r.deltaX, 2)}</td>
                      <td>{fmt(100 * r.drift, 2)}</td>
                      <td>{fmt(100 * r.driftLimit, 2)}</td>
                      <td>{fmt(r.theta, 3)}</td>
                      <td>
                        {r.driftOk && r.thetaOk ? (
                          <span className="chip ok">OK</span>
                        ) : (
                          <span className="chip err">verificar</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
          {seismic.notes.map((n, i) => (
            <div key={i} className="faint" style={{ fontSize: 11.5, marginTop: 4 }}>
              {n}
            </div>
          ))}
          <div className="faint" style={{ fontSize: 11.5, marginTop: 4 }}>
            δx = Cd·δxe/I (§9.5); limite de Δx por categoria (tab. 9); θ = P·Δ/(V·hs·Cd) (§9.6).
            Casos EQ± com torção acidental de 5% (§9.4) resolvidos no pórtico (K fissurada) e
            combinados nas ELU 5 excepcionais (NBR 8681 §4.3.3: 1,2G + E + ψ2·Q e 1,0G + E) —
            vigas, pilares e fundações já dimensionam PELO sismo.
          </div>
        </>
      )}
    </>
  )
}

function BeamOpeningsSection({ items }: { items: AnalysisResults['beamOpenings'] }) {
  return (
    <>
      <h4 style={{ margin: '18px 0 8px' }}>Furos na alma (NBR 6118 §13.2.5)</h4>
      <table className="table">
        <thead>
          <tr>
            <th>Viga</th>
            <th>Planta</th>
            <th>x (m)</th>
            <th>Furo c×a (cm)</th>
            <th>Desvio (cm)</th>
            <th>Face</th>
            <th>Dimensão</th>
            <th>Apoio ≥ 2h</th>
            <th>Entre furos</th>
            <th>Situação</th>
          </tr>
        </thead>
        <tbody>
          {items.map((o) => {
            const cond = (id: string) => {
              const c = o.conditions.find((x) => x.id === id)
              if (!c) return <span className="chip">—</span>
              return c.ok ? <span className="chip ok">ok</span> : <span className="chip warn">não</span>
            }
            return (
              <tr key={o.openingId} title={o.notes.join(' · ') || undefined}>
                <td style={{ fontWeight: 600 }}>{o.beamName}</td>
                <td>{o.planName}</td>
                <td>{fmt(o.x, 2)}</td>
                <td>
                  {fmtCmDim(o.width)}×{fmtCmDim(o.height)}
                </td>
                <td>{fmtCmDim(o.yOffset)}</td>
                <td>{cond('face')}</td>
                <td>{cond('dimensao')}</td>
                <td>{cond('apoio')}</td>
                <td>{cond('vizinho')}</td>
                <td>
                  {o.status === 'dispensada' ? (
                    <span className="chip ok">dispensada</span>
                  ) : o.status === 'verificar' ? (
                    <span className="chip warn">verificar região</span>
                  ) : (
                    <span className="chip err">inadequada</span>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <Footnote>
        Dispensa de verificação (§13.2.5.2): distância à face ≥ max(5 cm; 2c), dimensão ≤ 12 cm e
        h/3, distância ao apoio ≥ 2h e entre furos ≥ 2h. Furos "verificar" exigem análise específica
        da região (ex.: bielas e tirantes); "inadequada" viola o §13.2.5.1.
      </Footnote>
    </>
  )
}

// ---------------------------------------------------------------------------
// aba: pilares
// ---------------------------------------------------------------------------

function PilaresTab({ results }: { results: AnalysisResults }) {
  const items = useMemo(() => byName(results.columnDesign), [results])
  const inclined = items.filter((c) => c.inclination)

  if (items.length === 0) return <Empty text="Nenhum pilar dimensionado." />

  return (
    <>
      <table className="table">
        <thead>
          <tr>
            <th>Pilar</th>
            <th>Seção (cm)</th>
            <th>Nd (kN)</th>
            <th title="u ao longo de bw · v ao longo de h">Md,u / Md,v (kN·m)</th>
            <th>ν</th>
            <th>λ</th>
            <th>As (cm²)</th>
            <th>ρ (%)</th>
            <th>Barras</th>
            <th>Estribo</th>
            <th>Utilização</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {items.map((c) => {
            const lambda = Math.max(c.lambdaU, c.lambdaV)
            const utilPct = c.utilization * 100
            const title = [...c.notes, c.governing ? `governante: ${c.governing}` : '']
              .filter(Boolean)
              .join(' · ')
            return (
              <tr key={c.columnId} title={title || undefined}>
                <td style={{ fontWeight: 600 }}>{c.name}</td>
                <td>
                  {c.sectionLabel}
                  {c.wall && (
                    <span
                      className="faint"
                      style={{ marginLeft: 6, fontSize: 10 }}
                      title={`Pilar-parede §15.9: ${c.wall.laminas} lâminas · λ ${c.wall.lambdaMax.toFixed(0)} · vert. ${c.wall.vSpec} · horiz. ${c.wall.hSpec}`}
                    >
                      PAREDE
                    </span>
                  )}
                  {c.inclination && (
                    <span
                      className="faint"
                      style={{ marginLeft: 6, fontSize: 10 }}
                      title={`Pilar inclinado ${fmt(c.inclination.angleDeg, 1)}° com a vertical · comprimento real ${fmt(c.inclination.length, 2)} m`}
                    >
                      INCLINADO {fmt(c.inclination.angleDeg, 0)}°
                    </span>
                  )}
                </td>
                <td>{fmt(c.nd, 0)}</td>
                <td>
                  {fmt(c.mdU, 1)} / {fmt(c.mdV, 1)}
                </td>
                <td>{fmt(c.nu, 2)}</td>
                <td>
                  {fmt(lambda, 1)}
                  {c.needsRigorous && (
                    <span
                      style={{ color: 'var(--warn)', marginLeft: 4 }}
                      title="λ > 90 — exige método rigoroso com curvatura real"
                    >
                      ⚠
                    </span>
                  )}
                </td>
                <td>{fmt(cm2(c.as), 2)}</td>
                <td>{fmt(c.rho * 100, 2)}</td>
                <td>{c.bars || '—'}</td>
                <td>{c.stirrupSpec}</td>
                <td style={{ fontWeight: 700, color: utilColor(utilPct) }}>
                  {Number.isFinite(utilPct) ? `${fmt(utilPct, 0)}%` : '—'}
                </td>
                <td>
                  <StatusChip s={c.status} />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <Footnote>
        Flexo-compressão oblíqua por integração da seção (bloco retangular) + pilar-padrão com
        curvatura aproximada (§15.8.3.3.2). Passe o mouse sobre a linha para ver as observações e
        a combinação governante.
      </Footnote>
      {inclined.length > 0 && (
        <div data-testid="column-thrusts" style={{ marginTop: 14 }}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>Pilares inclinados — empuxo horizontal nos níveis</div>
          <table className="table">
            <thead>
              <tr>
                <th>Pilar</th>
                <th title="Ângulo do eixo com a vertical">θ</th>
                <th>Comprimento real (m)</th>
                <th>Nível</th>
                <th title="Variação da força normal de cálculo no nível">ΔNd (kN)</th>
                <th title="Hd = |ΔNd|·sen θ">Hd (kN)</th>
                <th>Quem equilibra</th>
                <th title="As = Hd/fyd — armadura que resistiria a Hd sozinha, em tração simples">
                  As tirante (cm²)
                </th>
              </tr>
            </thead>
            <tbody>
              {inclined.flatMap((c) =>
                c.inclination!.thrusts.map((t, i) => (
                  <tr key={`${c.columnId}-${t.levelIndex}`} title={`combinação: ${t.combo}`}>
                    <td style={{ fontWeight: 600 }}>{i === 0 ? c.name : ''}</td>
                    <td>{i === 0 ? `${fmt(c.inclination!.angleDeg, 1)}°` : ''}</td>
                    <td>{i === 0 ? fmt(c.inclination!.length, 2) : ''}</td>
                    <td>
                      {t.levelName}
                      {t.where === 'base' ? ' (base)' : t.where === 'topo' ? ' (topo)' : ''}
                    </td>
                    <td>{fmt(t.dNd, 0)}</td>
                    <td style={{ fontWeight: 700 }}>{fmt(t.hd, 1)}</td>
                    <td>
                      {t.where === 'base' ? 'fundação' : 'pavimento (laje e vigas)'}
                      {t.sense === 1
                        ? ' — o pilar empurra p/ o lado do topo'
                        : ' — o pilar empurra p/ o lado oposto ao topo'}
                    </td>
                    <td>{fmt(cm2(t.asTie), 2)}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
          <Footnote>
            O pilar inclinado entra no pórtico como barra pelo eixo real. Onde a força normal muda (o
            pavimento descarrega nele) ou termina, a componente horizontal Hd = |ΔNd|·sen θ tem de
            ser equilibrada pelo pavimento — laje e vigas, como tirante ou escora — ou pela fundação.
            A análise já a distribui pelo diafragma; confira a ligação. A força horizontal na base
            não entra no dimensionamento da sapata ou do bloco.
          </Footnote>
        </div>
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// aba: lajes
// ---------------------------------------------------------------------------

function LajesTab({ results }: { results: AnalysisResults }) {
  const project = useStore((s) => s.project)
  // detalhamento de montagem das treliçadas (a geometria vem do projeto)
  const latticeLists = useMemo(() => latticePlanLists(project, results), [project, results])
  const items = useMemo(
    () =>
      [...results.slabDesign].sort(
        (a, b) =>
          a.levelName.localeCompare(b.levelName, 'pt-BR', { numeric: true }) ||
          a.name.localeCompare(b.name, 'pt-BR', { numeric: true }),
      ),
    [results],
  )

  const grelhas = items.filter((i) => i.gridDesign)
  const macicas = items.filter((i) => i.kind === 'macica' && !i.gridDesign)
  const nervuradas = items.filter((i) => i.kind === 'nervurada')
  const trelicadas = items.filter((i) => i.kind === 'trelicada')

  if (items.length === 0) return <Empty text="Nenhuma laje no modelo." />

  return (
    <>
      {macicas.length > 0 && (
      <table className="table">
        <thead>
          <tr>
            <th>Laje</th>
            <th>Pavimento</th>
            <th>lx×ly (m)</th>
            <th>h (cm)</th>
            <th>Apoios</th>
            <th>Md vão A/B (kN·m/m)</th>
            <th>As A/B (cm²/m)</th>
            <th>Malha A/B</th>
            <th>Negativos</th>
            <th>Flecha (mm)</th>
            <th>f₁ (Hz)</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {macicas.map((s) => {
            const d = s.design
            const title = s.notes.length > 0 ? s.notes.join(' · ') : undefined
            return (
              <tr key={s.slabId} title={title}>
                <td style={{ fontWeight: 600 }}>{s.name}</td>
                <td style={{ fontFamily: 'var(--sans)' }}>{s.levelName}</td>
                <td>
                  {fmt(s.spanA, 2)}×{fmt(s.spanB, 2)}
                </td>
                <td>{fmtCmDim(s.thickness)}</td>
                {d ? (
                  <>
                    <td>{slabSupports(d)}</td>
                    <td>
                      {slabMoment(d.dirA)} / {slabMoment(d.dirB)}
                    </td>
                    <td>
                      {fmt(cm2(d.dirA.asSpan), 2)} / {fmt(cm2(d.dirB.asSpan), 2)}
                    </td>
                    <td>
                      {d.dirA.spanSpec} / {d.dirB.spanSpec}
                    </td>
                    <td>{slabNegatives(d)}</td>
                    <td>
                      <span className={`chip ${d.deflectionOk ? 'ok' : 'err'}`}>
                        {fmt(d.deflection * 1000, 1)} {d.deflectionOk ? '≤' : '>'}{' '}
                        {fmt(d.deflectionLimit * 1000, 1)}
                      </span>
                    </td>
                  </>
                ) : (
                  <td colSpan={7} className="faint">
                    manual — {s.notes.join(' · ') || 'laje não retangular: dimensionar à parte'}
                  </td>
                )}
                <td>
                  {s.vibration ? (
                    <span
                      className={`chip ${s.vibration.ok ? 'ok' : 'err'}`}
                      title={`§23.3: f₁ ≥ 1,2·fcrit = ${s.vibration.limit.toFixed(1)} Hz`}
                    >
                      {s.vibration.f1.toFixed(1)}
                    </span>
                  ) : (
                    '—'
                  )}
                </td>
                <td>
                  <StatusChip s={s.status} />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      )}

      {nervuradas.length > 0 && (
        <>
          <h4 style={{ margin: '18px 0 8px' }}>Lajes nervuradas (§13.2.4.2 — por nervura)</h4>
          <table className="table">
            <thead>
              <tr>
                <th>Laje</th>
                <th>Pavimento</th>
                <th>lx×ly (m)</th>
                <th>h/capa (cm)</th>
                <th>Md nervura A/B (kN·m)</th>
                <th>Barras/nervura A/B</th>
                <th>VSd/VRd1 A (kN)</th>
                <th>Estribo</th>
                <th>Flecha (mm)</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {nervuradas.map((s) => {
                const rd = s.ribbedDesign
                const title = s.notes.length > 0 ? s.notes.join(' · ') : undefined
                return (
                  <tr key={s.slabId} title={title}>
                    <td style={{ fontWeight: 600 }}>{s.name}</td>
                    <td style={{ fontFamily: 'var(--sans)' }}>{s.levelName}</td>
                    <td>
                      {fmt(s.spanA, 2)}×{fmt(s.spanB, 2)}
                    </td>
                    {rd ? (
                      <>
                        <td>
                          {fmtCmDim(s.thickness)}/{fmtCmDim(rd.geometry.topping)}
                        </td>
                        <td>
                          {fmt(rd.dirA.mRibSpan, 1)} / {fmt(rd.dirB.mRibSpan, 1)}
                        </td>
                        <td>
                          {rd.dirA.ribBars} / {rd.dirB.ribBars}
                        </td>
                        <td>
                          {fmt(rd.dirA.vRib, 1)}/{fmt(rd.dirA.vrd1, 1)}
                        </td>
                        <td>{rd.dirA.stirrup ?? rd.dirB.stirrup ?? 'dispensado'}</td>
                        <td>
                          <span className={`chip ${rd.deflectionOk ? 'ok' : 'err'}`}>
                            {fmt(rd.deflection * 1000, 1)} {rd.deflectionOk ? '≤' : '>'}{' '}
                            {fmt(rd.deflectionLimit * 1000, 1)}
                          </span>
                        </td>
                      </>
                    ) : (
                      <td colSpan={7} className="faint">
                        manual — {s.notes.join(' · ') || 'laje não retangular'}
                      </td>
                    )}
                    <td>
                      <StatusChip s={s.status} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <Footnote>
            Peso próprio real (capa + nervuras + enchimento); momentos de Marcus × espaçamento =
            momento por nervura; positivo como seção T (bloco na capa verificado); cisalhamento sem
            estribos quando l0 ≤ 65 cm e VSd ≤ VRd1 (§19.4.1).
          </Footnote>
        </>
      )}

      <LatticeSlabsResults items={trelicadas} />
      <LatticeSteelListView lists={latticeLists} />

      <SlabLoadsResults items={items} />

      {macicas.length > 0 && (
        <Footnote>
          Marcus sem redução por torção (a favor da segurança); flecha com Branson + fluência
          (αf=1,32).
        </Footnote>
      )}

      {grelhas.length > 0 && (
        <>
          <h4 style={{ margin: '18px 0 8px' }}>Lajes maciças — analogia de grelha</h4>
          <table className="table">
            <thead>
              <tr>
                <th>Laje</th>
                <th>Pavimento</th>
                <th>lx×ly (m)</th>
                <th>h (cm)</th>
                <th>Md vão X/Y (kN·m/m)</th>
                <th>Md apoio X/Y</th>
                <th>Malha vão X/Y</th>
                <th>Malha neg. X/Y</th>
                <th>Punção</th>
                <th>Flecha (mm)</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {grelhas.map((s) => {
                const gd = s.gridDesign!
                const title = s.notes.length > 0 ? s.notes.join(' · ') : undefined
                const punchFail = gd.punching.some((p) => !p.check.okC)
                const punchReinf = gd.punching.some((p) => p.check.needsShearReinf)
                const POS_TXT = { internal: 'int.', edge: 'BORDA', corner: 'CANTO' } as const
                const punchTitle = gd.punching
                  .map(
                    (p) =>
                      `${p.name} (${POS_TXT[p.check.position]}${p.check.msdUsed ? ` · MSd ${fmt(p.check.msdUsed, 1)} kN·m` : ''}): Fsd ${fmt(p.fsd, 0)} kN · τSd ${fmt(p.check.tauSd0, 0)}/${fmt(
                        p.check.tauRd2,
                        0,
                      )} (C) · ${fmt(p.check.tauSd1, 0)}/${fmt(p.check.tauRd1, 0)} (C′) kPa${p.reinf ? ` · ${p.reinf.spec}` : ''} · colapso §19.5.4: ≥ ${fmt(p.collapse.as * 1e4, 1)} cm² inf.`,
                  )
                  .join(' · ')
                return (
                  <tr key={s.slabId} title={title}>
                    <td style={{ fontWeight: 600 }}>{s.name}</td>
                    <td style={{ fontFamily: 'var(--sans)' }}>{s.levelName}</td>
                    <td>
                      {fmt(s.spanA, 2)}×{fmt(s.spanB, 2)}
                    </td>
                    <td>{fmtCmDim(s.thickness)}</td>
                    <td>
                      {fmt(gd.mxSpan, 1)} / {fmt(gd.mySpan, 1)}
                    </td>
                    <td>
                      {fmt(gd.mxSupport, 1)} / {fmt(gd.mySupport, 1)}
                    </td>
                    <td>
                      {gd.specX} / {gd.specY}
                    </td>
                    <td>
                      {gd.specXSup} / {gd.specYSup}
                    </td>
                    <td title={punchTitle || undefined}>
                      {gd.punching.length === 0 ? (
                        <span className="faint">—</span>
                      ) : punchFail ? (
                        <span className="chip err">{gd.punching.length}× τSd &gt; τRd2</span>
                      ) : punchReinf ? (
                        <span className="chip warn">{gd.punching.length}× studs</span>
                      ) : (
                        <span className="chip ok">{gd.punching.length}× OK</span>
                      )}
                    </td>
                    <td>
                      <span className={`chip ${gd.deflectionOk ? 'ok' : 'err'}`}>
                        {fmt(gd.deflection * 1000, 1)} {gd.deflectionOk ? '≤' : '>'}{' '}
                        {fmt(gd.deflectionLimit * 1000, 1)}
                      </span>
                    </td>
                    <td>
                      <StatusChip s={s.status} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <Footnote>
            Analogia de grelha (3 GDL/nó, flexão + torção): momentos por metro e reações reais —
            pilares internos sem viga (laje lisa) recebem a carga e têm punção §19.5 verificada
            (passe o mouse na célula de punção p/ ver τSd/τRd por pilar); flecha com Branson +
            fluência (αf=1,32). Malha negativa nas bordas contínuas e sobre pilares internos.
          </Footnote>
        </>
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// aba: fundações
// ---------------------------------------------------------------------------

function FundacoesTab({ results, project }: { results: AnalysisResults; project: Project }) {
  const items = useMemo(() => byName(results.foundations), [results])
  const soil = project.settings.soil
  const fnd = project.settings.foundation
  const usePiles = fnd.type === 'estacas'
  const useCaissons = fnd.type === 'tubulao'
  const adjacency = results.foundationAdjacency

  return (
    <>
      {adjacency.length > 0 && (
        <>
          <SectionTitle>Sapatas em cotas diferentes — NBR 6122 §7.7 (aclive/declive)</SectionTitle>
          <table className="table">
            <thead>
              <tr>
                <th>Par</th>
                <th>Δh (m)</th>
                <th>afastamento (m)</th>
                <th>mínimo Δh·tan α (m)</th>
                <th>executa 1º</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {adjacency.map((i) => (
                <tr key={`${i.aId}-${i.bId}`}>
                  <td>
                    {i.aName} × {i.bName}
                  </td>
                  <td>{fmt(i.deltaH, 2)}</td>
                  <td>{fmt(i.gap, 2)}</td>
                  <td>{fmt(i.required, 2)}</td>
                  <td>{i.deeperName}</td>
                  <td>
                    {i.ok ? (
                      <span className="chip ok">OK</span>
                    ) : (
                      <span className="chip err">afastar/aprofundar</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="faint" style={{ fontSize: 11.5, margin: '4px 0 10px' }}>
            Reta entre bordos com ângulo mínimo com a vertical: 60° (solos pouco resistentes) ·
            45° (resistentes) · 30° (rochas) — classe estimada da σadm ({fmt(soil.sigmaAdm, 0)}{' '}
            kPa). A fundação mais profunda executa primeiro. O apoio de cada pilar com cota de
            assentamento desce no modelo (tramo de arranque no pórtico).
          </div>
        </>
      )}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          flexWrap: 'wrap',
          margin: '4px 0 10px',
          fontSize: 12,
        }}
      >
        {usePiles ? (
          <span>
            Estacas: <strong>{fnd.pileLabel}</strong> — φ {fmtCmDim(fnd.pileDiameter)} cm ·{' '}
            {fmt(fnd.pileCapacity, 0)} kN/estaca · e = {fmt(fnd.pileSpacingFactor, 1)}φ
          </span>
        ) : useCaissons ? (
          <span>
            Tubulões: σadm base = {fmt(soil.sigmaAdm, 0)} kPa · σ fuste ={' '}
            {fmt(fnd.caissonSigmaConcrete ?? 5000, 0)} kPa · prof. {fmt(fnd.pileLength ?? 10, 1)} m
          </span>
        ) : (
          <span>
            Solo: <strong>{soil.label}</strong> — σadm = {fmt(soil.sigmaAdm, 0)} kPa
          </span>
        )}
        <span className="chip warn">
          ⚠ valores orientativos — projeto exige sondagem SPT (NBR 6122)
        </span>
      </div>

      {items.length === 0 ? (
        <Empty text="Nenhuma fundação dimensionada." />
      ) : useCaissons ? (
        <table className="table">
          <thead>
            <tr>
              <th>Pilar</th>
              <th>Nserv (kN)</th>
              <th>Fuste ø (m)</th>
              <th>Base ø (m)</th>
              <th>H base (m)</th>
              <th>σ fuste (kPa)</th>
              <th>σ base (kPa)</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {items.map((f) => {
              const cs = f.caisson
              if (!cs) return null
              return (
                <tr key={f.columnId} title={cs.notes.join(' · ') || undefined}>
                  <td style={{ fontWeight: 600 }}>{f.name}</td>
                  <td>{fmt(f.nServ, 0)}</td>
                  <td>{fmt(cs.shaftD, 2)}</td>
                  <td>{fmt(cs.baseD, 2)}</td>
                  <td>{fmt(cs.baseH, 2)}</td>
                  <td>
                    {fmt(cs.sigmaShaft, 0)} ≤ {fmt(fnd.caissonSigmaConcrete ?? 5000, 0)}
                  </td>
                  <td>
                    {fmt(cs.sigmaBase, 0)} ≤ {fmt(soil.sigmaAdm, 0)}
                  </td>
                  <td>
                    <StatusChip s={f.status} />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      ) : usePiles ? (
        <table className="table">
          <thead>
            <tr>
              <th>Pilar</th>
              <th>Nserv (kN)</th>
              <th>Estacas</th>
              <th>Carga/estaca (kN)</th>
              <th>Bloco a×b (m)</th>
              <th>h (m)</th>
              <th>α biela</th>
              <th>σ biela pilar/estaca (kPa)</th>
              <th>Tirante</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {items.map((f) => {
              const pc = f.pileCap
              if (!pc) return null
              return (
                <tr key={f.columnId} title={pc.notes.join(' · ') || undefined}>
                  <td style={{ fontWeight: 600 }}>{f.name}</td>
                  <td>{fmt(f.nServ, 0)}</td>
                  <td style={{ fontWeight: 700 }}>{pc.nPiles}</td>
                  <td>
                    {fmt(pc.pileLoad, 0)} / {fmt(pc.pileCapacity, 0)}
                  </td>
                  <td>
                    {fmt(pc.planA, 2)}×{fmt(pc.planB, 2)}
                  </td>
                  <td>{fmt(pc.h, 2)}</td>
                  <td>{pc.nPiles > 1 ? `${fmt(pc.alphaDeg, 0)}°` : '—'}</td>
                  <td>
                    {fmt(pc.sigmaPil, 0)} / {fmt(pc.sigmaEst, 0)} ≤ {fmt(pc.sigmaLim, 0)}
                  </td>
                  <td>{pc.mainSpec}</td>
                  <td>
                    <StatusChip s={f.status} />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Pilar</th>
              <th>Nserv (kN)</th>
              <th>Sapata a×b (m)</th>
              <th>h (m)</th>
              <th>σ (kPa)</th>
              <th>σmax (kPa)</th>
              <th>e no núcleo?</th>
              <th>As dir A</th>
              <th>As dir B</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {items.map((f) => {
              const ft = f.footing
              if (!ft) return null
              return (
                <tr key={f.columnId} title={ft.notes.join(' · ') || undefined}>
                  <td style={{ fontWeight: 600 }}>{f.name}</td>
                  <td>{fmt(f.nServ, 0)}</td>
                  <td>
                    {fmt(ft.a, 2)}×{fmt(ft.b, 2)}
                  </td>
                  <td>{fmt(ft.h, 2)}</td>
                  <td>{fmt(ft.sigma, 0)}</td>
                  <td>{fmt(ft.sigmaMax, 0)}</td>
                  <td>
                    {ft.insideKern ? (
                      <span className="chip ok">sim</span>
                    ) : (
                      <span className="chip warn">não</span>
                    )}
                  </td>
                  <td>{ft.specA}</td>
                  <td>{ft.specB}</td>
                  <td>
                    <StatusChip s={f.status} />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      <Footnote>
        {usePiles
          ? 'Blocos rígidos sobre estacas — método das bielas (Blévot): tirantes sobre as estacas, verificação de esmagamento das bielas no pilar e nas estacas (α entre 45° e 55°).'
          : useCaissons
            ? 'Tubulões a céu aberto: fuste em concreto não armado pela tensão admissível do concreto; base alargada pela σadm do solo, rasante 60° (NBR 6122 — altura da base ≤ 1,8 m sem escoramento).'
            : 'Sapatas rígidas isoladas — armadura pelo método das bielas (CG do pilar), tensões de serviço com excentricidade (NBR 6118 §22.6 + NBR 6122).'}
      </Footnote>

      {results.soilInteraction.enabled && results.soilInteraction.items.length > 0 && (
        <SoilInteractionSection si={results.soilInteraction} />
      )}

      <FoundationLoadsSection rows={results.foundationLoads} />
    </>
  )
}

/** interação solo-estrutura: molas por fundação e recalques (ELS-QP) */
function SoilInteractionSection({ si }: { si: AnalysisResults['soilInteraction'] }) {
  return (
    <>
      <h4 style={{ margin: '18px 0 8px' }}>Interação solo-estrutura — molas e recalques</h4>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8, fontSize: 12 }}>
        <span className="chip">recalque máx (ELS-QP): {fmt(si.maxSettlement * 1000, 1)} mm</span>
        {si.maxDistortion && (
          <span className={`chip ${si.maxDistortion.value > 1 / 500 ? 'warn' : 'ok'}`}>
            distorção {si.maxDistortion.pair}: 1/
            {Math.round(1 / Math.max(si.maxDistortion.value, 1e-9))} (limite usual 1/500)
          </span>
        )}
      </div>
      <table className="table">
        <thead>
          <tr>
            <th>Pilar</th>
            <th>Fundação</th>
            <th>CRV (MN/m)</th>
            <th>CRH (MN/m)</th>
            <th>Krx (MN·m/rad)</th>
            <th>Kry (MN·m/rad)</th>
            <th>Recalque QP (mm)</th>
          </tr>
        </thead>
        <tbody>
          {si.items.map((it) => (
            <tr key={it.columnId} title={it.notes.join(' · ') || undefined}>
              <td style={{ fontWeight: 600 }}>{it.name}</td>
              <td>{it.kind}</td>
              <td>{fmt(it.kv / 1000, 1)}</td>
              <td>{fmt(it.kh / 1000, 1)}</td>
              <td>{fmt(it.krx / 1000, 1)}</td>
              <td>{fmt(it.kry / 1000, 1)}</td>
              <td style={{ fontWeight: 600 }}>{fmt(it.settlementQP * 1000, 1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Footnote>
        Molas estimadas da sondagem: Es = α·K·NSPT (Teixeira &amp; Godoy) p/ sapatas; Aoki–Velloso p/
        estacas. O pórtico foi re-analisado sobre estes apoios elásticos. Projeto executivo exige
        laudo geotécnico (NBR 6122).
      </Footnote>
    </>
  )
}

/** planta de cargas: reações características por pilar */
function FoundationLoadsSection({ rows }: { rows: AnalysisResults['foundationLoads'] }) {
  if (rows.length === 0) return null
  const caseFz = (r: AnalysisResults['foundationLoads'][number], id: string) =>
    r.cases.find((c) => c.caseId === id)
  return (
    <>
      <h4 style={{ margin: '18px 0 8px' }}>Planta de cargas — reações características (kN, kN·m)</h4>
      <table className="table">
        <thead>
          <tr>
            <th>Pilar</th>
            <th>G Fz</th>
            <th>Q Fz</th>
            <th>W Fx máx</th>
            <th>W Fy máx</th>
            <th>Mx máx</th>
            <th>My máx</th>
            <th>ELU Fz máx</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const g = caseFz(r, 'G')
            const q = caseFz(r, 'Q')
            let wfx = 0
            let wfy = 0
            let mx = Math.abs(g?.mx ?? 0) + Math.abs(q?.mx ?? 0)
            let my = Math.abs(g?.my ?? 0) + Math.abs(q?.my ?? 0)
            for (const c of r.cases) {
              if (!c.caseId.startsWith('W')) continue
              wfx = Math.max(wfx, Math.abs(c.fx))
              wfy = Math.max(wfy, Math.abs(c.fy))
              mx = Math.max(mx, Math.abs(c.mx))
              my = Math.max(my, Math.abs(c.my))
            }
            return (
              <tr key={r.columnId}>
                <td style={{ fontWeight: 600 }}>{r.name}</td>
                <td>{fmt(g?.fz ?? 0, 0)}</td>
                <td>{fmt(q?.fz ?? 0, 0)}</td>
                <td>{fmt(wfx, 0)}</td>
                <td>{fmt(wfy, 0)}</td>
                <td>{fmt(mx, 0)}</td>
                <td>{fmt(my, 0)}</td>
                <td style={{ fontWeight: 600 }}>{fmt(r.fzEluMax, 0)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <Footnote>
        Reações no topo da fundação (características, passe ELS). Exportável como prancha "Planta de
        cargas" na aba Pranchas — dados p/ o projetista de fundações.
      </Footnote>
    </>
  )
}

// ---------------------------------------------------------------------------
// aba: escadas
// ---------------------------------------------------------------------------

function EscadasTab({ results }: { results: AnalysisResults }) {
  const items = results.stairDesign
  if (items.length === 0) {
    return (
      <Empty text="Nenhuma escada no modelo — desenhe uma região de carga do tipo escada na planta." />
    )
  }
  return (
    <>
      <table className="table">
        <thead>
          <tr>
            <th>Escada</th>
            <th>Planta</th>
            <th>Vão (m)</th>
            <th>θ</th>
            <th>Degraus</th>
            <th>g / q (kN/m²)</th>
            <th>Md (kN·m/m)</th>
            <th>As (cm²/m)</th>
            <th>Armadura</th>
            <th>Distribuição</th>
            <th>Flecha (mm)</th>
            <th>Blondel</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {items.map((s) => {
            const d = s.design
            return (
              <tr key={s.regionId} title={d.notes.join(' · ') || undefined}>
                <td style={{ fontWeight: 600 }}>{s.name}</td>
                <td style={{ fontFamily: 'var(--sans)' }}>{s.levelName}</td>
                <td>{fmt(d.span, 2)}</td>
                <td>{fmt(d.thetaDeg, 0)}°</td>
                <td>{d.steps}</td>
                <td>
                  {fmt(d.g, 1)} / {fmt(d.q, 1)}
                </td>
                <td>{fmt(d.md, 1)}</td>
                <td>{fmt(cm2(d.as), 2)}</td>
                <td>{d.spec}</td>
                <td>{d.distSpec}</td>
                <td>
                  {fmt(d.deflection * 1000, 1)} ≤ {fmt(d.deflectionLimit * 1000, 1)}
                </td>
                <td>
                  {d.blondelOk ? (
                    <span className="chip ok">{fmt(d.blondel, 0)} cm</span>
                  ) : (
                    <span className="chip warn">{fmt(d.blondel, 0)} cm</span>
                  )}
                </td>
                <td>
                  <StatusChip s={s.status} />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <Footnote>
        Lance dimensionado como laje armada em uma direção, biapoiado no vão em planta (NBR 6118
        §17.2 + NBR 6120). Cargas: laje inclinada (γc·t/cosθ) + degraus (γc·e/2) + revestimento +
        sobrecarga. Edite espelho/piso/espessura no inspetor da região. Patamares e apoios reais
        devem ser verificados no detalhamento.
      </Footnote>
    </>
  )
}

// ---------------------------------------------------------------------------
// aba: reservatórios
// ---------------------------------------------------------------------------

function ReservatoriosTab({ results }: { results: AnalysisResults }) {
  const items = results.tankDesign
  if (items.length === 0) {
    return (
      <Empty text="Nenhum reservatório no modelo — desenhe uma região de carga do tipo reservatório na planta." />
    )
  }
  return (
    <>
      {items.map((t) => {
        const d = t.design
        return (
          <div key={t.regionId} style={{ marginBottom: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', margin: '4px 0 8px' }}>
              <span style={{ fontSize: 13, fontWeight: 700 }}>
                {t.name} ({t.levelName})
              </span>
              <span className="chip">
                {fmt(d.a, 2)}×{fmt(d.b, 2)} m · lâmina {fmt(d.waterHeight, 2)} m ·{' '}
                {fmt(d.volume, 1)} m³
              </span>
              <span className="chip">peso operação {fmt(d.totalWeight, 0)} kN</span>
              <StatusChip s={t.status} />
            </div>
            <table className="table">
              <thead>
                <tr>
                  <th>Elemento</th>
                  <th>Esforço</th>
                  <th>Armadura</th>
                  <th>Complementar</th>
                  <th>Verificação</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style={{ fontWeight: 600 }}>Paredes (vertical)</td>
                  <td>Md = {fmt(d.wall.md, 1)} kN·m/m (engaste)</td>
                  <td>{d.wall.spec} (face interna)</td>
                  <td>horiz.: {d.wall.horizSpec} por face</td>
                  <td>
                    {d.wall.ok ? (
                      <span className="chip ok">
                        wk = {fmt(d.wall.wk * 1000, 2)} ≤ 0,2 mm
                      </span>
                    ) : (
                      <span className="chip err">wk = {fmt(d.wall.wk * 1000, 2)} mm</span>
                    )}
                  </td>
                </tr>
                <tr>
                  <td style={{ fontWeight: 600 }}>Fundo</td>
                  <td>
                    M+ = {fmt(d.bottom.dirA.mSpanD, 1)} · M− = {fmt(d.bottom.dirA.mSupportD, 1)}{' '}
                    kN·m/m
                  </td>
                  <td>
                    A: {d.bottom.dirA.spanSpec} · B: {d.bottom.dirB.spanSpec}
                  </td>
                  <td>negativas: {slabNegatives(d.bottom)}</td>
                  <td>
                    {d.bottom.dirA.ok && d.bottom.dirB.ok ? (
                      <span className="chip ok">OK</span>
                    ) : (
                      <span className="chip err">rever espessura</span>
                    )}
                  </td>
                </tr>
                <tr>
                  <td style={{ fontWeight: 600 }}>Tampa</td>
                  <td>M+ = {fmt(d.top.dirA.mSpanD, 1)} kN·m/m</td>
                  <td>
                    A: {d.top.dirA.spanSpec} · B: {d.top.dirB.spanSpec}
                  </td>
                  <td>sobrecarga 1,0 kN/m²</td>
                  <td>
                    {d.top.dirA.ok && d.top.dirB.ok ? (
                      <span className="chip ok">OK</span>
                    ) : (
                      <span className="chip err">rever espessura</span>
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
            {d.notes.map((n, i) => (
              <div key={i} className="faint" style={{ fontSize: 11, marginTop: 4 }}>
                {n}
              </div>
            ))}
          </div>
        )
      })}
      <Footnote>
        Paredes: empuxo hidrostático triangular (γw = 10 kN/m³), faixa vertical engastada na base
        — estanqueidade ELS-W (wk ≤ 0,2 mm). Fundo engastado no contorno; tampa apoiada. Edite
        lâmina/espessuras no inspetor da região.
      </Footnote>
    </>
  )
}

// ---------------------------------------------------------------------------
// aba: incêndio
// ---------------------------------------------------------------------------

const FIRE_STATUS: Record<FireStatus, { label: string; chip: string }> = {
  atende: { label: 'atende', chip: 'chip ok' },
  'nao-atende': { label: 'não atende', chip: 'chip err' },
  isento: { label: 'isento', chip: 'chip' },
  'nao-verificado': { label: 'não verificado', chip: 'chip warn' },
}

/** estribos do vão, faixa por faixa — a dica da coluna "Estribo" (issue #38) */
export function stirrupBandsText(d: BeamSpanDesign): string | undefined {
  const sh = d.shear
  if (!sh.bands || sh.phi === undefined) return undefined
  const phi = String(Math.round(sh.phi * 10000) / 10).replace('.', ',')
  const why = { cortante: 'armadura calculada', minima: 'armadura mínima', 'passo-maximo': 'passo máximo' } as const
  if (sh.bands.length === 1) {
    return sh.layout === 'faixas'
      ? `Uma faixa só (vão livre menor que 1,50 m): φ${phi} c/ ${fmt(sh.bands[0].spacing * 100, 0)} — ${why[sh.bands[0].governs]}`
      : `Passo único no vão, o da seção mais solicitada: φ${phi} c/ ${fmt(sh.bands[0].spacing * 100, 0)} — ${why[sh.bands[0].governs]}`
  }
  const lines = sh.bands.map(
    (b, i) =>
      `F${i + 1} · ${fmt(b.x0, 2)}–${fmt(b.x1, 2)} m · Vd = ${fmt(b.vd, 1)} kN · φ${phi} c/ ${fmt(b.spacing * 100, 0)} (${why[b.governs]})`,
  )
  const nZ = sh.zones?.length ?? sh.bands.length
  return [
    `Estribos por faixas: ${sh.bands.length} faixas${nZ < sh.bands.length ? `, reunidas em ${nZ} ${nZ === 1 ? 'trecho' : 'trechos'}` : ''}`,
    ...lines,
  ].join('\n')
}

/** resumo da situação de incêndio numa frase (aba e relatório) */
export function fireSummaryText(fire: AnalysisResults['fire']): string {
  if (!fire.enabled) return 'Não verificado — verificação de incêndio desativada.'
  const s = fire.summary
  if (fire.mode === 'isento') return `Edificação isenta de TRRF — ${s.isento} elemento(s) com a verificação dispensada.`
  const parts = [`${s.atende} atendem`]
  if (s['nao-atende'] > 0) parts.push(`${s['nao-atende']} NÃO atendem`)
  if (s['nao-verificado'] > 0) parts.push(`${s['nao-verificado']} não verificado(s)`)
  return parts.join(' · ') + '.'
}

export function IncendioTab({ results }: { results: AnalysisResults }) {
  const fire = results.fire
  if (!fire.enabled) {
    return (
      <Empty text="Não verificado — a verificação de incêndio está desativada. Habilite em Parâmetros do Projeto." />
    )
  }
  const exempt = fire.mode === 'isento'
  const groups: ['viga' | 'laje' | 'pilar', string][] = [
    ['viga', 'Vigas (tab. 4/5 — método tabular)'],
    ['laje', 'Lajes (tab. 6/7 — método tabular)'],
    ['pilar', 'Pilares (§8.4 — método analítico)'],
  ]
  const s = fire.summary
  const dash = (v: string) => (exempt ? '—' : v)
  return (
    <div data-testid="fire-tab">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', margin: '4px 0 6px', fontSize: 12 }}>
        <span className="chip" style={{ fontWeight: 700 }}>
          {exempt ? 'ISENTA de TRRF' : `TRRF = ${fire.trrf} min`}
        </span>
        <span className="chip">
          {exempt ? 'isenção declarada' : fire.mode === 'manual' ? 'definido manualmente' : 'automático (tabela)'}
        </span>
        {s.atende > 0 && <span className="chip ok">{s.atende} atendem</span>}
        {s['nao-atende'] > 0 && <span className="chip err">{s['nao-atende']} não atendem</span>}
        {s['nao-verificado'] > 0 && <span className="chip warn">{s['nao-verificado']} não verificados</span>}
        {s.isento > 0 && <span className="chip">{s.isento} isentos</span>}
      </div>
      <div style={{ fontSize: 11.5, marginBottom: 10, lineHeight: 1.5 }}>
        {fire.regulation ?? 'ABNT NBR 14432:2001'}
        {fire.basisItem ? ` — ${fire.basisItem}` : ''} · ocupação {fire.occupancy} ({fire.occupancyLabel}) · h ={' '}
        {fmt(fire.buildingHeight, 2)} m, classe {fire.heightClass} · {fire.stories} pav. · {fmt(fire.builtArea, 0)} m²
        {fire.builtAreaEstimated ? ' (estimada)' : ''}
        {fire.fireLoad !== undefined ? ` · ${fmt(fire.fireLoad, 0)} MJ/m²` : ''} · TRRF da tabela: {fire.trrfSuggested} min
        {fire.mode !== 'automatico' && (
          <div style={{ color: fire.justification ? undefined : 'var(--warn)' }}>
            Justificativa: {fire.justification ?? 'não informada — registre em Parâmetros do Projeto → Incêndio.'}
          </div>
        )}
      </div>

      {groups.map(([kind, title]) => {
        const items = fire.items.filter((i) => i.kind === kind)
        if (items.length === 0) return null
        const kindTrrf = items[0].trrf
        return (
          <div key={kind}>
            <SectionTitle>
              {title}
              {!exempt && kindTrrf !== fire.trrf ? ` — TRRF ${kindTrrf} min` : ''}
            </SectionTitle>
            <table className="table">
              <thead>
                <tr>
                  <th>Elemento</th>
                  <th>{kind === 'laje' ? 'h (mm)' : 'b (mm)'}</th>
                  <th>{kind === 'laje' ? 'h mín (mm)' : 'b mín (mm)'}</th>
                  <th>c1 (mm)</th>
                  <th>c1 req. (mm)</th>
                  {kind === 'pilar' && <th>TRF (min)</th>}
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.element} title={i.notes.join(' · ') || undefined}>
                    <td style={{ fontFamily: 'var(--sans)' }}>{i.element}</td>
                    <td>{fmt(i.dim, 0)}</td>
                    <td>{dash(fmt(i.dimRequired, 0))}</td>
                    <td>{fmt(i.c1, 0)}</td>
                    <td>{dash(fmt(i.c1Required, kind === 'viga' ? 1 : 0))}</td>
                    {kind === 'pilar' && <td>{i.trf !== undefined ? fmt(i.trf, 0) : '—'}</td>}
                    <td>
                      <span className={FIRE_STATUS[i.status].chip}>{FIRE_STATUS[i.status].label}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      })}

      {fire.notes.map((n, i) => (
        <div
          key={i}
          className={n.startsWith('ATENÇÃO') ? undefined : 'faint'}
          style={{ fontSize: 11, marginTop: 6, lineHeight: 1.5, color: n.startsWith('ATENÇÃO') ? 'var(--warn)' : undefined }}
        >
          {n}
        </div>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// aba: reações
// ---------------------------------------------------------------------------

function ReacoesTab({ results, project }: { results: AnalysisResults; project: Project }) {
  const eluCombos = useMemo(() => results.combos.filter((c) => c.type === 'ELU'), [results])
  const [comboId, setComboId] = useState(eluCombos[0]?.id ?? '')
  // se os resultados forem regenerados, o id selecionado pode não existir mais
  const effectiveId = eluCombos.some((c) => c.id === comboId)
    ? comboId
    : eluCombos[0]?.id ?? ''

  const reactions = useMemo<Reaction[] | null>(() => {
    if (!effectiveId) return null
    try {
      return comboReactions(results, effectiveId)
    } catch {
      return null
    }
  }, [results, effectiveId])

  const rows = useMemo(() => {
    if (!reactions) return null
    const list = reactions.map((r) => {
      const node = results.model.nodes.find((n) => n.id === r.nodeId)
      const col = node
        ? project.columns.find((c) => Math.hypot(c.pos.x - node.x, c.pos.y - node.y) < 0.1)
        : undefined
      return { r, x: node?.x ?? NaN, y: node?.y ?? NaN, name: col?.name ?? '—' }
    })
    list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true }))
    return list
  }, [reactions, results, project])

  if (eluCombos.length === 0) return <Empty text="Nenhuma combinação ELU disponível." />

  const sum = reactions?.reduce(
    (a, r) => ({ fx: a.fx + r.fx, fy: a.fy + r.fy, fz: a.fz + r.fz }),
    { fx: 0, fy: 0, fz: 0 },
  )

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
        <span className="label" style={{ margin: 0 }}>
          Combinação ELU
        </span>
        <select
          className="select"
          style={{ minWidth: 280 }}
          value={effectiveId}
          onChange={(e) => setComboId(e.target.value)}
        >
          {eluCombos.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </div>

      {!rows ? (
        <Empty text="Reações indisponíveis para esta combinação." />
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Nó</th>
              <th>Pilar</th>
              <th>x (m)</th>
              <th>y (m)</th>
              <th>Fz (kN)</th>
              <th>Fx (kN)</th>
              <th>Fy (kN)</th>
              <th>Mx (kN·m)</th>
              <th>My (kN·m)</th>
              <th>Mz (kN·m)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ r, x, y, name }) => (
              <tr key={r.nodeId}>
                <td>{r.nodeId}</td>
                <td style={{ fontWeight: 600 }}>{name}</td>
                <td>{fmt(x, 2)}</td>
                <td>{fmt(y, 2)}</td>
                <td style={{ fontWeight: 600 }}>{fmt(r.fz, 1)}</td>
                <td>{fmt(r.fx, 1)}</td>
                <td>{fmt(r.fy, 1)}</td>
                <td>{fmt(r.mx, 1)}</td>
                <td>{fmt(r.my, 1)}</td>
                <td>{fmt(r.mz, 1)}</td>
              </tr>
            ))}
          </tbody>
          {sum && (
            <tfoot>
              <tr>
                <td
                  colSpan={4}
                  style={{ fontWeight: 700, borderTop: '2px solid var(--border-strong)' }}
                >
                  Σ
                </td>
                <td style={{ fontWeight: 700, borderTop: '2px solid var(--border-strong)' }}>
                  {fmt(sum.fz, 1)}
                </td>
                <td style={{ fontWeight: 700, borderTop: '2px solid var(--border-strong)' }}>
                  {fmt(sum.fx, 1)}
                </td>
                <td style={{ fontWeight: 700, borderTop: '2px solid var(--border-strong)' }}>
                  {fmt(sum.fy, 1)}
                </td>
                <td style={{ borderTop: '2px solid var(--border-strong)' }}>—</td>
                <td style={{ borderTop: '2px solid var(--border-strong)' }}>—</td>
                <td style={{ borderTop: '2px solid var(--border-strong)' }}>—</td>
              </tr>
            </tfoot>
          )}
        </table>
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// aba: quantitativos
// ---------------------------------------------------------------------------

function StatCard({
  label,
  value,
  unit,
  sub,
}: {
  label: string
  value: string
  unit?: string
  sub?: string
}) {
  return (
    <div style={{ background: 'var(--bg-2)', borderRadius: 8, padding: 14 }}>
      <div
        style={{
          fontSize: 10.5,
          textTransform: 'uppercase',
          letterSpacing: 0.6,
          color: 'var(--text-dim)',
          fontWeight: 600,
        }}
      >
        {label}
      </div>
      <div style={{ marginTop: 6 }}>
        <span className="mono" style={{ fontSize: 20, fontWeight: 700, color: 'var(--accent)' }}>
          {value}
        </span>
        {unit && (
          <span className="muted" style={{ fontSize: 12, marginLeft: 5 }}>
            {unit}
          </span>
        )}
      </div>
      {sub && (
        <div className="faint" style={{ fontSize: 11, marginTop: 5, lineHeight: 1.4 }}>
          {sub}
        </div>
      )}
    </div>
  )
}

/** área aproximada = Σ áreas de laje por pavimento (todos os níveis com planta) */
function approxArea(project: Project): number {
  const byPlan = new Map<string, number>()
  for (const pl of project.plans) {
    byPlan.set(
      pl.id,
      pl.slabs.reduce((a, s) => a + polygonArea(s.polygon), 0),
    )
  }
  return project.levels.reduce(
    (a, l) => a + (l.planId ? byPlan.get(l.planId) ?? 0 : 0),
    0,
  )
}

function QuantitativosTab({ results, project }: { results: AnalysisResults; project: Project }) {
  const q = results.quantities
  const steel = results.detailing.steel
  const area = useMemo(() => approxArea(project), [project])

  return (
    <>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, minmax(190px, 1fr))',
          gap: 12,
          maxWidth: 980,
        }}
      >
        <StatCard
          label="Concreto total"
          value={fmt(q.concrete.total, 1)}
          unit="m³"
          sub={`pilares ${fmt(q.concrete.columns, 1)} · vigas ${fmt(q.concrete.beams, 1)} · lajes ${fmt(q.concrete.slabs, 1)} m³`}
        />
        <StatCard
          label="Forma"
          value={fmt(q.formwork, 0)}
          unit="m²"
          sub="área de contato estimada"
        />
        <StatCard
          label="Aço total"
          value={fmt(q.steel.total, 0)}
          unit="kg"
          sub={`vigas (dim.) ${fmt(q.steel.beamsDesigned, 0)} · pilares (dim.) ${fmt(q.steel.columnsEstimated, 0)} · lajes (malhas dim.) ${fmt(q.steel.slabsEstimated, 0)} kg`}
        />
        <StatCard
          label="Taxa de aço"
          value={fmt(q.steel.ratePerM3, 1)}
          unit="kg/m³"
          sub="massa de aço / volume de concreto"
        />
        <StatCard
          label="Área construída aprox."
          value={fmt(area, 0)}
          unit="m²"
          sub="Σ áreas de laje por pavimento"
        />
        <StatCard
          label="Aço por área"
          value={area > 0 ? fmt(q.steel.total / area, 1) : '—'}
          unit="kg/m²"
          sub="indicador p/ orçamento preliminar"
        />
      </div>

      {q.cost.enabled && (
        <>
          <SectionTitle>Estimativa de custo da estrutura</SectionTitle>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, minmax(170px, 1fr))',
              gap: 12,
              maxWidth: 980,
            }}
          >
            <StatCard
              label="Concreto"
              value={`R$ ${fmt(q.cost.concrete, 0)}`}
              unit=""
              sub={`${fmt(project.settings.costs.concretePerM3, 0)} R$/m³`}
            />
            <StatCard
              label="Aço (c/ perdas)"
              value={`R$ ${fmt(q.cost.steel, 0)}`}
              unit=""
              sub={`${fmt(project.settings.costs.steelPerKg, 2)} R$/kg`}
            />
            <StatCard
              label="Fôrmas"
              value={`R$ ${fmt(q.cost.formwork, 0)}`}
              unit=""
              sub={`${fmt(project.settings.costs.formworkPerM2, 0)} R$/m²`}
            />
            <StatCard
              label="TOTAL estimado"
              value={`R$ ${fmt(q.cost.total, 0)}`}
              unit=""
              sub={
                q.cost.perSlabArea
                  ? `≈ R$ ${fmt(q.cost.perSlabArea, 0)}/m² de laje — custos editáveis nas configurações`
                  : 'custos unitários editáveis nas configurações'
              }
            />
          </div>
        </>
      )}

      <SectionTitle>Relação de aço por elemento</SectionTitle>
      {steel.items.length === 0 ? (
        <Empty text="Sem relação de aço — detalhamento indisponível." />
      ) : (
        <SteelSchedule steel={steel} projectName={project.name} />
      )}

      <SectionTitle>Resumo do aço por bitola</SectionTitle>
      {steel.byPhi.length === 0 ? (
        <Empty text="Sem tabela de aço — detalhamento indisponível." />
      ) : (
        <table className="table" style={{ maxWidth: 380 }}>
          <thead>
            <tr>
              <th>φ (mm)</th>
              <th>Massa (kg)</th>
            </tr>
          </thead>
          <tbody>
            {steel.byPhi.map((r) => (
              <tr key={r.phi}>
                <td>φ {fmtPhi(r.phi)}</td>
                <td>{fmt(r.kg, 1)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td style={{ fontWeight: 700, borderTop: '2px solid var(--border-strong)' }}>
                Total
              </td>
              <td style={{ fontWeight: 700, borderTop: '2px solid var(--border-strong)' }}>
                {fmt(steel.totalKg, 1)}
              </td>
            </tr>
            <tr>
              <td>Total c/ perdas (10%)</td>
              <td style={{ fontWeight: 700 }}>{fmt(steel.totalWithWaste, 1)}</td>
            </tr>
          </tfoot>
        </table>
      )}

      <Footnote>
        Aço de vigas e pilares dimensionado (detalhamento preliminar); lajes com malhas
        dimensionadas pelo método de Marcus ou pela grelha (conforme configuração). Valores para
        orçamento preliminar.
      </Footnote>
    </>
  )
}

// ---------------------------------------------------------------------------
// aba: relatório (imprimível)
// ---------------------------------------------------------------------------

const PRINT_CSS = `@media print { body * { visibility: hidden; } .print-root, .print-root * { visibility: visible; } .print-root { position: fixed; inset: 0; overflow: visible; border-radius: 0; } }`

const AGG_LABEL: Record<string, string> = {
  basalto: 'basalto',
  granito: 'granito',
  calcario: 'calcário',
  arenito: 'arenito',
}

const DIR_LABEL: Record<string, string> = { XP: 'X+', XN: 'X−', YP: 'Y+', YN: 'Y−' }

const rH3: CSSProperties = {
  fontSize: 13.5,
  fontWeight: 700,
  margin: '20px 0 6px',
  borderBottom: '1px solid #bbb',
  paddingBottom: 3,
}
const rTable: CSSProperties = { width: '100%', borderCollapse: 'collapse', margin: '6px 0 10px' }
const rTh: CSSProperties = {
  textAlign: 'left',
  fontSize: 9.5,
  textTransform: 'uppercase',
  letterSpacing: 0.5,
  color: '#555',
  borderBottom: '1.5px solid #888',
  padding: '3px 6px',
}
const rTd: CSSProperties = {
  fontSize: 11,
  padding: '3px 6px',
  borderBottom: '1px solid #ddd',
  fontFamily: 'var(--mono)',
}

function Dl({ rows }: { rows: [string, string][] }) {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: '170px 1fr',
        rowGap: 3,
        columnGap: 10,
        fontSize: 11.5,
        margin: '6px 0 10px',
      }}
    >
      {rows.map(([k, v]) => (
        <Fragment key={k}>
          <div style={{ color: '#555' }}>{k}</div>
          <div>{v}</div>
        </Fragment>
      ))}
    </div>
  )
}

function RelatorioTab({ results, project }: { results: AnalysisResults; project: Project }) {
  const s = project.settings
  const floors = project.levels.filter((l) => l.planId !== null).length
  const height = project.levels[project.levels.length - 1]?.elevation ?? 0
  const concreteLabel =
    CONCRETE_CLASSES.find((c) => c.fck === s.concrete.fck)?.label ??
    `fck ${fmt(s.concrete.fck / 1000, 0)} MPa`
  const cover = COVER_BY_CAA[s.caa]
  const q = results.quantities
  const steel = results.detailing.steel
  const groups = useMemo(() => beamGroups(results), [results])
  const cols = useMemo(() => byName(results.columnDesign), [results])
  const slabs = useMemo(
    () =>
      [...results.slabDesign].sort(
        (a, b) =>
          a.levelName.localeCompare(b.levelName, 'pt-BR', { numeric: true }) ||
          a.name.localeCompare(b.name, 'pt-BR', { numeric: true }),
      ),
    [results],
  )
  const footings = useMemo(() => byName(results.foundations), [results])
  const wind = results.model.wind
  const today = new Date().toLocaleDateString('pt-BR')

  return (
    <>
      <style>{PRINT_CSS}</style>

      <div className="no-print" style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }}>
        <button className="btn btn-primary" onClick={() => window.print()}>
          <IconPrint size={14} />
          Imprimir / Salvar PDF
        </button>
      </div>

      <div
        className="print-root"
        style={{
          background: '#fff',
          color: '#111',
          padding: 32,
          borderRadius: 8,
          maxWidth: 800,
          margin: '0 auto',
        }}
      >
        {/* cabeçalho */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'baseline',
            borderBottom: '2px solid #111',
            paddingBottom: 8,
          }}
        >
          <div>
            <div style={{ fontSize: 17, fontWeight: 800 }}>
              HyperFrame — Memória de Cálculo (Resumo)
            </div>
            <div style={{ fontSize: 12.5, marginTop: 3, fontWeight: 600 }}>{project.name}</div>
          </div>
          <div style={{ fontSize: 10.5, textAlign: 'right', color: '#444' }}>
            {project.author && <div>Autor: {project.author}</div>}
            {project.city && <div>{project.city}</div>}
            <div>{today}</div>
          </div>
        </div>

        {/* 1 — dados */}
        <h3 style={rH3}>1. Dados do projeto</h3>
        <Dl
          rows={[
            ['Pavimentos', `${floors} (altura total ${fmt(height, 2)} m)`],
            [
              'Concreto',
              `${concreteLabel} — agregado ${AGG_LABEL[s.concrete.aggregate] ?? s.concrete.aggregate} — γc ${fmt(s.concrete.gammaC, 2)}`,
            ],
            ['Aço', `CA-50 (fyk 500 MPa · γs ${fmt(s.steel.gammaS, 2)})`],
            [
              'CAA / cobrimentos',
              `${s.caa} — laje ${fmt(cm(cover.slab), 1)} cm · viga ${fmt(cm(cover.beam), 1)} cm · pilar ${fmt(cm(cover.column), 1)} cm`,
            ],
            [
              'Rigidez (ELU global)',
              `vigas ${fmt(s.stiffnessReduction.beams, 1)}·EI · pilares ${fmt(s.stiffnessReduction.columns, 1)}·EI (NBR 6118 §15.7.3)`,
            ],
            [
              'Modelo',
              `${results.model.stats.nodes} nós · ${results.model.stats.members} barras · ${results.model.stats.dofs} GDL`,
            ],
          ]}
        />

        {/* 2 — vento */}
        <h3 style={rH3}>2. Vento (NBR 6123)</h3>
        {s.wind.enabled && wind ? (
          <>
            <Dl
              rows={[
                [
                  'Parâmetros',
                  `V0 = ${fmt(s.wind.v0, 0)} m/s · S1 = ${fmt(s.wind.s1, 2)} · categoria ${ROMAN[s.wind.category - 1]} · classe ${s.wind.windClass} · grupo ${s.wind.s3Group} (S3)`,
                ],
              ]}
            />
            <table style={rTable}>
              <thead>
                <tr>
                  <th style={rTh}>Direção</th>
                  <th style={rTh}>Ca</th>
                  <th style={rTh}>Largura de fachada (m)</th>
                  <th style={rTh}>Força total (kN)</th>
                </tr>
              </thead>
              <tbody>
                {wind.map((w) => (
                  <tr key={w.dir}>
                    <td style={rTd}>{DIR_LABEL[w.dir] ?? w.dir}</td>
                    <td style={rTd}>{fmt(w.ca, 2)}</td>
                    <td style={rTd}>{fmt(w.facadeWidth, 2)}</td>
                    <td style={rTd}>{fmt(w.totalForce, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : (
          <p style={{ fontSize: 11.5, margin: '6px 0 10px' }}>Ação do vento desconsiderada.</p>
        )}

        {/* 3 — estabilidade */}
        <h3 style={rH3}>3. Estabilidade global</h3>
        {results.stability.gammaZ.length > 0 && (
          <table style={rTable}>
            <thead>
              <tr>
                <th style={rTh}>Direção</th>
                <th style={rTh}>Combinação</th>
                <th style={rTh}>γz</th>
                <th style={rTh}>Classificação</th>
              </tr>
            </thead>
            <tbody>
              {results.stability.gammaZ.map((g) => (
                <tr key={`${g.dir}-${g.comboId}`}>
                  <td style={rTd}>{g.dir}</td>
                  <td style={{ ...rTd, fontFamily: 'inherit' }}>{g.comboLabel}</td>
                  <td style={{ ...rTd, fontWeight: 700 }}>{fmt(g.value, 3)}</td>
                  <td style={{ ...rTd, fontFamily: 'inherit' }}>{GAMMAZ_TEXT[g.classification]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {results.stability.alpha.length > 0 && (
          <Dl
            rows={results.stability.alpha.map((a) => [
              `Parâmetro α (${a.dir.toUpperCase()})`,
              `α = ${fmt(a.value, 3)} · α1 = ${fmt(a.limit, 3)} → ${a.ok ? 'nós fixos' : 'considerar efeitos de 2ª ordem'}`,
            ])}
          />
        )}
        {results.stability.gammaZ.length === 0 && results.stability.alpha.length === 0 && (
          <p style={{ fontSize: 11.5, margin: '6px 0 10px' }}>
            Sem verificações de estabilidade (vento desabilitado).
          </p>
        )}
        {results.model.imperfections && (
          <p style={{ fontSize: 11.5, margin: '6px 0 4px' }}>
            Desaprumo global (§11.3.3.4.1): θa = 1/
            {fmt(1 / results.model.imperfections.thetaA, 0)} —{' '}
            {results.model.imperfections.rules
              .map((r) => `${r.dir.replace('P', '+').replace('N', '−')}: ${RULE_TEXT[r.rule]}`)
              .join(' · ')}
            .
          </p>
        )}
        {results.stability.secondOrder.applied && (
          <p style={{ fontSize: 11.5, margin: '2px 0 10px' }}>
            2ª ordem global aproximada (§15.7.2): esforços horizontais ELU majorados por 0,95·γz —{' '}
            {results.stability.secondOrder.factors
              .filter((f) => f.factor > 1)
              .map((f) => `${f.dir}: ×${fmt(f.factor, 3)}`)
              .join(' · ')}
            .
          </p>
        )}

        {results.modal && (
          <>
            <p style={{ fontSize: 11.5, fontWeight: 700, margin: '10px 0 4px' }}>
              Análise modal (rigidez ELS; massa = G + {fmt(100 * results.modal.liveFraction, 0)}%
              Q = {fmt(results.modal.totalMass, 1)} t)
            </p>
            <table style={rTable}>
              <thead>
                <tr>
                  <th style={rTh}>Modo</th>
                  <th style={rTh}>T (s)</th>
                  <th style={rTh}>f (Hz)</th>
                  <th style={rTh}>massa ef. X</th>
                  <th style={rTh}>massa ef. Y</th>
                </tr>
              </thead>
              <tbody>
                {results.modal.modes.slice(0, 4).map((m) => (
                  <tr key={m.n}>
                    <td style={rTd}>{m.n}</td>
                    <td style={rTd}>{fmt(m.T, 3)}</td>
                    <td style={rTd}>{fmt(m.freq, 2)}</td>
                    <td style={rTd}>{fmt(100 * m.effMassX, 1)}%</td>
                    <td style={rTd}>{fmt(100 * m.effMassY, 1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        {results.seismic && results.seismic.method !== 'isento' && (
          <>
            <p style={{ fontSize: 11.5, fontWeight: 700, margin: '10px 0 4px' }}>
              Ação sísmica — NBR 15421 ({results.seismic.method === 'simplificado'
                ? 'processo simplificado, zona 1 (§8)'
                : results.seismic.method === 'espectral'
                  ? 'método espectral, SRSS + regra 0,85·H (§10)'
                  : 'forças horizontais equivalentes (§9)'})
            </p>
            <p style={{ fontSize: 11.5, margin: '2px 0 6px' }}>
              ag = {fmt(results.seismic.ag, 3)}g · terreno {results.seismic.soilClass} · ags0 ={' '}
              {fmt(results.seismic.ags0, 3)}g · ags1 = {fmt(results.seismic.ags1, 3)}g ·{' '}
              {results.seismic.systemLabel} (R = {fmt(results.seismic.R, 1)}; Cd ={' '}
              {fmt(results.seismic.Cd, 1)}) · I = {fmt(results.seismic.I, 2)} · W ={' '}
              {fmt(results.seismic.W, 0)} kN ·{' '}
              {results.seismic.dirs
                .map(
                  (d) =>
                    `${d.dir}: T = ${fmt(d.T, 3)} s, Cs = ${fmt(d.cs, 4)}, H = ${fmt(d.H, 1)} kN, ` +
                    `drifts ${d.allDriftsOk ? 'OK' : 'EXCEDIDOS'}`,
                )
                .join(' · ')}
              . δx = Cd·δxe/I (§9.5); θ conforme §9.6.
            </p>
          </>
        )}

        {/* 4 — quantitativos */}
        <h3 style={rH3}>4. Quantitativos</h3>
        <table style={rTable}>
          <thead>
            <tr>
              <th style={rTh}>Item</th>
              <th style={rTh}>Quantidade</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style={{ ...rTd, fontFamily: 'inherit' }}>
                Concreto (pilares {fmt(q.concrete.columns, 1)} · vigas {fmt(q.concrete.beams, 1)} ·
                lajes {fmt(q.concrete.slabs, 1)} m³)
              </td>
              <td style={rTd}>{fmt(q.concrete.total, 1)} m³</td>
            </tr>
            <tr>
              <td style={{ ...rTd, fontFamily: 'inherit' }}>Forma (área de contato)</td>
              <td style={rTd}>{fmt(q.formwork, 0)} m²</td>
            </tr>
            <tr>
              <td style={{ ...rTd, fontFamily: 'inherit' }}>
                Aço (vigas dim. {fmt(q.steel.beamsDesigned, 0)} · pilares dim.{' '}
                {fmt(q.steel.columnsEstimated, 0)} · malhas de laje {fmt(q.steel.slabsEstimated, 0)}{' '}
                kg)
              </td>
              <td style={rTd}>{fmt(q.steel.total, 0)} kg</td>
            </tr>
            <tr>
              <td style={{ ...rTd, fontFamily: 'inherit' }}>Taxa média de aço</td>
              <td style={rTd}>{fmt(q.steel.ratePerM3, 1)} kg/m³</td>
            </tr>
          </tbody>
        </table>

        {/* 5 — vigas */}
        <h3 style={rH3}>5. Vigas — dimensionamento (resumo)</h3>
        <table style={rTable}>
          <thead>
            <tr>
              <th style={rTh}>Viga</th>
              <th style={rTh}>Vão</th>
              <th style={rTh}>L (m)</th>
              <th style={rTh}>Seção (cm)</th>
              <th style={rTh}>As+ (cm²)</th>
              <th style={rTh}>Barras+</th>
              <th style={rTh}>As− esq (cm²)</th>
              <th style={rTh}>Barras− esq</th>
              <th style={rTh}>As− dir (cm²)</th>
              <th style={rTh}>Barras− dir</th>
              <th style={rTh}>Estribos</th>
              <th style={rTh}>Status</th>
            </tr>
          </thead>
          <tbody>
            {groups.flatMap(([name, spans]) =>
              spans.map((d) => (
                <tr key={`${d.beamId}-${d.spanIndex}`}>
                  <td style={rTd}>{name}</td>
                  <td style={rTd}>{d.spanIndex + 1}</td>
                  <td style={rTd}>{fmt(d.length, 2)}</td>
                  <td style={rTd}>
                    {fmtCmDim(d.section.bw)}×{fmtCmDim(d.section.h)}
                  </td>
                  <td style={rTd}>{fmt(cm2(d.positive.as), 2)}</td>
                  <td style={rTd}>{d.positive.bars}</td>
                  <td style={rTd}>{d.negLeft ? fmt(cm2(d.negLeft.as), 2) : '—'}</td>
                  <td style={rTd}>{d.negLeft?.bars ?? '—'}</td>
                  <td style={rTd}>{d.negRight ? fmt(cm2(d.negRight.as), 2) : '—'}</td>
                  <td style={rTd}>{d.negRight?.bars ?? '—'}</td>
                  <td style={rTd}>{d.shear.spec}</td>
                  <td
                    style={{
                      ...rTd,
                      fontFamily: 'inherit',
                      fontWeight: 600,
                      color:
                        d.status === 'falha' ? '#c00' : d.status === 'atencao' ? '#a15c00' : '#0a7d43',
                    }}
                  >
                    {STATUS_TEXT[d.status]}
                  </td>
                </tr>
              )),
            )}
          </tbody>
        </table>

        {/* 5a — pilares */}
        <h3 style={rH3}>5a. Pilares — dimensionamento (resumo)</h3>
        {cols.length === 0 ? (
          <p style={{ fontSize: 11.5, margin: '6px 0 10px' }}>Nenhum pilar dimensionado.</p>
        ) : (
          <table style={rTable}>
            <thead>
              <tr>
                <th style={rTh}>Pilar</th>
                <th style={rTh}>Seção (cm)</th>
                <th style={rTh}>As (cm²)</th>
                <th style={rTh}>Barras</th>
                <th style={rTh}>Utilização</th>
              </tr>
            </thead>
            <tbody>
              {cols.map((c) => (
                <tr key={c.columnId}>
                  <td style={rTd}>{c.name}</td>
                  <td style={rTd}>
                    {c.sectionLabel}
                  </td>
                  <td style={rTd}>{fmt(cm2(c.as), 2)}</td>
                  <td style={rTd}>{c.bars || '—'}</td>
                  <td style={rTd}>
                    {Number.isFinite(c.utilization) ? `${fmt(c.utilization * 100, 0)}%` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {/* 5b — lajes */}
        <h3 style={rH3}>5b. Lajes — malhas (resumo)</h3>
        {slabs.length === 0 ? (
          <p style={{ fontSize: 11.5, margin: '6px 0 10px' }}>Nenhuma laje no modelo.</p>
        ) : (
          <table style={rTable}>
            <thead>
              <tr>
                <th style={rTh}>Laje</th>
                <th style={rTh}>Pavimento</th>
                <th style={rTh}>Malha vão A</th>
                <th style={rTh}>Malha vão B</th>
                <th style={rTh}>Negativos</th>
              </tr>
            </thead>
            <tbody>
              {slabs.map((sl) => (
                <tr key={sl.slabId}>
                  <td style={rTd}>{sl.name}</td>
                  <td style={{ ...rTd, fontFamily: 'inherit' }}>{sl.levelName}</td>
                  {sl.design ? (
                    <>
                      <td style={rTd}>{sl.design.dirA.spanSpec}</td>
                      <td style={rTd}>{sl.design.dirB.spanSpec}</td>
                      <td style={rTd}>{slabNegatives(sl.design)}</td>
                    </>
                  ) : sl.gridDesign ? (
                    <>
                      <td style={rTd}>{sl.gridDesign.specX}</td>
                      <td style={rTd}>{sl.gridDesign.specY}</td>
                      <td style={rTd}>
                        {sl.gridDesign.specXSup} / {sl.gridDesign.specYSup}
                      </td>
                    </>
                  ) : (
                    <td colSpan={3} style={{ ...rTd, fontFamily: 'inherit' }}>
                      manual — laje não retangular
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {/* 5c — fundações */}
        <h3 style={rH3}>
          5c. Fundações — {project.settings.foundation.type === 'estacas' ? 'blocos sobre estacas' : 'sapatas'}{' '}
          (resumo)
        </h3>
        {footings.length === 0 ? (
          <p style={{ fontSize: 11.5, margin: '6px 0 10px' }}>Nenhuma fundação dimensionada.</p>
        ) : project.settings.foundation.type === 'estacas' ? (
          <>
            <p style={{ fontSize: 11.5, margin: '6px 0 4px' }}>
              Estacas {project.settings.foundation.pileLabel} — φ{' '}
              {fmtCmDim(project.settings.foundation.pileDiameter)} cm,{' '}
              {fmt(project.settings.foundation.pileCapacity, 0)} kN/estaca (orientativo — exige
              laudo geotécnico, NBR 6122). Blocos pelo método das bielas (Blévot).
            </p>
            <table style={rTable}>
              <thead>
                <tr>
                  <th style={rTh}>Pilar</th>
                  <th style={rTh}>Estacas</th>
                  <th style={rTh}>Carga/estaca (kN)</th>
                  <th style={rTh}>Bloco a×b×h (m)</th>
                  <th style={rTh}>Tirante</th>
                </tr>
              </thead>
              <tbody>
                {footings.map((f) =>
                  f.pileCap ? (
                    <tr key={f.columnId}>
                      <td style={rTd}>{f.name}</td>
                      <td style={rTd}>{f.pileCap.nPiles}</td>
                      <td style={rTd}>{fmt(f.pileCap.pileLoad, 0)}</td>
                      <td style={rTd}>
                        {fmt(f.pileCap.planA, 2)}×{fmt(f.pileCap.planB, 2)}×{fmt(f.pileCap.h, 2)}
                      </td>
                      <td style={rTd}>{f.pileCap.mainSpec}</td>
                    </tr>
                  ) : null,
                )}
              </tbody>
            </table>
          </>
        ) : (
          <>
            <p style={{ fontSize: 11.5, margin: '6px 0 4px' }}>
              Solo: {project.settings.soil.label} — σadm = {fmt(project.settings.soil.sigmaAdm, 0)}{' '}
              kPa (orientativo — exige sondagem SPT, NBR 6122).
            </p>
            <table style={rTable}>
              <thead>
                <tr>
                  <th style={rTh}>Pilar</th>
                  <th style={rTh}>Sapata a×b×h (m)</th>
                  <th style={rTh}>σ / σmax (kPa)</th>
                </tr>
              </thead>
              <tbody>
                {footings.map((f) =>
                  f.footing ? (
                    <tr key={f.columnId}>
                      <td style={rTd}>{f.name}</td>
                      <td style={rTd}>
                        {fmt(f.footing.a, 2)}×{fmt(f.footing.b, 2)}×{fmt(f.footing.h, 2)}
                      </td>
                      <td style={rTd}>
                        {fmt(f.footing.sigma, 0)} / {fmt(f.footing.sigmaMax, 0)}
                      </td>
                    </tr>
                  ) : null,
                )}
              </tbody>
            </table>
          </>
        )}

        {/* 5d — escadas e reservatórios */}
        {results.stairDesign.length > 0 && (
          <>
            <h3 style={rH3}>5d. Escadas (lances)</h3>
            <table style={rTable}>
              <thead>
                <tr>
                  <th style={rTh}>Escada</th>
                  <th style={rTh}>Vão (m)</th>
                  <th style={rTh}>Md (kN·m/m)</th>
                  <th style={rTh}>Armadura</th>
                  <th style={rTh}>Distribuição</th>
                </tr>
              </thead>
              <tbody>
                {results.stairDesign.map((s) => (
                  <tr key={s.regionId}>
                    <td style={rTd}>
                      {s.name} ({s.levelName})
                    </td>
                    <td style={rTd}>{fmt(s.design.span, 2)}</td>
                    <td style={rTd}>{fmt(s.design.md, 1)}</td>
                    <td style={rTd}>{s.design.spec}</td>
                    <td style={rTd}>{s.design.distSpec}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        {results.tankDesign.length > 0 && (
          <>
            <h3 style={rH3}>5e. Reservatórios</h3>
            <table style={rTable}>
              <thead>
                <tr>
                  <th style={rTh}>Reservatório</th>
                  <th style={rTh}>Planta (m)</th>
                  <th style={rTh}>Volume (m³)</th>
                  <th style={rTh}>Parede (vert.)</th>
                  <th style={rTh}>Fundo A/B</th>
                  <th style={rTh}>wk parede (mm)</th>
                </tr>
              </thead>
              <tbody>
                {results.tankDesign.map((t) => (
                  <tr key={t.regionId}>
                    <td style={rTd}>
                      {t.name} ({t.levelName})
                    </td>
                    <td style={rTd}>
                      {fmt(t.design.a, 2)}×{fmt(t.design.b, 2)}×{fmt(t.design.waterHeight, 2)}
                    </td>
                    <td style={rTd}>{fmt(t.design.volume, 1)}</td>
                    <td style={rTd}>{t.design.wall.spec}</td>
                    <td style={rTd}>
                      {t.design.bottom.dirA.spanSpec} / {t.design.bottom.dirB.spanSpec}
                    </td>
                    <td style={rTd}>{fmt(t.design.wall.wk * 1000, 2)} ≤ 0,20</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        {/* 5f — incêndio */}
        {results.fire.enabled && (
          <>
            <h3 style={rH3}>5f. Situação de incêndio (NBR 14432 / NBR 15200)</h3>
            <p style={{ fontSize: 11.5, margin: '6px 0 4px' }}>
              {results.fire.mode === 'isento'
                ? `Edificação considerada isenta de TRRF por declaração do responsável técnico${results.fire.basisItem ? ` (${results.fire.basisItem})` : ''}. `
                : `TRRF adotado: ${results.fire.trrf} min${results.fire.mode === 'manual' ? ', informado pelo engenheiro' : ''} (ocupação ${results.fire.occupancy}, altura ${fmt(results.fire.buildingHeight, 1)} m → tabela: ${results.fire.trrfSuggested} min). `}
              Resultado: {fireSummaryText(results.fire)}
              {results.fire.mode !== 'automatico' ? ` Justificativa: ${results.fire.justification ?? 'não informada'}.` : ''}
            </p>
            {!results.fire.allOk && (
              <ul style={{ margin: '4px 0 10px', paddingLeft: 18 }}>
                {results.fire.items
                  .filter((i) => !i.ok)
                  .slice(0, 12)
                  .map((i) => (
                    <li key={i.element} style={{ fontSize: 11, marginBottom: 2 }}>
                      {i.element}: c1 = {fmt(i.c1, 0)} mm (req. {fmt(i.c1Required, 0)} mm)
                      {i.trf !== undefined ? ` · TRF = ${fmt(i.trf, 0)} min` : ''}
                    </li>
                  ))}
              </ul>
            )}
          </>
        )}

        {/* 6 — tabela de aço */}
        <h3 style={rH3}>6. Tabela de aço (por bitola)</h3>
        {steel.byPhi.length === 0 ? (
          <p style={{ fontSize: 11.5, margin: '6px 0 10px' }}>Tabela de aço indisponível.</p>
        ) : (
          <table style={{ ...rTable, maxWidth: 320 }}>
            <thead>
              <tr>
                <th style={rTh}>φ (mm)</th>
                <th style={rTh}>Massa (kg)</th>
              </tr>
            </thead>
            <tbody>
              {steel.byPhi.map((r) => (
                <tr key={r.phi}>
                  <td style={rTd}>φ {fmtPhi(r.phi)}</td>
                  <td style={rTd}>{fmt(r.kg, 1)}</td>
                </tr>
              ))}
              <tr>
                <td style={{ ...rTd, fontWeight: 700, borderTop: '1.5px solid #888' }}>Total</td>
                <td style={{ ...rTd, fontWeight: 700, borderTop: '1.5px solid #888' }}>
                  {fmt(steel.totalKg, 1)}
                </td>
              </tr>
              <tr>
                <td style={{ ...rTd, fontFamily: 'inherit' }}>Total c/ perdas (10%)</td>
                <td style={{ ...rTd, fontWeight: 700 }}>{fmt(steel.totalWithWaste, 1)}</td>
              </tr>
            </tbody>
          </table>
        )}
        <p style={{ fontSize: 10.5, margin: '2px 0 10px', color: '#555' }}>
          Detalhamento preliminar — quantidades estimadas a partir dos arranjos dimensionados
          (vigas, pilares e malhas de laje); o detalhamento executivo pode alterar os valores.
        </p>

        {/* 7 — avisos */}
        <h3 style={rH3}>7. Avisos</h3>
        {results.warnings.length > 0 ? (
          <ul style={{ margin: '4px 0 10px', paddingLeft: 18 }}>
            {results.warnings.map((w, i) => (
              <li key={i} style={{ fontSize: 11, marginBottom: 2 }}>
                {w}
              </li>
            ))}
          </ul>
        ) : (
          <p style={{ fontSize: 11.5, margin: '6px 0 10px' }}>Nenhum aviso gerado pela análise.</p>
        )}

        {/* rodapé */}
        <div
          style={{
            borderTop: '1px solid #bbb',
            marginTop: 24,
            paddingTop: 8,
            fontSize: 9.5,
            color: '#666',
          }}
        >
          Gerado por HyperFrame v0.1.0 — este resumo não substitui a memória de cálculo completa
          nem a responsabilidade técnica (ART/TRT).
        </div>
      </div>
    </>
  )
}

// ---------------------------------------------------------------------------
// painel (raiz)
// ---------------------------------------------------------------------------

export default function ResultsPanel() {
  const results = useStore((s) => s.results)
  const project = useStore((s) => s.project)
  const tab = useStore((s) => s.resultsTab)
  const setTab = useStore((s) => s.setResultsTab)
  const setResultsOpen = useStore((s) => s.setResultsOpen)
  const [warningsOpen, setWarningsOpen] = useState(false)
  // painel alto: ocupa toda a área de trabalho (plantas e pranchas pedem espaço)
  const [tall, setTall] = useState(false)
  const [memorialOpen, setMemorialOpen] = useState(false)
  const selection = useStore((s) => s.selection)
  const multi = useStore((s) => s.multi)
  // altura escolhida pelo usuário (arrasto da borda de cima); null = padrão 52vh
  const [heightPx, setHeightPx] = useState<number | null>(readPanelHeight)
  const startResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    const move = (ev: PointerEvent) => {
      setTall(false)
      setHeightPx(panelHeightFromPointer(ev.clientY, window.innerHeight, getUiZoom()))
    }
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      writePanelHeight(panelHeightFromPointer(ev.clientY, window.innerHeight, getUiZoom()))
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  if (!results) return null

  const stats = results.model.stats

  return (
    <div
      style={{
        position: 'fixed',
        left: 44,
        right: 300,
        bottom: 24,
        height: tall ? 'calc(100% - 68px)' : heightPx !== null ? heightPx : '52vh',
        maxHeight: 'calc(100% - 68px)',
        zIndex: 60,
        background: 'var(--bg-1)',
        borderTop: '2px solid var(--accent)',
        borderRight: '1px solid var(--border)',
        boxShadow: 'var(--shadow)',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* borda de cima: arrastar redimensiona; duplo-clique volta ao tamanho padrão */}
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Redimensionar o painel de resultados"
        title="Arraste para redimensionar o painel · duplo-clique volta ao tamanho padrão"
        onPointerDown={startResize}
        onDoubleClick={() => {
          setTall(false)
          setHeightPx(null)
          writePanelHeight(null)
        }}
        style={{ position: 'absolute', top: -5, left: 0, right: 0, height: 9, cursor: 'ns-resize', zIndex: 2 }}
      />
      {/* cabeçalho */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '7px 12px',
          borderBottom: '1px solid var(--border)',
          flex: 'none',
        }}
      >
        <span style={{ fontWeight: 700, fontSize: 13 }}>Resultados da Análise</span>
        <span className="chip">{stats.nodes} nós</span>
        <span className="chip">{stats.members} barras</span>
        <span className="chip">{stats.dofs} GDL</span>
        <span className="chip">{fmt(results.elapsedMs, 0)} ms</span>
        {results.warnings.length > 0 ? (
          <button
            className="chip warn"
            style={{ cursor: 'pointer', border: 'none' }}
            onClick={() => setWarningsOpen(!warningsOpen)}
            title={warningsOpen ? 'Ocultar avisos' : 'Mostrar avisos'}
          >
            ⚠ {results.warnings.length} {results.warnings.length === 1 ? 'aviso' : 'avisos'}{' '}
            {warningsOpen ? '▴' : '▾'}
          </button>
        ) : (
          <span className="chip ok">sem avisos</span>
        )}
        <button
          className="btn"
          style={{ marginLeft: 'auto' }}
          title="Gerar o memorial de cálculo em PDF — resumido ou detalhado, com diagramas"
          onClick={() => setMemorialOpen(true)}
        >
          <IconPrint size={14} />
          Memorial PDF
        </button>
        <button
          className="btn-icon"
          style={{ width: 26, height: 26, fontSize: 13 }}
          title={tall ? 'Reduzir o painel' : 'Ampliar o painel (ocupa toda a área de trabalho)'}
          aria-label={tall ? 'Reduzir o painel' : 'Ampliar o painel'}
          onClick={() => setTall(!tall)}
        >
          {tall ? '▾' : '▴'}
        </button>
        <button
          className="btn-icon"
          style={{ width: 26, height: 26 }}
          title="Fechar painel"
          onClick={() => setResultsOpen(false)}
        >
          <IconClose size={15} />
        </button>
      </div>

      {memorialOpen && (
        <MemorialDialog
          project={project}
          results={results}
          selection={selectedRefs({ selection, multi })}
          onClose={() => setMemorialOpen(false)}
        />
      )}

      {/* lista de avisos */}
      {warningsOpen && results.warnings.length > 0 && (
        <div
          style={{
            maxHeight: 110,
            overflowY: 'auto',
            padding: '6px 14px',
            background: 'var(--bg-2)',
            borderBottom: '1px solid var(--border)',
            flex: 'none',
          }}
        >
          {results.warnings.map((w, i) => (
            <div
              key={i}
              className="mono"
              style={{ fontSize: 11, color: 'var(--warn)', padding: '2px 0' }}
            >
              • {w}
            </div>
          ))}
        </div>
      )}

      {/* abas */}
      <div className="tabs" style={{ flex: 'none' }}>
        {TABS.map(([id, label]) => (
          <button
            key={id}
            className={`tab ${tab === id ? 'active' : ''}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* conteúdo */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '10px 16px 16px' }}>
        {tab === 'estabilidade' && <EstabilidadeTab results={results} project={project} />}
        {tab === 'vigas' && <VigasTab results={results} />}
        {tab === 'pilares' && <PilaresTab results={results} />}
        {tab === 'lajes' && <LajesTab results={results} />}
        {tab === 'escadas' && <EscadasTab results={results} />}
        {tab === 'reservatorios' && <ReservatoriosTab results={results} />}
        {tab === 'fundacoes' && <FundacoesTab results={results} project={project} />}
        {tab === 'alvenaria' && <AlvenariaTab results={results} />}
        {tab === 'muros' && <RetainingWallsTab project={project} />}
        {tab === 'incendio' && <IncendioTab results={results} />}
        {tab === 'cargas' && (
          <LoadPathTab results={results} project={project} onExpand={tall ? undefined : () => setTall(true)} />
        )}
        {tab === 'reacoes' && <ReacoesTab results={results} project={project} />}
        {tab === 'quantitativos' && <QuantitativosTab results={results} project={project} />}
        {tab === 'pranchas' && <PranchasPanel />}
        {tab === 'relatorio' && <RelatorioTab results={results} project={project} />}
      </div>
    </div>
  )
}


function AlvenariaTab({ results }: { results: AnalysisResults }) {
  const items = results.masonry
  if (items.length === 0) {
    return (
      <div className="faint" style={{ padding: 12 }}>
        Nenhuma parede estrutural — desenhe com a ferramenta “Parede estrutural” (alvenaria NBR
        16868) e rode a análise. Fase 1: compressão simples por pavimento com fpk mínimo sugerido.
      </div>
    )
  }
  // fpk mínimo por pavimento (o entregável p/ a obra)
  const byLevel = new Map<string, number>()
  for (const m of items) {
    byLevel.set(m.levelName, Math.max(byLevel.get(m.levelName) ?? 0, m.fpkRequired))
  }
  return (
    <>
      <div className="faint" style={{ fontSize: 11, margin: '6px 0 10px' }}>
        NBR 16868-1 — compressão simples: NRd = fd·t·[1 − (λ/40)³], fk = 0,7·fpk (concreto) /
        0,6·fpk (cerâmico), γm = 2,0. Acúmulo vertical (pp + meia distância livre das lajes);
        grupos de paredes e vento na Fase 2.
      </div>
      <table className="table">
        <thead>
          <tr>
            <th>Parede</th>
            <th>Pav.</th>
            <th>t (cm)</th>
            <th>Bloco</th>
            <th>Nd (kN/m)</th>
            <th>λ</th>
            <th>NRd (kN/m)</th>
            <th>Uso</th>
            <th>fpk nec. (MPa)</th>
            <th>Vento τd/fvd (kPa)</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {items.map((m) => (
            <tr key={`${m.wallId}|${m.levelIndex}`} title={m.notes.join(' · ')}>
              <td style={{ fontWeight: 600 }}>{m.name}</td>
              <td>{m.levelName}</td>
              <td>{Math.round(m.thickness * 100)}</td>
              <td>{m.block === 'concreto' ? 'concreto' : 'cerâmico'}</td>
              <td>{fmt(m.nd, 1)}</td>
              <td>{fmt(m.lambda, 1)}</td>
              <td>{fmt(m.nRd, 1)}</td>
              <td>
                <span className={`chip ${m.utilization <= 1 ? 'ok' : 'err'}`}>
                  {(m.utilization * 100).toFixed(0)}%
                </span>
              </td>
              <td>{fmt(m.fpkRequired / 1000, 1)}</td>
              <td>
                {m.wind ? (
                  <span
                    className={`chip ${m.wind.shearOk && m.wind.compressionOk ? 'ok' : 'err'}`}
                    title={`Vento ${m.wind.dir}: Vd=${m.wind.vd.toFixed(1)} kN · Md=${m.wind.md.toFixed(1)} kN·m${m.wind.needsReinf ? ` · graute+As=${(m.wind.asTie * 1e4).toFixed(2)} cm²` : ''}`}
                  >
                    {m.wind.tauD.toFixed(0)}/{m.wind.fvd.toFixed(0)}
                    {m.wind.needsReinf ? ' ⚠' : ''}
                  </span>
                ) : (
                  '—'
                )}
              </td>
              <td>
                <StatusChip s={m.status} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <h4 style={{ margin: '14px 0 6px' }}>fpk de prisma por pavimento (especificação)</h4>
      <table className="table" style={{ maxWidth: 380 }}>
        <thead>
          <tr>
            <th>Pavimento</th>
            <th>fpk mínimo (MPa)</th>
          </tr>
        </thead>
        <tbody>
          {[...byLevel.entries()].map(([lvl, f]) => (
            <tr key={lvl}>
              <td>{lvl}</td>
              <td style={{ fontWeight: 600 }}>{(Math.ceil((f / 1000) * 2) / 2).toFixed(1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}
