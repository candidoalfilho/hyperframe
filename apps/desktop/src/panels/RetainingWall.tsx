import { useMemo, useState, type ReactNode } from 'react'
import {
  RETAINING_DEFAULTS,
  buildDrawingPdf,
  buildRetainingWallDrawing,
  buildRetainingWallPdf,
  composeSheet,
  designRetainingWallOf,
  retainingBarRows,
  retainingCheckRows,
  retainingWallCover,
  retainingWallInput,
  retainingWallLevelIds,
  runRetainingWalls,
  sizeRetainingBase,
  suggestRetainingGeometry,
  writeDxfBytes,
  type Project,
  type RetainingWall,
  type RetainingWallResult,
  type SheetFormat,
  type WallSectionDesign,
} from '@hyperframe/engine'
import { useStore } from '../store'
import { NumberField, OptionalNumberField } from './NumberField'
import { cm, fmt } from './format'
import { exportFile } from '../io/fileio'
import { IconClose, IconDownload, IconPrint, IconTrash } from '../components/Icons'
import DrawingSvg from '../drawings/DrawingSvg'

/**
 * Muro de arrimo (issue #36): painel do muro selecionado com os resultados ao
 * vivo, janela com o desenho/verificações/exportações e a aba dos resultados.
 * O muro é um elemento isolado — tudo aqui funciona sem rodar a análise.
 */

// ---------------------------------------------------------------------------
// funções puras (testadas em test/retainingWall.test.ts)
// ---------------------------------------------------------------------------

export type Tone = 'ok' | 'warn' | 'err'

export const STATUS_TONE: Record<RetainingWallResult['status'], Tone> = {
  ok: 'ok',
  atencao: 'warn',
  falha: 'err',
}

export const STATUS_LABEL: Record<RetainingWallResult['status'], string> = {
  ok: 'Atende',
  atencao: 'Atenção',
  falha: 'Não atende',
}

const CHECK_TONE: Record<string, Tone> = { OK: 'ok', 'ATENÇÃO': 'warn', 'NÃO ATENDE': 'err' }

/** verificações de estabilidade prontas p/ a tela: nome, valor, limite e tom */
export function retainingChecks(res: RetainingWallResult): { name: string; value: string; limit: string; tone: Tone }[] {
  return retainingCheckRows(res).map(([name, value, limit, st]) => ({
    name,
    value,
    limit,
    tone: CHECK_TONE[st] ?? 'err',
  }))
}

/** seções de concreto do muro com o nome de tela */
export function retainingSections(res: RetainingWallResult): { name: string; s: WallSectionDesign }[] {
  const d = res.design
  return [
    { name: 'Fuste (pé)', s: d.stem },
    { name: 'Talão', s: d.heelDesign },
    { name: 'Ponta', s: d.toeDesign },
    ...(d.keyDesign ? [{ name: 'Dente', s: d.keyDesign }] : []),
  ]
}

/**
 * Menor base que fecha a estabilidade com o fuste e a altura da base atuais.
 * null = não fecha (falta espessura, dente ou solo melhor).
 */
export function retainingAutoBase(project: Project, wall: RetainingWall): Pick<RetainingWall, 'baseB' | 'toe'> | null {
  return sizeRetainingBase(retainingWallInput(project, wall))
}

/**
 * Pré-dimensionamento completo a partir da altura: espessuras usuais (fuste
 * H/12, base H/10) e, com elas, a menor base que fecha a estabilidade.
 */
export function retainingPresize(
  project: Project,
  wall: RetainingWall,
): Pick<RetainingWall, 'stemT' | 'baseH' | 'baseB' | 'toe'> {
  const g = suggestRetainingGeometry(wall.height)
  const base = { stemT: g.stemT, baseH: g.baseH, baseB: g.baseB, toe: g.toe }
  // o dente só cabe se a base nova ainda o contiver — o cálculo acusa se não couber
  const sized = sizeRetainingBase(retainingWallInput(project, { ...wall, ...base }))
  return sized ? { ...base, ...sized } : base
}

/** nome de arquivo seguro, mantendo acentos e espaços */
export function retainingFileBase(project: Project, wall: { name: string }): string {
  const clean = (s: string) => s.replace(/[^\p{L}\p{N}\-_ ]/gu, '').trim()
  return `${clean(project.name) || 'projeto'} — muro ${clean(wall.name) || 'de arrimo'}`
}

// ---------------------------------------------------------------------------
// blocos de tela
// ---------------------------------------------------------------------------

