import { maxBarLengthOf } from '../model/rebarSettings'
import type { Project, RetainingWall, Vec2 } from '../model/types'
import type { RetainingBar, RetainingWallResult } from '../analysis/types'
import { RETAINING_DEFAULTS } from '../model/presets'
import { concreteProps, coverFor, fyd as fydOf } from '../nbr/nbr6118/materials'
import { basicAnchorage, fbd, requiredAnchorage } from '../nbr/nbr6118/anchorage'
import { crackLimit } from '../nbr/nbr6118/cracking'
import {
  designRetainingWall,
  type RetainingWallInput,
  type RetainingWallOutput,
  type WallMesh,
} from '../geotech/retainingWall'
import { planSplices } from './detailing'

/** massa específica do aço, kg/m³ */
const STEEL_DENSITY = 7850
const round5 = (v: number): number => Math.ceil(v / 0.05 - 1e-9) * 0.05

/** comprimento do muro em planta, m */
export function retainingWallLength(wall: RetainingWall): number {
  let L = 0
  for (let i = 0; i + 1 < wall.path.length; i++) {
    L += Math.hypot(wall.path[i + 1].x - wall.path[i].x, wall.path[i + 1].y - wall.path[i].y)
  }
  return L
}

/** um trecho do muro em planta: eixo do fuste, faixas do fuste, da base e do dente */
export interface RetainingWallPlanSeg {
  a: Vec2
  b: Vec2
  length: number
  /** ângulo do trecho em planta, rad */
  angle: number
  /** normal unitária apontando p/ o terrapleno */
  n: Vec2
  /** afastamentos do eixo do fuste (+ = terrapleno): [de, até] */
  stemOff: [number, number]
  baseOff: [number, number]
  keyOff: [number, number] | null
  stem: Vec2[]
  base: Vec2[]
  key: Vec2[] | null
}

/**
 * Projeção do muro em planta, um retângulo por trecho. O traçado é o EIXO do
 * fuste; a ponta fica do lado oposto ao terrapleno e o talão embaixo dele.
 */
export function retainingWallPlan(wall: RetainingWall): RetainingWallPlanSeg[] {
  const s = wall.soilSide === 'right' ? -1 : 1
  const heel = wall.baseB - wall.toe - wall.stemT
  const stemOff: [number, number] = [-wall.stemT / 2, wall.stemT / 2]
  const baseOff: [number, number] = [-(wall.stemT / 2 + wall.toe), wall.stemT / 2 + heel]
  const kx = wall.key ? (wall.key.x ?? wall.toe) : 0
  const keyOff: [number, number] | null = wall.key
    ? [baseOff[0] + kx, baseOff[0] + kx + wall.key.width]
    : null
  const out: RetainingWallPlanSeg[] = []
  for (let i = 0; i + 1 < wall.path.length; i++) {
    const a = wall.path[i]
    const b = wall.path[i + 1]
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    if (length < 1e-6) continue
    const n = { x: (-(b.y - a.y) / length) * s, y: ((b.x - a.x) / length) * s }
    const band = ([o0, o1]: [number, number]): Vec2[] => [
      { x: a.x + n.x * o0, y: a.y + n.y * o0 },
      { x: b.x + n.x * o0, y: b.y + n.y * o0 },
      { x: b.x + n.x * o1, y: b.y + n.y * o1 },
      { x: a.x + n.x * o1, y: a.y + n.y * o1 },
    ]
    out.push({
      a,
      b,
      length,
      angle: Math.atan2(b.y - a.y, b.x - a.x),
      n,
      stemOff,
      baseOff,
      keyOff,
      stem: band(stemOff),
      base: band(baseOff),
      key: keyOff ? band(keyOff) : null,
    })
  }
  return out
}

/**
 * Níveis em cuja planta o muro aparece. A planta de um nível mostra o que está
 * no pé-direito ABAIXO dele (como os pilares que sustentam o piso), então o muro
 * entra em todo nível cujo pé-direito cruza a altura do muro; o nível mais baixo
 * mostra também o que fica abaixo dele. Muro acima de tudo: nível mais alto.
 */
