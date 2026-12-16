import type { AnalysisModel, MemberDiagrams } from '@hyperframe/engine'

/**
 * Geometria dos diagramas de esforços na vista 3D (issue #54): fitas do eixo
 * da barra até eixo + direção × valor × escala, mais os rótulos de máximo e
 * mínimo do elemento selecionado. Função pura — o componente só desenha.
 *
 * Convenção de plotagem, a mesma do inspetor:
 *  - Mz e My no LADO TRACIONADO. No solver (`analysis/frame3d.ts`), Mz
 *    positivo traciona a fibra −y local e My positivo a fibra −z local; a
 *    fita sai, então, para −yLocal·Mz e −zLocal·My. Na viga (y local = para
 *    cima) o momento positivo fica embaixo e o negativo em cima.
 *  - N ao longo de +yLocal (tração positiva).
 * A cor segue o sinal do valor (não o lado): + laranja, − azul.
 */

export type RibbonDiagram = 'N' | 'My' | 'Mz'

export interface RibbonLabel {
  /** posição em coordenadas do three.js ([x, z, −y] do projeto) */
  at: [number, number, number]
  value: number
  /** 'max' = maior valor positivo da barra; 'min' = menor valor negativo */
  kind: 'max' | 'min'
}

export interface RibbonData {
  /** pares [eixo, ponta] por estação, em coordenadas do three.js */
  positions: number[]
  /** 1 = valor ≥ 0, 0 = valor < 0 — um por vértice */
  positive: number[]
  indices: number[]
  /** eixo de cada barra desenhada (segmentos) */
  axisPositions: number[]
  labels: RibbonLabel[]
  /** maior |valor| do modelo inteiro (define a escala), na unidade do esforço */
  globalMax: number
  /** barras desenhadas */
  memberCount: number
}

export interface RibbonOptions {
  /** multiplicador do usuário sobre a escala automática (1,2 m no máximo global) */
  userScale: number
  /** "Isolar pavimento ativo": só as barras que tocam este nível (null = todas) */
  onlyLevel: number | null
  /** elementos com rótulos de máximo e mínimo */
  labelFor: { kind: 'beam' | 'column'; id: string }[]
  /** pavimento ativo: a viga repetida em vários níveis é rotulada só nele */
  activeLevel: number
}

/** sentido da fita em relação ao eixo local de plotagem (yLocal; zLocal no My) */
export function ribbonSide(diagram: RibbonDiagram): 1 | -1 {
  return diagram === 'N' ? 1 : -1
}

export function ribbonUnit(diagram: RibbonDiagram): string {
  return diagram === 'N' ? 'kN' : 'kN·m'
}

export function buildDiagramRibbons(
  model: AnalysisModel,
  dg: MemberDiagrams[],
  diagram: RibbonDiagram,
  opts: RibbonOptions,
): RibbonData | null {
  const { nodes, members } = model
  const idxOf = new Map<number, number>()
  nodes.forEach((n, i) => idxOf.set(n.id, i))

  // escala automática pelo máximo GLOBAL — isolar um pavimento não muda a
  // escala, para os andares continuarem comparáveis
  let gmax = 0
  members.forEach((_, mi) => {
    const d = dg[mi]
    if (!d) return
    for (const v of d[diagram]) {
      const a = Math.abs(v)
      if (a > gmax) gmax = a
    }
  })
  if (gmax <= 1e-9) return null
  const scale = (1.2 / gmax) * opts.userScale
  const side = ribbonSide(diagram)

  // viga com o mesmo id em vários níveis (planta repetida): rótulos só no
  // pavimento ativo; se ela não existe nele, no primeiro nível em que aparece
  const labelLevelOf = new Map<string, number | null>()
  for (const ref of opts.labelFor) {
    if (ref.kind === 'column') {
      labelLevelOf.set(`column:${ref.id}`, null)
      continue
    }
    const lv = members
      .filter((m) => m.ref.kind === 'beam' && m.ref.sourceId === ref.id)
      .map((m) => nodes[idxOf.get(m.ni) ?? -1]?.levelIndex)
      .filter((l): l is number => l !== undefined)
    if (lv.length === 0) continue
    labelLevelOf.set(`beam:${ref.id}`, lv.includes(opts.activeLevel) ? opts.activeLevel : Math.min(...lv))
  }

  const positions: number[] = []
  const positive: number[] = []
  const indices: number[] = []
  const axisPositions: number[] = []
  const labels: RibbonLabel[] = []
  /** ponto do EIXO de cada rótulo — para juntar os que caem no mesmo nó */
  const labelAxis: [number, number, number][] = []
  let memberCount = 0
  const tol = gmax * 1e-3

  members.forEach((m, mi) => {
    const d = dg[mi]
    if (!d) return
    const values = d[diagram]
    const xs = d.x
    if (!values || values.length !== xs.length || xs.length < 2) return
    const ii = idxOf.get(m.ni)
    const jj = idxOf.get(m.nj)
    if (ii === undefined || jj === undefined) return
    const ni = nodes[ii]
    const nj = nodes[jj]
    if (opts.onlyLevel !== null && ni.levelIndex !== opts.onlyLevel && nj.levelIndex !== opts.onlyLevel) return
    const dir = diagram === 'My' ? m.zLocal : m.yLocal

    const axisAt = (k: number): [number, number, number] => [
      ni.x + m.xLocal[0] * xs[k],
      ni.y + m.xLocal[1] * xs[k],
      ni.z + m.xLocal[2] * xs[k],
    ]
    const tipAt = (k: number, p: [number, number, number]): [number, number, number] => {
      const v = values[k] * scale * side
      return [p[0] + dir[0] * v, p[1] + dir[1] * v, p[2] + dir[2] * v]
    }

    const base = positions.length / 3
    for (let k = 0; k < xs.length; k++) {
      const p = axisAt(k)
      const q = tipAt(k, p)
      // pares [eixo_k, ponta_k], já em three.js ([x, z, -y])
      positions.push(p[0], p[2], -p[1], q[0], q[2], -q[1])
      const s = values[k] >= 0 ? 1 : 0
      positive.push(s, s)
    }
    for (let k = 0; k + 1 < xs.length; k++) {
      const a = base + 2 * k
      indices.push(a, a + 1, a + 3, a, a + 3, a + 2)
    }
    axisPositions.push(ni.x, ni.z, -ni.y, nj.x, nj.z, -nj.y)
    memberCount++

    // ---- rótulos de máximo e mínimo da barra selecionada
    const key = `${m.ref.kind}:${m.ref.sourceId}`
    if (!labelLevelOf.has(key)) return
    const lvl = labelLevelOf.get(key)
    if (lvl !== null && lvl !== undefined && ni.levelIndex !== lvl) return
    const push = (k: number, kind: 'max' | 'min') => {
      const p = axisAt(k)
      const q = tipAt(k, p)
      // dois vãos vizinhos dão o mesmo extremo no apoio comum: fica o maior
      const same = labels.findIndex(
        (l, i) =>
          l.kind === kind &&
          Math.hypot(labelAxis[i][0] - p[0], labelAxis[i][1] - p[1], labelAxis[i][2] - p[2]) < 0.05,
      )
      const label: RibbonLabel = { at: [q[0], q[2], -q[1]], value: values[k], kind }
      if (same >= 0) {
        if (Math.abs(values[k]) > Math.abs(labels[same].value)) labels[same] = label
        return
      }
      labels.push(label)
      labelAxis.push(p)
    }
    for (const e of localExtremes(values, tol)) push(e.k, e.kind)
  })

  if (indices.length === 0) return null
  return { positions, positive, indices, axisPositions, labels, globalMax: gmax, memberCount }
}

