import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ELEVATION_LABEL,
  ELEVATION_LOOKING,
  buildElevationView,
  type ElevationShape,
  type ElevationSide,
} from '@hyperframe/engine'
import { useStore } from '../store'
import { fitBounds, useViewport, zoomAt, type Viewport } from './useViewport'

/**
 * Vista de elevação (issue #55, entrega 1): a estrutura projetada num plano
 * vertical, sem perspectiva, com as linhas de nível. Serve para conferir e
 * selecionar — a edição continua na planta. A seleção é a mesma da planta e
 * do 3D; clicar na linha de um nível torna esse pavimento o ativo.
 */

const FILL: Record<ElevationShape['kind'], string> = {
  column: '#8d95a6',
  beam: '#7d879c',
  slab: '#5b6478',
}

const fmtElev = (v: number) =>
  `${v < 0 ? '−' : '+'}${Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const fmtM = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export default function ElevationView({ side }: { side: ElevationSide }) {
  const project = useStore((s) => s.project)
  const selection = useStore((s) => s.selection)
  const multi = useStore((s) => s.multi)
  const activeLevelId = useStore((s) => s.activeLevelId)
  const select = useStore((s) => s.select)
  const setActiveLevel = useStore((s) => s.setActiveLevel)

  const ref = useRef<HTMLDivElement>(null)
  const { size, vp, setVp } = useViewport(ref)
  const view = useMemo(() => buildElevationView(project, side), [project, side])
  const [hover, setHover] = useState<string | null>(null)

  const fit = () =>
    setVp(
      fitBounds(
        size,
        { minX: view.bounds.uMin, maxX: view.bounds.uMax, minY: view.bounds.zMin, maxY: view.bounds.zMax },
        110,
      ),
    )
  // enquadra ao abrir, ao trocar de lado e quando a área muda de tamanho
  // (planta ↔ dividido) — até o usuário mover ou aproximar a vista por conta
  // própria; edições do projeto não reenquadram
  const touched = useRef(false)
  const lastSide = useRef(side)
  useEffect(() => {
    if (lastSide.current !== side) {
      lastSide.current = side
      touched.current = false
    }
    if (size.w < 10 || size.h < 10 || touched.current) return
    fit()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [side, size.w, size.h])

  // zoom na roda, em torno do cursor
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      const f = Math.exp(-e.deltaY * 0.0015)
      touched.current = true
      setVp((v: Viewport) => zoomAt(v, { x: e.clientX - r.left, y: e.clientY - r.top }, f))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [setVp])

  // arrastar = mover a vista; clique sem arrasto = selecionar
  const drag = useRef<{ x: number; y: number; ox: number; oy: number; moved: boolean } | null>(null)
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return
    drag.current = { x: e.clientX, y: e.clientY, ox: vp.ox, oy: vp.oy, moved: false }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    d.moved = true
    touched.current = true
    setVp((v: Viewport) => ({ ...v, ox: d.ox + dx, oy: d.oy + dy }))
  }
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current
    drag.current = null
    if (!d || d.moved) return
    // clique: o alvo é a peça ou a linha de nível sob o cursor
    const el = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>(
      '[data-elev]',
    )
    if (!el) {
      select(null)
      return
    }
    if (el.dataset.elev === 'level') {
      setActiveLevel(el.dataset.id!)
      return
    }
    const kind = el.dataset.elev as ElevationShape['kind']
    const li = Number(el.dataset.level)
    // viga e laje pertencem à planta de um pavimento: ele vira o ativo
    if (kind !== 'column' && view.levels[li]) setActiveLevel(view.levels[li].id)
    select({ kind, id: el.dataset.id! })
  }

  const zoomBy = (f: number) => {
    touched.current = true
    setVp((v: Viewport) => zoomAt(v, { x: size.w / 2, y: size.h / 2 }, f))
  }

  const X = (u: number) => vp.ox + u * vp.k
  const Y = (z: number) => vp.oy - z * vp.k
  const selected = new Set<string>([...(selection ? [selection.id] : []), ...multi.map((m) => m.id)])
  const maxDepth = Math.max(...view.shapes.map((s) => s.depth), 0.001)
  const showNames = vp.k >= 14
  const lineX0 = X(view.bounds.uMin) - 28
  const lineX1 = X(view.bounds.uMax) + 28

  return (
    <div
      ref={ref}
      data-testid="elevation-view"
      data-side={side}
      style={{ position: 'absolute', inset: 0, overflow: 'hidden', cursor: 'grab', touchAction: 'none' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={() => setHover(null)}
    >
      <svg width={size.w} height={size.h} style={{ display: 'block' }}>
        {/* peças: do fundo para a frente; as mais distantes ficam mais apagadas */}
        {view.shapes.map((s, i) => {
          const sel = selected.has(s.id)
          const hov = hover === s.id && !sel
          const near = 1 - s.depth / maxDepth
          return (
            <polygon
              key={`${s.kind}:${s.id}:${s.levelIndex}:${i}`}
              data-elev={s.kind}
              data-id={s.id}
              data-level={s.levelIndex}
              data-testid="elev-shape"
              points={s.polygon.map((q) => `${X(q.u)},${Y(q.z)}`).join(' ')}
              fill={sel ? 'var(--sel)' : hov ? 'var(--blue)' : FILL[s.kind]}
              fillOpacity={sel ? 0.85 : 0.3 + 0.55 * near}
              stroke={sel ? 'var(--sel)' : hov ? 'var(--blue)' : '#aab2c5'}
              strokeOpacity={sel || hov ? 1 : 0.35 + 0.5 * near}
              strokeWidth={sel ? 2 : 1}
              style={{ cursor: 'pointer' }}
              onPointerEnter={() => setHover(s.id)}
            />
          )
        })}

        {/* nomes das peças do plano da frente */}
        {showNames &&
          view.shapes
            .filter((s) => s.depth < 0.05 && s.kind !== 'slab')
            .map((s, i) => {
              const us = s.polygon.map((q) => q.u)
              const zs = s.polygon.map((q) => q.z)
              const cu = (Math.min(...us) + Math.max(...us)) / 2
              return s.kind === 'column' ? (
                <text
                  key={`n${i}`}
                  x={X(cu)}
                  y={Y(Math.min(...zs)) + 14}
                  textAnchor="middle"
                  fontSize={10}
                  fill="var(--text-dim)"
                  style={{ pointerEvents: 'none' }}
                >
                  {s.name}
                </text>
              ) : Math.max(...us) - Math.min(...us) > 1 ? (
                <text
                  key={`n${i}`}
                  x={X(cu)}
                  y={Y(Math.max(...zs)) - 4}
                  textAnchor="middle"
                  fontSize={9.5}
                  fill="var(--text-dim)"
                  style={{ pointerEvents: 'none' }}
                >
                  {s.name}
                </text>
              ) : null
            })}

        {/* linhas de nível: nome e cota à esquerda, pé-direito à direita */}
        {view.levels.map((l) => {
          const active = l.id === activeLevelId
          const y = Y(l.elevation)
          const color = active ? 'var(--accent)' : '#7f8aa3'
          return (
            <g key={l.id} data-elev="level" data-id={l.id} data-testid="elev-level" style={{ cursor: 'pointer' }}>
              {/* faixa larga e invisível: facilita o clique na linha */}
              <line x1={lineX0 - 150} y1={y} x2={lineX1 + 60} y2={y} stroke="transparent" strokeWidth={12} />
              <line
                x1={lineX0}
                y1={y}
                x2={lineX1}
                y2={y}
                stroke={color}
                strokeWidth={active ? 1.6 : 1}
                strokeDasharray="10 4 2 4"
              />
              <circle cx={lineX0} cy={y} r={4} fill="var(--canvas-bg, #16130e)" stroke={color} strokeWidth={1.4} />
              <text x={lineX0 - 10} y={y - 4} textAnchor="end" fontSize={11} fontWeight={active ? 700 : 500} fill={color}>
                {l.name}
              </text>
              <text x={lineX0 - 10} y={y + 11} textAnchor="end" fontSize={10} fill={color} fontFamily="var(--mono)">
                {fmtElev(l.elevation)}
              </text>
              {l.storyHeight !== null && l.storyHeight * vp.k > 22 && (
                <text
                  x={lineX1 + 8}
                  y={Y(l.elevation - l.storyHeight / 2) + 3}
                  fontSize={10}
                  fill="#7f8aa3"
                  fontFamily="var(--mono)"
                  style={{ pointerEvents: 'none' }}
                >
                  {fmtM(l.storyHeight)}
                </text>
              )}
            </g>
          )
        })}
      </svg>

      <div
        data-testid="elevation-title"
        className="faint"
        style={{ position: 'absolute', left: 10, top: 46, fontSize: 11.5, pointerEvents: 'none' }}
      >
        Elevação {ELEVATION_LABEL[side]} — olhando para o {ELEVATION_LOOKING[side]}
      </div>
      <div
        className="faint"
        style={{ position: 'absolute', left: 10, bottom: 8, fontSize: 11, pointerEvents: 'none' }}
      >
        arraste move · roda aproxima · clique seleciona a peça · clique na linha torna o pavimento ativo
      </div>

      {(
        [
          ['+', 'Aproximar (ou role a roda do mouse)', 8, () => zoomBy(1.4)],
          ['−', 'Afastar', 44, () => zoomBy(1 / 1.4)],
          [
            '⛶',
            'Enquadrar tudo',
            80,
            () => {
              touched.current = false
              fit()
            },
          ],
        ] as const
      ).map(([label, title, top, fn]) => (
        <button
          key={label}
          type="button"
          className="btn-icon"
          title={title}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            fn()
            e.currentTarget.blur()
          }}
          style={{
            position: 'absolute',
            top,
            right: 8,
            zIndex: 4,
            background: 'var(--bg-2)',
            border: '1px solid var(--border)',
            fontSize: 15,
          }}
        >
          {label}
        </button>
      ))}
    </div>
  )
}