const grid2 = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
  gap: '0 8px',
  alignItems: 'end',
} as const

function F({ label, title, children }: { label: string; title?: string; children: ReactNode }) {
  return (
    <div className="field" title={title}>
      <label className="label">{label}</label>
      {children}
    </div>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <div
        className="label"
        style={{ margin: '14px 0 6px', paddingTop: 10, borderTop: '1px solid var(--border)', fontWeight: 600 }}
      >
        {title}
      </div>
      {children}
    </>
  )
}

function StatusChip({ status }: { status: RetainingWallResult['status'] }) {
  return <span className={`chip ${STATUS_TONE[status]}`}>{STATUS_LABEL[status]}</span>
}

function ChecksTable({ res }: { res: RetainingWallResult }) {
  return (
    <div>
      {retainingChecks(res).map((c) => (
        <div
          key={c.name}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '5px 0',
            borderBottom: '1px solid var(--border)',
            fontSize: 12,
          }}
        >
          <div style={{ flex: 1, minWidth: 0 }}>
            <div>{c.name}</div>
            <div className="mono faint" style={{ fontSize: 10.5 }}>
              limite {c.limit}
            </div>
          </div>
          <span className="mono" style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
            {c.value}
          </span>
          <span className={`chip ${c.tone}`} style={{ flex: 'none' }}>
            {c.tone === 'ok' ? 'OK' : c.tone === 'warn' ? 'atenção' : 'não atende'}
          </span>
        </div>
      ))}
    </div>
  )
}

