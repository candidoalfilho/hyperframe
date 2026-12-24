import type { ColumnSection, SectionRect, Vec2 } from '../model/types'
import type { StirrupBand, StirrupLayout, StirrupRun } from '../nbr/nbr6118/stirrupBands'

/**
 * Modelo de análise: pórtico espacial (6 GDL/nó) com diafragma rígido por
 * pavimento (nó mestre com ux, uy, rz).
 */

export type Vec3 = [number, number, number]

export interface ANode {
  id: number
  x: number
  y: number
  z: number
  /** índice do nível no projeto */
  levelIndex: number
  kind: 'structural' | 'master'
  /** apoio na base (engaste ou molas) */
  support: boolean
  /**
   * Molas de apoio [kx, ky, kz, krx, kry, krz] (kN/m, kN·m/rad) — interação
   * solo-estrutura. Valor ≤ 0 = GDL prescrito (engastado). Ausente = engaste
   * total.
   */
  springs?: number[]
  /**
   * nó fora da cota do pavimento (extremo de viga inclinada, issue #37): não
   * participa do diafragma rígido nem das médias de deslocamento do nível.
   * `levelIndex` continua sendo o do pavimento a que a viga pertence.
   */
  offLevel?: boolean
}

export interface MemberRef {
  kind: 'column' | 'beam'
  /** id do elemento de modelagem (Column.id / Beam.id) */
  sourceId: string
  sourceName: string
  /** índice do vão (vigas divididas em vãos entre apoios) */
  spanIndex: number
  /**
   * tramo de pilar dividido por uma viga que chega fora da cota do pavimento
   * (issue #37): índice da parte, de baixo para cima, e número de partes. As
   * partes têm o mesmo `spanIndex`; o comprimento do tramo é a soma delas.
   */
  part?: number
  parts?: number
}

export interface AMember {
  id: number
  ni: number
  nj: number
  ref: MemberRef
  /** caixa envolvente da seção (bw×h); seções não retangulares trazem `props` */
  section: SectionRect
  /** propriedades reais (círculo/L): área, inércias, torção e perímetro de fôrma */
  props?: { A: number; Iy: number; Iz: number; J: number; perimeter: number }
  length: number
  /** eixos locais (x ao longo do membro; y "para cima" nas vigas) */
  xLocal: Vec3
  yLocal: Vec3
  zLocal: Vec3
  /**
   * eixo GEOMÉTRICO da viga em planta, quando difere dos nós (extremo
   * capturado pelo nó de um pilar por estar dentro da projeção dele)
   */
  axis?: { a: { x: number; y: number }; b: { x: number; y: number } }
  /**
   * braços rígidos (offsets) dos extremos, em coordenadas GLOBAIS: o extremo
   * flexível da barra fica em nó + offset e acompanha o nó como corpo rígido
   * (nó de dimensões finitas, §14.6.2.1). `length` e os eixos locais referem-se
   * ao trecho flexível. Ausente = extremo no próprio nó.
   */
  offI?: Vec3
  offJ?: Vec3
  /**
   * pavimento a que a VIGA pertence (o da planta em que foi lançada). Só é
   * preenchido quando um extremo fica em outra cota (viga inclinada); nas
   * demais vale o nível do nó inicial — use `memberLevelIndex`.
   */
  levelIndex?: number
}

/** pavimento da barra: o da planta, para vigas; o do nó inicial nas demais */
export function memberLevelIndex(model: { nodes: ANode[] }, m: AMember): number {
  return m.levelIndex ?? model.nodes[m.ni].levelIndex
}

/** Casos de carga fundamentais (EQ* = sismo NBR 15421, forças equivalentes) */
export type CaseId = 'G' | 'Q' | 'WXP' | 'WXN' | 'WYP' | 'WYN' | 'EQXP' | 'EQXN' | 'EQYP' | 'EQYN'
export const WIND_CASE_IDS: CaseId[] = ['WXP', 'WXN', 'WYP', 'WYN']
export const SEISMIC_CASE_IDS: CaseId[] = ['EQXP', 'EQXN', 'EQYP', 'EQYN']
export const ALL_CASES: CaseId[] = ['G', 'Q', ...WIND_CASE_IDS, ...SEISMIC_CASE_IDS]

export type ComboType = 'ELU' | 'ELS-QP' | 'ELS-FREQ' | 'ELS-VENTO'

export interface LoadCombo {
  id: string
  label: string
  type: ComboType
  /** fatores γ·ψ por caso */
  factors: Partial<Record<CaseId, number>>
  /** qual passe de rigidez usar: 'elu' (EI reduzido §15.7.3) ou 'els' (EI integral) */
  stiffness: 'elu' | 'els'
}

/** esforços amostrados ao longo do membro (convenção local: N, Vy, Vz, T, My, Mz) */
export interface MemberDiagrams {
  /** posições das estações, m (0 → L) */
  x: number[]
  N: number[]
  Vy: number[]
  Vz: number[]
  T: number[]
  My: number[]
  Mz: number[]
}

export interface Reaction {
  nodeId: number
  fx: number
  fy: number
  fz: number
  mx: number
  my: number
  mz: number
}

export interface CaseResult {
  /** deslocamentos globais por nó: [ux, uy, uz, rx, ry, rz] (m, rad) */
  displacements: number[][]
  /** diagramas por membro (mesmo índice de model.members) */
  memberDiagrams: MemberDiagrams[]
  reactions: Reaction[]
}

export interface WindLevelForce {
  levelIndex: number
  z: number
  /** força total aplicada no diafragma do nível, kN */
  F: number
  /** pressão dinâmica na cota, kN/m² */
  q: number
  /** área de fachada tributária, m² */
  area: number
}

export interface WindDirectionLoads {
  dir: 'XP' | 'XN' | 'YP' | 'YN'
  ca: number
  /** largura de fachada exposta, m */
  facadeWidth: number
  perLevel: WindLevelForce[]
  totalForce: number
}

