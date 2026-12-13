import { memo, type ReactElement } from 'react'
import { retainingWallPlan, type RetainingWall, type Vec2 } from '@hyperframe/engine'

interface Props {
  walls: RetainingWall[]
  k: number
  showNames: boolean
  selectedIds: string[]
  hoveredId: string | null
}

const COLOR = '#c98a4b'
const pts = (poly: Vec2[], k: number) => poly.map((p) => `${p.x * k},${-p.y * k}`).join(' ')

/**
 * Muros de arrimo em planta (issue #36): fuste cheio, base tracejada (fica
 * enterrada) e os tracinhos de terreno do lado do terrapleno.
 */
export default memo(function RetainingWallsLayer({ walls, k, showNames, selectedIds, hoveredId }: Props) {
  const out: ReactElement[] = []
  for (const w of walls) {
    const sel = selectedIds.includes(w.id)
    const hov = hoveredId === w.id
    const stroke = sel ? 'var(--sel)' : COLOR
    const segs = retainingWallPlan(w)
    segs.forEach((sg, i) => {
      out.push(
        <polygon
          key={`${w.id}:b${i}`}
          points={pts(sg.base, k)}
          fill={COLOR}
          fillOpacity={sel ? 0.2 : hov ? 0.16 : 0.09}
          stroke={stroke}
          strokeWidth={sel ? 1.6 : 1}
          strokeDasharray="6 4"
        />,
      )
      if (sg.key) {
        out.push(
          <polygon
            key={`${w.id}:k${i}`}
            points={pts(sg.key, k)}
            fill="none"
            stroke={stroke}
            strokeWidth={0.8}
            strokeDasharray="2 3"
            opacity={0.8}
          />,
        )
      }
      out.push(
        <polygon
          key={`${w.id}:s${i}`}
          points={pts(sg.stem, k)}
          fill={COLOR}
          fillOpacity={sel || hov ? 0.95 : 0.8}
          stroke={stroke}
          strokeWidth={sel ? 1.8 : 1}
        />,
      )
      // terreno: tracinhos inclinados saindo da face do fuste p/ o terrapleno
      const step = Math.max(0.5, 16 / k)
      const count = Math.floor(sg.length / step)
      const ux = (sg.b.x - sg.a.x) / sg.length
      const uy = (sg.b.y - sg.a.y) / sg.length
      const off = sg.stemOff[1]
      const len = Math.min(Math.max(0.22, 8 / k), 0.45)
      const ticks: string[] = []
      for (let j = 0; j <= count; j++) {
        const t = Math.min((j + 0.5) * step, sg.length)
        if (j === count && t >= sg.length) break
        const x0 = sg.a.x + ux * t + sg.n.x * off
        const y0 = sg.a.y + uy * t + sg.n.y * off
        const x1 = x0 + (sg.n.x + ux * 0.7) * len
        const y1 = y0 + (sg.n.y + uy * 0.7) * len
        ticks.push(`M${x0 * k},${-y0 * k}L${x1 * k},${-y1 * k}`)
      }
      if (ticks.length > 0) {
        out.push(
          <path key={`${w.id}:t${i}`} d={ticks.join('')} stroke={stroke} strokeWidth={1} fill="none" opacity={0.85} />,
        )
      }
    })
    if (showNames && k >= 10 && segs.length > 0) {
      const sg = segs[Math.floor((segs.length - 1) / 2)]
      // rótulo sobre a ponta (lado livre), fora do terreno
      const o = sg.baseOff[0] - 8 / k
      const mx = (sg.a.x + sg.b.x) / 2 + sg.n.x * o
      const my = (sg.a.y + sg.b.y) / 2 + sg.n.y * o
      out.push(
        <text
          key={`${w.id}:lbl`}
          x={mx * k}
          y={-my * k}
          dy="0.32em"
          fontSize={10.5}
          fontWeight={600}
          fill={stroke}
          textAnchor="middle"
        >
          {w.name}
        </text>,
      )
    }
  }
  return <g pointerEvents="none">{out}</g>
})
