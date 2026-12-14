/**
 * Ancoragem de barras nervuradas — NBR 6118 §9.3 e §9.4.2; ancoragem da
 * armadura de tração nos apoios — §18.3.2.4. Unidades: m, kN, kPa.
 */

/**
 * Zona de boa aderência de uma barra horizontal — §9.3.1: em peças com
 * h < 60 cm, barras até 30 cm acima da face inferior; com h ≥ 60 cm, barras a
 * pelo menos 30 cm abaixo da face superior. Fora disso, má aderência (η2 = 0,7).
 * `yFromBottom` = altura do eixo da barra acima da face inferior, m.
 */
export function goodBondZone(h: number, yFromBottom: number): boolean {
  return h < 0.6 - 1e-9 ? yFromBottom <= 0.3 + 1e-9 : h - yFromBottom >= 0.3 - 1e-9
}

/** tensão de aderência de cálculo: fbd = η1·η2·η3·fctd (η1=2,25 nervurada) */
export function fbd(fctd: number, goodBond = true, phi = 0.02): number {
  const eta1 = 2.25
  const eta2 = goodBond ? 1.0 : 0.7
  const eta3 = phi <= 0.032 ? 1.0 : (132 - phi * 1000) / 100
  return eta1 * eta2 * eta3 * fctd
}

/** comprimento de ancoragem básico: lb = (φ/4)·(fyd/fbd) ≥ 25φ (§9.4.2.4) */
export function basicAnchorage(phi: number, fyd: number, fbdVal: number): number {
  return Math.max((phi / 4) * (fyd / fbdVal), 25 * phi)
}

/** comprimento necessário: lb,nec = α·lb·(As,calc/As,ef) ≥ lb,min */
export function requiredAnchorage(
  lb: number,
  asCalc: number,
  asEf: number,
  phi: number,
  withHook = false,
): number {
  const alpha = withHook ? 0.7 : 1.0
  const lbNec = alpha * lb * (asEf > 1e-12 ? Math.min(1, asCalc / asEf) : 1)
  const lbMin = Math.max(0.3 * lb, 10 * phi, 0.1)
  return Math.max(lbNec, lbMin)
}

/**
 * Decalagem do diagrama de momentos — NBR 6118 §17.4.2.2.c (modelo I,
 * estribos a 90°): al = d·[VSd,máx / (2·(VSd,máx − Vc))], com
 * 0,5·d ≤ al ≤ d. Corta/estende barras longitudinais pelo diagrama deslocado.
 */
export function shiftAl(d: number, vsdMax: number, vc: number): number {
  if (vsdMax <= vc || vsdMax <= 0) return 0.5 * d
  const al = (d * vsdMax) / (2 * (vsdMax - vc))
  return Math.min(d, Math.max(0.5 * d, al))
}

/** ponta da barra: reta ou gancho a 90°, a 135° (45° interno) ou a 180° (semicircular) */
export type HookKind = 'reta' | 'g90' | 'g135' | 'g180'

export const HOOK_KINDS: HookKind[] = ['reta', 'g90', 'g135', 'g180']

export const HOOK_LABEL: Record<HookKind, string> = {
  reta: 'reta',
  g90: 'gancho 90°',
  g135: 'gancho 135°',
  g180: 'gancho 180°',
}

/**
 * Ponta reta mínima do gancho da armadura de tração — §9.4.2.3: 2φ no
 * semicircular, 4φ no de 45° interno (135°) e 8φ no de ângulo reto.
 */
export function hookTailMin(kind: HookKind, phi: number): number {
  return kind === 'g90' ? 8 * phi : kind === 'g135' ? 4 * phi : kind === 'g180' ? 2 * phi : 0
}

/**
 * Diâmetro interno mínimo da curvatura do gancho (pino de dobramento) —
 * Tabela 9.1: CA-25 4φ/5φ, CA-50 5φ/8φ, CA-60 6φ (bitola < 20 mm / ≥ 20 mm).
 * `fyk` em kPa.
 */
