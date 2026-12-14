import { useEffect, useState, type KeyboardEvent } from 'react'
import type { Vec2 } from '@hyperframe/engine'
import { XF_TITLE, degTxt, mTxt, parseNum, xfPrompt, type XfStage, type XfTool } from './transformTool'

/**
 * Faixa da ferramenta de transformação (mover, copiar, rotacionar): diz o que
 * a etapa espera e recebe os valores digitados — deslocamento Δx/Δy, distância
 * na direção do cursor, número de cópias ou ângulo.
 */
export interface TransformBarProps {
  tool: XfTool
  stage: XfStage
  /** elementos selecionados */
  count: number
  /** deslocamento proposto pelo cursor (mover/copiar, etapa de destino) */
  delta: Vec2 | null
  /** ângulo proposto pelo cursor (rotacionar, etapa de destino), graus */
  angle: number | null
  onConfirmPick: () => void
  onDelta: (delta: Vec2, copies: number) => void
  /** distância na direção base → cursor */
  onDistance: (d: number, copies: number) => void
  onAngle: (deg: number) => void
  onCancel: () => void
}

/**
 * Põe o foco no campo principal da faixa. Chamado no keydown de um número
 * digitado sobre a planta: como o foco muda antes de o caractere ser inserido,
 * a própria tecla (e as seguintes) já entram no campo — nada se perde, por
 * mais rápido que se digite.
 */
export function focusXfMain(): boolean {
  const el = document.querySelector<HTMLInputElement>('input[data-xf-main]')
  if (!el) return false
  el.focus()
  return true
}

const box: React.CSSProperties = {
  position: 'absolute',
  top: 10,
  // centralizada sem `left: 50%` (que limitaria a largura à metade da planta)
  left: 60,
  right: 60,
  margin: '0 auto',
  width: 'fit-content',
  zIndex: 4,
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  flexWrap: 'wrap',
  justifyContent: 'center',
  background: 'var(--bg-2)',
  border: '1px solid var(--accent)',
  borderRadius: 8,
  padding: '6px 12px',
  fontSize: 12.5,
  boxShadow: 'var(--shadow)',
}
const dim: React.CSSProperties = { color: 'var(--text-dim)' }
const inp: React.CSSProperties = { width: 62, height: 24, fontSize: 12, textAlign: 'right' }

