import { beforeEach, describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createSampleProject } from '@hyperframe/engine'
import { useStore } from '../src/store'
import RebarSettingsFields, { nextRange } from '../src/panels/RebarSettingsFields'

/** issue #63 — ponto fixo por pilar e seção Armaduras das configurações */

const st = () => useStore.getState()
const col = (i: number) => st().project.columns[i]

beforeEach(() => {
  useStore.setState({ project: createSampleProject(), results: null, defaults: { ...st().defaults, columnAnchor: undefined } })
})

describe('ponto fixo do pilar', () => {
  it('cada pilar guarda o seu', () => {
    const [a, b] = [col(0).id, col(1).id]
    st().setColumnFixedPoint(a, 'sw')
    expect(col(1).fixedPoint).toBeUndefined()
    st().setColumnFixedPoint(b, 'n')
    expect(col(0).fixedPoint).toBe('sw')
    st().setColumnFixedPoint(a, 'c')
    expect('fixedPoint' in col(0)).toBe(false)
    expect(col(1).fixedPoint).toBe('n')
  })

  it('não apaga os resultados nem muda o ponto de inserção', () => {
    const results = { ok: true } as never
    useStore.setState({ results })
    st().setColumnFixedPoint(col(0).id, 'ne')
    expect(st().results).toBe(results)
    expect(st().defaults.columnAnchor).toBeUndefined()
  })

  it('o pilar novo nasce com o ponto de inserção', () => {
    st().setDefaults({ columnAnchor: 'sw' })
    st().addColumn({ x: 50, y: 50 })
    expect(st().project.columns.at(-1)!.fixedPoint).toBe('sw')
  })
})

describe('configurações de armadura', () => {
  it('a faixa nunca fica invertida', () => {
    expect(nextRange('beams', undefined, 'min', 0.008)).toEqual({ min: 0.008, max: 0.025 })
    expect(nextRange('beams', { min: 0.008, max: 0.01 }, 'min', 0.016)).toEqual({ min: 0.016, max: 0.016 })
    expect(nextRange('slabs', { min: 0.008, max: 0.01 }, 'max', 0.0063)).toEqual({ min: 0.0063, max: 0.0063 })
  })

  it('mostra uma faixa por elemento, estribos e comprimentos', () => {
    const html = renderToStaticMarkup(<RebarSettingsFields />)
    for (const t of ['Vigas', 'Pilares', 'Lajes e escadas', 'Fundações', 'Estribo das vigas', 'Estribo dos pilares', 'Comprimento máximo', 'Comprimento mínimo'])
      expect(html).toContain(t)
    expect(html).toContain('até 12,5 mm')
  })
})