/**
 * Registro do CAMINHO DAS CARGAS verticais (kN característicos, casos G e Q):
 * o que foi aplicado em cada barra e o que cada laje entrega a cada barra ou
 * pilar. É a mesma conta que monta os vetores de carga, anotada por elemento.
 */
export interface SlabTransfer {
  levelIndex: number
  slabId: string
  name: string
  /** contorno simplificado (sem vértices colineares) — `edgeIndex` refere-se a ele */
  polygon: Vec2[]
  /** regra de repartição: charneiras a 45°, faixas de nervura ou reações da grelha */
  method: 'charneiras' | 'unidirecional' | 'grelha'
  /** direção das nervuras/vigotas (método 'unidirecional') */
  axis?: 'x' | 'y'
  /** carga total da laje (distribuída + concentradas), kN */
  g: number
  q: number
  /** parcela sem apoio que a receba — NÃO aplicada ao pórtico, kN */
  lostG: number
  lostQ: number
  edges: {
    edgeIndex: number
    /** há viga sob a borda */
    supported: boolean
    /** quinhão nominal da borda, m² (antes de redistribuir bordas livres) */
    trib: number
    /** força entregue a cada barra de viga sob a borda, kN */
    members: { memberId: number; g: number; q: number }[]
  }[]
  /** pilares que apoiam a laje direto (laje lisa / carga concentrada), kN */
  columns: { columnId: string; nodeId: number; g: number; q: number }[]
}

export interface LoadTransfers {
  slabs: SlabTransfer[]
  /** carga própria de cada barra (mesmo índice de `members`), kN */
  members: { memberId: number; self: number; wallG: number; wallQ: number }[]
  /** forças verticais aplicadas direto em nós (consolos), kN ↓ */
  nodal: { nodeId: number; levelIndex: number; columnId: string; name: string; g: number; q: number }[]
}

export interface AnalysisModel {
  nodes: ANode[]
  members: AMember[]
  masters: { levelIndex: number; nodeId: number }[]
  /** cargas de vento geradas (se habilitado) — já compostas com o desaprumo */
  wind: WindDirectionLoads[] | null
  /** desaprumo global (NBR 6118 §11.3.3.4.1) aplicado às ações laterais */
  imperfections: {
    theta1: number
    thetaA: number
    /** momento de tombamento característico do desaprumo, kN·m */
    baseMoment: number
    rules: {
      dir: 'XP' | 'XN' | 'YP' | 'YN'
      rule: 'somente-vento' | 'somente-desaprumo' | 'vento+desaprumo'
      /** momento de tombamento característico do vento puro, kN·m */
      mWind: number
    }[]
  } | null
  /** carga vertical total característica por nível (G, Q), kN — p/ γz */
  levelWeights: { levelIndex: number; z: number; G: number; Q: number }[]
  /** molas de Winkler dos baldrames (nó, rigidez kz e área de contato) */
  winkler: { nodeId: number; kz: number; area: number }[] | null
  /** ks efetivo dos baldrames, kN/m³ (null = sem baldrames) */
  winklerKs: number | null
  /** registro do caminho das cargas verticais (lajes → barras → nós) */
  loadTransfers: LoadTransfers
  warnings: string[]
  /** estatísticas p/ relatório */
  stats: { nodes: number; members: number; dofs: number }
}

export interface GammaZResult {
  dir: 'X+' | 'X-' | 'Y+' | 'Y-'
  comboId: string
  comboLabel: string
  /** momento de tombamento de 1ª ordem, kN·m */
  m1: number
  /** ΔM = Σ P·δ, kN·m */
  deltaM: number
  value: number
  /** γz ≤ 1,10 → nós fixos; ≤ 1,30 válido p/ majoração */
  classification: 'nos-fixos' | 'nos-moveis' | 'invalido'
}

export interface AlphaResult {
  dir: 'x' | 'y'
  value: number
  limit: number
  ok: boolean
  /** rigidez equivalente usada, kN·m² */
  eiEq: number
}

export interface StoryDrift {
  levelIndex: number
  levelName: string
  z: number
  /** deslocamento horizontal do diafragma, m */
  disp: number
  /** deslocamento relativo ao pavimento inferior, m */
  rel: number
  relLimit: number
  ok: boolean
}

export interface DriftResult {
  comboId: string
  comboLabel: string
  dir: 'X+' | 'X-' | 'Y+' | 'Y-'
  topDisp: number
  topLimit: number
  stories: StoryDrift[]
  ok: boolean
}

/** majoração aproximada de 2ª ordem global 0,95·γz (NBR 6118 §15.7.2) */
export interface SecondOrderResult {
  applied: boolean
  /** fator aplicado aos casos de vento por direção (1,0 = sem majoração) */
  factors: {
    dir: 'X+' | 'X-' | 'Y+' | 'Y-'
    gammaZ: number
    factor: number
    /** P-Δ iterativo: fator convergido (δtopo,final/δtopo,1ª ordem) */
    pdelta?: { factor: number; iterations: number; converged: boolean }
  }[]
  notes: string[]
}

export interface StabilityResults {
  gammaZ: GammaZResult[]
  alpha: AlphaResult[]
  drift: DriftResult[]
  secondOrder: SecondOrderResult
}

// ---------------------------------------------------------------------------
// Dimensionamento de vigas (NBR 6118)
// ---------------------------------------------------------------------------

export interface FlexureDesign {
  /** momento de cálculo, kN·m (>0) */
  md: number
  /** área de aço necessária, m² */
  as: number
  /** área de aço efetiva do arranjo escolhido, m² */
  asProvided: number
  /** área de aço mínima, m² */
  asMin: number
  /** profundidade relativa da LN */
  xd: number
  /** mesa colaborante usada no positivo (§14.6.2.2) — ausente = retangular */
  flange?: { bf: number; hf: number }
  /** arranjo sugerido, ex.: "3 φ 12.5" */
  bars: string
  barsN: number
  /**
   * negativos: distâncias do apoio, pela ENVOLTÓRIA de Mz do vão —
   * cutZero = ponto de momento nulo; cutHalf = ponto onde |M| cai a 50%
   * do momento do apoio (escalonamento). Ausentes p/ positivos.
   */
  cutZero?: number
  cutHalf?: number
  /** m */
  barsPhi: number
  ok: boolean
  note?: string
}

