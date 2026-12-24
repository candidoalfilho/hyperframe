/**
 * HyperFrame — modelo de dados do edifício.
 *
 * UNIDADES INTERNAS (SI):
 *  - comprimento: m
 *  - força: kN
 *  - momento: kN·m
 *  - tensão / módulo E: kPa (kN/m²)  →  1 MPa = 1000 kPa
 *  - carga linear: kN/m · carga de área: kN/m²
 *  - peso específico: kN/m³
 * A UI converte para cm / MPa apenas na borda (inputs e labels).
 */

import type { RebarSettings } from './rebarSettings'

export interface Vec2 {
  x: number
  y: number
}

// ---------------------------------------------------------------------------
// Grelha de eixos (como em plantas de forma: eixos verticais A,B,C… em x
// e horizontais 1,2,3… em y)
// ---------------------------------------------------------------------------

export interface GridAxis {
  id: string
  label: string
  /** posição do eixo, m (x para eixos verticais, y para horizontais) */
  pos: number
}

export interface Grid {
  /** eixos verticais (constantes em x), rotulados A, B, C… */
  xAxes: GridAxis[]
  /** eixos horizontais (constantes em y), rotulados 1, 2, 3… */
  yAxes: GridAxis[]
}

// ---------------------------------------------------------------------------
// Níveis e plantas
// ---------------------------------------------------------------------------

export interface Level {
  id: string
  name: string
  /** cota do plano estrutural (topo do pavimento), m */
  elevation: number
  /** planta de forma usada neste nível (null = sem vigas/lajes, ex.: fundação) */
  planId: string | null
}

/** Seção retangular. bw = largura (base), h = altura (na direção de maior inércia p/ vigas). Em m. */
export interface SectionRect {
  bw: number
  h: number
}

/** Seção circular de pilar (diâmetro, m) */
export interface SectionCircle {
  shape: 'circle'
  d: number
}

/**
 * Seção em L: caixa envolvente b×h com abas de espessura tb (aba vertical,
 * ao longo de b) e th (aba horizontal, ao longo de h). Em m.
 */
export interface SectionLShape {
  shape: 'L'
  b: number
  h: number
  tb: number
  th: number
}

/** Seção de pilar: retangular (shape ausente em arquivos antigos), circular ou em L */
export type ColumnSection = ({ shape?: 'rect' } & SectionRect) | SectionCircle | SectionLShape

export interface Column {
  id: string
  /** P1, P2… */
  name: string
  /** posição do CENTRÓIDE da seção em planta, m — no pilar inclinado, a da BASE */
  pos: Vec2
  /**
   * pilar inclinado (issue #37): deslocamento em planta do TOPO em relação à
   * base, m. O eixo é uma reta da base ao topo. Ausente = vertical.
   * Ver `model/columnAxis.ts`.
   */
  topOffset?: Vec2
  section: ColumnSection
  /**
   * 0   → dimensão `h` da seção ao longo do eixo global X
   * 90  → dimensão `h` ao longo do eixo global Y
   * 180/270 → idem, invertidos (relevante p/ seções em L)
   */
  rotationDeg: 0 | 90 | 180 | 270
  /** ponto da seção que fica parado ao mudar a seção ou a rotação (issue #63); ausente = centro */
  fixedPoint?: DimColumnAnchor
  /** nível da base (normalmente a fundação) */
  baseLevelId: string
  /** nível do topo (normalmente o último pavimento) */
  topLevelId: string
  /** consolos (§22.5) pendurados no pilar */
  corbels?: CorbelDef[]
}

/** consolo curto no pilar: geometria + carga de cálculo (§22.5) */
export interface CorbelDef {
  id: string
  /** nível do topo do consolo */
  levelId: string
  /** face: 0 = +X, 90 = +Y, 180 = −X, 270 = −Y */
  rotationDeg: 0 | 90 | 180 | 270
  /** largura, m */
  bw: number
  /** altura útil na raiz, m */
  d: number
  /** distância da carga à face do pilar, m */
  a: number
  /** carga vertical de CÁLCULO, kN */
  fd: number
  hd?: number
  /** altura da PONTA (perfil trapezoidal); ausente = 0,5·(d+5cm), ≥ h/2 §22.5 */
  tipH?: number
}

/**
 * Furo/abertura que atravessa a viga na direção da largura —
 * verificação de dispensa pela NBR 6118 §13.2.5.2.
 */
export interface BeamOpening {
  id: string
  /** posição do CENTRO do furo ao longo do eixo da viga (desde o 1º vértice), m */
  x: number
  /** comprimento do furo ao longo do eixo, m */
  width: number
  /** altura do furo, m */
  height: number
  /** desvio do centro do furo em relação ao meio da altura da viga (+ p/ cima), m */
  yOffset: number
  label?: string
}

