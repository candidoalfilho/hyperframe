/**
 * Armação de viga em elevação no estilo de prancha BR: vãos em sequência no
 * comprimento real, apoios desenhados e identificados (o pilar ou a viga de
 * apoio, com o nome num balão; hachura quando o apoio não é informado), barras
 * com GANCHOS desenhados
 * (pernas verticais) e rótulos "N{i} {n} φ {mm} C={cm}" casados com o quadro
 * de ferros, uma negativa por apoio e os porta-estribos, TODOS os estribos na distribuição real, corte da seção ao lado,
 * cotas dos vãos e QUADRO DE FERROS por posição (φ, quant., C unit./total, kg).
 *
 * Coordenadas em METROS, y para CIMA. Zero dependências e zero DOM.
 * A prancha continua exigindo revisão/assinatura de engenheiro.
 */

import type { BarEndAnchorage, BeamDetailSpan, RebarItem } from '../analysis/types'
import { NEG_EDGE_EMBED } from '../design/detailing'
import type { Drawing, DrawingPrimitive } from './types'
import { boundsOfPrimitives } from './formwork'
import type { BeamSupportMark } from './beamSupports'

/** φ em m → rótulo em mm: "5", "12,5" */
function mmTxt(phi: number): string {
  const mm = Math.round(phi * 1000 * 10) / 10
  return Number.isInteger(mm) ? String(mm) : String(mm).replace('.', ',')
}

/** metros → rótulo em cm inteiro/decimal: "20", "12,5" */
function cmTxt(m: number): string {
  const c = Math.round(m * 1000) / 10
  return Number.isInteger(c) ? String(c) : String(c).replace('.', ',')
}