export interface ShearDesign {
  /** cortante de cálculo, kN */
  vd: number
  vrd2: number
  vc: number
  /** Asw/s necessário, m²/m */
  aswS: number
  aswSMin: number
  /** ex.: "φ5 c/ 15" — por faixas: "φ5 c/ 10 · 20 · 10" */
  spec: string
  ok: boolean
  note?: string
  /** estribo adotado pelo programa (2 ramos): bitola e MENOR passo do vão, m */
  phi?: number
  spacing?: number
  /** arranjo pedido nas configurações: passo único no vão ou por faixas (issue #38) */
  layout?: StirrupLayout
  /** distância do início / do fim do vão à face do apoio, m */
  faceStart?: number
  faceEnd?: number
  /** faixas da divisão inicial, cada uma com o seu dimensionamento */
  bands?: StirrupBand[]
  /** trechos de estribos constantes (faixas iguais reunidas), da esquerda para a direita */
  zones?: StirrupRun[]
}

/** torção (NBR 6118 §17.5) — seção vazada equivalente, θ = 45° */
export interface TorsionDesign {
  /** momento torçor de cálculo (envoltória), kN·m */
  td: number
  /** espessura da parede equivalente, m */
  he: number
  /** resistência da biela: TRd2, kN·m */
  trd2: number
  /** estribos adicionais (1 ramo): A90/s, m²/m */
  a90S: number
  /** armadura longitudinal adicional total, m² */
  asl: number
  /** interação biela: Vd/VRd2 + Td/TRd2 ≤ 1 */
  interaction: number
  ok: boolean
  /** torção desprezível (Td < limite de compatibilidade) */
  negligible: boolean
}

/** armadura de pele (§17.3.5.2.3) — obrigatória p/ h > 60 cm */
export interface SkinReinforcement {
  required: boolean
  /** As por face, m² */
  asPerFace: number
  spec: string
  /** barras por face, bitola (m) e espaçamento vertical (m) — 0 se dispensada */
  n?: number
  phi?: number
  spacing?: number
}

export interface BeamSpanDesign {
  beamId: string
  beamName: string
  spanIndex: number
  /** comprimento do vão, m */
  length: number
  section: SectionRect
  /** flexão: momento positivo no vão e negativos nos apoios */
  positive: FlexureDesign
  negLeft: FlexureDesign | null
  negRight: FlexureDesign | null
  shear: ShearDesign
  /**
   * envoltória ELU de |V| ao longo do vão (x desde o apoio esquerdo, m; kN) —
   * verifica estribos com passo diferente em cada trecho
   */
  shearEnv?: { x: number[]; v: number[] }
  /** envoltória ELU de |T| ao longo do vão (mesmas estações), kN·m */
  torsionEnv?: { x: number[]; v: number[] }
  torsion: TorsionDesign
  skin: SkinReinforcement
  /** massa de aço estimada do vão, kg */
  steelKg: number
  status: 'ok' | 'atencao' | 'falha'
  /**
   * o que sustenta cada ponta do vão (issue #25) — null = nada identificado
   * (ponta em balanço, mudança de seção). Ausente em dados antigos.
   */
  supports?: { start: BeamEndSupport | null; end: BeamEndSupport | null }
  /** vão fora do plano do pavimento (issue #37). Ausente = vão horizontal. */
  inclined?: BeamSpanInclination
}

/** geometria e força normal de um vão de viga inclinada */
export interface BeamSpanInclination {
  /** comprimento em planta, m (o `length` do vão é o comprimento real) */
  planLength: number
  /** desnível do início e do fim do vão em relação ao pavimento, m */
  dzStart: number
  dzEnd: number
  /** ângulo com a horizontal, graus (positivo = sobe do início para o fim) */
  angleDeg: number
  /** envoltória ELU da força normal no vão, kN (tração positiva) */
  ndMin: number
  ndMax: number
  /** maior |Nd| / (Ac·fcd) */
  nu: number
  /** armadura que equilibra sozinha a maior tração, m² (Nd,máx / fyd); 0 sem tração */
  asTension: number
}

/** apoio de uma ponta de vão de viga, medido na direção da viga */
export interface BeamEndSupport {
  kind: 'pilar' | 'viga'
  /** P1, V3… */
  name: string
  /** largura do apoio na direção da viga, m */
  width: number
  /** da ponta do vão de cálculo até a face interna do apoio (para dentro do vão), m */
  face: number
  /** da ponta do vão de cálculo até a face externa do apoio (para fora do vão), m */
  back: number
}

/**
 * Ancoragem de uma ponta de barra de viga no apoio, com a verificação da
 * NBR 6118 §9.4.2 / §18.3.2.4.1 (issue #25). Comprimentos em m, áreas em m².
 */
export interface BarEndAnchorage {
  kind: 'reta' | 'g90' | 'g135' | 'g180'
  /** tipo, comprimento ou ponta vieram do editor */
  manual?: boolean
  /**
   * 'extremo' = apoio de ponta da viga · 'intermediario' = apoio interno ·
   * 'livre' = ponta em balanço · 'indefinido' = há reação, mas o apoio não foi
   * identificado
   */
  support: 'extremo' | 'intermediario' | 'livre' | 'indefinido'
  supportName?: string
  supportWidth?: number
  /** da face interna do apoio até a extremidade da barra */
  embed: number
  /** o que cabe: da face interna até a face externa menos o cobrimento */
  available?: number
  /** ponta reta do gancho e a mínima do tipo (§9.4.2.3) */
  tail: number
  tailMin: number
  /** diâmetro do pino de dobramento (Tabela 9.1) */
  pinD: number
  /** o que o gancho acrescenta ao comprimento de corte */
  hookLength: number
  /** altura ocupada pelo gancho */
  hookHeight: number
  /** lb (§9.4.2.4), α e lb,nec (§9.4.2.5) */
  lb: number
  alpha: number
  lbNec: number
  /** exigido a partir da face do apoio */
  required: number
  /** área a ancorar e área que chega ao apoio */
  asCalc: number
  asEf: number
  /** zona de boa aderência (§9.3.1) */
  goodBond: boolean
  /** cobrimento no plano normal ao do gancho, m — α = 0,7 só com ≥ 3φ */
  coverNormal: number
  /** negativa de extremidade: o comprimento desenvolvido (reto + perna) e o lb,nec sem gancho */
  developed?: number
  lbNecStraight?: number
}