export interface Beam {
  id: string
  /** V1, V2… */
  name: string
  /** polilinha (≥ 2 vértices), m. Cada trecho entre apoios vira um vão na análise. */
  path: Vec2[]
  section: SectionRect
  /**
   * Seção por trecho da polilinha (mesmo índice dos segmentos; null/ausente =
   * usa `section`). Mudança de seção corta o vão de dimensionamento no ponto.
   */
  segmentSections?: (SectionRect | null)[]
  /** furos que atravessam a alma (NBR 6118 §13.2.5) */
  openings?: BeamOpening[]
  /**
   * Deslocamento do eixo da seção em relação à linha de lançamento, m
   * (positivo = à esquerda de quem percorre o traçado). Serve para alinhar a
   * face da viga à face do pilar (issue #42): as ligações continuam na linha
   * de lançamento e a análise leva a excentricidade por braço rígido.
   */
  offset?: number
  /**
   * VIGA INCLINADA (issue #37): desnível de cada vértice em relação ao
   * pavimento, m (positivo = acima), no mesmo índice de `path`. Entre dois
   * vértices a viga é uma reta no espaço. Ausente ou tudo zero = viga no plano
   * do pavimento.
   */
  dz?: number[]
}

/**
 * Laje nervurada moldada in loco (NBR 6118 §13.2.4.2). A espessura da laje
 * (`Slab.thickness`) é a altura TOTAL (capa + nervura).
 */
/**
 * Vigota treliçada + enchimento de laje pré-fabricada (NBR 14859). Quando
 * presente em `RibbedParams.lattice`, a laje é TRELIÇADA unidirecional e os
 * campos geométricos da nervura são derivados daqui (ver `latticeRibbed`):
 * bw = bv − 2·ah · intereixo = be + bv · H = he + capa.
 */
export interface LatticeParams {
  /** designação da armação treliçada (NBR 14859-3), ex.: 'TR 12645' */
  truss: string
  /** altura da treliça, m */
  trussHeight: number
  /** φ do banzo superior (1 fio), das diagonais (2 sinusoides) e do banzo inferior (2 fios), m */
  phiTop: number
  phiDiag: number
  phiBottom: number
  /** sapata de concreto da vigota: largura bv × altura hv, m */
  baseWidth: number
  baseHeight: number
  /** elemento de enchimento (NBR 14859-2) */
  filler: 'ceramico' | 'eps' | 'concreto'
  /** altura he do enchimento e largura livre be entre sapatas, m */
  fillerHeight: number
  fillerWidth: number
  /** apoio (aba) do enchimento sobre a sapata ah, m */
  fillerLedge: number
  /** tela soldada da capa (armadura de distribuição), ex.: 'Q-61' */
  mesh: string
  /** armadura adicional positiva por vigota; ausente = escolha automática */
  extraBars?: { n: number; phi: number }
  /** continuidade sobre os apoios com laje vizinha (ausente/false = biapoiada) */
  continuous?: boolean
  /** nº de nervuras transversais de travamento; ausente = automático pelo vão */
  bracingRibs?: number
  /** largura da nervura de travamento, m (ausente = 10 cm) */
  bracingRibWidth?: number
}

export interface RibbedParams {
  /** direções das nervuras: bidirecional ou unidirecional */
  dirs: 'xy' | 'x' | 'y'
  /** largura da nervura (bw), m */
  ribWidth: number
  /** espaçamento entre EIXOS de nervuras, m */
  spacing: number
  /** espessura da capa (mesa), m */
  topping: number
  /** peso específico do enchimento entre nervuras, kN/m³ (0 = forma removível/vazio) */
  fillerWeight: number
  label?: string
  /** laje TRELIÇADA (vigota pré-fabricada) — ausente = nervurada moldada in loco */
  lattice?: LatticeParams
}

export interface Slab {
  id: string
  /** L1, L2… */
  name: string
  /** polígono fechado (sem repetir o 1º ponto), sentido anti-horário, m */
  polygon: Vec2[]
  /** espessura (altura total), m */
  thickness: number
  /** revestimento + contrapiso etc. (permanente g2), kN/m² */
  finishLoad: number
  /** sobrecarga de utilização (variável q), kN/m² — NBR 6120 */
  liveLoad: number
  /** rótulo do preset de uso (ex.: "Residencial — dormitórios") */
  liveLoadLabel?: string
  /** laje nervurada (ausente = maciça) */
  ribbed?: RibbedParams
}

/**
 * Carga linear permanente sobre uma viga (alvenaria etc.), kN/m.
 * `x0`/`x1` (m, medidos ao longo do eixo desde o 1º vértice) limitam a carga a
 * um trecho; ausentes = viga inteira.
 */
export interface WallLoad {
  id: string
  beamId: string
  w: number
  x0?: number
  x1?: number
  label?: string
  /** composição da parede que gerou `w` (memória de cálculo); ausente = w informado direto */
  calc?: WallLoadCalc
}

/** Parâmetros da parede de alvenaria p/ compor a carga linear (NBR 6120) */
export interface WallLoadCalc {
  /** altura da parede apoiada na viga, m */
  height: number
  /** espessura do bloco (sem revestimento), m */
  thickness: number
  /** tipo de bloco (rótulo do preset ou "Personalizado") */
  block: string
  /** peso específico aparente da alvenaria (bloco + juntas), kN/m³ */
  unitWeight: number
  /** espessura do revestimento POR FACE, m, e nº de faces revestidas (0–2) */
  coatingThickness: number
  coatingFaces: number
  /** peso específico do revestimento, kN/m³ */
  coatingUnitWeight: number
  /** área total de aberturas (portas e janelas) descontada, m² */
  openingsArea: number
}

