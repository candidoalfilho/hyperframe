import { beforeEach, describe, expect, it } from 'vitest'
import { createSampleProject } from '@hyperframe/engine'
import { useStore } from '../src/store'

/** issue #55, entrega 1 — a vista de elevação é estado de tela, não do projeto */

beforeEach(() => {
  const p = createSampleProject()
  useStore.setState({ project: p, results: null, analysisStatus: 'idle', selection: null, multi: [], elevation: null })
  useStore.temporal.getState().clear()
})
const st = () => useStore.getState()

describe('store: vista de elevação', () => {
  it('começa na planta; abrir e fechar a elevação não mexe no projeto', () => {
    expect(st().elevation).toBeNull()
    const before = st().project
    st().setElevation('N')
    expect(st().elevation).toBe('N')
    st().setElevation('W')
    expect(st().elevation).toBe('W')
    st().setElevation(null)
    expect(st().elevation).toBeNull()
    expect(st().project).toBe(before)
    expect(st().dirty).toBe(false)
  })

  it('não invalida a análise nem entra no desfazer', () => {
    useStore.setState({ results: {} as never, analysisStatus: 'done' })
    st().setElevation('S')
    expect(st().results).not.toBeNull()
    expect(st().analysisStatus).toBe('done')
    expect(useStore.temporal.getState().pastStates).toHaveLength(0)
  })

  it('a seleção é a mesma nas três vistas: trocar de vista não a perde', () => {
    const id = st().project.columns[0].id
    st().select({ kind: 'column', id })
    st().setElevation('E')
    st().setViewMode('split')
    expect(st().selection).toEqual({ kind: 'column', id })
    st().setElevation(null)
    expect(st().selection).toEqual({ kind: 'column', id })
  })
})
