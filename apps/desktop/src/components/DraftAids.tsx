import { useEffect, useRef, useState } from 'react'
import { useStore, type OsnapSettings } from '../store'
import { SNAP_KINDS, SNAP_LABEL, type SnapKind } from '../editor2d/snap'
import { TEMP_DIM_MODE_LABEL, type TempDimMode } from '../editor2d/tempDims'

/**
 * Auxílios de desenho na barra inferior (issue #43): ORTO (F8) e referências
 * a objetos (F3), com a lista dos modos que ficam ligados.
 */

/** lista dos modos de referência — vista pura */
export function OsnapMenu({
  osnap,
  onToggle,
  onAll,
}: {
  osnap: OsnapSettings
  onToggle: (kind: SnapKind, on: boolean) => void
  onAll: (on: boolean) => void
}) {
  const nOn = SNAP_KINDS.filter((k) => osnap.modes[k]).length
  return (
    <div className="osnap-menu" data-testid="osnap-menu" role="menu">
      <div className="osnap-menu-head">
        <b>Referências a objetos</b>
        <span className="faint">
          {nOn} de {SNAP_KINDS.length}
        </span>
      </div>
      {SNAP_KINDS.map((k) => (
        <label key={k} className="osnap-item" title={SNAP_LABEL[k].hint}>
          <input
            type="checkbox"
            checked={osnap.modes[k]}
            onChange={(e) => onToggle(k, e.target.checked)}
          />
          <span>{SNAP_LABEL[k].name}</span>
          <span className="faint osnap-hint">{SNAP_LABEL[k].hint}</span>
        </label>
      ))}
      <div className="osnap-menu-foot">
        <button className="statusbar-btn" onClick={() => onAll(true)}>
          todas
        </button>
        <button className="statusbar-btn" onClick={() => onAll(false)}>
          nenhuma
        </button>
        <span className="faint" style={{ marginLeft: 'auto' }}>
          F3 liga/desliga · na ordem da lista, vale a primeira que couber
        </span>
      </div>
    </div>
  )
}

export default function DraftAids() {
  const ortho = useStore((s) => s.ortho)
  const osnap = useStore((s) => s.osnap)
  const setOrtho = useStore((s) => s.setOrtho)
  const setOsnap = useStore((s) => s.setOsnap)
  const tempDims = useStore((s) => s.tempDims)
  const setTempDims = useStore((s) => s.setTempDims)
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLSpanElement>(null)

  // fecha ao clicar fora ou no Esc
  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('pointerdown', down)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', down)
      window.removeEventListener('keydown', key)
    }
  }, [open])

  return (
    <>
      <button
        className={`statusbar-btn ${ortho ? 'active' : ''}`}
        title="Modo ORTO (F8) — desenho e deslocamento só em X ou Y; Shift inverte durante o arrasto"
        onClick={() => setOrtho(!ortho)}
      >
        {ortho ? '● orto' : '○ orto'}
      </button>
      <span ref={wrap} style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
        <button
          className={`statusbar-btn ${osnap.on ? 'active' : ''}`}
          title="Referências a objetos (F3) — o cursor se prende a extremidades, pontos médios, interseções…"
          onClick={() => setOsnap({ on: !osnap.on })}
        >
          {osnap.on ? '● referências' : '○ referências'}
        </button>
        <button
          className="statusbar-btn"
          aria-label="Escolher as referências a objetos"
          aria-expanded={open}
          title="Escolher quais referências ficam ligadas"
          style={{ padding: '2px 4px' }}
          onClick={() => setOpen((v) => !v)}
        >
          ▴
        </button>
        {open && (
          <OsnapMenu
            osnap={osnap}
            onToggle={(k, on) => setOsnap({ modes: { [k]: on } })}
            onAll={(on) => setOsnap({ modes: Object.fromEntries(SNAP_KINDS.map((k) => [k, on])) })}
          />
        )}
      </span>
      <button
        className={`statusbar-btn ${tempDims.on ? 'active' : ''}`}
        title="Cotas temporárias — ao selecionar um pilar ou uma viga, mostra as distâncias, o comprimento e a seção; clique no valor para editar"
        onClick={() => setTempDims({ on: !tempDims.on })}
      >
        {tempDims.on ? '● cotas' : '○ cotas'}
      </button>
      {tempDims.on && (
        <select
          className="statusbar-btn"
          aria-label="Referência das cotas temporárias"
          title={`De onde as cotas temporárias medem — ${TEMP_DIM_MODE_LABEL[tempDims.mode].hint}`}
          value={tempDims.mode}
          style={{ padding: '1px 2px' }}
          onChange={(e) => setTempDims({ mode: e.target.value as TempDimMode })}
        >
          {(Object.keys(TEMP_DIM_MODE_LABEL) as TempDimMode[]).map((m) => (
            <option key={m} value={m}>
              {TEMP_DIM_MODE_LABEL[m].short}
            </option>
          ))}
        </select>
      )}
    </>
  )
}