/**
 * Extremos locais de um diagrama: picos positivos ('max') e vales negativos
 * ('min'), incluindo as pontas — numa viga contínua, o negativo de cada apoio
 * e o positivo do vão. Diagrama praticamente constante (N de um tramo) dá um
 * rótulo só, no meio. Valores com |v| ≤ tol não são rotulados.
 */
export function localExtremes(values: number[], tol: number): { k: number; kind: 'max' | 'min' }[] {
  const n = values.length
  if (n === 0) return []
  const hi = Math.max(...values)
  const lo = Math.min(...values)
  const kindOf = (v: number): 'max' | 'min' | null => (v > tol ? 'max' : v < -tol ? 'min' : null)
  if (hi - lo <= tol) {
    const k = Math.floor((n - 1) / 2)
    const kind = kindOf(values[k])
    return kind ? [{ k, kind }] : []
  }
  const out: { k: number; kind: 'max' | 'min' }[] = []
  for (let k = 0; k < n; k++) {
    const v = values[k]
    // pico: maior que o anterior e não menor que o seguinte (num patamar conta
    // uma vez, no início); na primeira estação compara só com a seguinte
    const rises = k > 0 ? v > values[k - 1] : v > values[1]
    const falls = k > 0 ? v < values[k - 1] : v < values[1]
    const last = k + 1 >= n
    const isMax = rises && (last || k === 0 || v >= values[k + 1])
    const isMin = falls && (last || k === 0 || v <= values[k + 1])
    if (isMax && v > tol) out.push({ k, kind: 'max' })
    else if (isMin && v < -tol) out.push({ k, kind: 'min' })
  }
  return out
}

/** texto da convenção em uso, para a legenda da vista 3D */
export function ribbonConvention(diagram: RibbonDiagram): string {
  if (diagram === 'N') return 'Positivo = tração; negativo = compressão.'
  if (diagram === 'Mz')
    return 'Desenhado no lado tracionado, como no inspetor: nas vigas, positivo embaixo (tração embaixo) e negativo em cima. Nos pilares, é a flexão na direção de h.'
  return 'Desenhado no lado tracionado. Nos pilares, é a flexão na direção de bw; nas vigas, a flexão lateral.'
}

/**
 * Maior valor positivo e menor valor negativo das barras desenhadas (todas,
 * ou só as que tocam `onlyLevel`) — os números da legenda.
 */
export function ribbonExtremes(
  model: AnalysisModel,
  dg: MemberDiagrams[],
  diagram: RibbonDiagram,
  onlyLevel: number | null,
): { max: number; min: number } {
  const idxOf = new Map<number, number>()
  model.nodes.forEach((n, i) => idxOf.set(n.id, i))
  let max = 0
  let min = 0
  model.members.forEach((m, mi) => {
    const d = dg[mi]
    if (!d) return
    if (onlyLevel !== null) {
      const li = model.nodes[idxOf.get(m.ni) ?? -1]?.levelIndex
      const lj = model.nodes[idxOf.get(m.nj) ?? -1]?.levelIndex
      if (li !== onlyLevel && lj !== onlyLevel) return
    }
    for (const v of d[diagram]) {
      if (v > max) max = v
      if (v < min) min = v
    }
  })
  return { max, min }
}
