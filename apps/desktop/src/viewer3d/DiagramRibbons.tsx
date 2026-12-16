import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { Html } from '@react-three/drei'
import { comboDiagrams, type MemberDiagrams } from '@hyperframe/engine'
import { selectedRefs, useStore } from '../store'
import { fmt } from '../panels/format'
import { buildDiagramRibbons, ribbonUnit } from './diagramGeometry'

/**
 * Diagramas de esforços como fitas (triangle strips) do eixo do membro até
 * eixo + direção×(valor×escala). Cor por sinal: + laranja, − azul. Momentos
 * no lado tracionado, como no inspetor (issue #54) — a geometria e a
 * convenção estão em `diagramGeometry.ts`.
 */

export const POS_COLOR_HEX = '#ffa028'
export const NEG_COLOR_HEX = '#4da3ff'
const POS_COLOR = new THREE.Color(POS_COLOR_HEX)
const NEG_COLOR = new THREE.Color(NEG_COLOR_HEX)
const AXIS_COLOR = '#79819a'

export default function DiagramRibbons() {
  const results = useStore((s) => s.results)
  const comboId = useStore((s) => s.d3.activeComboId)
  const diagram = useStore((s) => s.d3.diagram)
  const diagramScale = useStore((s) => s.d3.diagramScale)
  const isolateOpt = useStore((s) => s.d3.isolateActiveLevel)
  const activeLevelId = useStore((s) => s.activeLevelId)
  const levels = useStore((s) => s.project.levels)
  const selection = useStore((s) => s.selection)
  const multi = useStore((s) => s.multi)

  const data = useMemo(() => {
    if (!results || !comboId || diagram === 'none') return null
    let dg: MemberDiagrams[]
    try {
      dg = comboDiagrams(results, comboId)
    } catch (err) {
      console.warn('[viewer3d] comboDiagrams indisponível:', err)
      return null
    }
    const activeIdx = levels.findIndex((l) => l.id === activeLevelId)
    const labelFor = selectedRefs({ selection, multi }).flatMap((r) =>
      r.kind === 'beam' || r.kind === 'column' ? [{ kind: r.kind, id: r.id }] : [],
    )
    return buildDiagramRibbons(results.model, dg, diagram, {
      userScale: diagramScale,
      onlyLevel: isolateOpt && activeIdx >= 0 ? activeIdx : null,
      labelFor,
      activeLevel: activeIdx,
    })
  }, [results, comboId, diagram, diagramScale, isolateOpt, activeLevelId, levels, selection, multi])

  const geoms = useMemo(() => {
    if (!data) return null
    const colors: number[] = []
    for (const p of data.positive) {
      const c = p ? POS_COLOR : NEG_COLOR
      colors.push(c.r, c.g, c.b)
    }
    const ribbon = new THREE.BufferGeometry()
    ribbon.setAttribute('position', new THREE.Float32BufferAttribute(data.positions, 3))
    ribbon.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    ribbon.setIndex(data.indices)

    const axis = new THREE.BufferGeometry()
    axis.setAttribute('position', new THREE.Float32BufferAttribute(data.axisPositions, 3))

    return { ribbon, axis }
  }, [data])

  useEffect(() => {
    if (!geoms) return
    return () => {
      geoms.ribbon.dispose()
      geoms.axis.dispose()
    }
  }, [geoms])

  if (!geoms || !data || diagram === 'none') return null
  const unit = ribbonUnit(diagram)
  return (
    <group>
      <mesh geometry={geoms.ribbon}>
        <meshBasicMaterial
          vertexColors
          side={THREE.DoubleSide}
          transparent
          opacity={0.8}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      {/* eixo fino do membro como referência da fita (sempre visível) */}
      <lineSegments geometry={geoms.axis} renderOrder={10}>
        <lineBasicMaterial color={AXIS_COLOR} depthTest={false} transparent opacity={0.7} />
      </lineSegments>
      {/* máximos e mínimos do elemento selecionado */}
      {data.labels.map((l, i) => (
        <Html key={i} position={l.at} center zIndexRange={[1, 0]} style={{ pointerEvents: 'none' }}>
          <div
            data-testid="diagram-label"
            className="mono"
            style={{
              fontSize: 11,
              lineHeight: 1.2,
              padding: '1px 5px',
              borderRadius: 4,
              whiteSpace: 'nowrap',
              // afasta do ponto: negativo para cima, positivo para baixo — no nó de
              // um pilar, onde chegam dois valores de sinais opostos, não se cobrem
              transform: `translateY(${l.kind === 'max' ? 70 : -70}%)`,
              background: 'var(--bg-1)',
              color: 'var(--text)',
              border: `1px solid ${l.kind === 'max' ? POS_COLOR_HEX : NEG_COLOR_HEX}`,
            }}
          >
            {fmt(l.value, diagram === 'N' ? 1 : 2)} {unit}
          </div>
        </Html>
      ))}
    </group>
  )
}