export function bendPinDiameter(phi: number, fyk: number): number {
  const big = phi >= 0.02 - 1e-9
  if (fyk <= 250_000 + 1) return (big ? 5 : 4) * phi
  if (fyk <= 500_000 + 1) return (big ? 8 : 5) * phi
  // CA-60 só existe em fios finos; acima de 20 mm vale o maior pino da tabela
  return (big ? 8 : 6) * phi
}

/**
 * O que o gancho acrescenta ao comprimento de corte, a partir da extremidade
 * do trecho reto (medido até a face externa da dobra). No gancho de 90° é a
 * dimensão externa da perna (raio + φ + ponta reta — soma das dimensões
 * externas, a convenção do quadro de ferros); nos de 135° e 180°, o
 * desenvolvimento pelo eixo da barra menos o trecho já contado na reta.
 */
export function hookLength(kind: HookKind, phi: number, tail: number, pinD: number): number {
  if (kind === 'reta') return 0
  const r = pinD / 2
  if (kind === 'g90') return r + phi + tail
  const arc = (kind === 'g135' ? (3 * Math.PI) / 4 : Math.PI) * (r + phi / 2)
  return arc + tail - (r + phi)
}

/** altura que o gancho ocupa a partir da face externa da barra, m */
export function hookHeight(kind: HookKind, phi: number, tail: number, pinD: number): number {
  if (kind === 'reta') return phi
  const r = pinD / 2
  if (kind === 'g90') return r + phi + tail
  if (kind === 'g180') return pinD + 2 * phi
  // 135°: o arco sobe (r + φ/2)·(1 + sen 45°) e a ponta reta continua a 45°
  const s = Math.SQRT1_2
  return phi + (r + phi / 2) * (1 + s) + tail * s
}

/**
 * Coeficiente α do comprimento de ancoragem necessário — §9.4.2.5: 0,7 com
 * gancho, desde que o cobrimento no plano normal ao do gancho seja ≥ 3φ;
 * 1,0 nas barras sem gancho (e no gancho sem esse cobrimento).
 */
export function anchorageAlpha(kind: HookKind, coverNormal: number, phi: number): number {
  return kind !== 'reta' && coverNormal + 1e-9 >= 3 * phi ? 0.7 : 1.0
}

/**
 * Força de tração a ancorar no apoio — §18.3.2.4-b: RSd = (al/d)·Vd + Nd
 * (Nd de tração, se houver). kN.
 */
export function supportTieForce(al: number, d: number, vd: number, nd = 0): number {
  return (d > 1e-9 ? (al / d) * Math.abs(vd) : Math.abs(vd)) + Math.max(nd, 0)
}

/**
 * Parcela da armadura do vão que tem de chegar ao apoio — §18.3.2.4-c: 1/3 se
 * o momento no apoio é nulo, positivo ou negativo com |Mapoio| ≤ 0,5·Mvão;
 * 1/4 se é negativo com |Mapoio| > 0,5·Mvão.
 */
export function supportSteelFraction(mSupportNeg: number, mSpan: number): number {
  return mSupportNeg > 0.5 * Math.max(mSpan, 0) + 1e-9 ? 1 / 4 : 1 / 3
}

/**
 * Comprimento de ancoragem exigido a partir da face do apoio — §18.3.2.4.1.
 * Apoio extremo: o maior entre lb,nec (§9.4.2.5), r + 5,5φ (r = raio interno
 * da dobra; zero na barra reta) e 60 mm. Apoio intermediário: 10φ, quando não
 * há possibilidade de momento positivo no apoio.
 */
export function supportAnchorage(inp: {
  extreme: boolean
  lbNec: number
  phi: number
  /** diâmetro do pino da dobra, m (0 = barra reta) */
  pinD: number
}): number {
  if (!inp.extreme) return 10 * inp.phi
  return Math.max(inp.lbNec, inp.pinD / 2 + 5.5 * inp.phi, 0.06)
}