/** dimensionamento completo do pilar (flexo-compressão oblíqua) */
/**
 * Pilar inclinado (issue #37). A força normal corre pelo eixo inclinado; onde
 * ela muda (um pavimento descarrega no pilar) ou termina (base e topo), a
 * componente horizontal ΔN·sen θ tem de ser equilibrada pelo pavimento ou
 * pela fundação.
 */
export interface ColumnInclination {
  /** ângulo do eixo com a vertical, graus */
  angleDeg: number
  /** afastamento do topo em planta, m, e a direção dele (graus a partir de +X) */
  run: number
  dirDeg: number
  /** comprimento real do eixo, m */
  length: number
  thrusts: ColumnThrust[]
}

export interface ColumnThrust {
  levelIndex: number
  levelName: string
  where: 'base' | 'pavimento' | 'topo'
  /** variação da força normal de cálculo no nível (compressão +), kN */
  dNd: number
  /** empuxo horizontal de cálculo = |ΔNd|·sen θ, kN */
  hd: number
  /**
   * sentido da força que o pilar aplica no pavimento: 1 = no sentido do
   * afastamento do topo (dirDeg), −1 = contrário
   */
  sense: 1 | -1
  /** armadura de tirante que resiste a Hd sozinha: Hd/fyd, m² */
  asTie: number
  combo: string
}

export interface ColumnDesignResult {
  columnId: string
  name: string
  section: ColumnSection
  /** rótulo da seção: "25x60", "ø40", "L 50x50 t20/20" */
  sectionLabel: string
  /** solicitação governante (já com e2 e momentos mínimos) */
  nd: number
  /** momento na direção de bw (gradiente ao longo de bw), kN·m */
  mdU: number
  /** momento na direção de h, kN·m */
  mdV: number
  /** ν = Nd/(Ac·fcd) do caso governante */
  nu: number
  lambdaU: number
  lambdaV: number
  needsRigorous: boolean
  as: number
  rho: number
  bars: string
  barsN: number
  barsPhi: number
  /** posições (u ao longo de bw, v ao longo de h) p/ desenho da seção, m */
  barPositions: { x: number; y: number }[]
  stirrupSpec: string
  stirrupPhi: number
  stirrupSpacing: number
  utilization: number
  governing: string
  status: 'ok' | 'atencao' | 'falha'
  notes: string[]
  /** pilar inclinado (issue #37): geometria do eixo e empuxos nos níveis */
  inclination?: ColumnInclination
  /**
   * dados p/ reverificar OUTRO arranjo de barras (editor de armaduras): seção,
   * solicitações governantes (já com 2ª ordem local e mínimos) e As mínima
   */
  check?: {
    sec: import('../nbr/nbr6118/columnDesign').ColumnSectionDef
    demands: import('../nbr/nbr6118/columnDesign').ColumnDemandPoint[]
    asMin: number
  }
  /** pilar-parede (§15.9): decomposição em lâminas e mínimos §18.5 */
  wall?: {
    length: number
    thickness: number
    laminas: number
    lambdaMax: number
    vSpec: string
    hSpec: string
    asTotal: number
    tensionEdge: boolean
  }

}

export interface SlabEdgeInfo {
  fixedEndsA: 0 | 1 | 2
  fixedEndsB: 0 | 1 | 2
}

/** punção verificada num pilar interno/borda/canto (laje lisa via grelha) */
export interface SlabGridPunchingItem {
  columnId: string
  name: string
  /** força de punção de cálculo, kN */
  fsd: number
  check: import('../nbr/nbr6118/punching').PunchingOutput
  /** armadura de punção dimensionada (studs) quando τSd1 > τRd1 */
  reinf?: import('../nbr/nbr6118/punching').PunchingReinfDesign
  /** armadura contra colapso progressivo (§19.5.4): As exigido + sugestão */
  collapse: { as: number; spec: string }
}

/** dimensionamento de laje pelo método da GRELHA (qualquer contorno) */
export interface SlabGridDesign {
  /** momentos de cálculo POR METRO (grelha × 1,4·(g+q)), kN·m/m */
  mxSpan: number
  mxSupport: number
  mySpan: number
  mySupport: number
  /** armaduras por metro, m²/m + malhas escolhidas */
  asX: number
  asXSup: number
  asY: number
  asYSup: number
  specX: string
  specXSup: string
  specY: string
  specYSup: string
  deflection: number
  deflectionLimit: number
  deflectionOk: boolean
  /** punção nos pilares internos (com a reação real da grelha) */
  punching: SlabGridPunchingItem[]
  stats: { nodes: number; members: number }
  ok: boolean
  notes: string[]
}

/** verificação das cargas concentradas/lineares sobre uma laje (issue #8) */
export interface SlabConcentratedCheck {
  /** resultante característica das cargas nesta laje, kN */
  totalG: number
  totalQ: number
  /** parcela de cada carga que atua nesta laje, kN */
  loads: { id: string; name: string; kind: 'point' | 'line' | 'area'; g: number; q: number }[]
  /** laje bidirecional: amplificação dos momentos nas direções X e Y e da flecha */
  kx?: number
  ky?: number
  kw?: number
  /** fator de carga uniforme equivalente aplicado ao dimensionamento (1 = nenhum) */
  factor: number
  /** punção sob cada carga pontual (lajes maciças, §19.5) */
  punching: {
    loadId: string
    name: string
    /** força de cálculo e área carregada */
    fsd: number
    bx: number
    by: number
    check: import('../nbr/nbr6118/punching').PunchingOutput
  }[]
  /** laje unidirecional: esforços característicos na vigota/nervura crítica */
  joist?: {
    /** adicionais das concentradas e os da carga uniforme (biapoiada), kN·m e kN */
    m: number
    v: number
    mUniform: number
    vUniform: number
    span: number
    /** a carga atravessa o painel: todas as vigotas recebem (dimensionamento amplificado) */
    spread: boolean
    /** vigotas/nervuras justapostas necessárias sob a carga (1 = a própria basta) */
    juxtaposed: number
  }
}