function Notes({ notes }: { notes: string[] }) {
  if (notes.length === 0) return null
  return (
    <div style={{ marginTop: 8 }}>
      {notes.map((n, i) => (
        <div key={i} className="faint" style={{ fontSize: 11, lineHeight: 1.45, padding: '2px 0' }}>
          • {n}
        </div>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// painel do muro selecionado
// ---------------------------------------------------------------------------

export function RetainingWallInspector({ wall, project }: { wall: RetainingWall; project: Project }) {
  const update = useStore((s) => s.updateRetainingWall)
  const deleteElement = useStore((s) => s.deleteElement)
  const [dialog, setDialog] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const res = useMemo(() => designRetainingWallOf(project, wall), [project, wall])
  const upd = (patch: Partial<Omit<RetainingWall, 'id'>>) => {
    setMsg(null)
    update(wall.id, patch)
  }
  const D = RETAINING_DEFAULTS
  const heel = wall.baseB - wall.toe - wall.stemT
  const w100 = { width: '100%' } as const
  const key = wall.key
  const passive = wall.passive ?? D.passive

  const autoBase = () => {
    const r = retainingAutoBase(project, wall)
    if (r) upd(r)
    else setMsg('Nenhuma base até 2·H fecha a estabilidade com estas espessuras — aumente o fuste/base, use dente com passivo ou reveja o solo.')
  }

  return (
    <>
      <h3 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        Muro de arrimo {wall.name}
        <StatusChip status={res.status} />
      </h3>

      <div style={grid2}>
        <F label="Nome">
          <input
            className="input"
            style={w100}
            defaultValue={wall.name}
            key={wall.name}
            onBlur={(e) => {
              const v = e.target.value.trim()
              if (v && v !== wall.name) upd({ name: v })
            }}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
        </F>
        <F label="Comprimento (m)">
          <input className="input" style={w100} value={fmt(res.length, 2)} disabled readOnly />
        </F>
      </div>

      <Group title="Geometria">
        <div style={grid2}>
          <F label="Altura do fuste (m)" title="Altura de terra contida, do topo da base ao topo do muro">
            <NumberField value={wall.height} min={0.5} max={12} style={w100} onCommit={(v) => upd({ height: v })} />
          </F>
          <F label="Espessura do fuste (cm)">
            <NumberField value={cm(wall.stemT)} digits={1} min={10} max={150} style={w100} onCommit={(v) => upd({ stemT: v / 100 })} />
          </F>
          <F label="Largura da base (cm)">
            <NumberField value={cm(wall.baseB)} digits={1} min={40} max={2000} style={w100} onCommit={(v) => upd({ baseB: v / 100 })} />
          </F>
          <F label="Altura da base (cm)">
            <NumberField value={cm(wall.baseH)} digits={1} min={15} max={200} style={w100} onCommit={(v) => upd({ baseH: v / 100 })} />
          </F>
          <F label="Ponta (cm)" title="Trecho da base na frente do fuste, do lado oposto ao terrapleno">
            <NumberField value={cm(wall.toe)} digits={1} min={0} max={2000} style={w100} onCommit={(v) => upd({ toe: v / 100 })} />
          </F>
          <F label="Talão (cm)" title="Trecho da base sob o terrapleno = base − ponta − fuste">
            <input className="input" style={w100} value={fmt(cm(heel), 1)} disabled readOnly />
          </F>
          <F label="Cota da base (m)" title="Cota do topo da base (pé do fuste); o muro aparece nas plantas entre a base e o topo">
            <NumberField value={wall.elevation} min={-100} max={500} style={w100} onCommit={(v) => upd({ elevation: v })} />
          </F>
          <F label="Terrapleno">
            <button
              className="btn"
              style={w100}
              title="O terrapleno fica à esquerda ou à direita do sentido em que o eixo foi traçado"
              onClick={() => upd({ soilSide: wall.soilSide === 'left' ? 'right' : 'left' })}
            >
              Inverter lado
            </button>
          </F>
        </div>
        <div style={{ ...grid2, gap: 6 }}>
          <button
            className="btn"
            style={{ minWidth: 0, padding: '0 6px', fontSize: 12 }}
            title="Menor base (de 5 em 5 cm) que atende tombamento, deslizamento e tensões, com a resultante no terço central"
            onClick={autoBase}
          >
            Dimensionar base
          </button>
          <button
            className="btn"
            style={{ minWidth: 0, padding: '0 6px', fontSize: 12 }}
            title="Espessuras usuais para a altura (fuste H/12, base H/10) e a menor base que fecha a estabilidade"
            onClick={() => upd(retainingPresize(project, wall))}
          >
            Pré-dimensionar
          </button>
        </div>
        {msg && (
          <div style={{ color: 'var(--warn)', fontSize: 11, marginTop: 6, lineHeight: 1.4 }}>{msg}</div>
        )}
      </Group>

      <Group title="Terrapleno">
        <div style={grid2}>
          <F label="γ do solo (kN/m³)" title="Peso específico natural do terrapleno">
            <NumberField value={wall.gammaSoil} min={10} max={25} style={w100} onCommit={(v) => upd({ gammaSoil: v })} />
          </F>
          <F label="Atrito φ (°)" title="Ângulo de atrito interno do terrapleno">
            <NumberField value={wall.phiDeg} digits={1} min={15} max={45} style={w100} onCommit={(v) => upd({ phiDeg: v })} />
          </F>
          <F label="Sobrecarga q (kN/m²)" title="A NBR 11682 pede no mínimo 20 kN/m²; valor menor precisa de justificativa">
            <NumberField value={wall.q} min={0} max={200} style={w100} onCommit={(v) => upd({ q: v })} />
          </F>
          <F label="Talude (°)" title="Inclinação do terreno atrás do muro; tem de ser menor ou igual ao ângulo de atrito">
            <NumberField value={wall.betaDeg ?? 0} digits={1} min={0} max={45} style={w100} onCommit={(v) => upd({ betaDeg: v })} />
          </F>
        </div>
        <F
          label="Empuxo"
          title="Ativo: o muro pode se deslocar um pouco (muro livre no topo). Repouso: muro que não pode se deslocar"
        >
          <select
            className="select"
            style={w100}
            value={wall.state ?? D.state}
            onChange={(e) => upd({ state: e.target.value as 'ativo' | 'repouso' })}
          >
            <option value="ativo">Ativo (Rankine) — Ka = {fmt(res.design.ka, 3)}</option>
            <option value="repouso">Em repouso (Jaky) — K0 = {fmt(res.design.k0, 3)}</option>
          </select>
        </F>
      </Group>

      <Group title="Água">
        <div style={grid2}>
          <F
            label="Nível d'água (m)"
            title="Altura da água atrás do muro, medida da face inferior da base. 0 = muro drenado (barbacãs e colchão drenante obrigatórios)"
          >
            <NumberField
              value={wall.waterHeight ?? 0}
              min={0}
              max={wall.height + wall.baseH}
              style={w100}
              onCommit={(v) => upd({ waterHeight: v })}
            />
          </F>
          <F label="γ saturado (kN/m³)">
            <NumberField value={wall.gammaSat ?? D.gammaSat} min={12} max={26} style={w100} onCommit={(v) => upd({ gammaSat: v })} />
          </F>
        </div>
        <div className="faint" style={{ fontSize: 11, lineHeight: 1.4 }}>
          {(wall.waterHeight ?? 0) > 0
            ? 'Com água: solo submerso abaixo do nível, pressão hidrostática no muro e subpressão na base.'
            : 'Sem água: o cálculo supõe drenagem funcionando — a nota sai no desenho.'}
        </div>
      </Group>

      <Group title="Solo de apoio e frente do muro">
        <div style={grid2}>
          <F label="σ admissível (kPa)" title="Vazio = a tensão admissível do projeto">
            <OptionalNumberField
              value={wall.sigmaAdm}
              placeholder={`${fmt(project.settings.soil.sigmaAdm, 0)} (projeto)`}
              min={20}
              max={5000}
              style={w100}
              onCommit={(v) => upd({ sigmaAdm: v })}
            />
          </F>
          <F label="φ do apoio (°)" title="Vazio = o mesmo do terrapleno">
            <OptionalNumberField
              value={wall.phiBaseDeg}
              placeholder={`${fmt(wall.phiDeg, 1)} (terrapleno)`}
              digits={1}
              min={15}
              max={45}
              style={w100}
              onCommit={(v) => upd({ phiBaseDeg: v })}
            />
          </F>
          <F label="Atrito na base μ" title="Vazio = tan φ do solo de apoio (base concretada contra o solo)">
            <OptionalNumberField
              value={wall.mu}
              placeholder={`${fmt(res.input.mu, 2)} (tan φ)`}
              min={0.1}
              max={1}
              style={w100}
              onCommit={(v) => upd({ mu: v })}
            />
          </F>
          <F label="Terra na frente (cm)" title="Aterro na frente do muro, acima do topo da base">
            <NumberField
              value={cm(wall.frontFill ?? 0)}
              digits={1}
              min={0}
              max={cm(wall.height)}
              style={w100}
              onCommit={(v) => upd({ frontFill: v / 100 })}
            />
          </F>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, padding: '3px 0', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={!!key}
            onChange={(e) =>
              upd(
                e.target.checked
                  ? { key: { depth: 0.4, width: Math.max(wall.stemT, 0.3) }, passive: passive === 'nao' ? 'dente' : passive }
                  : { key: undefined, passive: passive === 'dente' ? 'nao' : passive },
              )
            }
          />
          Dente de ancoragem sob a base
        </label>
        {key && (
          <div style={grid2}>
            <F label="Altura do dente (cm)">
              <NumberField value={cm(key.depth)} digits={1} min={15} max={200} style={w100} onCommit={(v) => upd({ key: { ...key, depth: v / 100 } })} />
            </F>
            <F label="Largura do dente (cm)">
              <NumberField value={cm(key.width)} digits={1} min={15} max={200} style={w100} onCommit={(v) => upd({ key: { ...key, width: v / 100 } })} />
            </F>
            <F label="Posição (cm)" title="Face da frente do dente a partir da extremidade da ponta. Vazio = alinhado à face externa do fuste">
              <OptionalNumberField
                value={key.x === undefined ? undefined : cm(key.x)}
                placeholder={`${fmt(cm(wall.toe), 0)} (sob o fuste)`}
                digits={1}
                min={0}
                max={2000}
                style={w100}
                onCommit={(v) => upd({ key: { depth: key.depth, width: key.width, ...(v === undefined ? {} : { x: v / 100 }) } })}
              />
            </F>
          </div>
        )}
        <div style={grid2}>
          <F label="Empuxo passivo" title="Resistência do solo na frente do muro. Só conte com ela se o solo da frente não puder ser escavado">
            <select
              className="select"
              style={w100}
              value={passive}
              onChange={(e) => upd({ passive: e.target.value as 'nao' | 'dente' | 'total' })}
            >
              <option value="nao">Não considerar</option>
              <option value="dente">Só no dente</option>
              <option value="total">Altura toda</option>
            </select>
          </F>
          <F label="Redutor do passivo" title="O empuxo passivo é dividido por este valor (usual: 2)">
            <NumberField
              value={wall.passiveReduction ?? D.passiveReduction}
              min={1}
              max={5}
              disabled={passive === 'nao'}
              style={w100}
              onCommit={(v) => upd({ passiveReduction: v })}
            />
          </F>
        </div>
      </Group>

      <Group title="Critérios">
        <div style={grid2}>
          <F label="FS tombamento mín." title="NBR 11682: 2,0">
            <NumberField value={wall.fsOverturnMin ?? D.fsOverturnMin} min={1} max={5} style={w100} onCommit={(v) => upd({ fsOverturnMin: v })} />
          </F>
          <F label="FS deslizamento mín." title="NBR 11682: 1,5">
            <NumberField value={wall.fsSlidingMin ?? D.fsSlidingMin} min={1} max={5} style={w100} onCommit={(v) => upd({ fsSlidingMin: v })} />
          </F>
          <F label="Cobrimento (cm)" title="Vazio = o da classe de agressividade do projeto, com mínimo de 3 cm (peça em contato com o solo)">
            <OptionalNumberField
              value={wall.cover === undefined ? undefined : cm(wall.cover)}
              placeholder={`${fmt(cm(retainingWallCover(project, { ...wall, cover: undefined })), 1)} (projeto)`}
              digits={1}
              min={2}
              max={10}
              style={w100}
              onCommit={(v) => upd({ cover: v === undefined ? undefined : v / 100 })}
            />
          </F>
        </div>
      </Group>

      <Group title="Resultados (por metro de muro)">
        <ChecksTable res={res} />
        <table className="table" style={{ fontSize: 11.5, marginTop: 8 }}>
          <thead>
            <tr>
              <th>Seção</th>
              <th style={{ textAlign: 'right' }}>Md (kN·m)</th>
              <th>Armadura</th>
            </tr>
          </thead>
          <tbody>
            {retainingSections(res).map(({ name, s }) => (
              <tr key={name} title={`As = ${fmt(s.as * 1e4, 2)} cm²/m · adotado ${fmt(s.asProv * 1e4, 2)} cm²/m · wk = ${fmt(s.wk * 1000, 2)} mm`}>
                <td>{name}</td>
                <td className="mono" style={{ textAlign: 'right' }}>
                  {fmt(s.md, 1)}
                </td>
                <td className="mono" style={{ color: s.ok ? undefined : 'var(--err)' }}>
                  {s.spec}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="faint" style={{ fontSize: 11, marginTop: 6 }}>
          Empuxo horizontal {fmt(res.design.eh, 1)} kN/m · aço {fmt(res.steelKg, 0)} kg · concreto{' '}
          {fmt(res.concrete, 2)} m³ · fôrma {fmt(res.formwork, 1)} m²
        </div>
        <Notes notes={res.notes} />
      </Group>

      <button className="btn btn-primary" style={{ width: '100%', marginTop: 12 }} onClick={() => setDialog(true)}>
        Desenho, verificações e memorial…
      </button>
      <div className="faint" style={{ fontSize: 11, marginTop: 6, lineHeight: 1.4 }}>
        O muro é calculado na hora, sem rodar a análise do edifício.
      </div>

      <button
        className="btn"
        style={{ width: '100%', marginTop: 14, color: 'var(--err)', borderColor: 'rgba(255, 92, 105, 0.45)' }}
        onClick={() => deleteElement({ kind: 'retainingWall', id: wall.id })}
      >
        <IconTrash size={14} />
        Excluir
      </button>

      {dialog && <RetainingWallDialog wallId={wall.id} onClose={() => setDialog(false)} />}
    </>
  )
}

// ---------------------------------------------------------------------------
// janela: desenho + verificações + exportações
// ---------------------------------------------------------------------------

export function RetainingWallDialog({ wallId, onClose }: { wallId: string; onClose: () => void }) {
  const project = useStore((s) => s.project)
  const wall = project.retainingWalls?.find((w) => w.id === wallId)
  const [format, setFormat] = useState<SheetFormat>('A3')
  const [error, setError] = useState<string | null>(null)
  const res = useMemo(() => (wall ? designRetainingWallOf(project, wall) : null), [project, wall])
  const drawing = useMemo(() => (res ? buildRetainingWallDrawing(res) : null), [res])
  if (!wall || !res || !drawing) return null

  const run = async (fn: () => Promise<unknown>) => {
    setError(null)
    try {
      await fn()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }
  const base = retainingFileBase(project, wall)
  const saveDxf = () =>
    run(() => exportFile(writeDxfBytes(drawing), `${base}.dxf`, 'Desenho (DXF)', 'dxf', 'application/dxf'))
  const savePdf = () =>
    run(() => {
      const sheet = composeSheet(drawing, {
        format,
        info: {
          projectName: project.name,
          client: project.client,
          address: project.address,
          city: project.city,
          author: project.author,
          title1: 'Muro de arrimo',
          title2: `${wall.name} — seção e armaduras`,
          date: new Date().toLocaleDateString('pt-BR'),
          revision: 'R00',
        },
      })
      return exportFile(
        buildDrawingPdf(sheet.drawing),
        `${base} — prancha ${format}.pdf`,
        'Prancha (PDF)',
        'pdf',
        'application/pdf',
      )
    })
  const saveMemo = () =>
    run(() =>
      exportFile(
        buildRetainingWallPdf(project, [res], {
          generatedAt: new Date().toLocaleString('pt-BR'),
          appVersion: __APP_VERSION__,
        }),
        `${base} — memorial.pdf`,
        'Memorial de cálculo (PDF)',
        'pdf',
        'application/pdf',
      ),
    )

  return (
    <div className="modal-overlay">
      <div
        className="modal"
        style={{ width: 'min(1240px, 96vw)', maxWidth: 'none', height: '88vh', maxHeight: '88vh' }}
        role="dialog"
        aria-label={`Muro de arrimo ${wall.name}`}
      >
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            Muro de arrimo {wall.name}
            <StatusChip status={res.status} />
          </span>
          <button className="btn-icon" style={{ width: 28, height: 28 }} title="Fechar" onClick={onClose}>
            <IconClose size={15} />
          </button>
        </div>
        <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
          <div style={{ flex: 1, minWidth: 0, borderRight: '1px solid var(--border)' }}>
            <DrawingSvg drawing={drawing} fitKey={wallId} />
          </div>
          <div style={{ width: 380, flex: 'none', overflowY: 'auto', padding: '12px 14px' }}>
            <div className="label" style={{ marginBottom: 4 }}>
              Estabilidade
            </div>
            <ChecksTable res={res} />
            <div className="faint" style={{ fontSize: 11, margin: '6px 0 12px', lineHeight: 1.45 }}>
              K = {fmt(res.design.k, 3)} · empuxo horizontal {fmt(res.design.eh, 1)} kN/m
              {res.design.ev > 0 ? ` · vertical ${fmt(res.design.ev, 1)} kN/m` : ''}
              {res.design.uplift > 0 ? ` · subpressão ${fmt(res.design.uplift, 1)} kN/m` : ''} · ΣV ={' '}
              {fmt(res.design.sumV, 1)} kN/m
              {res.design.passiveUsed > 0 ? ` · passivo ${fmt(res.design.passiveUsed, 1)} kN/m` : ''}
            </div>

            <div className="label" style={{ marginBottom: 4 }}>
              Concreto armado (por metro)
            </div>
            <table className="table" style={{ fontSize: 11.5 }}>
              <thead>
                <tr>
                  <th>Seção</th>
                  <th style={{ textAlign: 'right' }}>Md</th>
                  <th style={{ textAlign: 'right' }}>As (cm²)</th>
                  <th>Adotado</th>
                  <th style={{ textAlign: 'right' }}>wk (mm)</th>
                </tr>
              </thead>
              <tbody>
                {retainingSections(res).map(({ name, s }) => (
                  <tr key={name}>
                    <td>{name}</td>
                    <td className="mono" style={{ textAlign: 'right' }}>
                      {fmt(s.md, 1)}
                    </td>
                    <td className="mono" style={{ textAlign: 'right' }}>
                      {fmt(s.as * 1e4, 2)}
                    </td>
                    <td className="mono" style={{ color: s.ok ? undefined : 'var(--err)' }}>
                      {s.spec}
                    </td>
                    <td className="mono" style={{ textAlign: 'right', color: s.wkOk ? undefined : 'var(--err)' }}>
                      {fmt(s.wk * 1000, 2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="faint" style={{ fontSize: 11, margin: '6px 0 12px', lineHeight: 1.45 }}>
              Cortante sem estribos (NBR 6118 §19.4.1):{' '}
              {retainingSections(res).every((x) => x.s.shearOk) ? 'atende em todas as seções' : 'NÃO atende — aumente a espessura'}
              . Ancoragem do fuste na base: precisa {fmt(cm(res.anchorage.needed), 0)} cm, tem{' '}
              {fmt(cm(res.anchorage.available), 0)} cm.
            </div>

            <div className="label" style={{ marginBottom: 4 }}>
              Quadro de ferros — {fmt(res.length, 2)} m de muro
            </div>
            <table className="table" style={{ fontSize: 11 }}>
              <thead>
                <tr>
                  <th>Pos.</th>
                  <th>φ</th>
                  <th style={{ textAlign: 'right' }}>Qtd.</th>
                  <th style={{ textAlign: 'right' }}>Passo</th>
                  <th style={{ textAlign: 'right' }}>Comp.</th>
                  <th style={{ textAlign: 'right' }}>kg</th>
                </tr>
              </thead>
              <tbody>
                {retainingBarRows(res).map((r, i) => (
                  <tr key={i} title={res.bars[i]?.label} style={r[0] === 'TOTAL' ? { fontWeight: 600 } : undefined}>
                    <td>{r[0]}</td>
                    <td className="mono">{r[1]}</td>
                    <td className="mono" style={{ textAlign: 'right' }}>
                      {r[2]}
                    </td>
                    <td className="mono" style={{ textAlign: 'right' }}>
                      {r[3]}
                    </td>
                    <td className="mono" style={{ textAlign: 'right' }}>
                      {r[4]}
                    </td>
                    <td className="mono" style={{ textAlign: 'right' }}>
                      {r[7]}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="faint" style={{ fontSize: 11, marginTop: 6 }}>
              Concreto {fmt(res.concrete, 2)} m³ · fôrma {fmt(res.formwork, 1)} m² · taxa{' '}
              {fmt(res.concrete > 0 ? res.steelKg / res.concrete : 0, 0)} kg/m³
            </div>
            <Notes notes={res.notes} />
          </div>
        </div>
        <div className="modal-footer" style={{ alignItems: 'center' }}>
          {error && <span style={{ color: 'var(--err)', fontSize: 12, marginRight: 'auto' }}>{error}</span>}
          <span className="faint" style={{ fontSize: 11, marginRight: error ? 0 : 'auto' }}>
            Roda do mouse aproxima · arraste move · duplo clique reenquadra
          </span>
          <button className="btn" onClick={() => void saveDxf()}>
            <IconDownload size={14} />
            DXF
          </button>
          <select
            className="select"
            aria-label="Formato da prancha"
            value={format}
            onChange={(e) => setFormat(e.target.value as SheetFormat)}
          >
            {(['A1', 'A2', 'A3', 'A4'] as SheetFormat[]).map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
          <button className="btn" onClick={() => void savePdf()}>
            <IconDownload size={14} />
            Prancha PDF
          </button>
          <button className="btn btn-primary" onClick={() => void saveMemo()}>
            <IconPrint size={14} />
            Memorial PDF
          </button>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// lista de muros (painel do projeto e aba dos resultados)
// ---------------------------------------------------------------------------

/** muros do projeto no painel do projeto: nome, situação e atalho p/ selecionar */
export function RetainingWallsList({ project }: { project: Project }) {
  const select = useStore((s) => s.select)
  const setActiveLevel = useStore((s) => s.setActiveLevel)
  const items = useMemo(() => runRetainingWalls(project), [project])
  if (items.length === 0) return null
  return (
    <div style={{ marginTop: 14 }}>
      <div className="label" style={{ marginBottom: 4 }}>
        Muros de arrimo
      </div>
      {items.map((r) => (
        <button
          key={r.wallId}
          className="btn"
          style={{ width: '100%', justifyContent: 'space-between', marginBottom: 4 }}
          title="Selecionar o muro"
          onClick={() => {
            const lv = levelOfWall(project, r.wallId)
            if (lv) setActiveLevel(lv)
            select({ kind: 'retainingWall', id: r.wallId })
          }}
        >
          <span>
            {r.name} · H {fmt(r.input.hStem, 2)} m · {fmt(r.length, 1)} m
          </span>
          <StatusChip status={r.status} />
        </button>
      ))}
    </div>
  )
}

/** nível em cuja planta o muro aparece (o mais baixo deles) */
export function levelOfWall(project: Project, wallId: string): string | null {
  const w = project.retainingWalls?.find((x) => x.id === wallId)
  if (!w) return null
  const ids = retainingWallLevelIds(project, w)
  const sorted = [...project.levels].sort((a, b) => a.elevation - b.elevation)
  return sorted.find((l) => ids.includes(l.id))?.id ?? null
}

/** aba "Muros de arrimo" dos resultados: uma linha por muro, sempre com os dados atuais */
export function RetainingWallsTab({ project }: { project: Project }) {
  const select = useStore((s) => s.select)
  const setActiveLevel = useStore((s) => s.setActiveLevel)
  const [dialogId, setDialogId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const items = useMemo(() => runRetainingWalls(project), [project])
  if (items.length === 0) {
    return (
      <div className="faint" style={{ padding: 12 }}>
        Nenhum muro de arrimo — desenhe com a ferramenta “Muro de arrimo” (A): clique os pontos do eixo do
        fuste e finalize com Enter. O muro é calculado na hora (empuxo, tombamento, deslizamento, tensões
        na base e armaduras), com desenho e memorial próprios.
      </div>
    )
  }
  const memo = async () => {
    setError(null)
    try {
      await exportFile(
        buildRetainingWallPdf(project, items, {
          generatedAt: new Date().toLocaleString('pt-BR'),
          appVersion: __APP_VERSION__,
        }),
        `${retainingFileBase(project, { name: '' }).replace(/ — muro.*$/, '')} — muros de arrimo.pdf`,
        'Memorial de cálculo (PDF)',
        'pdf',
        'application/pdf',
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '6px 0 10px' }}>
        <div className="faint" style={{ fontSize: 11, flex: 1, lineHeight: 1.45 }}>
          Muro de flexão por metro: empuxo de Rankine no plano do talão, estabilidade com valores
          característicos (NBR 11682: tombamento ≥ 2,0 · deslizamento ≥ 1,5), base pela NBR 6122 e concreto
          pela NBR 6118. Clique no muro para editar; os números acompanham cada mudança.
        </div>
        <button className="btn" onClick={() => void memo()}>
          <IconPrint size={14} />
          Memorial dos muros (PDF)
        </button>
      </div>
      {error && <div style={{ color: 'var(--err)', fontSize: 12, marginBottom: 8 }}>{error}</div>}
      <table className="table">
        <thead>
          <tr>
            <th>Muro</th>
            <th>H (m)</th>
            <th>Base (cm)</th>
            <th>Comp. (m)</th>
            <th>Eh (kN/m)</th>
            <th>FS tomb.</th>
            <th>FS desl.</th>
            <th>Tensão máx. / adm. (kPa)</th>
            <th>Base compr.</th>
            <th>Fuste</th>
            <th>Talão</th>
            <th>Ponta</th>
            <th>Aço (kg)</th>
            <th>Concreto (m³)</th>
            <th>Situação</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {items.map((r) => {
            const d = r.design
            const i = r.input
            const tone = (ok: boolean) => (ok ? 'ok' : 'err')
            return (
              <tr
                key={r.wallId}
                title={r.notes.join(' · ')}
                style={{ cursor: 'pointer' }}
                onClick={() => {
                  const lv = levelOfWall(project, r.wallId)
                  if (lv) setActiveLevel(lv)
                  select({ kind: 'retainingWall', id: r.wallId })
                }}
              >
                <td style={{ fontWeight: 600 }}>{r.name}</td>
                <td>{fmt(i.hStem, 2)}</td>
                <td>
                  {fmt(cm(i.baseB), 0)} × {fmt(cm(i.baseH), 0)}
                </td>
                <td>{fmt(r.length, 2)}</td>
                <td>{fmt(d.eh, 1)}</td>
                <td>
                  <span className={`chip ${tone(d.fsOverturn >= i.fsOverturnMin)}`}>{fmt(d.fsOverturn, 2)}</span>
                </td>
                <td>
                  <span className={`chip ${tone(d.fsSliding >= i.fsSlidingMin)}`}>{fmt(d.fsSliding, 2)}</span>
                </td>
                <td>
                  <span className={`chip ${tone(d.sigmaMax <= i.sigmaAdm)}`}>
                    {fmt(d.sigmaMax, 0)} / {fmt(i.sigmaAdm, 0)}
                  </span>
                </td>
                <td>
                  <span className={`chip ${d.contactRatio >= 2 / 3 ? (d.insideKern ? 'ok' : 'warn') : 'err'}`}>
                    {fmt(d.contactRatio * 100, 0)}%
                  </span>
                </td>
                <td className="mono">{d.stem.spec}</td>
                <td className="mono">{d.heelDesign.spec}</td>
                <td className="mono">{d.toeDesign.spec}</td>
                <td>{fmt(r.steelKg, 0)}</td>
                <td>{fmt(r.concrete, 2)}</td>
                <td>
                  <StatusChip status={r.status} />
                </td>
                <td>
                  <button
                    className="btn"
                    style={{ height: 22, fontSize: 11 }}
                    onClick={(e) => {
                      e.stopPropagation()
                      setDialogId(r.wallId)
                    }}
                  >
                    Desenho
                  </button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {dialogId && <RetainingWallDialog wallId={dialogId} onClose={() => setDialogId(null)} />}
    </>
  )
}