export function retainingWallLevelIds(project: Pick<Project, 'levels'>, wall: RetainingWall): string[] {
  const sorted = [...project.levels].sort((x, y) => x.elevation - y.elevation)
  if (sorted.length === 0) return []
  const bottom = wall.elevation - wall.baseH
  const top = wall.elevation + wall.height
  const tol = 0.05
  const ids = sorted
    .filter((l, i) => {
      const below = i === 0 ? -Infinity : sorted[i - 1].elevation
      return top > below + tol && bottom < l.elevation - tol
    })
    .map((l) => l.id)
  return ids.length > 0 ? ids : [sorted[sorted.length - 1].id]
}

/** cobrimento do muro: o de viga da classe de agressividade, mínimo 3 cm (peça em contato com o solo) */
export function retainingWallCover(project: Project, wall: RetainingWall): number {
  return wall.cover ?? Math.max(coverFor(project.settings.caa).beam, 0.03)
}

/** dados do muro + materiais do projeto no formato do dimensionamento */
export function retainingWallInput(project: Project, wall: RetainingWall): RetainingWallInput {
  const st = project.settings
  const cp = concreteProps(st.concrete.fck, st.concrete.aggregate, st.concrete.gammaC)
  const D = RETAINING_DEFAULTS
  const phiBase = wall.phiBaseDeg ?? wall.phiDeg
  const toe = Math.max(wall.toe, 0)
  return {
    hStem: wall.height,
    stemT: wall.stemT,
    baseB: wall.baseB,
    toe,
    baseH: wall.baseH,
    key:
      wall.key && wall.key.depth > 0 && wall.key.width > 0
        ? { depth: wall.key.depth, width: wall.key.width, x: wall.key.x ?? toe }
        : null,
    frontFill: wall.frontFill ?? D.frontFill,
    gammaSoil: wall.gammaSoil,
    gammaSat: wall.gammaSat ?? Math.max(D.gammaSat, wall.gammaSoil),
    phiDeg: wall.phiDeg,
    betaDeg: wall.betaDeg ?? D.betaDeg,
    q: wall.q,
    state: wall.state ?? D.state,
    waterHeight: wall.waterHeight ?? D.waterHeight,
    phiBaseDeg: phiBase,
    // concreto moldado contra o solo: a ruptura se dá no solo, δ = φ (EN 1997-1 §6.5.3)
    mu: wall.mu ?? Math.tan((phiBase * Math.PI) / 180),
    sigmaAdm: wall.sigmaAdm ?? st.soil.sigmaAdm,
    passive: wall.passive ?? D.passive,
    passiveReduction: wall.passiveReduction ?? D.passiveReduction,
    fsOverturnMin: wall.fsOverturnMin ?? D.fsOverturnMin,
    fsSlidingMin: wall.fsSlidingMin ?? D.fsSlidingMin,
    concreteUnitWeight: st.concreteUnitWeight,
    cover: retainingWallCover(project, wall),
    fck: cp.fck,
    fcd: cp.fcd,
    fctd: cp.fctd,
    fctm: cp.fctm,
    fyd: fydOf(st.steel),
    es: st.steel.Es,
    ecs: cp.ecs,
    // sobrecarga no terrapleno (veículos, depósito): ψ1 ≥ 0,7 — NBR 6118 tab. 11.2
    psi1: Math.max(st.psiLive.psi1, 0.7),
    wkLimit: crackLimit(st.caa),
    gammaF: 1.4,
  }
}

const area = (phi: number): number => (Math.PI * phi * phi) / 4

/**
 * Quadro de ferros do muro inteiro. Posições:
 *  N1 fuste, face do terrapleno, vertical (principal) — em L, ancorada na base
 *  N2 fuste, face do terrapleno, horizontal (distribuição)
 *  N3 fuste, face externa, vertical (construtiva)   N4 idem, horizontal
 *  N5 base, face superior, transversal (talão)      N6 base, face inferior (ponta)
 *  N7 base, longitudinais em cima                   N8 base, longitudinais embaixo
 *  N9 dente, grampos em U                           N10 dente, longitudinais
 */