export default function TransformBar(props: TransformBarProps) {
  const { tool, stage, count, delta, angle } = props
  const [dx, setDx] = useState('')
  const [dy, setDy] = useState('')
  const [dd, setDd] = useState('')
  const [ang, setAng] = useState('')
  const [copies, setCopies] = useState('1')
  const [err, setErr] = useState<string | null>(null)

  // troca de etapa: campos limpos (o nº de cópias fica)
  useEffect(() => {
    setDx('')
    setDy('')
    setDd('')
    setAng('')
    setErr(null)
  }, [tool, stage])

  const nCopies = () => {
    const v = parseNum(copies)
    return v === null ? 1 : Math.max(1, Math.min(50, Math.round(v)))
  }

  const apply = () => {
    setErr(null)
    if (tool === 'rotate') {
      const a = parseNum(ang)
      if (a === null) return setErr('Informe o ângulo em graus')
      if (Math.abs(a % 360) < 1e-9) return setErr('Ângulo nulo')
      return props.onAngle(a)
    }
    const hasXY = dx.trim() !== '' || dy.trim() !== ''
    if (hasXY) {
      const x = dx.trim() === '' ? 0 : parseNum(dx)
      const y = dy.trim() === '' ? 0 : parseNum(dy)
      if (x === null || y === null) return setErr('Deslocamento inválido')
      if (Math.abs(x) < 1e-9 && Math.abs(y) < 1e-9) return setErr('Deslocamento nulo')
      return props.onDelta({ x, y }, nCopies())
    }
    const d = parseNum(dd)
    if (d === null) return setErr(stage === 'dest' ? 'Informe Δx/Δy ou a distância' : 'Informe Δx e Δy')
    if (Math.abs(d) < 1e-9) return setErr('Distância nula')
    props.onDistance(d, nCopies())
  }

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    // as teclas ficam no campo: não viram atalho de ferramenta
    e.stopPropagation()
    if (e.key === 'Enter') {
      e.preventDefault()
      apply()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      props.onCancel()
    }
  }

  const field = (
    label: string,
    value: string,
    set: (v: string) => void,
    opts: { main?: boolean; placeholder?: string; unit?: string; title?: string; width?: number } = {},
  ) => (
    <label style={{ display: 'flex', alignItems: 'center', gap: 4 }} title={opts.title}>
      <span style={dim}>{label}</span>
      <input
        // campo principal da etapa: número digitado na planta cai aqui (focusXfMain)
        data-xf-main={opts.main ? '' : undefined}
        className="input"
        aria-label={opts.title ?? label}
        inputMode="decimal"
        value={value}
        placeholder={opts.placeholder}
        style={{ ...inp, ...(opts.width ? { width: opts.width } : {}) }}
        onChange={(e) => set(e.target.value)}
        onKeyDown={onKey}
      />
      {opts.unit && <span style={dim}>{opts.unit}</span>}
    </label>
  )

  const isRot = tool === 'rotate'
  return (
    <div style={box} data-testid="transform-bar" onPointerDown={(e) => e.stopPropagation()}>
      <b style={{ color: 'var(--accent)' }}>{XF_TITLE[tool]}</b>
      <span style={dim} data-testid="transform-prompt">
        {xfPrompt(tool, stage, count)}
      </span>

      {stage === 'pick' && (
        <button className="btn" disabled={count === 0} onClick={props.onConfirmPick}>
          Continuar
        </button>
      )}

      {!isRot && stage !== 'pick' && (
        <>
          {field('Δx', dx, setDx, {
            main: stage === 'base',
            placeholder: delta ? mTxt(delta.x) : '0,00',
            title: 'Deslocamento em X (m) — positivo para a direita',
          })}
          {field('Δy', dy, setDy, {
            placeholder: delta ? mTxt(delta.y) : '0,00',
            unit: 'm',
            title: 'Deslocamento em Y (m) — positivo para cima',
          })}
          {stage === 'dest' &&
            field('ou distância', dd, setDd, {
              main: true,
              placeholder: delta ? mTxt(Math.hypot(delta.x, delta.y)) : '',
              unit: 'm',
              title: 'Distância na direção do cursor (m)',
            })}
          {tool === 'copy' &&
            field('cópias', copies, setCopies, {
              width: 40,
              title: 'Número de cópias em fila, com o mesmo passo',
            })}
        </>
      )}

      {isRot && stage === 'dest' && (
        <>
          {field('ângulo', ang, setAng, {
            main: true,
            placeholder: angle !== null ? degTxt(angle) : '',
            unit: '°',
            title: 'Ângulo de rotação em graus — positivo no sentido anti-horário',
          })}
          {[90, -90, 180].map((a) => (
            <button
              key={a}
              className="btn"
              style={{ padding: '2px 8px', fontSize: 11.5 }}
              title={`Girar ${a === 180 ? '' : a > 0 ? '+' : '−'}${Math.abs(a)}° em torno do centro escolhido`}
              onClick={() => props.onAngle(a)}
            >
              {a === 180 ? '' : a > 0 ? '+' : '−'}
              {Math.abs(a)}°
            </button>
          ))}
        </>
      )}

      {stage !== 'pick' && (!isRot || stage === 'dest') && (
        <button className="btn" onClick={apply}>
          Aplicar
        </button>
      )}
      <button className="btn btn-ghost" title="Sair da ferramenta (Esc)" onClick={props.onCancel}>
        ✕
      </button>
      {err && (
        <span style={{ color: 'var(--err)', flexBasis: '100%', textAlign: 'center' }} role="alert">
          {err}
        </span>
      )}
    </div>
  )
}