export interface SlabDesignResultItem {
  slabId: string
  name: string
  levelName: string
  /** vãos das faixas A (ao longo da 1ª borda) e B, m */
  spanA: number
  spanB: number
  thickness: number
  rectangular: boolean
  /** tipologia da laje */
  kind: 'macica' | 'nervurada' | 'trelicada'
  /** presente apenas p/ lajes MACIÇAS retangulares (método de Marcus) */
  design: import('../nbr/nbr6118/slabDesign').SlabDesignOutput | null
  /** presente apenas p/ lajes NERVURADAS retangulares */
  ribbedDesign: import('../nbr/nbr6118/ribbedSlab').RibbedDesignOutput | null
  /** presente quando o método de lajes é GRELHA (maciças de qualquer forma) */
  gridDesign: SlabGridDesign | null
  /** presente apenas p/ lajes TRELIÇADAS retangulares (vigota pré-fabricada) */
  latticeDesign?: import('../nbr/nbr6118/latticeSlab').LatticeDesignOutput | null
  /** vibração de piso §23.3: f1 = 18/√δ,imediata,QP ≥ 1,2·fcrit */
  vibration?: { f1: number; fcrit: number; limit: number; ok: boolean }
  /** cargas concentradas/lineares sobre a laje — ausente se não houver */
  concentrated?: SlabConcentratedCheck
  /** aberturas (furos, vãos de escada) sobre a laje — ausente se não houver */
  openings?: SlabOpeningDetail[]
  /** laje (maciça) que trabalha em balanço: borda de apoio e comprimento */
  cantilever?: import('../geometry/slabSupport').SlabCantilever & { gammaN: number }
  status: 'ok' | 'atencao' | 'falha'
  notes: string[]
}

/** abertura de uma laje e o reforço das suas bordas (issue #53) */
export interface SlabOpeningDetail {
  regionId: string
  /** nome da região que abre a laje (ESC1, F1…) */
  name: string
  /** contorno recortado pela laje, m */
  polygon: Vec2[]
  /** retângulo envolvente, m */
  box: { x0: number; x1: number; y0: number; y1: number }
  /**
   * Reforço dimensionado — só quando o método de cálculo considera a abertura
   * (grelha). `null` = o método não considera (Marcus, nervurada, treliçada):
   * a verificação é manual (NBR 6118 §13.2.5.2).
   */
  reinforcement: SlabOpeningReinforcement | null
}

/**
 * Reforço de borda e de canto de uma abertura (NBR 6118 §20.2): repõe, junto
 * às bordas, a armadura interrompida pelo vazio — metade de cada lado — e põe
 * barras a 45° nos cantos, contra a fissuração.
 */
export interface SlabOpeningReinforcement {
  /** bitola das barras de reforço, m */
  phi: number
  /** barras por borda paralela a X (repõem as barras ∥ X cortadas) */
  nAlongX: number
  /** barras por borda paralela a Y */
  nAlongY: number
  /** comprimento de ancoragem básico da bitola, m (§9.4.2.4) */
  lb: number
  /** comprimento das barras ∥ X = largura do vazio + 2·lb, m */
  lengthX: number
  /** comprimento das barras ∥ Y = altura do vazio + 2·lb, m */
  lengthY: number
  /** barras a 45° em cada canto */
  diagonalsPerCorner: number
  /** comprimento de cada barra de canto = 2·lb, m */
  diagonalLength: number
}

/** verificação de parede de alvenaria estrutural por pavimento (NBR 16868) */
export interface MasonryWallResult {
  wallId: string
  name: string
  levelName: string
  levelIndex: number
  thickness: number
  block: 'concreto' | 'ceramico'
  fpk: number
  /** carga de cálculo acumulada na base do pavimento, kN/m */
  nd: number
  lambda: number
  r: number
  nRd: number
  utilization: number
  /** fpk mínimo de prisma p/ passar, kPa */
  fpkRequired: number
  /** contraventamento ao vento (F2) — presente quando o vento está habilitado */
  wind?: {
    dir: 'X' | 'Y'
    vd: number
    md: number
    tauD: number
    fvd: number
    shearOk: boolean
    compressionOk: boolean
    needsReinf: boolean
    asTie: number
  }
  status: 'ok' | 'atencao' | 'falha'
  notes: string[]
}

export interface FoundationResultItem {
  columnId: string
  name: string
  /** carga vertical de serviço (G+Q), kN */
  nServ: number
  kind: 'sapata' | 'bloco' | 'tubulao'
  /** houve ajuste manual (editor de fundações) */
  manual?: boolean
  /** deslocamento do CG em relação ao eixo do pilar, m */
  offset?: Vec2
  /** profundidade do topo abaixo do nível da fundação, m */
  depth?: number
  /** sapata: faces inclinadas (piramidal, default) ou reta */
  footingShape?: 'reta' | 'piramidal'
  /** presente quando kind = 'sapata' */
  footing: import('../nbr/nbr6118/foundations').FootingResult | null
  /** sapata associada (2 pilares) — no pilar DONO do par */
  combined?: import('../nbr/nbr6118/combinedFooting').CombinedFootingResult & {
    partnerId: string
    partnerName: string
    L: number
  }
  /** pilar secundário de uma associada: id do pilar onde ela foi dimensionada */
  combinedWithId?: string
  /** viga alavanca (sapata de divisa) — presente quando strapToColumnId válido */
  strap?: import('../nbr/nbr6122/strapBeam').StrapBeamResult & {
    partnerId: string
    partnerName: string
    e: number
    L: number
  }
  /** presente quando kind = 'bloco' (estacas) */
  pileCap: import('../nbr/nbr6118/pileCaps').PileCapResult | null
  /** presente quando kind = 'tubulao' */
  caisson: import('../nbr/nbr6122/caisson').CaissonResult | null
  status: 'ok' | 'atencao' | 'falha'
}