export function retainingWallBars(
  wall: RetainingWall,
  inp: RetainingWallInput,
  out: RetainingWallOutput,
  /** comprimento máximo da peça, m */
  stock?: number,
): { bars: RetainingBar[]; anchorage: RetainingWallResult['anchorage'] } {
  const c = inp.cover
  const segs: number[] = []
  for (let i = 0; i + 1 < wall.path.length; i++) {
    const L = Math.hypot(wall.path[i + 1].x - wall.path[i].x, wall.path[i + 1].y - wall.path[i].y)
    if (L > 1e-6) segs.push(L)
  }
  const bars: RetainingBar[] = []
  const lbOf = (phi: number) => basicAnchorage(phi, inp.fyd, fbd(inp.fctd, true, phi))
  const push = (
    label: string,
    phi: number,
    n: number,
    legs: number[],
    shape: RetainingBar['shape'],
    longitudinal: boolean,
    spacing?: number,
    lap?: number,
  ) => {
    const unitLength = legs.reduce((s, l) => s + l, 0)
    const totalLength = n * unitLength
    bars.push({
      pos: bars.length + 1,
      label,
      phi,
      ...(spacing ? { spacing } : {}),
      n,
      unitLength,
      totalLength,
      kg: totalLength * area(phi) * STEEL_DENSITY,
      shape,
      legs,
      longitudinal,
      ...(lap ? { lap } : {}),
    })
  }
  // barras transversais ao muro: uma a cada passo, em cada trecho reto
  const across = (s: number) => segs.reduce((n, L) => n + Math.ceil(L / s - 1e-9) + 1, 0)
  // barras corridas: `count` por seção, emendadas quando passam do comprimento comercial
  const along = (label: string, mesh: WallMesh, width: number) => {
    const count = Math.max(2, Math.floor(Math.max(width, 0) / mesh.spacing + 1e-9) + 1)
    const lb = lbOf(mesh.phi)
    const lbNec = requiredAnchorage(lb, mesh.as, area(mesh.phi) / mesh.spacing, mesh.phi)
    let n = 0
    let piece = 0
    let lap = 0
    for (const L of segs) {
      const sp = planSplices(Math.max(L - 2 * c, 0.1), lb, lbNec, mesh.phi, stock)
      n += count * sp.pieces
      piece = Math.max(piece, sp.pieceLength)
      lap = Math.max(lap, sp.lap)
    }
    push(label, mesh.phi, n, [piece], 'reta', true, mesh.spacing, lap || undefined)
  }

  // N1 — fuste, face do terrapleno: desce até o fundo da base e dobra para a ponta
  const st = out.stem
  const lb1 = lbOf(st.phi)
  const needed = requiredAnchorage(lb1, st.asCalc, st.asProv, st.phi, true)
  const vertEmbed = Math.max(inp.baseH - 2 * c, 0.05)
  const legRoom = Math.max(inp.toe + inp.stemT - 2 * c, 0.1)
  const leg1 = Math.min(round5(Math.max(needed - vertEmbed, 8 * st.phi, 0.2)), legRoom)
  const available = vertEmbed + leg1
  push(
    'Fuste — face do terrapleno, vertical (principal)',
    st.phi,
    across(st.spacing),
    [inp.hStem + inp.baseH - 2 * c, leg1],
    'L',
    false,
    st.spacing,
  )
  along('Fuste — face do terrapleno, horizontal (distribuição)', out.stemDist, inp.hStem - c)
  // N3/N4 — face externa: malha construtiva
  push(
    'Fuste — face externa, vertical (construtiva)',
    out.stemFront.phi,
    across(out.stemFront.spacing),
    [inp.hStem + inp.baseH - 2 * c, 0.2],
    'L',
    false,
    out.stemFront.spacing,
  )
  along('Fuste — face externa, horizontal (construtiva)', out.stemFront, inp.hStem - c)
  // N5/N6 — base: transversais com ganchos nas duas pontas
  const hookOf = (phi: number) => Math.min(round5(Math.max(8 * phi, 0.1)), Math.max(inp.baseH - 2 * c, 0.05))
  const hd = out.heelDesign
  push(
    'Base — face superior, transversal (talão)',
    hd.phi,
    across(hd.spacing),
    [hookOf(hd.phi), inp.baseB - 2 * c, hookOf(hd.phi)],
    'ganchos',
    false,
    hd.spacing,
  )
  const td = out.toeDesign
  push(
    'Base — face inferior, transversal (ponta)',
    td.phi,
    across(td.spacing),
    [hookOf(td.phi), inp.baseB - 2 * c, hookOf(td.phi)],
    'ganchos',
    false,
    td.spacing,
  )
  along('Base — face superior, longitudinal (distribuição)', out.baseTopDist, inp.baseB - 2 * c)
  along('Base — face inferior, longitudinal (distribuição)', out.baseBottomDist, inp.baseB - 2 * c)
  // N9/N10 — dente: grampos em U ancorados na base + longitudinais nos cantos
  if (inp.key && out.keyDesign) {
    const kd = out.keyDesign
    const up = inp.key.depth + inp.baseH - 2 * c
    push(
      'Dente — grampo em U (ancorado na base)',
      kd.phi,
      across(kd.spacing),
      [up, Math.max(inp.key.width - 2 * c, 0.05), up],
      'U',
      false,
      kd.spacing,
    )
    const perFace = Math.max(2, Math.floor(inp.key.depth / 0.2 + 1e-9) + 1)
    const phi = 0.008
    const lb = lbOf(phi)
    let n = 0
    let piece = 0
    let lap = 0
    for (const L of segs) {
      const sp = planSplices(Math.max(L - 2 * c, 0.1), lb, 0.5 * lb, phi, stock)
      n += 2 * perFace * sp.pieces
      piece = Math.max(piece, sp.pieceLength)
      lap = Math.max(lap, sp.lap)
    }
    push('Dente — longitudinais', phi, n, [piece], 'reta', true, undefined, lap || undefined)
  }
  return { bars, anchorage: { needed, available, ok: available >= needed - 0.005 } }
}