/** Geometria do lance p/ dimensionamento da escada (região kind 'escada') */
export interface StairParams {
  /** espessura da laje do lance (mísula/waist), m */
  waist: number
  /** espelho do degrau, m */
  riser: number
  /** piso (passo) do degrau, m */
  tread: number
  /** revestimento sobre a escada, kN/m² */
  finish: number
  /** vão do lance entre apoios, m (0/ausente = automático: maior lado do retângulo envolvente) */
  span?: number
  /** inverte o sentido de subida do lance (visualização 3D) */
  reverse?: boolean
  /** abre furo na laje deste pavimento sob a escada (default: true) */
  opening?: boolean
  /** tipologia: lance reto (default), L ou U com patamar */
  kind?: 'reto' | 'L' | 'U'
  /** profundidade do patamar (L/U), m */
  landingDepth?: number
}

/** Geometria p/ dimensionamento de reservatório retangular apoiado (kind 'reservatorio') */
export interface TankParams {
  /** lâmina d'água máxima, m */
  waterHeight: number
  /** espessura das paredes, m */
  wallThickness: number
  /** espessura da laje de fundo, m */
  bottomThickness: number
  /** espessura da tampa, m */
  topThickness: number
}

/**
 * Região sobre lajes: carga adicional (escada, reservatório/caixa d'água,
 * equipamento…) ou FURO/abertura (shaft, elevador — remove a laje na área).
 * Cargas são distribuídas às lajes sobrepostas proporcionalmente à área de
 * interseção; furos descontam peso próprio/revestimento/sobrecarga da laje.
 * Escadas abrem furo na laje do próprio pavimento por padrão (stair.opening)
 * e também são dimensionadas como elementos próprios (stair/tank).
 */
export interface LoadRegion {
  id: string
  name: string
  kind: 'escada' | 'reservatorio' | 'generica' | 'furo'
  polygon: Vec2[]
  /** permanente adicional, kN/m² */
  g: number
  /** variável adicional, kN/m² */
  q: number
  label?: string
  /** parâmetros do lance (apenas kind 'escada'; ausente = defaults) */
  stair?: StairParams
  /** parâmetros do reservatório (apenas kind 'reservatorio'; ausente = defaults) */
  tank?: TankParams
}

/** parede de ALVENARIA ESTRUTURAL (NBR 16868) — polilinha em planta */
export interface MasonryWall {
  id: string
  /** PAR1, PAR2… */
  name: string
  path: Vec2[]
  /** espessura do bloco, m (0,14 | 0,19) */
  thickness: number
  block: 'concreto' | 'ceramico'
  /** fpk de prisma especificado (área bruta), kPa */
  fpk: number
  /** aberturas: centro x + largura; peitoril > 0 = janela (com altura), m */
  openings?: { x: number; width: number; sill?: number; height?: number }[]
}

/**
 * MURO DE ARRIMO à flexão (issue #36): perfil em L ou T invertido lançado em
 * planta pelo eixo do fuste. É um elemento isolado — não entra no pórtico; o
 * dimensionamento é por metro de muro (geotech/retainingWall.ts).
 */
export interface RetainingWall {
  id: string
  /** MA1, MA2… */
  name: string
  /** eixo do fuste em planta, m */
  path: Vec2[]
  /** lado do terrapleno em relação ao sentido do traçado */
  soilSide: 'left' | 'right'
  /** cota do topo da base (pé do fuste), m */
  elevation: number
  /** altura do fuste acima da base = altura de terra contida, m */
  height: number
  /** espessura do fuste, m */
  stemT: number
  /** largura total da base, m */
  baseB: number
  /** comprimento da ponta (lado oposto ao terrapleno), m */
  toe: number
  /** altura da base, m */
  baseH: number
  /**
   * dente de ancoragem sob a base: altura, largura e posição da face da frente
   * a partir da extremidade da ponta (ausente = alinhado à face externa do fuste)
   */
  key?: { depth: number; width: number; x?: number }
  /** terra na frente do muro, acima do topo da base, m */
  frontFill?: number
  /** terrapleno: peso específico natural e saturado, kN/m³ */
  gammaSoil: number
  gammaSat?: number
  /** ângulo de atrito do terrapleno, graus */
  phiDeg: number
  /** inclinação do terrapleno, graus (ausente = horizontal) */
  betaDeg?: number
  /** sobrecarga no terrapleno, kN/m² */
  q: number
  /** empuxo ativo (padrão) ou em repouso (muro que não pode se deslocar) */
  state?: 'ativo' | 'repouso'
  /** nível d'água atrás do muro acima da face inferior da base, m (ausente/0 = drenado) */
  waterHeight?: number
  /** solo de apoio: ângulo de atrito (ausente = o do terrapleno), graus */
  phiBaseDeg?: number
  /** atrito base–solo, tan δ (ausente = tan φ do solo de apoio: base concretada contra o solo) */
  mu?: number
  /** tensão admissível do solo de apoio, kPa (ausente = a do projeto) */
  sigmaAdm?: number
  /** empuxo passivo na frente: não conta (padrão), só no dente ou na altura toda */
  passive?: 'nao' | 'dente' | 'total'
  /** divisor do empuxo passivo (ausente = 2) */
  passiveReduction?: number
  /** fatores de segurança mínimos (ausentes = 2,0 e 1,5 — NBR 11682) */
  fsOverturnMin?: number
  fsSlidingMin?: number
  /** cobrimento, m (ausente = o de viga da classe de agressividade, mínimo 3 cm) */
  cover?: number
}