export function buildBeamDetailDrawing(
  beamName: string,
  spans: BeamDetailSpan[],
  sectionScale?: number,
  steelItems?: RebarItem[],
  /**
   * apoio em cada divisa de vão (nº de vãos + 1; null = sem apoio ali).
   * Ausente = não se sabe: todas as divisas levam a hachura genérica.
   */
  supports?: (BeamSupportMark | null)[],
): Drawing {
  const k = sectionScale ?? 2
  const prims: DrawingPrimitive[] = []
  const title = `VIGA ${beamName} — ARMAÇÃO (revisão obrigatória)`

  const ordered = [...spans].sort((a, b) => a.spanIndex - b.spanIndex)
  if (ordered.length === 0) {
    prims.push({ kind: 'text', x: 0, y: 0, text: title, height: 0.2, layer: 'TEXTOS' })
    return { title, primitives: prims, bounds: boundsOfPrimitives(prims, 1) }
  }

  // ---- posições acumuladas dos vãos (esquerda → direita, comprimento real) ----
  let cursor = 0
  const segs = ordered.map((s) => {
    const x0 = cursor
    cursor += Math.max(s.length, 0.01)
    return { s, x0, x1: cursor }
  })
  const totalL = cursor

  // ---- apoios nas divisas de vão ----
  /** hachuras diagonais curtas sob a viga: apoio sem identificação */
  const hatch = (x: number): void => {
    for (let i = 0; i < 4; i++) {
      const xi = x - 0.21 + i * 0.14
      prims.push({ kind: 'line', x1: xi, y1: -0.32, x2: xi + 0.14, y2: -0.06, layer: 'CONTORNO' })
    }
  }
  /** balão com o nome do apoio, acima de tudo, e a linha de eixo até ele */
  const BALLOON_R = 0.17
  const balloon = (x: number, name: string, yFrom: number, hBeam: number): void => {
    const cy = hBeam + 1.05
    prims.push({ kind: 'line', x1: x, y1: yFrom, x2: x, y2: cy - BALLOON_R, layer: 'EIXOS', dashed: true })
    prims.push({ kind: 'circle', cx: x, cy, r: BALLOON_R, layer: 'EIXOS' })
    prims.push({
      kind: 'text',
      x,
      y: cy - 0.045,
      text: name,
      height: name.length > 3 ? 0.085 : 0.11,
      layer: 'EIXOS',
      align: 'center',
    })
  }
  const STUB = 0.34 // trecho do pilar desenhado abaixo (ou acima) da viga
  const support = (x: number, mark: BeamSupportMark | null | undefined, hBeam: number): void => {
    if (mark === undefined) return hatch(x)
    if (mark === null) return
    const w = Math.max(mark.width, 0.08)
    const x0 = x - w / 2
    const x1 = x + w / 2
    /** faces do pilar entre y0 (junto à viga) e y1, com a linha de corte na ponta */
    const stub = (y0: number, y1: number): void => {
      prims.push({ kind: 'line', x1: x0, y1: y0, x2: x0, y2: y1, layer: 'PILARES' })
      prims.push({ kind: 'line', x1, y1: y0, x2: x1, y2: y1, layer: 'PILARES' })
      // linha de interrupção (o pilar continua): passa um pouco das faces, com o dente no meio
      const e = 0.05
      const d = 0.04 * Math.sign(y1 - y0)
      prims.push({
        kind: 'polyline',
        points: [
          { x: x0 - e, y: y1 },
          { x: x - 0.035, y: y1 },
          { x: x - 0.012, y: y1 + d },
          { x: x + 0.012, y: y1 - d },
          { x: x + 0.035, y: y1 },
          { x: x1 + e, y: y1 },
        ],
        closed: false,
        layer: 'PILARES',
      })
    }
    if (mark.kind === 'pilar') {
      stub(0, -STUB)
      balloon(x, mark.name, -STUB, hBeam)
    } else if (mark.kind === 'pilar-nasce') {
      // pilar que nasce na viga: desenhado acima dela
      stub(hBeam, hBeam + STUB)
      balloon(x, mark.name, hBeam + STUB, hBeam)
    } else {
      // viga de apoio: a seção dela em corte, com o topo no topo desta viga
      const hs = mark.depth ?? hBeam
      prims.push({
        kind: 'polyline',
        points: [
          { x: x0, y: hBeam },
          { x: x1, y: hBeam },
          { x: x1, y: hBeam - hs },
          { x: x0, y: hBeam - hs },
        ],
        closed: true,
        layer: 'VIGAS',
        dashed: true,
      })
      balloon(x, mark.name, hBeam, hBeam)
    }
  }
  const markAt = (i: number): BeamSupportMark | null | undefined => (supports ? (supports[i] ?? null) : undefined)
  support(segs[0].x0, markAt(0), segs[0].s.section.h)
  segs.forEach((seg, i) => support(seg.x1, markAt(i + 1), Math.max(seg.s.section.h, segs[i + 1]?.s.section.h ?? 0)))

  // numeração das posições: usa a do detalhamento (casa com o quadro de
  // ferros); dados fabricados sem `pos` caem na sequência local
  let nPos = 0
  const barLabel = (n: number, phi: number, len: number, pos?: number): string =>
    `N${pos ?? ++nPos} ${n} φ ${mmTxt(phi)} C=${Math.round(len * 100)}`

  /** barra em elevação com pernas de gancho opcionais (p/ baixo ou p/ cima) */
  const bar = (
    xa: number,
    xb: number,
    y: number,
    legA: number,
    legB: number,
    dir: 1 | -1,
    hMax: number,
    /** tipo de gancho de cada ponta (issue #25): 135° e 180° voltam a ponta reta */
    ends?: { a?: BarEndAnchorage; b?: BarEndAnchorage },
  ): void => {
    const la = Math.min(legA, hMax)
    const lb = Math.min(legB, hMax)
    const bent = (e?: BarEndAnchorage) => !!e && (e.kind === 'g135' || e.kind === 'g180')
    if (la <= 0 && lb <= 0) {
      prims.push({ kind: 'line', x1: xa, y1: y, x2: xb, y2: y, layer: 'ARMADURA' })
      return
    }
    /** dobra e ponta reta do gancho de 135°/180°, a partir da ponta da barra */
    const curl = (e: BarEndAnchorage, x: number, back: 1 | -1): { x: number; y: number }[] => {
      const half = e.kind === 'g135'
      // na escala do desenho a dobra fica com pelo menos 4 cm para ser legível
      const rise = Math.min(Math.max(half ? e.pinD : e.pinD + 0.01, 0.04), hMax)
      const run = Math.max(half ? e.tail * Math.SQRT1_2 : e.tail, 0.04)
      return [
        { x: x + back * run, y: y + dir * (rise + (half ? run : 0)) },
        { x, y: y + dir * rise },
      ]
    }
    const points = []
    if (la > 0) points.push(...(bent(ends?.a) ? curl(ends!.a!, xa, 1) : [{ x: xa, y: y + dir * la }]))
    points.push({ x: xa, y }, { x: xb, y })
    if (lb > 0) points.push(...(bent(ends?.b) ? curl(ends!.b!, xb, -1).reverse() : [{ x: xb, y: y + dir * lb }]))
    prims.push({ kind: 'polyline', points, closed: false, layer: 'ARMADURA' })
  }

  // com trechos de estribo em algum vão, a cota parcial (trechos) fica junto
  // da viga e a cota do vão desce para a linha de fora
  const anyZones = ordered.some((s) => (s.stirrup.zones?.length ?? 0) > 1)

  segs.forEach(({ s, x0, x1 }, i) => {
    const h = s.section.h
    const mid = (x0 + x1) / 2

    // contorno do vão (altura = h da seção)
    prims.push({
      kind: 'polyline',
      points: [
        { x: x0, y: 0 },
        { x: x1, y: 0 },
        { x: x1, y: h },
        { x: x0, y: h },
      ],
      closed: true,
      layer: 'VIGAS',
    })

    // ---- armadura positiva: 0,08 m acima do fundo, centrada no vão,
    //      ganchos VERTICAIS p/ cima nas pontas extremas da viga ----
    const pos = s.positive
    if (pos.n > 0 && !pos.shared) {
      const legS = pos.legStart ?? 0
      const legE = pos.legEnd ?? 0
      const run = Math.max(pos.length - legS - legE, 0.1)
      // com a geometria gravada (issue #25), a barra vai de apoio a apoio
      const [pa, pb] =
        pos.x0 !== undefined && pos.x1 !== undefined ? [x0 + pos.x0, x0 + pos.x1] : [mid - run / 2, mid + run / 2]
      bar(pa, pb, 0.08, legS, legE, 1, h - 0.16, { a: pos.anchorStart, b: pos.anchorEnd })
      // marcas de emenda por traspasse (peça comercial ≤ 12 m)
      const nSp = pos.splices ?? 0
      for (let j = 1; j <= nSp; j++) {
        const x = pa + ((pb - pa) * j) / (nSp + 1)
        prims.push({ kind: 'line', x1: x - 0.06, y1: 0.03, x2: x - 0.06, y2: 0.13, layer: 'ARMADURA' })
        prims.push({ kind: 'line', x1: x + 0.06, y1: 0.03, x2: x + 0.06, y2: 0.13, layer: 'ARMADURA' })
      }
      const spliceTxt =
        nSp > 0 && pos.spliceLap
          ? ` (${nSp} em. l0t=${Math.round(pos.spliceLap * 100)})`
          : ''
      prims.push({
        kind: 'text',
        x: pos.continuous ? (pa + pb) / 2 : mid,
        y: -0.5,
        text: barLabel(pos.n, pos.phi, pos.length, pos.pos) + spliceTxt,
        height: 0.12,
        layer: 'ARMADURA',
        align: 'center',
      })
    }

    // ---- negativas: 0,08 m abaixo do topo, UMA armadura por apoio, no
    //      trecho reto que o detalhamento gravou (cada lado cortado pelo
    //      diagrama do seu vão; a prolongada vai até o outro apoio), com as
    //      pernas dos ganchos p/ baixo. A referência do outro lado do apoio
    //      (`shared`) não é desenhada: a barra é a mesma.
    /** negativo com grupo escalonado opcional (barra mais curta logo abaixo) */
    const negDraw = (
      f: NonNullable<BeamDetailSpan['negLeft']>,
      xc: number,
      yBar: number,
      yTxt: number,
      side: 'left' | 'right',
    ): void => {
      if (f.shared) return
      const leg = f.leg ?? 0
      const legA = f.legStart ?? leg
      const legB = f.legEnd ?? leg
      const span = (len: number, bx0?: number, bx1?: number): [number, number] => {
        if (bx0 !== undefined && bx1 !== undefined) return [x0 + bx0, x0 + bx1]
        // dados sem a geometria gravada: apoio de EXTREMIDADE entra
        // NEG_EDGE_EMBED no apoio e corre p/ o vão; apoio interno, simétrica
        const r = Math.max(len - 2 * leg, 0.1)
        if (!f.edge) return [xc - r / 2, xc + r / 2]
        return side === 'left'
          ? [xc - NEG_EDGE_EMBED, xc - NEG_EDGE_EMBED + r]
          : [xc + NEG_EDGE_EMBED - r, xc + NEG_EDGE_EMBED]
      }
      const [bx0, bx1] = span(f.length, f.x0, f.x1)
      const ends = { a: f.anchorStart, b: f.anchorEnd }
      bar(bx0, bx1, yBar, legA, legB, -1, yBar - 0.08, ends)
      let label = barLabel(f.n, f.phi, f.length, f.pos)
      if (f.splices && f.spliceLap) label += ` (${f.splices} em. l0t=${Math.round(f.spliceLap * 100)})`
      if (f.cut) {
        const [cx0, cx1] = span(f.cut.length, f.cut.x0, f.cut.x1)
        bar(cx0, cx1, yBar - 0.07, legA, legB, -1, yBar - 0.15, ends)
        label += ` + ${barLabel(f.cut.n, f.phi, f.cut.length, f.cut.pos)}`
      }
      prims.push({
        kind: 'text',
        // rótulo no meio da barra (sem sair da viga); sem geometria gravada, no apoio
        x: f.x0 !== undefined ? Math.min(Math.max((bx0 + bx1) / 2, 0), totalL) : xc,
        y: yTxt,
        text: label,
        height: 0.12,
        layer: 'ARMADURA',
        align: 'center',
      })
    }
    if (s.negLeft) negDraw(s.negLeft, x0, h - 0.08, h + 0.1, 'left')
    if (s.negRight) {
      // só em dados antigos as negativas dos dois vãos coexistem no apoio
      const next = segs[i + 1]?.s.negLeft
      const both = !!next && !next.shared && !s.negRight.shared && s.negRight.x0 === undefined
      negDraw(s.negRight, x1, both ? h - 0.16 : h - 0.08, both ? h + 0.3 : h + 0.1, 'right')
    }

    // ---- porta-estribos: barra reta de montagem no trecho sem negativas,
    //      logo abaixo delas (traspassa com as negativas que encontra) ----
    const tp = s.top
    if (tp && tp.n > 0) {
      bar(x0 + tp.x0, x0 + tp.x1, h - 0.13, 0, 0, -1, 0)
      prims.push({
        kind: 'text',
        x: x0 + (tp.x0 + tp.x1) / 2,
        y: h + 0.3,
        text: barLabel(tp.n, tp.phi, tp.length, tp.pos),
        height: 0.12,
        layer: 'ARMADURA',
        align: 'center',
      })
    }

    // ---- estribos: distribuição REAL (todos os traços), trecho a trecho ----
    const st = s.stirrup
    const xs0 = x0 + 0.05
    const xs1 = x1 - 0.05
    const stZones = st.zones ?? [{ length: s.length, spacing: st.spacing, count: st.count }]
    let zx = x0
    stZones.forEach((z, zi) => {
      const step = Math.max(z.spacing, 0.03)
      const za = Math.max(zx, xs0)
      const zb = Math.min(zx + z.length, xs1)
      for (let x = za; x <= zb + 1e-9; x += step) {
        prims.push({ kind: 'line', x1: x, y1: 0.05, x2: x, y2: h - 0.05, layer: 'ESTRIBOS' })
      }
      // divisa entre trechos de passo diferente
      if (zi > 0) {
        prims.push({ kind: 'line', x1: zx, y1: -0.08, x2: zx, y2: h + 0.08, layer: 'COTAS', dashed: true })
      }
      zx += z.length
    })
    const legsTxt = st.legs && st.legs !== 2 ? ` (${st.legs} ramos)` : ''
    const stTxt =
      stZones.length > 1
        ? `${st.pos ? `N${st.pos} ` : ''}φ${mmTxt(st.phi)}${legsTxt}: ` +
          stZones.map((z, zi) => `T${zi + 1} ${z.count} c/${Math.round(z.spacing * 100)}`).join(' + ')
        : `${st.pos ? `N${st.pos} ` : ''}${st.count}×φ${mmTxt(st.phi)} c/${Math.round(st.spacing * 100)}${legsTxt}`
    prims.push({
      kind: 'text',
      x: mid,
      y: h + 0.5,
      text: stTxt,
      height: 0.12,
      layer: 'ESTRIBOS',
      align: 'center',
    })

    // ---- cotas dos trechos de estribo (issue #38): identificação e comprimento ----
    if (stZones.length > 1) {
      let cx = x0
      stZones.forEach((z, zi) => {
        const cx1 = zi === stZones.length - 1 ? x1 : Math.min(cx + z.length, x1)
        prims.push({
          kind: 'dim',
          x1: cx,
          y1: -0.55,
          x2: cx1,
          y2: -0.55,
          offset: -0.45,
          height: 0.12,
          text: `T${zi + 1} = ${Math.round((cx1 - cx) * 100)}`,
          layer: 'COTAS',
        })
        cx = cx1
      })
    }

    // ---- cota do vão, abaixo de tudo ----
    prims.push({
      kind: 'dim',
      x1: x0,
      y1: -0.55,
      x2: x1,
      y2: -0.55,
      offset: anyZones ? -0.85 : -0.45,
      height: 0.16,
      text: String(Math.round(s.length * 100)),
      layer: 'COTAS',
    })
  })

  // ---- corte da seção ao lado da elevação (1 m à direita), escala ×k ----
  const sec = ordered[0]
  const bwS = sec.section.bw * k
  const hS = sec.section.h * k
  const sx = totalL + 1.0
  const scx = sx + bwS / 2
  prims.push({
    kind: 'polyline',
    points: [
      { x: sx, y: 0 },
      { x: sx + bwS, y: 0 },
      { x: sx + bwS, y: hS },
      { x: sx, y: hS },
    ],
    closed: true,
    layer: 'VIGAS',
  })
  // estribo: retângulo recuado do cobrimento (~3 cm reais)
  const ins = 0.03 * k
  prims.push({
    kind: 'polyline',
    points: [
      { x: sx + ins, y: ins },
      { x: sx + bwS - ins, y: ins },
      { x: sx + bwS - ins, y: hS - ins },
      { x: sx + ins, y: hS - ins },
    ],
    closed: true,
    layer: 'ESTRIBOS',
  })
  /** fileira de pontos de barra dentro do estribo */
  const barRow = (n: number, phi: number, y: number): void => {
    if (n <= 0) return
    const r = (phi * k) / 2
    const m = ins + r + 0.01 * k // margem lateral até o eixo da barra
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0.5 : i / (n - 1)
      prims.push({
        kind: 'circle',
        cx: sx + m + t * (bwS - 2 * m),
        cy: y,
        r,
        layer: 'ARMADURA',
        filled: true,
      })
    }
  }
  const eb = ins + ((sec.positive.phi * k) / 2 + 0.01 * k) // eixo da fileira
  barRow(sec.positive.n, sec.positive.phi, eb)
  prims.push({
    kind: 'text',
    x: scx,
    y: -0.3,
    text: `${sec.positive.n} φ ${mmTxt(sec.positive.phi)}`,
    height: 0.12,
    layer: 'ARMADURA',
    align: 'center',
  })
  // face superior no corte: as negativas do vão (a maior) ou, sem elas, os porta-estribos
  const negBars = (f: BeamDetailSpan['negLeft']) => (f ? f.n + (f.cut?.n ?? 0) : 0)
  const negTop = negBars(sec.negLeft) >= negBars(sec.negRight) ? sec.negLeft : sec.negRight
  const topRow =
    negTop && negBars(negTop) > 0
      ? { n: negBars(negTop), phi: negTop.phi }
      : sec.top && sec.top.n > 0
        ? { n: sec.top.n, phi: sec.top.phi }
        : null
  if (topRow) {
    barRow(topRow.n, topRow.phi, hS - (ins + (topRow.phi * k) / 2 + 0.01 * k))
    prims.push({
      kind: 'text',
      x: scx,
      y: hS + 0.1,
      text: `${topRow.n} φ ${mmTxt(topRow.phi)}`,
      height: 0.12,
      layer: 'ARMADURA',
      align: 'center',
    })
  }
  prims.push({
    kind: 'text',
    x: scx,
    y: -0.56,
    text: `SEÇÃO ${cmTxt(sec.section.bw)}x${cmTxt(sec.section.h)}`,
    height: 0.13,
    layer: 'TEXTOS',
    align: 'center',
  })

  // ---- título no canto inferior esquerdo ----
  const b0 = boundsOfPrimitives(prims, 0)
  prims.push({
    kind: 'text',
    x: b0.minX,
    y: b0.minY - 0.55,
    text: title,
    height: 0.2,
    layer: 'TEXTOS',
  })
  // viga inclinada (issue #37): a elevação é rebatida — o que se lê é o
  // comprimento real de cada vão; a inclinação vai escrita
  const sloped = ordered.filter((sp) => sp.inclined)
  if (sloped.length > 0) {
    const cmSigned = (v: number): string =>
      Math.abs(v) < 5e-4 ? '±0' : `${v > 0 ? '+' : '−'}${(Math.abs(v) * 100).toFixed(1).replace(/\.0$/, '').replace('.', ',')}`
    prims.push({
      kind: 'text',
      x: b0.minX,
      y: b0.minY - 0.85,
      text: `VIGA INCLINADA — elevação rebatida, comprimentos reais. ${sloped
        .map(
          (sp) =>
            `Vão ${sp.spanIndex + 1}: ${Math.abs(sp.inclined!.angleDeg).toFixed(1).replace('.', ',')}° (${cmSigned(sp.inclined!.dzStart)} a ${cmSigned(sp.inclined!.dzEnd)} cm do pavimento; ${sp.inclined!.planLength.toFixed(2).replace('.', ',')} m em planta)`,
        )
        .join(' · ')}. Estribos normais ao eixo da viga.`,
      height: 0.12,
      layer: 'TEXTOS',
    })
  }

  // ---- QUADRO DE FERROS (posições do detalhamento desta viga) ----
  if (steelItems && steelItems.length > 0) {
    const rows = [...steelItems].sort((a, b) => a.pos - b.pos)
    const fmt1 = (v: number): string => v.toFixed(1).replace('.', ',')
    const cols = [0.7, 0.9, 1.0, 1.4, 1.4, 1.2] // larguras das colunas, m
    const header = ['POS', 'φ (mm)', 'QUANT.', 'C.UNIT (cm)', 'C.TOTAL (m)', 'PESO (kg)']
    const rowH = 0.3
    const tx = b0.minX
    // topo da grade (título do quadro logo acima); desce para dar lugar à nota de viga inclinada
    const ty = b0.minY - 1.1 - (sloped.length > 0 ? 0.35 : 0)
    const totalW = cols.reduce((s, w) => s + w, 0)
    const nRows = rows.length + 2 // cabeçalho + linhas + total
    prims.push({
      kind: 'text',
      x: tx,
      y: ty + 0.1,
      text: 'QUADRO DE FERROS',
      height: 0.16,
      layer: 'TEXTOS',
    })
    for (let r = 0; r <= nRows; r++) {
      prims.push({
        kind: 'line',
        x1: tx,
        y1: ty - r * rowH,
        x2: tx + totalW,
        y2: ty - r * rowH,
        layer: 'CONTORNO',
      })
    }
    let vx = tx
    for (let c = 0; c <= cols.length; c++) {
      prims.push({
        kind: 'line',
        x1: vx,
        y1: ty,
        x2: vx,
        y2: ty - nRows * rowH,
        layer: 'CONTORNO',
      })
      if (c < cols.length) vx += cols[c]
    }
    const cell = (col: number, row: number, text: string): void => {
      const x = tx + cols.slice(0, col).reduce((s, w) => s + w, 0) + cols[col] / 2
      prims.push({
        kind: 'text',
        x,
        y: ty - (row + 1) * rowH + 0.09,
        text,
        height: 0.12,
        layer: 'TEXTOS',
        align: 'center',
      })
    }
    header.forEach((t, c) => cell(c, 0, t))
    rows.forEach((it, r) => {
      cell(0, r + 1, `N${it.pos}`)
      cell(1, r + 1, mmTxt(it.phi))
      cell(2, r + 1, String(it.n))
      cell(3, r + 1, String(Math.round(it.unitLength * 100)))
      cell(4, r + 1, fmt1(it.totalLength))
      cell(5, r + 1, fmt1(it.kg))
    })
    cell(0, rows.length + 1, 'TOTAL')
    cell(5, rows.length + 1, fmt1(rows.reduce((s, it) => s + it.kg, 0)))
    prims.push({
      kind: 'text',
      x: tx,
      y: ty - nRows * rowH - 0.28,
      text: 'Quantidades somam os pavimentos que repetem a planta.',
      height: 0.11,
      layer: 'TEXTOS',
    })
  }

  return { title, primitives: prims, bounds: boundsOfPrimitives(prims, 1) }
}