export interface BeamCrackResult {
  /** momento na combinação frequente, kN·m */
  mFreq: number
  /** tensão na armadura (estádio II), kPa */
  sigmaS: number
  /** abertura característica estimada, m */
  wk: number
  /** limite por CAA (tab. 13.4), m */
  wkLimit: number
  ok: boolean
}

export interface StairDesignResultItem {
  regionId: string
  name: string
  levelName: string
  design: import('../nbr/nbr6118/stairs').StairDesignOutput
  status: 'ok' | 'atencao' | 'falha'
}

export interface TankDesignResultItem {
  regionId: string
  name: string
  levelName: string
  design: import('../nbr/nbr6118/tanks').TankDesignOutput
  status: 'ok' | 'atencao' | 'falha'
}

/** posição de armadura do muro de arrimo (quadro de ferros) */
export interface RetainingBar {
  /** N1, N2… dentro do muro */
  pos: number
  /** onde vai e para que serve */
  label: string
  /** m */
  phi: number
  /** passo, m (ausente em barras contadas, como as do dente) */
  spacing?: number
  /** quantidade no muro inteiro */
  n: number
  /** comprimento de corte de uma barra, m */
  unitLength: number
  totalLength: number
  kg: number
  /** formato: reta, em L, em U ou reta com ganchos nas duas pontas */
  shape: 'reta' | 'L' | 'U' | 'ganchos'
  /** trechos retos do formato, m */
  legs: number[]
  /** corre ao longo do muro (aparece como ponto na seção) */
  longitudinal: boolean
  /** emendas por traspasse na barra corrida */
  lap?: number
}

/** muro de arrimo dimensionado (issue #36) — por metro, com o aço do muro inteiro */
export interface RetainingWallResult {
  wallId: string
  name: string
  /** comprimento do muro em planta, m */
  length: number
  input: import('../geotech/retainingWall').RetainingWallInput
  design: import('../geotech/retainingWall').RetainingWallOutput
  bars: RetainingBar[]
  /** aço, concreto e fôrma do muro inteiro */
  steelKg: number
  concrete: number
  formwork: number
  /** comprimento de ancoragem necessário e disponível da armadura do fuste na base, m */
  anchorage: { needed: number; available: number; ok: boolean }
  status: 'ok' | 'atencao' | 'falha'
  notes: string[]
}

// ---------------------------------------------------------------------------
// incêndio (NBR 14432 + NBR 15200)
// ---------------------------------------------------------------------------

/**
 * Resultado da verificação de um elemento em situação de incêndio:
 * 'isento' = verificação dispensada (edificação isenta de TRRF);
 * 'nao-verificado' = o método não se aplica ao elemento ou faltam dados.
 */
export type FireStatus = 'atende' | 'nao-atende' | 'isento' | 'nao-verificado'

export interface FireCheckItem {
  element: string
  kind: 'viga' | 'laje' | 'pilar'
  /** dimensão relevante (bw/h/bmin), mm */
  dim: number
  /** 0 quando não há exigência (isento) */
  dimRequired: number
  /** distância do eixo da armadura à face, mm */
  c1: number
  c1Required: number
  /** TRF calculado (pilares, método analítico), min */
  trf?: number
  /** TRRF exigido deste elemento, min (0 = isento) */
  trrf: number
  status: FireStatus
  /** false só em 'nao-atende' e 'nao-verificado' */
  ok: boolean
  notes: string[]
}

export interface FireCheckResults {
  enabled: boolean
  /** como o TRRF foi definido */
  mode: 'automatico' | 'manual' | 'isento'
  /** TRRF adotado para a edificação, min (0 = isenta) */
  trrf: number
  /** TRRF da tabela para a ocupação e a altura (referência, mesmo se isenta) */
  trrfSuggested: number
  /** TRRF por grupo de elementos, quando difere do da edificação */
  trrfByKind?: { viga?: number; pilar?: number; laje?: number }
  occupancy: string
  /** descrição da ocupação, ex.: "Residencial" */
  occupancyLabel: string
  /** classe de altura da tabela, ex.: "P3 (12 < h ≤ 23 m)" */
  heightClass: string
  buildingHeight: number
  /** pavimentos com estrutura (níveis com planta) */
  stories: number
  /** área total construída, m²: a informada ou a estimada pelas lajes */
  builtArea: number
  builtAreaEstimated: boolean
  /** carga de incêndio específica informada, MJ/m² */
  fireLoad?: number
  /** norma/regulamentação, dispositivo e justificativa registrados pelo engenheiro */
  regulation?: string
  basisItem?: string
  justification?: string
  items: FireCheckItem[]
  /** quantos elementos em cada situação */
  summary: Record<FireStatus, number>
  /** nenhum elemento reprovado nem sem verificação */
  allOk: boolean
  notes: string[]
}

/** verificação de furo em viga — NBR 6118 §13.2.5 */
export interface BeamOpeningCheckItem {
  beamId: string
  beamName: string
  openingId: string
  planName: string
  levelNames: string[]
  /** posição do centro no eixo, m */
  x: number
  width: number
  height: number
  yOffset: number
  label?: string
  conditions: { id: string; label: string; ok: boolean }[]
  status: 'dispensada' | 'verificar' | 'inadequada'
  notes: string[]
}

/** molas de fundação e recalque por pilar (interação solo-estrutura) */
export interface SoilSpringItem {
  columnId: string
  name: string
  kind: 'sapata' | 'bloco' | 'tubulao'
  /** molas de translação, kN/m */
  kv: number
  kh: number
  /** molas de rotação, kN·m/rad */
  krx: number
  kry: number
  krz: number
  /** recalque estimado na combinação quase-permanente, m */
  settlementQP: number
  notes: string[]
}