/**
 * Carga concentrada ou linear aplicada SOBRE A LAJE (issue #8): equipamento,
 * pé de reservatório, parede apoiada na laje. A laje a que pertence é a que
 * contém o ponto (uma linha que cruza duas lajes é repartida entre elas).
 */
export interface SlabLoad {
  id: string
  name: string
  /** pontual, linear ou distribuída numa região da laje (`polygon`) */
  kind: 'point' | 'line' | 'area'
  /** ponto de aplicação (pontual), início da linha ou 1º vértice da região */
  a: Vec2
  /** fim da linha (kind 'line') */
  b?: Vec2
  /** contorno da região carregada (kind 'area'), ≥ 3 vértices, m */
  polygon?: Vec2[]
  /** permanente: kN (pontual), kN/m (linear) ou kN/m² (área) */
  g: number
  /** variável: kN (pontual), kN/m (linear) ou kN/m² (área) */
  q: number
  /** área carregada da carga pontual, lados em X e Y, m (padrão 0,20 × 0,20) */
  size?: { bx: number; by: number }
  label?: string
  /** composição da parede (linear): quando presente, g vem de wallLoadFromCalc */
  calc?: WallLoadCalc
}

export interface FloorPlan {
  id: string
  name: string
  beams: Beam[]
  slabs: Slab[]
  wallLoads: WallLoad[]
  loadRegions: LoadRegion[]
  /** cargas concentradas e lineares sobre as lajes (ausente = nenhuma) */
  slabLoads?: SlabLoad[]
  /** paredes de alvenaria estrutural (NBR 16868) */
  masonryWalls?: MasonryWall[]
  /** cotas permanentes do usuário (anotação: não entram na análise) */
  dimensions?: Dimension[]
}

// ---------------------------------------------------------------------------
// Cotas permanentes (issue #10)
// ---------------------------------------------------------------------------

/** ponto da seção do pilar: centro, meio de uma face ou canto (n = +Y, e = +X) */
export type DimColumnAnchor = 'c' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'

/**
 * Referência de um ponto de cota a um elemento do modelo: enquanto ela existir,
 * o ponto acompanha o elemento (pilar movido, seção alterada, eixo deslocado).
 */
export type DimRef =
  | { kind: 'column'; id: string; at: DimColumnAnchor }
  /** vértice do eixo da viga (índice em `path`) */
  | { kind: 'beam'; id: string; vertex: number }
  /** eixo(s) da grelha: os dois = interseção; um só = ponto livre sobre o eixo */
  | { kind: 'grid'; x?: string; y?: string }

export interface DimPoint {
  /** posição atual em planta, m — atualizada a partir de `ref` a cada edição do modelo */
  p: Vec2
  /** ausente = ponto livre (cota usada só como anotação) */
  ref?: DimRef
}

/** finalidade da cota: locação de eixos, dimensão de elementos ou medida geral */
export type DimCategory = 'locacao' | 'dimensao' | 'geral'

export interface Dimension {
  id: string
  /** Cota 1, Cota 2… */
  name: string
  /** direção medida: horizontal (Δx), vertical (Δy) ou alinhada aos pontos extremos */
  dir: 'h' | 'v' | 'aligned'
  /** em cadeia (trechos sucessivos) ou acumulada a partir do 1º ponto */
  form: 'chain' | 'baseline'
  /** 2 pontos = cota simples; mais = cadeia/acumulada */
  points: DimPoint[]
  /**
   * afastamento da linha de cota em relação ao 1º ponto, medido na normal da
   * direção (h: +Y · v: −X · alinhada: 90° anti-horário), m
   */
  offset: number
  /** cadeia: linha extra, mais afastada, com a dimensão total */
  total?: boolean
  category?: DimCategory
  /** oculta: fica no projeto, mas não aparece no editor nem nas pranchas */
  hidden?: boolean
}

// ---------------------------------------------------------------------------
// Pranchas compostas (issue #23): vários desenhos numa folha
// ---------------------------------------------------------------------------

