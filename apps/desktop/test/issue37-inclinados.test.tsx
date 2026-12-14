import { beforeEach, describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  columnPosAtLevel,
  columnTopPos,
  columnsAtLevel,
  createEmptyProject,
  projectAtLevel,
  type Column,
  type Project,
} from '@hyperframe/engine'
import { useStore } from '../src/store'
import { editAtLevel, fromLevelView } from '../src/store/levelView'
import { moveInProject } from '../src/store/align'
import { buildBoxes } from '../src/viewer3d/buildGeometry'
import { skewGeometry } from '../src/viewer3d/Building'
import ColumnsLayer from '../src/editor2d/layers/ColumnsLayer'

/** issue #37 — pilar inclinado na interface: planta no nível ativo, edição e 3D */

function make(): Project {
  const p = createEmptyProject({
    name: 't',
    fck: 25000,
    aggregate: 'granito',
    caa: 'II',
    numFloors: 2,
    floorHeight: 3,
    wind: { enabled: false, v0: 30, s1: 1, category: 4, s3Group: 2 },
  })
  const col = (over: Partial<Column> & Pick<Column, 'id' | 'name' | 'pos'>): Column => ({
    section: { bw: 0.2, h: 0.4 },
    rotationDeg: 0,
    baseLevelId: p.levels[0].id,
    topLevelId: p.levels[2].id,
    ...over,
  })
  // P1 inclinado: base (0; 0), topo (2; 0) em 6 m ⇒ no 1º pavimento em (1; 0)
  p.columns.push(col({ id: 'inc', name: 'P1', pos: { x: 0, y: 0 }, topOffset: { x: 2, y: 0 } }))
  p.columns.push(col({ id: 'ver', name: 'P2', pos: { x: 5, y: 0 } }))
  // viga do 1º pavimento chegando no pilar inclinado onde ele cruza o nível
  p.plans[0].beams.push({ id: 'v', name: 'V1', path: [{ x: 1, y: 0 }, { x: 5, y: 0 }], section: { bw: 0.2, h: 0.5 } })
  return p
}

let p: Project
beforeEach(() => {
  p = make()
  useStore.setState({ project: p, results: null, analysisStatus: 'idle', selection: null, multi: [], dirty: false, activeLevelId: p.levels[1].id })
  useStore.temporal.getState().clear()
})
const st = () => useStore.getState()
const colOf = (id: string) => st().project.columns.find((c) => c.id === id)!

describe('vista do nível', () => {
  it('sem pilar inclinado a edição roda direto no projeto', () => {
    const flat = { ...p, columns: [p.columns[1]] }
    let seen: Project | null = null
    const out = editAtLevel(flat, p.levels[1].id, (view) => {
      seen = view
      return view
    })
    expect(seen).toBe(flat)
    expect(out).toBe(flat)
  })

  it('mover na planta translada o eixo inteiro; quem não foi tocado continua o mesmo objeto', () => {
    const lv = p.levels[1].id
    const out = editAtLevel(p, lv, (view) => {
      // na vista, o pilar inclinado está onde cruza o nível
      expect(view.columns[0].pos).toEqual({ x: 1, y: 0 })
      return moveInProject(view, [{ kind: 'column', id: 'ver' }], { x: 0, y: 1 })
    }) as Project
    expect(out.columns[0]).toBe(p.columns[0])
    expect(out.columns[1].pos).toEqual({ x: 5, y: 1 })
    const moved = editAtLevel(p, lv, (view) => moveInProject(view, [{ kind: 'column', id: 'inc' }], { x: 0.5, y: 0.25 })) as Project
    expect(moved.columns[0].pos).toEqual({ x: 0.5, y: 0.25 })
    expect(moved.columns[0].topOffset).toEqual({ x: 2, y: 0 })
    expect(columnPosAtLevel(moved.columns[0], moved.levels, lv)).toEqual({ x: 1.5, y: 0.25 })
    // a viga que chegava nele acompanha
    expect(moved.plans[0].beams[0].path[0]).toEqual({ x: 1.5, y: 0.25 })
  })

  it('edição que devolve erro ou nada muda passa adiante', () => {
    const lv = p.levels[1].id
    expect(editAtLevel(p, lv, () => 'duplicate' as const)).toBe('duplicate')
    expect(editAtLevel(p, lv, (view) => view)).toBe(p)
    const view = projectAtLevel(p, lv)
    expect(fromLevelView(p, view, { ...view, name: 'x' }, lv).columns[0]).toBe(p.columns[0])
  })
})