export interface SoilInteractionResults {
  enabled: boolean
  items: SoilSpringItem[]
  /** recalque máximo e distorção angular máxima entre pilares vizinhos */
  maxSettlement: number
  maxDistortion: { value: number; pair: string } | null
  notes: string[]
}

/**
 * Armadura negativa de um apoio da viga (issue #42). No apoio INTERNO a
 * armadura é uma só para os dois vãos: o registro completo fica num dos lados
 * e o outro lado leva uma referência (`shared`), que não entra no quadro de
 * ferros nem no desenho — serve às verificações e ao editor.
 */
export interface BeamTopBar {
  n: number
  phi: number
  /** comprimento de corte (desenvolvido, com ganchos), m */
  length: number
  lengthAuto?: number
  manual?: boolean
  /** barra prolongada pelo vão inteiro (continuidade) */
  through?: boolean
  pos?: number
  /** perna do gancho, m (a maior das duas pontas) */
  leg?: number
  /** apoio de EXTREMIDADE: barra entra no vão e ancora no apoio com gancho
   *  (embed NEG_EDGE_EMBED p/ dentro do apoio) — não cavalga simétrica */
  edge?: boolean
  cut?: { n: number; length: number; pos?: number; x0?: number; x1?: number }
  /**
   * início e fim do trecho reto, medidos do apoio ESQUERDO deste vão, m (pode
   * ser negativo ou passar do vão: a barra entra nos vãos vizinhos). Ausentes
   * em dados antigos: o desenho cai na regra simétrica.
   */
  x0?: number
  x1?: number
  /** pernas dos ganchos nas pontas inicial e final, m (0 = ponta reta) */
  legStart?: number
  legEnd?: number
  /** emendas por traspasse quando a barra passa do comprimento comercial */
  splices?: number
  spliceLap?: number
  /** ancoragem no apoio de extremidade da viga, na ponta inicial / final (issue #25) */
  anchorStart?: BarEndAnchorage
  anchorEnd?: BarEndAnchorage
  /** referência: a barra é a da posição `pos`, detalhada em outro apoio/vão */
  shared?: boolean
  /** na referência: o lado de apoio que guarda o registro (e os ajustes) da barra */
  home?: { spanIndex: number; slot: 'negLeft' | 'negRight' }
}

/** reações características na fundação por pilar (planta de cargas) */
export interface FoundationLoadRow {
  columnId: string
  name: string
  /** posição em planta, m */
  x: number
  y: number
  /** por caso característico (G, Q, WXP, WXN, WYP, WYN): kN, kN·m */
  cases: { caseId: CaseId; fx: number; fy: number; fz: number; mx: number; my: number; mz: number }[]
  /** envoltória de Fz nas combinações ELU, kN */
  fzEluMax: number
  /** Fz de serviço (G+Q), kN */
  fzServ: number
}

export interface BeamServiceResult {
  beamId: string
  beamName: string
  spanIndex: number
  length: number
  /** flecha elástica (pórtico, EI íntegro) na combinação quase-permanente, m */
  deltaElastic: number
  /** amplificação por fissuração (Ic/Ieq de Branson) */
  crackFactor: number
  /** flecha total: elástica × fissuração × (1 + αf fluência), m */
  deltaTotal: number
  limit: number
  ok: boolean
  /** abertura de fissuras ELS-W (§17.3.3.2), combinação frequente */
  crack: BeamCrackResult | null
}

// ---------------------------------------------------------------------------
// detalhamento (preliminar) — posições e tabela de aço
// ---------------------------------------------------------------------------

export interface RebarItem {
  /** número da posição DENTRO do elemento (N1, N2… reinicia por viga/pilar) */
  pos: number
  /** m */
  phi: number
  n: number
  unitLength: number
  totalLength: number
  kg: number
  element: string
  /** id do elemento de modelagem (filtra o quadro de ferros da prancha) */
  elementId?: string
  note?: string
  /** nº de repetições do elemento (pavimentos que usam a planta) já embutido em n/kg */
  reps?: number
}

export interface BeamDetailSpan {
  beamId: string
  beamName: string
  spanIndex: number
  length: number
  section: SectionRect
  /** vão fora do plano do pavimento (issue #37): `length` é o comprimento real */
  inclined?: Pick<BeamSpanInclination, 'planLength' | 'dzStart' | 'dzEnd' | 'angleDeg'>
  /**
   * comprimentos são DESENVOLVIDOS (incluem pernas de gancho). pos = número
   * da posição no quadro de ferros; legStart/legEnd/leg = perna vertical do
   * gancho (m). splices/spliceLap = emendas por traspasse (§9.5.2) quando a
   * barra excede 12 m. cut = grupo escalonado (corte a 50% do momento).
   */
  positive: {
    n: number
    phi: number
    length: number
    /** comprimento que o detalhamento automático adotaria p/ estas barras, m */
    lengthAuto?: number
    /** n, φ ou comprimento vieram do editor */
    manual?: boolean
    pos?: number
    legStart?: number
    legEnd?: number
    splices?: number
    spliceLap?: number
    /** início e fim do trecho reto, medidos da ponta esquerda do vão, m (issue #25) */
    x0?: number
    x1?: number
    /** ancoragem de cada ponta no apoio (issue #25) */
    anchorStart?: BarEndAnchorage
    anchorEnd?: BarEndAnchorage
    /** barra única que passa por vários vãos (issue #63): 1º e último `spanIndex` */
    continuous?: { from: number; to: number }
    /** referência: a barra está gravada no vão `continuous.from` (não desenhar de novo) */
    shared?: boolean
  }
  negLeft: BeamTopBar | null
  negRight: BeamTopBar | null
  /**
   * porta-estribos (armadura de montagem) na face superior, no trecho que as
   * negativas não cobrem. Construtiva: não entra em nenhuma verificação.
   * null = a face superior já está coberta pelas negativas.
   */
  top?: {
    n: number
    phi: number
    length: number
    lengthAuto?: number
    manual?: boolean
    pos?: number
    /** início e fim da barra, medidos do apoio esquerdo do vão, m */
    x0: number
    x1: number
  } | null
  stirrup: {
    phi: number
    /** passo do trecho central (ou do vão inteiro), m */
    spacing: number
    /** total de estribos do vão */
    count: number
    unitLength: number
    pos?: number
    /** número de ramos (ausente = 2) */
    legs?: number
    /** trechos da esquerda para a direita, quando há passos diferentes */
    zones?: { length: number; spacing: number; count: number }[]
    manual?: boolean
  }
}