/** desenho que pode entrar numa prancha (os mesmos da aba Pranchas + tabelas) */
export type SheetSource =
  | { kind: 'forma'; planId: string }
  | { kind: 'lajes'; planId: string }
  | { kind: 'corte'; dir: 'x' | 'y'; axisId: string }
  | { kind: 'cargas' }
  | { kind: 'fundacoes' }
  | { kind: 'fundacoes-det' }
  | { kind: 'viga'; beamId: string }
  | { kind: 'pilares' }
  | { kind: 'pilar-elev'; columnId: string }
  | { kind: 'alv-elev'; wallId: string }
  /** muro de arrimo: seção com armaduras, diagramas e quadro de ferros */
  | { kind: 'muro'; wallId: string }
  /** tabela-resumo de aço por bitola */
  | { kind: 'aco' }
  /** tabela de quantitativos (concreto, fôrma, aço) */
  | { kind: 'quantitativos' }

/** um desenho posicionado na folha */
export interface SheetItem {
  id: string
  source: SheetSource
  /** canto inferior esquerdo do desenho no papel, m */
  x: number
  y: number
  /** escala 1:N — própria de cada desenho */
  scale: number
  /** girado 90° no sentido anti-horário */
  rotation?: 0 | 90
}

export type SheetFormatId = 'A0' | 'A1' | 'A2' | 'A3' | 'A4'

/** prancha composta: formato da folha e os desenhos com posição e escala */
export interface SheetLayout {
  id: string
  /** identificação, ex.: "Prancha 01 — formas" */
  name: string
  format: SheetFormatId
  items: SheetItem[]
  revision?: string
}

/** estilo das cotas do projeto (editor, pranchas e exportação) */
export interface DimStyle {
  unit: 'cm' | 'm' | 'mm'
  /** casas decimais (cm e mm: zeros finais são omitidos) */
  decimals: number
  /** altura do texto no desenho, m (na escala da planta) */
  textHeight: number
  /** símbolo de extremidade: traço a 45°, seta ou ponto */
  terminator: 'tick' | 'arrow' | 'dot'
}

/** entidade de underlay importada de DXF (coordenadas já em m, após escala) */
export interface UnderlayEntity {
  type: 'line' | 'polyline' | 'circle' | 'arc' | 'text'
  x1?: number
  y1?: number
  x2?: number
  y2?: number
  points?: Vec2[]
  closed?: boolean
  cx?: number
  cy?: number
  r?: number
  /** ângulos do arco, graus */
  a1?: number
  a2?: number
  x?: number
  y?: number
  text?: string
  height?: number
  rotation?: number
  layer?: string
}

export interface DxfUnderlay {
  entities: UnderlayEntity[]
  /** fator aplicado sobre as coordenadas do arquivo (ex.: 0,01 p/ desenho em cm) */
  scale: number
  offset: Vec2
  visible: boolean
  opacity: number
  fileName?: string
}

// ---------------------------------------------------------------------------
// Materiais e parâmetros normativos
// ---------------------------------------------------------------------------

export type Aggregate = 'basalto' | 'granito' | 'calcario' | 'arenito'

export interface ConcreteMaterial {
  /** resistência característica, kPa (ex.: C30 → 30000) */
  fck: number
  aggregate: Aggregate
  gammaC: number
}

export interface SteelMaterial {
  /** kPa (CA-50 → 500000) */
  fyk: number
  gammaS: number
  /** módulo de elasticidade do aço, kPa (210e6) */
  Es: number
}

/** Classe de agressividade ambiental — NBR 6118 tabela 6.1 */
export type CAA = 'I' | 'II' | 'III' | 'IV'

export type WindCategory = 1 | 2 | 3 | 4 | 5
export type WindClass = 'A' | 'B' | 'C'

/** Parâmetros sísmicos — NBR 15421:2023 */
export interface SeismicParams {
  enabled: boolean
  /** zona sísmica (tab. 1); ag adotado = valor superior da faixa */
  zone: 0 | 1 | 2 | 3 | 4
  /** ag do mapa em fração de g (sobrepõe o valor da zona, p.ex. 0,075) */
  agOverride?: number
  /** classe do terreno (§6.2, tab. 2) */
  soilClass: 'A' | 'B' | 'C' | 'D' | 'E'
  /** categoria de utilização (§7): 1 geral, 2 ocupação especial, 3 essencial */
  category: 1 | 2 | 3
  /** sistema sismorresistente (tab. 6) → R, Ω0, Cd */
  system:
    | 'portico-concreto-usual'
    | 'portico-concreto-intermediario'
    | 'pilar-parede-usual'
    | 'dual-usual'
    | 'dual-intermediario'
    | 'pendulo-invertido'
  /** fração da carga acidental no peso sísmico W (0,25 p/ depósitos; §8.2) */
  liveFraction: number
  /**
   * método de análise (§9 forças equivalentes | §10 espectral com SRSS e
   * regra 0,85·H). Ausente = 'equivalente'.
   */
  method?: 'equivalente' | 'espectral'
}

