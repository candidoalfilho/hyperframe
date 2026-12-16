import { beforeEach, describe, expect, it } from 'vitest'
import { createEmptyProject, type Project } from '@hyperframe/engine'
import { useStore } from '../src/store'
import { buildBoxes } from '../src/viewer3d/buildGeometry'

/** issue #37 — viga inclinada na interface: store e sólidos do 3D */

const base = (): Project => {
  const p = createEmptyProject({
    name: 't',
    fck: 30_000,
    aggregate: 'granito',
    caa: 'II',
    numFloors: 1,
    floorHeight: 3,
    wind: { enabled: false, v0: 30, s1: 1, category: 4, s3Group: 2 },
  })
  for (const [id, x] of [['a', 0], ['b', 4]] as const)
    p.columns.push({ id, name: id.toUpperCase(), pos: { x, y: 0 }, section: { bw: 0.2, h: 0.4 }, rotationDeg: 0, baseLevelId: p.levels[0].id, topLevelId: p.levels[1].id })
  p.plans[0].beams.push({ id: 'v', name: 'V1', path: [{ x: 0, y: 0 }, { x: 4, y: 0 }], section: { bw: 0.2, h: 0.5 } })
  return p
}
const st = () => useStore.getState()
const v1 = () => st().project.plans[0].beams[0]

beforeEach(() => {
  const p = base()
  useStore.setState({ project: p, results: null, analysisStatus: 'idle', selection: null, multi: [], activeLevelId: p.levels[1].id })
})

describe('store: desnível da viga', () => {
  it('updateBeam grava o desnível, invalida a análise e remove o campo quando zera', () => {
    useStore.setState({ results: {} as never, analysisStatus: 'done' })
    st().updateBeam('v', { dz: [0, -1] })
    expect(v1().dz).toEqual([0, -1])
    expect(st().results).toBeNull()
    st().updateBeam('v', { dz: [0, 0] })
    expect('dz' in v1()).toBe(false)
    st().updateBeam('v', { dz: [0, -1] })
    st().updateBeam('v', { dz: undefined })
    expect('dz' in v1()).toBe(false)
  })

  it('valores inválidos e lista curta são normalizados', () => {
    st().updateBeam('v', { dz: [Number.NaN, 0.5] })
    expect(v1().dz).toEqual([0, 0.5])
    st().updateBeam('v', { dz: [-0.3] })
    expect(v1().dz).toEqual([-0.3, 0])
  })

  it('mudar o traçado mantém o desnível no eixo: vértice novo no meio fica na reta', () => {
    st().updateBeam('v', { dz: [0, -1] })
    st().updateBeam('v', { path: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 4, y: 0 }] })
    expect(v1().dz).toEqual([0, -0.5, -1])
    // outras edições (nome, seção) não mexem no desnível
    st().updateBeam('v', { name: 'V9' })
    expect(v1().dz).toEqual([0, -0.5, -1])
  })

  it('mover e copiar levam o desnível junto', () => {
    st().updateBeam('v', { dz: [0, -1] })
    st().moveBeam('v', { x: 0, y: 2 })
    expect(v1().dz).toEqual([0, -1])
    expect(v1().path[0]).toEqual({ x: 0, y: 2 })
    const r = st().copyElements([{ kind: 'beam', id: 'v' }], [{ x: 0, y: 3 }])
    expect(r).toMatchObject({ created: 1 })
    expect(st().project.plans[0].beams.map((b) => b.dz)).toEqual([[0, -1], [0, -1]])
  })

  it('desfazer volta a viga ao plano', () => {
    useStore.temporal.getState().clear()
    st().updateBeam('v', { dz: [0, -1] })
    useStore.temporal.getState().undo()
    expect(v1().dz).toBeUndefined()
  })
})

describe('3D: sólido da viga', () => {
  it('plana: caixa horizontal com o topo no pavimento, sem giro', () => {
    const b = buildBoxes(st().project).find((x) => x.key.startsWith('bm:'))!
    expect(b.size).toEqual([4, 0.5, 0.2])
    expect(b.position).toEqual([2, 2.75, -0])
    expect(b.rotationZ).toBeUndefined()
  })

  it('inclinada: comprimento real, giro pelo ângulo e a face de cima passando pelos vértices', () => {
    st().updateBeam('v', { dz: [0, -1] })
    const b = buildBoxes(st().project).find((x) => x.key.startsWith('bm:'))!
    const L = Math.sqrt(17)
    expect(b.size[0]).toBeCloseTo(L, 12)
    expect(b.rotationZ).toBeCloseTo(Math.atan2(-1, 4), 12)
    // centro: meio da face de cima (2; 2,5), descendo h/2 na normal ao eixo
    const sin = -1 / L
    const cos = 4 / L
    expect(b.position[0]).toBeCloseTo(2 + sin * 0.25, 12)
    expect(b.position[1]).toBeCloseTo(2.5 - cos * 0.25, 12)
    // a face de cima no início: centro − (L/2)·t + (h/2)·n = (0; 3)
    const top0 = [b.position[0] - (L / 2) * cos - 0.25 * sin, b.position[1] - (L / 2) * sin + 0.25 * cos]
    expect(top0[0]).toBeCloseTo(0, 9)
    expect(top0[1]).toBeCloseTo(3, 9)
  })
})
