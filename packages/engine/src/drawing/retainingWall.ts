import type { RetainingBar, RetainingWallResult } from '../analysis/types'
import type { Drawing, DrawingLayer, DrawingPrimitive } from './types'
import { boundsOfPrimitives } from './formwork'

const f = (v: number, d = 1): string => (Number.isFinite(v) ? v.toFixed(d).replace('.', ',') : '∞')
const cm = (m: number): string => String(Math.round(m * 100))
const phiTxt = (phi: number): string => {
  const mm = Math.round(phi * 10000) / 10
  return mm % 1 === 0 ? mm.toFixed(0) : f(mm, 1)
}

/** rótulo curto da posição na seção: "N1 φ10 c/13" */
export function retainingBarTag(b: RetainingBar): string {
  return `N${b.pos} φ${phiTxt(b.phi)}${b.spacing ? ` c/${cm(b.spacing)}` : ''}`
}

const SHAPE_TXT: Record<RetainingBar['shape'], string> = {
  reta: 'reta',
  L: 'em L',
  U: 'em U',
  ganchos: 'ganchos',
}

/** linhas do quadro de ferros (uma por posição + total) */
export function retainingBarRows(res: RetainingWallResult): string[][] {
  return [
    ...res.bars.map((b) => [
      `N${b.pos}`,
      phiTxt(b.phi),
      String(b.n),
      b.spacing ? cm(b.spacing) : '—',
      cm(b.unitLength),
      `${SHAPE_TXT[b.shape]}${b.legs.length > 1 ? ` ${b.legs.map(cm).join('+')}` : ''}`,
      f(b.totalLength, 1),
      f(b.kg, 1),
    ]),
    ['TOTAL', '', '', '', '', '', '', f(res.steelKg, 1)],
  ]
}

/** quadro das verificações de estabilidade (nome, valor, limite, situação) */
export function retainingCheckRows(res: RetainingWallResult): string[][] {
  const d = res.design
  const i = res.input
  const okTxt = (ok: boolean) => (ok ? 'OK' : 'NÃO ATENDE')
  return [
    ['Tombamento', `FS = ${f(d.fsOverturn, 2)}`, `≥ ${f(i.fsOverturnMin, 2)}`, okTxt(d.fsOverturn >= i.fsOverturnMin)],
    ['Deslizamento', `FS = ${f(d.fsSliding, 2)}`, `≥ ${f(i.fsSlidingMin, 2)}`, okTxt(d.fsSliding >= i.fsSlidingMin)],
    ['Tensão máxima na base', `${f(d.sigmaMax, 0)} kPa`, `≤ ${f(i.sigmaAdm, 0)} kPa`, okTxt(d.sigmaMax <= i.sigmaAdm)],
    [
      'Base comprimida',
      `${f(d.contactRatio * 100, 0)}% · e = ${cm(Math.abs(d.eccentricity))} cm`,
      `≥ 67% · B/6 = ${cm(i.baseB / 6)} cm`,
      d.contactRatio >= 2 / 3 ? (d.insideKern ? 'OK' : 'ATENÇÃO') : 'NÃO ATENDE',
    ],
  ]
}

/** grade de tabela no desenho, com o canto superior esquerdo em (x0, y0) */
function table(
  prims: DrawingPrimitive[],
  x0: number,
  y0: number,
  title: string,
  header: string[],
  rows: string[][],
  widths: number[],
  k: number,
): number {
  const rowH = 0.3 * k
  const total = widths.reduce((s, w) => s + w, 0)
  const n = rows.length + 1
  prims.push({ kind: 'text', x: x0, y: y0 + 0.1 * k, text: title, height: 0.15 * k, layer: 'TEXTOS' })
  for (let r = 0; r <= n; r++) {
    prims.push({ kind: 'line', x1: x0, y1: y0 - r * rowH, x2: x0 + total, y2: y0 - r * rowH, layer: 'CONTORNO' })
  }
  let x = x0
  for (let c = 0; c <= widths.length; c++) {
    prims.push({ kind: 'line', x1: x, y1: y0, x2: x, y2: y0 - n * rowH, layer: 'CONTORNO' })
    x += widths[c] ?? 0
  }
  const put = (r: number, cells: string[]) => {
    let cx = x0
    cells.forEach((t, c) => {
      if (t) {
        prims.push({
          kind: 'text',
          x: cx + widths[c] / 2,
          y: y0 - (r + 1) * rowH + 0.09 * k,
          text: t,
          height: 0.12 * k,
          layer: 'TEXTOS',
          align: 'center',
        })
      }
      cx += widths[c]
    })
  }
  put(0, header)
  rows.forEach((row, i) => put(i + 1, row))
  return y0 - n * rowH
}