export interface WindParams {
  enabled: boolean
  /** velocidade básica V0, m/s (isopletas NBR 6123) */
  v0: number
  /** fator topográfico */
  s1: number
  /** categoria de rugosidade do terreno (I a V) */
  category: WindCategory
  /** classe da edificação (A ≤20 m, B 20–50 m, C >50 m — maior dimensão frontal) */
  windClass: WindClass
  /** grupo estatístico para S3 (2 = residencial/comercial → 1,00) */
  s3Group: 1 | 2 | 3 | 4 | 5
  /** override manual do coeficiente de arrasto por direção (senão estimado da Fig. 4) */
  caOverride?: { x?: number; y?: number }
}

export interface SoilParams {
  /** tensão admissível do solo, kPa (orientativo — exige sondagem SPT) */
  sigmaAdm: number
  label: string
}

/** Tipos de solo p/ correlações com SPT (Teixeira & Godoy; Aoki–Velloso) */
export type SoilKind =
  | 'areia'
  | 'areia-siltosa'
  | 'areia-argilosa'
  | 'silte-arenoso'
  | 'silte'
  | 'silte-argiloso'
  | 'argila-arenosa'
  | 'argila-siltosa'
  | 'argila'

/** Camada do perfil de sondagem (a partir da cota de apoio das fundações) */
export interface SoilLayerSPT {
  /** espessura da camada, m */
  thickness: number
  soil: SoilKind
  /** NSPT médio da camada */
  nspt: number
  label?: string
}

/**
 * Interação solo-estrutura: sondagem SPT → molas de apoio (CRV/CRH) nas bases
 * dos pilares e estimativa de recalques. Métodos: recalque elástico com
 * Es = α·K·NSPT (Teixeira & Godoy) p/ sapatas; Aoki–Velloso p/ estacas.
 */
export interface SoilInteractionParams {
  enabled: boolean
  /** camadas a partir da cota de apoio das fundações */
  layers: SoilLayerSPT[]
  /** profundidade do nível d'água abaixo da cota de apoio, m (null = não encontrado) */
  waterDepth: number | null
  /** CRH = chFactor·CRV quando não há ensaio específico (prática usual 0,5) */
  chFactor: number
  /** coeficiente de Poisson do solo (recalque elástico) */
  poisson: number
}

/** Custos unitários p/ estimativa (R$) */
export interface CostParams {
  enabled: boolean
  /** concreto lançado, R$/m³ */
  concretePerM3: number
  /** aço CA-50 cortado/dobrado/montado, R$/kg */
  steelPerKg: number
  /** fôrma (material + mão de obra), R$/m² */
  formworkPerM2: number
}

/** Tempo requerido de resistência ao fogo, min (NBR 14432) */
export type TRRF = 30 | 60 | 90 | 120 | 180

/**
 * Ocupação para a tabela de TRRF: grupos A a H (todas as divisões usuais do
 * grupo) e as divisões de indústria (I) e depósito (J), que têm tempos próprios.
 */
export type OccupancyGroup =
  | 'A'
  | 'B'
  | 'C'
  | 'D'
  | 'E'
  | 'F'
  | 'G'
  | 'H'
  | 'I-1'
  | 'I-2'
  | 'I-3'
  | 'J-1'
  | 'J-2'
  | 'J-3'
  | 'J-4'

export interface FireParams {
  enabled: boolean
  /** TRRF informado (min) ou 'auto' — o da tabela, conforme ocupação e altura */
  trrf: TRRF | 'auto'
  occupancy: OccupancyGroup
  /**
   * Edificação dispensada de TRRF por enquadramento em hipótese de isenção
   * (NBR 14432, IT/NT do Corpo de Bombeiros). É uma DECLARAÇÃO do responsável
   * técnico: o programa não decide a isenção, registra-a no memorial.
   */
  exempt?: boolean
  /** norma ou regulamentação adotada, ex.: "ABNT NBR 14432:2001", "NT 08/2026 — CBMMS" */
  regulation?: string
  /** dispositivo que fundamenta a isenção ou a redução, ex.: "Anexo A, item A.2.3.1" */
  basisItem?: string
  /** justificativa técnica da isenção ou do TRRF informado à mão */
  justification?: string
  /** área total construída, m² (ausente = estimada pelas lajes) */
  builtArea?: number
  /** carga de incêndio específica, MJ/m² */
  fireLoad?: number
  /** TRRF próprio por grupo de elementos (ausente = o da edificação) */
  byKind?: { viga?: TRRF; pilar?: TRRF; laje?: TRRF }
}

/** Tipo executivo da estaca (fatores F1/F2 de Aoki–Velloso) */
export type PileKind = 'pre-moldada' | 'escavada' | 'helice' | 'franki' | 'raiz' | 'metalica'

export interface FoundationParams {
  type: 'sapata' | 'estacas' | 'tubulao'
  /** RADIER sob todo o edifício (substitui as fundações diretas na exibição) */
  raft?: { thickness: number; overhang: number }
  /** carga admissível geotécnica por estaca, kN (orientativo — exige laudo) */
  pileCapacity: number
  /** diâmetro da estaca, m */
  pileDiameter: number
  /** espaçamento entre eixos = fator × diâmetro (≥2,5 pré-moldada, ≥3 moldada in loco) */
  pileSpacingFactor: number
  pileLabel: string
  /** tipo executivo (Aoki–Velloso; usado na interação solo-estrutura) */
  pileKind?: PileKind
  /** comprimento da estaca/tubulão, m (capacidade, mola vertical e volume) */
  pileLength?: number
  /** tubulão: tensão admissível no concreto do fuste (não armado), kPa — usual 5 MPa */
  caissonSigmaConcrete?: number
}

