import { useEffect, useState } from 'react'
import { useActivePlan, useStore } from '../store'
import { getUiZoom, PRESENT_ZOOM, setUiZoom } from '../ui/zoom'
import DraftAids from './DraftAids'

/** modo apresentação: amplia a UI (projetor/meetup) — mesmo zoom do ⌘+/⌘− */
function PresentToggle() {
  const [zoom, setZoom] = useState(getUiZoom)
  useEffect(() => {
    const on = (e: Event) => setZoom((e as CustomEvent<number>).detail)
    window.addEventListener('hf-ui-zoom', on)
    return () => window.removeEventListener('hf-ui-zoom', on)
  }, [])
  const active = zoom >= PRESENT_ZOOM - 0.05
  return (
    <button
      className={`statusbar-btn ${active ? 'active' : ''}`}
      title="Modo apresentação — amplia a interface (⌘+ / ⌘− / ⌘0 ajustam)"
      onClick={() => setUiZoom(active ? 1 : PRESENT_ZOOM)}
    >
      {active ? '● apresentação' : '○ apresentação'}
    </button>
  )
}

export default function StatusBar() {
  const cursor = useStore((s) => s.cursorWorld)
  const project = useStore((s) => s.project)
  const plan = useActivePlan()
  const analysisStatus = useStore((s) => s.analysisStatus)
  const analysisError = useStore((s) => s.analysisError)
  const results = useStore((s) => s.results)
  const tool = useStore((s) => s.tool)

  const toolHints: Record<string, string> = {
    select:
      'clique seleciona · Shift soma · arraste = janela/mover · G gira pilar · Delete exclui',
    column: 'clique para inserir pilar (snap nos eixos e nas faces) · G gira 90°',
    measure: 'clique os pontos p/ medir · Enter/duplo-clique conclui · Esc limpa · F8 orto',
    beam: 'clique os pontos da viga · Enter/duplo-clique finaliza · Esc cancela',
    slab: 'laje — dentro das vigas: 1 clique · retângulo: 2 cantos · contorno livre: vértices + Enter · Esc cancela · F8 orto',
    wall: 'clique na viga para aplicar carga de alvenaria',
    dim: 'cota — clique os pontos (snap prende ao modelo) · Enter/duplo-clique conclui a cadeia · clique a posição da linha · Esc cancela',
    slabload:
      'carga na laje — pontual: clique na posição · linear: início e fim · área: dois cantos do retângulo, ou os vértices + Enter, ou clique na laje inteira · Esc cancela · F8 orto',
    move: 'mover — ponto-base · destino, ou digite a distância · F8 orto · Esc sai',
    copy: 'copiar — ponto-base · um clique por cópia, ou digite a distância · Enter encerra',
    rotate: 'rotacionar — centro · direção, ou digite o ângulo (anti-horário +) · Esc sai',
  }

  return (
    <div className="statusbar">
      <span>
        {cursor ? `x ${cursor.x.toFixed(2)} m · y ${cursor.y.toFixed(2)} m` : '—'}
      </span>
      <span className="faint statusbar-hint" title={toolHints[tool]}>
        {toolHints[tool]}
      </span>
      <span className="spacer" />
      {analysisStatus === 'error' && (
        <span style={{ color: 'var(--err)' }}>Erro: {analysisError}</span>
      )}
      {analysisStatus === 'done' && results && (
        <span style={{ color: 'var(--ok)' }}>
          Análise ok · {results.model.stats.nodes} nós · {results.model.stats.members} barras ·{' '}
          {results.model.stats.dofs} GDL · {results.elapsedMs.toFixed(0)} ms
        </span>
      )}
      {analysisStatus === 'running' && <span style={{ color: 'var(--warn)' }}>Analisando…</span>}
      <span>
        {project.columns.length} pilares · {plan?.beams.length ?? 0} vigas ·{' '}
        {plan?.slabs.length ?? 0} lajes
      </span>
      <span className="faint">kN · m · cm (seções)</span>
      <DraftAids />
      <PresentToggle />
    </div>
  )
}