describe('ações do store no nível ativo', () => {
  it('arrastar o pilar inclinado: a posição pedida é a da planta do nível; a base anda a diferença', () => {
    expect(st().moveColumn('inc', { x: 1.4, y: 0.3 })).toBe('ok')
    expect(colOf('inc').pos.x).toBeCloseTo(0.4, 9)
    expect(colOf('inc').pos.y).toBeCloseTo(0.3, 9)
    expect(colOf('inc').topOffset).toEqual({ x: 2, y: 0 })
    // a ponta da viga que estava nele vai junto
    expect(st().project.plans[0].beams[0].path[0]).toEqual({ x: 1.4, y: 0.3 })
    // cair sobre outro pilar NESTE nível é duplicata
    expect(st().moveColumn('inc', { x: 5, y: 0 })).toBe('duplicate')
    useStore.temporal.getState().undo()
    expect(colOf('inc').pos).toEqual({ x: 0, y: 0 })
  })

  it('mover a seleção e copiar preservam a inclinação', () => {
    st().moveElements([{ kind: 'column', id: 'inc' }], { x: 0, y: 2 })
    expect(colOf('inc').pos).toEqual({ x: 0, y: 2 })
    const r = st().copyElements([{ kind: 'column', id: 'inc' }], [{ x: 0, y: 3 }])
    expect(r).toEqual({ created: 1 })
    const copy = st().project.columns[st().project.columns.length - 1]
    expect(copy.topOffset).toEqual({ x: 2, y: 0 })
    // a cópia fica 3 m acima em TODOS os níveis: a base também
    expect(copy.pos.x).toBeCloseTo(0, 9)
    expect(copy.pos.y).toBeCloseTo(5, 9)
  })

  it('girar 90° gira também o afastamento do topo', () => {
    const r = st().rotateElements([{ kind: 'column', id: 'inc' }], { x: 1, y: 0 }, 90)
    expect(r).toEqual({ columnsNotTurned: 0 })
    const c = colOf('inc')
    // o centro do giro é onde o pilar cruza o nível ativo: ele continua ali
    const here = columnPosAtLevel(c, st().project.levels, st().activeLevelId)
    expect(here.x).toBeCloseTo(1, 9)
    expect(here.y).toBeCloseTo(0, 9)
    expect(c.topOffset!.x).toBeCloseTo(0, 9)
    expect(c.topOffset!.y).toBeCloseTo(2, 9)
    expect(c.pos.x).toBeCloseTo(1, 9)
    expect(c.pos.y).toBeCloseTo(-1, 9)
  })

  it('ferramenta Pilar sobre o topo de um pilar que morre no nível cria o tramo de cima', () => {
    const lv = st().project.levels
    // P1 passa a morrer no 1º pavimento: topo em (2; 0) a 3 m
    st().updateColumn('inc', { topLevelId: lv[1].id })
    const n = st().project.columns.length
    // olhando a fundação, o ponto do topo está ocupado: nada muda
    st().setActiveLevel(lv[0].id)
    st().addColumn({ x: 2, y: 0 })
    expect(st().project.columns).toHaveLength(n)
    // no nível em que ele morre: nasce o de cima, dali até o último nível
    st().setActiveLevel(lv[1].id)
    st().addColumn({ x: 2, y: 0 })
    expect(st().project.columns).toHaveLength(n + 1)
    const up = st().project.columns[n]
    expect(up.baseLevelId).toBe(lv[1].id)
    expect(up.topLevelId).toBe(lv[2].id)
    expect(up.topOffset).toBeUndefined()
    // de novo no mesmo ponto: duplicata
    st().addColumn({ x: 2, y: 0 })
    expect(st().project.columns).toHaveLength(n + 1)
    // a base do inclinado (0; 0) continua ocupada, e o pilar vertical também
    st().addColumn({ x: 0, y: 0 })
    st().addColumn({ x: 5, y: 0 })
    expect(st().project.columns).toHaveLength(n + 1)
  })

  it('zerar o afastamento devolve o pilar à vertical', () => {
    st().updateColumn('inc', { topOffset: undefined })
    expect(columnsAtLevel(st().project, st().activeLevelId)).toBe(st().project.columns)
  })
})