export interface ProjectSettings {
  concrete: ConcreteMaterial
  steel: SteelMaterial
  caa: CAA
  wind: WindParams
  /** análise sísmica NBR 15421 (opcional; ausente = desabilitada) */
  seismic?: SeismicParams
  soil: SoilParams
  /** interação solo-estrutura (molas de fundação + recalques) */
  soilInteraction: SoilInteractionParams
  /** custos unitários p/ estimativa nos quantitativos */
  costs: CostParams
  /** fundação: sapatas diretas ou blocos sobre estacas */
  foundation: FoundationParams
  /** verificação em situação de incêndio (NBR 14432 + NBR 15200) */
  fire: FireParams
  /**
   * Não-linearidade física aproximada p/ análise global ELU — NBR 6118 §15.7.3:
   * vigas 0,4·EI, pilares 0,8·EI
   */
  stiffnessReduction: { beams: number; columns: number }
  /** redutor de rigidez à torção das vigas (torção de compatibilidade) */
  torsionFactor: number
  /**
   * Trechos rígidos longitudinais nos nós viga–pilar (§14.6.2.1, fig. 14.1): o
   * trecho flexível da viga começa a 0,3·h da face do apoio, i.e. o vão de
   * cálculo é ℓ0 + a1 + a2 com a = min(t/2; 0,3·h) (§14.6.2.4). Ausente/false =
   * vão eixo a eixo. A excentricidade TRANSVERSAL viga–pilar é sempre
   * considerada (braço rígido), independente desta opção.
   */
  rigidEndZones?: boolean
  /**
   * redistribuição de momentos negativos das vigas (§14.6.4.3): δ ∈ [0,75; 1].
   * 1 (ou ausente) = sem redistribuição. Nós móveis: usar δ ≥ 0,90.
   */
  momentRedistribution?: number
  /**
   * Estribos das vigas (issue #38): 'uniforme' (ou ausente) = um passo só no
   * vão, o da seção mais solicitada; 'faixas' = o vão é dividido em faixas e
   * cada uma é dimensionada com os esforços do seu trecho.
   */
  stirrupLayout?: 'uniforme' | 'faixas'
  /** faixa de bitolas, estribos e comprimento de barra (issue #63); ausente = padrão */
  rebar?: RebarSettings
  considerSelfWeight: boolean
  /** peso específico do concreto armado, kN/m³ */
  concreteUnitWeight: number
  /** ψ0, ψ1, ψ2 da sobrecarga (NBR 6118 tab. 11.2) */
  psiLive: { psi0: number; psi1: number; psi2: number }
  /** ψ0, ψ1, ψ2 do vento */
  psiWind: { psi0: number; psi1: number; psi2: number }
  /** desaprumo global (NBR 6118 §11.3.3.4.1) combinado ao vento pela regra da norma */
  notionalImperfections: boolean
  /** majoração 0,95·γz dos esforços horizontais ELU quando 1,1 < γz ≤ 1,3 (§15.7.2) */
  secondOrderGammaZ: boolean
  /**
   * Método de análise/dimensionamento de lajes maciças:
   * 'marcus' (quinhões a 45° + Marcus) ou 'grelha' (analogia de grelha —
   * suporta lajes não retangulares, furos e LAJES LISAS com pilar interno).
   */
  slabMethod: 'marcus' | 'grelha'
  /**
   * Vigas no nível da fundação (baldrames) sobre apoio elástico de Winkler.
   * ks em kN/m³; 0/ausente = estimado da sondagem (Es médio).
   */
  groundBeamKs?: number
}

// ---------------------------------------------------------------------------
// Projeto
// ---------------------------------------------------------------------------

export interface Project {
  schemaVersion: 1
  id: string
  name: string
  author?: string
  city?: string
  /** cliente/proprietário (carimbo das pranchas) */
  client?: string
  /** endereço da obra (carimbo das pranchas) */
  address?: string
  createdAt: string
  grid: Grid
  /** ordenados por elevação crescente; levels[0] = fundação (planId null) */
  levels: Level[]
  plans: FloorPlan[]
  /** pilares em escopo de edifício (contínuos da base ao topo) */
  columns: Column[]
  settings: ProjectSettings
  underlay?: DxfUnderlay | null
  notes?: string
  /** ajustes manuais do editor de armaduras (por vão de viga) */
  rebarOverrides?: RebarOverride[]
  /** ajustes manuais das armaduras dos pilares */
  columnRebarOverrides?: ColumnRebarOverride[]
  /**
   * mostra a solução do programa sem apagar os ajustes: enquanto ligado, o
   * detalhamento ignora `rebarOverrides` e `columnRebarOverrides`
   */
  rebarOverridesOff?: boolean
  /** ajustes manuais das fundações (por pilar — editor de fundações) */
  foundationOverrides?: FoundationOverride[]
  /** muros de arrimo (elementos isolados, fora do pórtico) */
  retainingWalls?: RetainingWall[]
  /** estilo das cotas do usuário (ausente = padrão: cm, traço a 45°) */
  dimStyle?: DimStyle
  /** pranchas compostas: vários desenhos por folha, com posição e escala */
  sheets?: SheetLayout[]
}