export interface ColumnDetailInfo {
  columnId: string
  name: string
  section: ColumnSection
  sectionLabel: string
  barsN: number
  barsPhi: number
  barPositions: { x: number; y: number }[]
  stirrupPhi: number
  stirrupSpacing: number
  /** trecho junto aos nós com passo menor (confinamento), m — ausente = passo único */
  jointLength?: number
  jointSpacing?: number
  /** armadura vinda do editor (ajuste manual) */
  manual?: boolean
  /** alturas dos tramos (diferença de cotas), m */
  storyHeights: number[]
  /**
   * pilar inclinado (issue #37): comprimento REAL de cada tramo ao longo do
   * eixo, m — é o que vale para barras, estribos e quadro de ferros.
   * Ausente = pilar vertical (igual a `storyHeights`).
   */
  storyLengths?: number[]
  /** pilar inclinado: ângulo do eixo com a vertical, graus */
  inclinationDeg?: number
  /** traspasse por tramo, m */
  lapLength: number
}

/** uma verificação da armadura ADOTADA (do programa ou editada) */
export interface RebarCheckItem {
  id: string
  /** o que foi verificado, ex.: "Flexão — positivo" */
  label: string
  ok: boolean
  /** valores comparados, ex.: "MRd = 71,2 ≥ Md = 62,5 kN·m" */
  detail: string
  /** gravidade quando não atende (padrão: falha) */
  severity?: 'falha' | 'atencao'
}

export interface BeamRebarCheck {
  beamId: string
  beamName: string
  spanIndex: number
  /** há ajuste manual neste vão */
  manual: boolean
  items: RebarCheckItem[]
  status: 'ok' | 'atencao' | 'falha'
}

export interface ColumnRebarCheck {
  columnId: string
  name: string
  manual: boolean
  items: RebarCheckItem[]
  status: 'ok' | 'atencao' | 'falha'
}

export interface SteelSummary {
  items: RebarItem[]
  byPhi: { phi: number; kg: number }[]
  totalKg: number
  /** com 10% de perdas */
  totalWithWaste: number
}

export interface DetailingResults {
  beams: BeamDetailSpan[]
  columns: ColumnDetailInfo[]
  steel: SteelSummary
  /** verificações refeitas com a armadura adotada (issue #12) */
  checks?: { beams: BeamRebarCheck[]; columns: ColumnRebarCheck[] }
}

export interface Quantities {
  concrete: { columns: number; beams: number; slabs: number; total: number } // m³
  formwork: number // m²
  steel: {
    beamsDesigned: number // kg (dimensionado)
    columnsEstimated: number // kg (taxa típica)
    slabsEstimated: number // kg (taxa típica)
    total: number
    ratePerM3: number // kg/m³ global
  }
  /** estimativa de custo (custos unitários das configurações), R$ */
  cost: {
    enabled: boolean
    concrete: number
    steel: number
    formwork: number
    total: number
    /** custo por m² de laje (área construída estrutural aproximada) */
    perSlabArea: number | null
  }
}

export interface AnalysisResults {
  model: AnalysisModel
  combos: LoadCombo[]
  /** resultados por caso fundamental, por passe de rigidez */
  cases: {
    elu: Partial<Record<CaseId, CaseResult>>
    els: Partial<Record<CaseId, CaseResult>>
  }
  /** envoltória ELU por membro (min/max de cada esforço nas estações) */
  envelopeELU: {
    N: { min: number[]; max: number[] }[]
    Vy: { min: number[]; max: number[] }[]
    Vz: { min: number[]; max: number[] }[]
    My: { min: number[]; max: number[] }[]
    Mz: { min: number[]; max: number[] }[]
    T: { min: number[]; max: number[] }[]
  }
  stability: StabilityResults
  /** análise modal (períodos/formas nos mestres do diafragma) — null sem diafragma */
  modal: import('./modal').ModalResults | null
  /** verificação sísmica NBR 15421 (forças equivalentes) — null se desabilitada */
  seismic: import('./seismic').SeismicResults | null
  beamDesign: BeamSpanDesign[]
  columnDesign: ColumnDesignResult[]
  slabDesign: SlabDesignResultItem[]
  foundations: FoundationResultItem[]
  /** alvenaria estrutural (NBR 16868) — Fase 1: compressão por pavimento */
  masonry: MasonryWallResult[]
  beamService: BeamServiceResult[]
  stairDesign: StairDesignResultItem[]
  tankDesign: TankDesignResultItem[]
  /** muros de arrimo (elementos isolados) — ausente em resultados antigos */
  retainingWalls?: RetainingWallResult[]
  fire: FireCheckResults
  detailing: DetailingResults
  quantities: Quantities
  /** verificação de furos em vigas (§13.2.5) */
  beamOpenings: BeamOpeningCheckItem[]
  /** interação solo-estrutura (molas e recalques) */
  soilInteraction: SoilInteractionResults
  /** planta de cargas — reações características por pilar */
  foundationLoads: FoundationLoadRow[]
  /** sapatas vizinhas em cotas diferentes (NBR 6122 §7.7 — aclive/declive) */
  foundationAdjacency: import('../nbr/nbr6122/adjacentFootings').AdjacentFootingIssue[]
  /** log de avisos da geração do modelo + análise */
  warnings: string[]
  /** duração da análise, ms */
  elapsedMs: number
}