/** dimensiona um muro com os materiais do projeto (função pura: serve à tela sem rodar a análise) */
export function designRetainingWallOf(project: Project, wall: RetainingWall): RetainingWallResult {
  const input = retainingWallInput(project, wall)
  const design = designRetainingWall(input)
  const { bars, anchorage } = retainingWallBars(wall, input, design, maxBarLengthOf(project.settings))
  const length = retainingWallLength(wall)
  const keyArea = input.key ? input.key.depth * input.key.width : 0
  const notes = [...design.notes]
  let status = design.status
  if (!anchorage.ok) {
    if (status === 'ok') status = 'atencao'
    notes.push(
      `Ancoragem da armadura do fuste na base: disponível ${(anchorage.available * 100).toFixed(0)} cm < necessário ${(anchorage.needed * 100).toFixed(0)} cm — aumentar a altura da base ou a ponta.`,
    )
  }
  if (wall.path.length > 2) {
    notes.push('Muro com mudança de direção: prever armadura de canto (barras em L nas duas faces) nos encontros.')
  }
  return {
    wallId: wall.id,
    name: wall.name,
    length,
    input,
    design,
    bars,
    steelKg: bars.reduce((s, b) => s + b.kg, 0),
    concrete: (input.stemT * input.hStem + input.baseB * input.baseH + keyArea) * length,
    // fôrma: duas faces do fuste + as duas laterais da base (dente moldado contra o solo)
    formwork: (2 * input.hStem + 2 * input.baseH) * length,
    anchorage,
    status,
    notes,
  }
}

export function runRetainingWalls(project: Project): RetainingWallResult[] {
  return (project.retainingWalls ?? [])
    .filter((w) => w.path.length >= 2 && retainingWallLength(w) > 1e-6)
    .map((w) => designRetainingWallOf(project, w))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true }))
}