/**
 * Fundação editada pelo engenheiro (por pilar). Dimensões presentes viram
 * VERIFICAÇÃO (σ/núcleo/bielas ou carga por estaca) em vez de
 * dimensionamento; offset desloca o CG da fundação em relação ao eixo do
 * pilar (a excentricidade N·e entra nos momentos — divisa); depth é a
 * profundidade do topo abaixo do nível da fundação (desenho/3D).
 */
export interface FoundationOverride {
  columnId: string
  /** tipo por pilar (sobrepõe settings.foundation.type) */
  kind?: 'sapata' | 'estacas' | 'tubulao'
  /** sapata: a×b em planta, m (a na direção de h do pilar) */
  a?: number
  b?: number
  /** bloco: nº de estacas (1–5) */
  nPiles?: number
  /** deslocamento do CG da fundação, m (global x/y) */
  offset?: Vec2
  /** sapata: reta (h constante) ou piramidal (faces inclinadas, default) */
  footingShape?: 'reta' | 'piramidal'
  /** sapata de divisa: pilar interno que recebe a viga alavanca */
  strapToColumnId?: string
  /** sapata ASSOCIADA: pilar vizinho que divide a mesma sapata */
  combineWithColumnId?: string
  /** profundidade do topo abaixo do nível da fundação, m */
  depth?: number
}

/**
 * Ajuste manual de uma posição de armadura (editor de armaduras). O
 * detalhamento usa n/φ do ajuste no lugar do arranjo automático e SINALIZA
 * quando As efetivo < As calculado — a responsabilidade é do engenheiro.
 */
export interface RebarOverride {
  beamId: string
  spanIndex: number
  /** 'top' = porta-estribos (armadura de montagem da face superior) */
  slot: 'positive' | 'negLeft' | 'negRight' | 'top' | 'stirrup'
  /** barras longitudinais: quantidade */
  n?: number
  /** barras longitudinais: bitola, m · estribos: bitola do estribo, m */
  phi?: number
  /** estribos: passo do trecho central (ou do vão inteiro), m */
  spacing?: number
  /** barras longitudinais: comprimento de corte (desenvolvido, com ganchos), m */
  length?: number
  /**
   * negativas: a barra segue pelo vão inteiro até o outro apoio. No apoio
   * interno a armadura é uma só; o ajuste de quantidade, bitola e comprimento
   * vale pelo lado do vão anterior ('negRight'), e `through` de cada lado
   * prolonga a barra pelo vão daquele lado.
   */
  through?: boolean
  /** estribos: número de ramos (2 = estribo simples, 4 = duplo) */
  legs?: number
  /** estribos: trecho junto ao apoio esquerdo/direito com passo próprio */
  left?: StirrupZone
  right?: StirrupZone
  /**
   * ancoragem das pontas da barra nos apoios (issue #25). Positiva: as duas
   * pontas. Negativa de extremidade: `anchorStart` no 'negLeft' do 1º vão e
   * `anchorEnd` no 'negRight' do último. Ausente = a solução do programa.
   */
  anchorStart?: BarAnchorage
  anchorEnd?: BarAnchorage
}

/**
 * Ancoragem de uma ponta de barra no apoio (issue #25): reta ou com gancho a
 * 90°, a 135° (45° interno) ou a 180° (semicircular) — NBR 6118 §9.4.2.3.
 */
export interface BarAnchorage {
  kind: 'reta' | 'g90' | 'g135' | 'g180'
  /** da face interna do apoio até a extremidade da barra, m (ausente = o do programa) */
  embed?: number
  /** ponta reta do gancho, m (ausente = a mínima do tipo) */
  tail?: number
}

/** trecho de estribos com passo próprio: comprimento a partir do apoio e passo, m */
export interface StirrupZone {
  length: number
  spacing: number
}

/**
 * Ajuste manual da armadura de um pilar (issue #12): substitui o arranjo
 * automático no detalhamento; as verificações são refeitas com o que foi adotado.
 */
export interface ColumnRebarOverride {
  columnId: string
  /** barras longitudinais: quantidade e bitola, m */
  n?: number
  phi?: number
  /** estribos: bitola e passo corrente, m */
  stirrupPhi?: number
  stirrupSpacing?: number
  /** trecho junto aos nós (acima e abaixo de cada pavimento) com passo menor, m */
  jointLength?: number
  jointSpacing?: number
}

export type ElementKind =
  | 'column'
  | 'beam'
  | 'slab'
  | 'wallLoad'
  | 'loadRegion'
  | 'slabLoad'
  | 'dimension'
  | 'retainingWall'

export interface ElementRef {
  kind: ElementKind
  id: string
}
