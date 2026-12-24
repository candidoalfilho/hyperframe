import { useState, type CSSProperties } from 'react'
import { REBAR_CATEGORIES, type LoadCombo, type RebarGroupName } from '@hyperframe/engine'
import { useStore, type Diagram3D } from '../store'
import { IconChevronDown } from '../components/Icons'
import { REBAR_COLOR } from './rebarGeometry'

/** Painel de controle do 3D (HTML sobreposto, canto superior esquerdo). */

const MIN_SCALE = 10
const MAX_SCALE = 1000

function scaleToT(scale: number): number {
  const t = Math.round((100 * Math.log(scale / MIN_SCALE)) / Math.log(MAX_SCALE / MIN_SCALE))
  return Math.min(100, Math.max(0, t))
}
function tToScale(t: number): number {
  return Math.round(MIN_SCALE * Math.pow(MAX_SCALE / MIN_SCALE, t / 100))
}

const panelStyle: CSSProperties = {
  position: 'absolute',
  top: 10,
  left: 10,
  zIndex: 2,
  minWidth: 186,
  maxWidth: 220,
  background: 'var(--bg-1)',
  border: '1px solid var(--border)',
  borderRadius: 8,
  padding: 10,
  fontSize: 11,
  lineHeight: '16px',
  color: 'var(--text)',
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  pointerEvents: 'auto',
  boxShadow: '0 4px 16px rgba(0, 0, 0, 0.35)',
}

const rowStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }
const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 6,
  cursor: 'pointer',
  userSelect: 'none',
  fontWeight: 600,
  color: 'var(--text-dim)',
}
const checkStyle: CSSProperties = { accentColor: 'var(--accent)', margin: 0 }
const dimStyle: CSSProperties = { color: 'var(--text-dim)', marginBottom: 2 }
const selectStyle: CSSProperties = {
  width: '100%',
  height: 22,
  fontSize: 11,
  fontFamily: 'var(--sans)',
  background: 'var(--bg)',
  color: 'var(--text)',
  border: '1px solid var(--border-strong)',
  borderRadius: 5,
  outline: 'none',
}