/**
 * MURO DE ARRIMO — seção transversal com as armaduras, cotas (cm), diagramas
 * do empuxo e das tensões na base, quadro de ferros do muro inteiro e quadro
 * das verificações. Origem na extremidade da ponta, face inferior da base;
 * terrapleno à direita.
 */
export function buildRetainingWallDrawing(res: RetainingWallResult): Drawing {
  const prims: DrawingPrimitive[] = []
  const i = res.input
  const d = res.design
  const B = i.baseB
  const c = i.cover
  const top = i.baseH + i.hStem
  const xBack = i.toe + i.stemT
  const heel = Math.max(d.heel, 0)
  const key = i.key
  const hk = key ? key.depth : 0
  const tanB = Math.tan((Math.min(i.betaDeg, i.phiDeg) * Math.PI) / 180)
  const ext = Math.max(0.8, 0.3 * top)
  const T = 0.085 // altura dos textos da seção, m
  const line = (x1: number, y1: number, x2: number, y2: number, layer: DrawingLayer, dashed = false) =>
    prims.push({ kind: 'line', x1, y1, x2, y2, layer, ...(dashed ? { dashed: true } : {}) })
  const text = (
    x: number,
    y: number,
    t: string,
    align: 'left' | 'center' | 'right' = 'left',
    height = T,
    rotation?: number,
  ) => prims.push({ kind: 'text', x, y, text: t, height, layer: 'TEXTOS', align, ...(rotation ? { rotation } : {}) })
  const dim = (x1: number, y1: number, x2: number, y2: number, offset: number) => {
    const len = Math.hypot(x2 - x1, y2 - y1)
    if (len < 0.02) return
    prims.push({ kind: 'dim', x1, y1, x2, y2, offset, height: T, text: cm(len), layer: 'COTAS' })
  }

  // ---- contorno do concreto ----
  const outline: { x: number; y: number }[] = [{ x: 0, y: 0 }]
  if (key) {
    outline.push(
      { x: key.x, y: 0 },
      { x: key.x, y: -hk },
      { x: key.x + key.width, y: -hk },
      { x: key.x + key.width, y: 0 },
    )
  }
  outline.push(
    { x: B, y: 0 },
    { x: B, y: i.baseH },
    { x: xBack, y: i.baseH },
    { x: xBack, y: top },
    { x: i.toe, y: top },
    { x: i.toe, y: i.baseH },
    { x: 0, y: i.baseH },
  )
  prims.push({ kind: 'polyline', points: outline, closed: true, layer: 'CONTORNO' })
  // lastro de concreto magro sob a base
  line(-0.05, -0.05, key ? key.x : B + 0.05, -0.05, 'LAJES', true)
  if (key) line(key.x + key.width, -0.05, B + 0.05, -0.05, 'LAJES', true)

  // ---- terreno: terrapleno (à direita) e frente do muro (à esquerda) ----
  const xEnd = B + ext
  const ySurf = (x: number) => top + (x - xBack) * tanB
  line(xBack, top, xEnd, ySurf(xEnd), 'EIXOS')
  for (let x = xBack + 0.12; x < xEnd - 0.05; x += 0.28) {
    line(x, ySurf(x), x - 0.1, ySurf(x) - 0.1, 'EIXOS')
  }
  const yFront = i.baseH + Math.max(i.frontFill, 0)
  const xFront = i.frontFill > 1e-6 ? i.toe : 0
  line(-0.7, yFront, xFront, yFront, 'EIXOS')
  for (let x = -0.6; x < xFront - 0.02; x += 0.28) line(x, yFront, x - 0.1, yFront - 0.1, 'EIXOS')
  // plano do empuxo (extremidade do talão)
  if (heel > 0.05) line(B, i.baseH, B, ySurf(B), 'EIXOS', true)
  // sobrecarga
  if (i.q > 1e-6) {
    const n = 5
    for (let k = 0; k < n; k++) {
      const x = xBack + ((k + 0.5) * (xEnd - xBack)) / n
      const y0 = ySurf(x)
      line(x, y0 + 0.3, x, y0 + 0.02, 'COTAS')
      line(x, y0 + 0.02, x - 0.035, y0 + 0.09, 'COTAS')
      line(x, y0 + 0.02, x + 0.035, y0 + 0.09, 'COTAS')
    }
    line(xBack + 0.05, ySurf(xBack) + 0.3, xEnd - 0.05, ySurf(xEnd) + 0.3, 'COTAS')
    text((xBack + xEnd) / 2, ySurf((xBack + xEnd) / 2) + 0.36, `q = ${f(i.q, 1)} kN/m²`, 'center')
  }
  if (tanB > 1e-6) text(xEnd - 0.05, ySurf(xEnd) - 0.2, `talude ${f(i.betaDeg, 0)}°`, 'right')
  // nível d'água ou drenagem
  if (i.waterHeight > 1e-6) {
    const yw = Math.min(i.waterHeight, top)
    line(Math.max(xBack, yw <= i.baseH ? B : xBack), yw, xEnd, yw, 'LAJES', true)
    line(xEnd - 0.34, yw + 0.12, xEnd - 0.22, yw + 0.12, 'LAJES')
    line(xEnd - 0.34, yw + 0.12, xEnd - 0.28, yw, 'LAJES')
    line(xEnd - 0.22, yw + 0.12, xEnd - 0.28, yw, 'LAJES')
    text(xEnd - 0.4, yw + 0.04, 'NA', 'right')
  } else {
    // barbacã atravessando o fuste, com caimento para fora
    const yb = i.baseH + Math.max(i.frontFill, 0) + 0.3
    line(i.toe - 0.08, yb - 0.015, xBack + 0.04, yb + 0.015, 'LAJES')
    line(i.toe - 0.08, yb + 0.03, xBack + 0.04, yb + 0.06, 'LAJES')
    // colchão drenante junto ao fuste
    line(xBack + 0.12, i.baseH + 0.05, xBack + 0.12, top - 0.15, 'LAJES', true)
  }

  // ---- armaduras ----
  const pos = (n: number) => res.bars.find((b) => b.pos === n)
  const tag = (n: number, x: number, y: number, bx: number, by: number, align: 'left' | 'right' = 'left') => {
    const b = pos(n)
    if (!b) return
    line(x, y + T * 0.35, bx, by, 'COTAS')
    text(x + (align === 'left' ? 0.03 : -0.03), y, retainingBarTag(b), align)
  }
  const dots = (pts: { x: number; y: number }[]) =>
    pts.forEach((p) => prims.push({ kind: 'circle', cx: p.x, cy: p.y, r: 0.013, layer: 'ARMADURA', filled: true }))
  const run = (a: number, b: number, s: number): number[] => {
    const out: number[] = []
    if (b <= a || s <= 0.01) return out
    for (let v = a; v <= b + 1e-9; v += s) out.push(v)
    return out
  }
  const b1 = pos(1)
  const xN1 = xBack - c
  if (b1) {
    prims.push({
      kind: 'polyline',
      points: [
        { x: xN1, y: top - c },
        { x: xN1, y: c },
        { x: xN1 - (b1.legs[1] ?? 0.2), y: c },
      ],
      layer: 'ARMADURA',
    })
  }
  const b2 = pos(2)
  if (b2?.spacing) dots(run(i.baseH + b2.spacing / 2, top - c, b2.spacing).map((y) => ({ x: xN1 - 0.03, y })))
  const b3 = pos(3)
  const xN3 = i.toe + c
  if (b3) {
    prims.push({
      kind: 'polyline',
      points: [
        { x: xN3, y: top - c },
        { x: xN3, y: c + 0.03 },
        { x: xN3 + (b3.legs[1] ?? 0.2), y: c + 0.03 },
      ],
      layer: 'ARMADURA',
    })
  }
  const b4 = pos(4)
  if (b4?.spacing) dots(run(i.baseH + b4.spacing / 2, top - c, b4.spacing).map((y) => ({ x: xN3 + 0.03, y })))
  const b5 = pos(5)
  const yTop = i.baseH - c
  if (b5) {
    const hook = b5.legs[0] ?? 0.1
    prims.push({
      kind: 'polyline',
      points: [
        { x: c, y: yTop - hook },
        { x: c, y: yTop },
        { x: B - c, y: yTop },
        { x: B - c, y: yTop - hook },
      ],
      layer: 'ARMADURA',
    })
  }
  const b6 = pos(6)
  if (b6) {
    const hook = b6.legs[0] ?? 0.1
    prims.push({
      kind: 'polyline',
      points: [
        { x: c + 0.02, y: c + hook },
        { x: c + 0.02, y: c },
        { x: B - c - 0.02, y: c },
        { x: B - c - 0.02, y: c + hook },
      ],
      layer: 'ARMADURA',
    })
  }
  const b7 = pos(7)
  if (b7?.spacing) dots(run(c + 0.05, B - c - 0.05, b7.spacing).map((x) => ({ x, y: yTop - 0.03 })))
  const b8 = pos(8)
  if (b8?.spacing) dots(run(c + 0.05, B - c - 0.05, b8.spacing).map((x) => ({ x, y: c + 0.03 })))
  const b9 = pos(9)
  if (key && b9) {
    prims.push({
      kind: 'polyline',
      points: [
        { x: key.x + c, y: yTop - 0.05 },
        { x: key.x + c, y: -hk + c },
        { x: key.x + key.width - c, y: -hk + c },
        { x: key.x + key.width - c, y: yTop - 0.05 },
      ],
      layer: 'ESTRIBOS',
    })
    dots([
      { x: key.x + c + 0.03, y: -hk + c + 0.03 },
      { x: key.x + key.width - c - 0.03, y: -hk + c + 0.03 },
    ])
  }
  // rótulos das posições
  const yA = i.baseH + 0.66 * i.hStem
  const yB = i.baseH + 0.5 * i.hStem
  tag(1, xBack + 0.22, yA, xN1, yA + T * 0.35)
  tag(2, xBack + 0.22, yB, xN1 - 0.03, yB + T * 0.35)
  tag(3, i.toe - 0.22, yA, xN3, yA + T * 0.35, 'right')
  tag(4, i.toe - 0.22, yB, xN3 + 0.03, yB + T * 0.35, 'right')
  const xH = xBack + Math.max(heel, 0.4) * 0.35
  tag(5, xH, i.baseH + 0.2, Math.min(xH, B - c), yTop)
  tag(7, xH, i.baseH + 0.38, Math.min(xH + 0.05, B - c), yTop - 0.03)
  const below = -hk - 0.2
  tag(6, B + 0.2, below + 0.14, B - c - 0.1, c)
  tag(8, B + 0.2, below, B - c - 0.2, c + 0.03)
  if (key) {
    tag(9, key.x - 0.2, -hk * 0.5, key.x + c, -hk * 0.5 + T * 0.35, 'right')
    tag(10, key.x - 0.2, -hk * 0.5 - 0.16, key.x + c + 0.03, -hk + c + 0.03, 'right')
  }

  // ---- cotas (cm) ----
  const yDim = -hk
  dim(0, yDim, i.toe, yDim, -0.32)
  dim(i.toe, yDim, xBack, yDim, -0.32)
  dim(xBack, yDim, B, yDim, -0.32)
  dim(0, yDim, B, yDim, -0.58)
  dim(i.toe, top, xBack, top, 0.22)
  const xl = -0.75
  dim(xl, 0, xl, i.baseH, 0.3)
  dim(xl, i.baseH, xl, top, 0.3)
  if (key) {
    dim(key.x + key.width, -hk, key.x + key.width, 0, -0.22)
    dim(key.x, -hk, key.x + key.width, -hk, -0.12)
  }

  // ---- diagrama das tensões na base (maior σmáx dos dois casos) ----
  const bp =
    Math.max(d.bearing.semSobrecarga.sigmaToe, d.bearing.semSobrecarga.sigmaHeel) >=
    Math.max(d.bearing.comSobrecarga.sigmaToe, d.bearing.comSobrecarga.sigmaHeel)
      ? d.bearing.semSobrecarga
      : d.bearing.comSobrecarga
  const sMax = Math.max(bp.sigmaToe, bp.sigmaHeel)
  const yS = -hk - 1.05
  if (Number.isFinite(sMax) && sMax > 1e-6 && bp.contact > 1e-6) {
    const kS = 0.55 / sMax
    line(0, yS, B, yS, 'COTAS')
    const xa = bp.x0
    const xb = bp.x0 + bp.contact
    const sa = bp.insideKern ? bp.sigmaToe : bp.sigmaHeel === 0 ? bp.sigmaToe : 0
    const sb = bp.insideKern ? bp.sigmaHeel : bp.sigmaHeel === 0 ? 0 : bp.sigmaHeel
    prims.push({
      kind: 'polyline',
      points: [
        { x: xa, y: yS },
        { x: xa, y: yS - sa * kS },
        { x: xb, y: yS - sb * kS },
        { x: xb, y: yS },
      ],
      layer: 'COTAS',
    })
    text(xa, yS - sa * kS - 0.13, `${f(sa, 0)} kPa`, 'left')
    text(xb, yS - sb * kS - 0.13, `${f(sb, 0)} kPa`, 'right')
    text(B / 2, yS + 0.05, 'TENSÕES NA BASE', 'center')
  }

  // ---- diagrama do empuxo no plano do talão ----
  const X0 = xEnd + 0.9
  const H = d.planeHeight
  const tot = d.thrust.diagram.map((p) => ({ y: H - p.z, p: p.soil + p.surcharge + p.water }))
  const pMax = Math.max(...tot.map((p) => p.p), 1e-9)
  const kP = 1.0 / pMax
  line(X0, 0, X0, H, 'COTAS')
  prims.push({
    kind: 'polyline',
    points: [{ x: X0, y: H }, ...tot.map((p) => ({ x: X0 + p.p * kP, y: p.y })), { x: X0, y: 0 }],
    layer: 'COTAS',
  })
  text(X0 + 0.5, H + 0.12, 'EMPUXO (kPa)', 'center')
  tot.forEach((p) => {
    if (p.p > 1e-6) text(X0 + p.p * kP + 0.04, p.y + 0.02, f(p.p, 1))
  })
  const mAll = d.thrust.soil.h * d.thrust.soil.y + d.thrust.surcharge.h * d.thrust.surcharge.y + d.thrust.water.h * d.thrust.water.y
  const yR = d.eh > 1e-9 ? mAll / d.eh : H / 3
  // resultante: seta do lado de fora do diagrama, na altura do ponto de aplicação
  line(X0 - 0.5, yR, X0 - 0.02, yR, 'ARMADURA')
  line(X0 - 0.5, yR, X0 - 0.42, yR + 0.04, 'ARMADURA')
  line(X0 - 0.5, yR, X0 - 0.42, yR - 0.04, 'ARMADURA')
  text(X0 + 0.5, -0.16, `Eh = ${f(d.eh, 1)} kN/m a ${cm(yR)} cm da base`, 'center')

  // ---- quadros ----
  const XT = X0 + 2.2
  const K = 0.62
  let y = top
  y = table(
    prims,
    XT,
    y,
    `QUADRO DE FERROS — ${res.name} (${f(res.length, 2)} m de muro)`,
    ['POS.', 'φ (mm)', 'QUANT.', 'PASSO (cm)', 'COMP. (cm)', 'FORMATO', 'TOTAL (m)', 'PESO (kg)'],
    retainingBarRows(res),
    [0.55, 0.6, 0.65, 0.8, 0.8, 1.6, 0.8, 0.8].map((w) => w * K),
    K,
  )
  y -= 0.35
  y = table(
    prims,
    XT,
    y,
    'VERIFICAÇÕES',
    ['VERIFICAÇÃO', 'CALCULADO', 'LIMITE', 'SITUAÇÃO'],
    retainingCheckRows(res),
    [1.7, 2.2, 1.9, 1.3].map((w) => w * K),
    K,
  )
  y -= 0.22
  const notes = [
    `Concreto C${f(i.fck / 1000, 0)} · aço CA-50 · cobrimento ${f(c * 100, 1)} cm · lastro de concreto magro de 5 cm sob a base`,
    `Solo: peso específico ${f(i.gammaSoil, 1)} kN/m³ · ângulo de atrito ${f(i.phiDeg, 0)}° · ${i.state === 'repouso' ? 'K0' : 'Ka'} = ${f(d.k, 3)} · tensão admissível ${f(i.sigmaAdm, 0)} kPa · atrito na base ${f(i.mu, 2)}`,
    i.waterHeight > 1e-6
      ? `Nível d'água a ${cm(i.waterHeight)} cm da face inferior da base`
      : 'Drenagem obrigatória: barbacãs φ75 a cada 1,50 m e colchão drenante junto ao fuste',
    `Concreto ${f(res.concrete, 2)} m³ · fôrma ${f(res.formwork, 1)} m² · aço ${f(res.steelKg, 0)} kg`,
  ]
  notes.forEach((t, k) => text(XT, y - k * 0.14, t, 'left', 0.075))

  const title = `MURO DE ARRIMO ${res.name} — SEÇÃO TRANSVERSAL`
  const b0 = boundsOfPrimitives(prims, 0)
  prims.push({
    kind: 'text',
    x: b0.minX,
    y: b0.minY - 0.3,
    text: `${title} — cotas em cm`,
    height: 0.12,
    layer: 'TEXTOS',
  })
  return { title, primitives: prims, bounds: boundsOfPrimitives(prims, 0.3) }
}