describe('3D e planta', () => {
  it('pilar inclinado vira um sólido por tramo ao longo do eixo; o vertical continua caixa', () => {
    const boxes = buildBoxes(p).filter((b) => b.kind === 'column')
    const inc = boxes.filter((b) => b.id === 'inc')
    const ver = boxes.filter((b) => b.id === 'ver')
    expect(inc).toHaveLength(2)
    expect(ver.every((b) => !b.skew)).toBe(true)
    expect(inc.every((b) => b.skew && b.skew.section.length === 4)).toBe(true)
    // o topo do 1º tramo é a base do 2º
    expect(inc[0].skew!.top).toEqual(inc[1].skew!.bottom)
    // centro do contorno: (0; 0; 0) na base e (2; 6; 0) no topo, em coordenadas three [x, cota, −y]
    const center = (ring: number[]) =>
      [0, 1, 2].map((k) => ring.filter((_, i) => i % 3 === k).reduce((s, v) => s + v, 0) / (ring.length / 3))
    center(inc[0].skew!.bottom).forEach((v, i) => expect(v).toBeCloseTo([0, 0, 0][i], 9))
    center(inc[1].skew!.top).forEach((v, i) => expect(v).toBeCloseTo([2, 6, 0][i], 9))
    // a seção é perpendicular ao eixo: o contorno não é horizontal
    const ys = inc[0].skew!.bottom.filter((_, i) => i % 3 === 1)
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0.05)
  })

  it('malha do sólido: laterais e duas tampas, sem buraco', () => {
    const b = buildBoxes(p).find((x) => x.id === 'inc')!
    const g = skewGeometry(b.skew!)
    // 4 faces laterais × 2 triângulos + 2 tampas × 2 triângulos = 12 triângulos
    expect(g.getAttribute('position').count).toBe(36)
    g.computeBoundingBox()
    expect(g.boundingBox!.max.y).toBeGreaterThan(2.9)
    expect(g.boundingBox!.min.x).toBeLessThan(0)
    g.dispose()
  })

  it('planta: a seção no nível ativo e a projeção do eixo, da base ao topo', () => {
    const shown = columnsAtLevel(p, p.levels[1].id)
    const html = renderToStaticMarkup(
      <svg>
        <ColumnsLayer
          columns={shown}
          k={50}
          showNames
          selectedId={null}
          hoveredId={null}
          leans={[{ id: 'inc', base: p.columns[0].pos, top: columnTopPos(p.columns[0]) }]}
        />
      </svg>,
    )
    expect(html).toContain('data-testid="column-lean"')
    // linha da projeção: de x = 0 a x = 2 m (× 50 px/m)
    expect(html).toMatch(/<line x1="0" y1="-?0" x2="100" y2="-?0"/)
    // contorno do pilar em torno de x = 1 m: 50 ± 10 px (h = 40 cm ao longo de x, a 50 px/m)
    const pts = /points="([^"]+)"/.exec(html)![1].split(' ').map((q) => Number(q.split(',')[0]))
    expect(Math.min(...pts)).toBeCloseTo(40, 6)
    expect(Math.max(...pts)).toBeCloseTo(60, 6)
  })
})