export default function ControlPanel() {
  const d3 = useStore((s) => s.d3)
  const setD3 = useStore((s) => s.setD3)
  const results = useStore((s) => s.results)
  const [collapsed, setCollapsed] = useState(false)
  const project = useStore((s) => s.project)
  const rebarOnly = d3.rebarElement
    ? d3.rebarElement.kind === 'beam'
      ? `Viga ${project.plans.flatMap((p) => p.beams).find((b) => b.id === d3.rebarElement!.id)?.name ?? '?'}`
      : d3.rebarElement.kind === 'slab'
        ? `Laje ${project.plans.flatMap((p) => p.slabs).find((x) => x.id === d3.rebarElement!.id)?.name ?? '?'}`
        : `Pilar ${project.columns.find((c) => c.id === d3.rebarElement!.id)?.name ?? '?'}`
    : null
  // cada grupo de laje só aparece quando o projeto tem laje daquele tipo
  const hasLattice = project.plans.some((p) => p.slabs.some((x) => x.ribbed?.lattice))
  const hasSolid = project.plans.some((p) => p.slabs.some((x) => !x.ribbed))
  const rebarGroups: RebarGroupName[] = [
    'Vigas',
    'Pilares',
    ...(hasSolid ? (['Lajes maciças'] as const) : []),
    ...(hasLattice ? (['Lajes treliçadas'] as const) : []),
  ]

  const combos: LoadCombo[] = results?.combos ?? []
  const elu = combos.filter((c) => c.type === 'ELU')
  const els = combos.filter((c) => c.type !== 'ELU')

  return (
    <div style={{ ...panelStyle, minWidth: collapsed ? 0 : panelStyle.minWidth }}>
      <div
        style={headerStyle}
        title={collapsed ? 'Expandir painel' : 'Recolher painel'}
        onClick={() => setCollapsed((c) => !c)}
      >
        <span>Exibição</span>
        <IconChevronDown
          size={12}
          style={{
            transform: collapsed ? 'rotate(-90deg)' : undefined,
            transition: 'transform 0.15s',
            flexShrink: 0,
          }}
        />
      </div>
      {collapsed ? null : (
        <>
      <label style={rowStyle}>
        <input
          type="checkbox"
          style={checkStyle}
          checked={d3.showSlabs}
          onChange={(e) => setD3({ showSlabs: e.currentTarget.checked })}
        />
        Lajes
      </label>
      <label style={rowStyle}>
        <input
          type="checkbox"
          style={checkStyle}
          checked={d3.showRegions}
          onChange={(e) => setD3({ showRegions: e.currentTarget.checked })}
        />
        Escadas e reservatórios
      </label>
      {results && (
        <label style={rowStyle}>
          <input
            type="checkbox"
            style={checkStyle}
            checked={d3.showFoundations}
            onChange={(e) => setD3({ showFoundations: e.currentTarget.checked })}
          />
          Fundações
        </label>
      )}
      <label style={rowStyle}>
        <input
          type="checkbox"
          style={checkStyle}
          checked={d3.isolateActiveLevel}
          onChange={(e) => setD3({ isolateActiveLevel: e.currentTarget.checked })}
        />
        Isolar pavimento ativo
      </label>

      {results && (
        <>
          <label style={rowStyle}>
            <input
              type="checkbox"
              style={checkStyle}
              checked={d3.wireframeMode}
              onChange={(e) => setD3({ wireframeMode: e.currentTarget.checked })}
            />
            Modo unifilar
          </label>
          <label style={rowStyle} title="Barras do detalhamento de vigas, pilares e lajes treliçadas; o concreto fica transparente">
            <input
              type="checkbox"
              style={checkStyle}
              checked={d3.showRebar}
              onChange={(e) => setD3({ showRebar: e.currentTarget.checked, rebarSel: null })}
            />
            Armaduras
          </label>
          {d3.showRebar && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3, paddingLeft: 18 }} data-testid="rebar-legend">
              {rebarGroups.map((grp) => (
                <div key={grp} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <div style={{ ...dimStyle, marginBottom: 0 }}>{grp}</div>
                  {REBAR_CATEGORIES.filter((c) => c.group === grp).map((c) => (
                    <label key={c.id} style={rowStyle}>
                      <input
                        type="checkbox"
                        style={checkStyle}
                        aria-label={`${grp} — ${c.label}`}
                        checked={d3.rebarCats[c.id]}
                        onChange={(e) => setD3({ rebarCats: { ...d3.rebarCats, [c.id]: e.currentTarget.checked } })}
                      />
                      <span style={{ width: 9, height: 9, borderRadius: 2, background: REBAR_COLOR[c.id], flex: 'none' }} />
                      {c.label}
                    </label>
                  ))}
                </div>
              ))}
              {rebarOnly ? (
                <div style={{ ...dimStyle, marginBottom: 0 }}>
                  Só {rebarOnly} ·{' '}
                  <a style={{ color: 'var(--accent)', cursor: 'pointer' }} onClick={() => setD3({ rebarElement: null })}>
                    ver todos
                  </a>
                </div>
              ) : (
                <div style={{ ...dimStyle, marginBottom: 0, lineHeight: '14px' }}>
                  Clique numa barra para ver posição, bitola e comprimento.
                </div>
              )}
            </div>
          )}
          <div style={{ height: 1, background: 'var(--border)', margin: '2px 0' }} />
          <label style={rowStyle}>
            <input
              type="checkbox"
              style={checkStyle}
              checked={d3.showDeformed}
              onChange={(e) => setD3({ showDeformed: e.currentTarget.checked })}
            />
            Deformada
          </label>
          <div>
            <div style={dimStyle}>
              Escala <span className="mono">×{d3.deformScale}</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={scaleToT(d3.deformScale)}
              disabled={!d3.showDeformed}
              onChange={(e) => setD3({ deformScale: tToScale(Number(e.currentTarget.value)) })}
              style={{ width: '100%', margin: 0, accentColor: 'var(--accent)' }}
            />
          </div>
          <div>
            <div style={dimStyle}>Diagrama</div>
            <select
              style={selectStyle}
              value={d3.diagram}
              onChange={(e) => setD3({ diagram: e.currentTarget.value as Diagram3D })}
            >
              <option value="none">Nenhum</option>
              <option value="N">N</option>
              <option value="My">My</option>
              <option value="Mz">Mz</option>
            </select>
          </div>
          <div>
            <div style={dimStyle}>Combinação</div>
            <select
              style={selectStyle}
              value={d3.activeComboId ?? ''}
              onChange={(e) => setD3({ activeComboId: e.currentTarget.value || null })}
            >
              {d3.activeComboId === null && <option value="">— selecione —</option>}
              {elu.length > 0 && (
                <optgroup label="ELU">
                  {elu.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </optgroup>
              )}
              {els.length > 0 && (
                <optgroup label="ELS">
                  {els.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>
        </>
      )}
        </>
      )}
    </div>
  )
}
