/**
 * Armadura da face superior de uma viga (issue #42): negativas por APOIO e
 * porta-estribos.
 *
 * Até a 0.2.69 cada vão detalhava as suas negativas sozinho. No apoio interno
 * saíam duas armaduras iguais, uma de cada vão, as duas cavalgando o apoio; e a
 * barra "até o outro apoio" era desenhada centrada no apoio de origem, sem
 * chegar ao outro. Aqui a viga é tratada inteira:
 *
 *  1. cada apoio tem UMA armadura negativa, dimensionada para o maior dos
 *     momentos dos dois lados e cortada, de cada lado, pelo diagrama daquele vão
 *     (momento nulo + al + lb,nec — NBR 6118 §18.3.2.4 e §9.4.2.5);
 *  2. a barra prolongada segue até o outro apoio do vão e ancora lá. Se chega à
 *     ponta da viga, ancora como a negativa de extremidade (entra no apoio e
 *     dobra) e passa a ser a armadura daquele apoio; se as armaduras de dois
 *     apoios vizinhos são prolongadas uma em direção à outra, viram uma barra só;
 *  3. o trecho da face superior que as negativas não cobrem recebe os
 *     porta-estribos, traspassados com elas.
 *
 * Coordenadas ao longo da viga desenvolvida, em metros, com origem no primeiro
 * apoio. Funções puras: quem monta os dados e grava o quadro de ferros é
 * `runDetailing`.
 */

/** entrada da barra p/ dentro do apoio de extremidade (até o gancho), m */
export const TOP_EDGE_EMBED = 0.1

/** entrada do porta-estribo no apoio em que não há negativa, m */
export const HANGER_EMBED = 0.1

/** sobra de face superior abaixo da qual não se põe porta-estribo, m */
const HANGER_MIN_GAP = 0.05

const round5 = (v: number) => Math.ceil(v / 0.05 - 1e-9) * 0.05

/** o que o dimensionamento pede num lado de um apoio */
export interface TopDemand {
  /** área necessária e área do arranjo sugerido, m² */
  as: number
  asProvided: number
  barsN: number
  barsPhi: number
  /** distâncias do apoio ao momento nulo e a 50% do momento, pela envoltória, m */
  cutZero?: number
  cutHalf?: number
}

/** ajuste do editor num lado de um apoio */
export interface TopOverride {
  n?: number
  phi?: number
  length?: number
  through?: boolean
}

export interface TopSpanInput {
  /** comprimento do vão, m */
  length: number
  /** perna do gancho vertical neste vão, m */
  leg: number
  /** decalagem al do diagrama neste vão, m (§17.4.2.2) */
  al: number
  negLeft: TopDemand | null
  negRight: TopDemand | null
  ovLeft?: TopOverride
  ovRight?: TopOverride
}

export interface TopSlotRef {
  /** posição do vão na lista (0 = primeiro) */
  span: number
  slot: 'negLeft' | 'negRight'
}

export interface TopBarGroup {
  /** apoios atendidos (0 = primeiro apoio da viga) */
  supports: number[]
  /** lado de apoio que leva o registro completo da barra */
  home: TopSlotRef
  /** os demais lados de apoio atendidos pela mesma barra */
  refs: TopSlotRef[]
  n: number
  phi: number
  /** trecho reto, m ao longo da viga */
  x0: number
  x1: number
  legStart: number
  legEnd: number
  /** comprimento de corte adotado e o que o programa adotaria, m */
  length: number
  lengthAuto: number
  /** houve ajuste do editor (quantidade, bitola, comprimento ou prolongamento) */
  manual: boolean
  /** quantidade ou bitola vieram do editor */
  manualBars: boolean
  manualLength: boolean
  through: boolean
  /** negativa de extremidade simples (entra no apoio e dobra) */
  edge: boolean
  /** a ponta inicial / final ancora no apoio de extremidade da viga (issue #25) */
  edgeStart: boolean
  edgeEnd: boolean
  /** maior área necessária entre os lados atendidos, m² */
  asRequired: number
  /** corte pelo ponto de momento nulo da envoltória (senão, 0,25·ℓ) */
  byDiagram: boolean
  /** barras mais curtas do escalonamento (corte a 50% do momento do apoio) */
  cut?: { n: number; length: number; x0: number; x1: number }
}

export interface TopBarContext {
  /**
   * lb,nec (§9.4.2.5) da barra φ com a área calculada e a efetiva; hook = com
   * gancho; `span` = vão em que a barra ancora (a zona de aderência depende da
   * altura da viga, §9.3.1)
   */
  lb: (phi: number, asCalc: number, asEf: number, hook: boolean, span?: number) => number
  /**
   * ancoragem nos apoios de extremidade da viga (issue #25): quanto a barra
   * passa do nó e o que o gancho acrescenta ao corte. Ausente = entra
   * TOP_EDGE_EMBED e dobra com a perna do vão.
   */
  edge?: {
    start?: { embed: number; leg: (phi: number) => number }
    end?: { embed: number; leg: (phi: number) => number }
  }
}

interface Side {
  span: number
  slot: 'negLeft' | 'negRight'
  f: TopDemand
  ov?: TopOverride
}

interface Raw {
  j: number
  sides: Side[]
  n: number
  phi: number
  asEf: number
  asReq: number
  manual: boolean
  manualBars: boolean
  ovLen?: number
  thruL: boolean
  thruR: boolean
}

const area = (phi: number) => (Math.PI * phi * phi) / 4

/** posição dos apoios ao longo da viga */
export function supportStations(spans: { length: number }[]): number[] {
  const xs = [0]
  for (const s of spans) xs.push(xs[xs.length - 1] + Math.max(s.length, 0))
  return xs
}

/** as armaduras negativas da viga, uma por apoio (ou por grupo de apoios, se prolongadas) */
export function planTopBars(spans: TopSpanInput[], ctx: TopBarContext): TopBarGroup[] {
  const N = spans.length
  if (N === 0) return []
  const X = supportStations(spans)

  // ---- 1. o que cada apoio pede
  const raws: (Raw | null)[] = []
  for (let j = 0; j <= N; j++) {
    const sides: Side[] = []
    if (j >= 1 && spans[j - 1].negRight)
      sides.push({ span: j - 1, slot: 'negRight', f: spans[j - 1].negRight!, ov: spans[j - 1].ovRight })
    if (j <= N - 1 && spans[j].negLeft)
      sides.push({ span: j, slot: 'negLeft', f: spans[j].negLeft!, ov: spans[j].ovLeft })
    if (sides.length === 0) {
      raws.push(null)
      continue
    }
    const gov = sides.reduce((a, b) => (b.f.as > a.f.as ? b : a))
    // quantidade e bitola: do editor (o maior arranjo, se os dois lados foram ajustados) ou do lado que governa
    let n = gov.f.barsN
    let phi = gov.f.barsPhi
    let manualBars = false
    for (const s of sides) {
      if (s.ov?.n === undefined && s.ov?.phi === undefined) continue
      const nc = s.ov.n ?? gov.f.barsN
      const pc = s.ov.phi ?? gov.f.barsPhi
      if (!manualBars || nc * area(pc) > n * area(phi)) {
        n = nc
        phi = pc
      }
      manualBars = true
    }
    if (n <= 0 || phi <= 0) {
      raws.push(null)
      continue
    }
    const ovLen = sides.map((s) => s.ov?.length).find((l) => l !== undefined && l > 0)
    raws.push({
      j,
      sides,
      n,
      phi,
      asEf: manualBars ? n * area(phi) : gov.f.asProvided || gov.f.as,
      asReq: gov.f.as,
      manual: sides.some((s) => !!s.ov),
      manualBars,
      ovLen,
      thruL: j >= 1 && !!spans[j - 1].ovRight?.through && !!spans[j - 1].negRight,
      thruR: j <= N - 1 && !!spans[j].ovLeft?.through && !!spans[j].negLeft,
    })
  }

  // ---- 2. apoios vizinhos atendidos pela mesma barra
  /** a negativa de extremidade pode ser trocada pela barra que chega prolongada */
  const coverable = (r: Raw) => !r.manualBars && r.ovLen === undefined
  const linked: boolean[] = []
  for (let m = 0; m < N; m++) {
    const a = raws[m]
    const b = raws[m + 1]
    linked.push(
      !!a &&
        !!b &&
        ((a.thruR && b.thruL) || (a.thruR && m + 1 === N && coverable(b)) || (b.thruL && m === 0 && coverable(a))),
    )
  }

  const out: TopBarGroup[] = []
  for (let j = 0; j <= N; j++) {
    if (!raws[j] || (j > 0 && linked[j - 1])) continue
    const members: Raw[] = [raws[j]!]
    while (members[members.length - 1].j < N && linked[members[members.length - 1].j]) {
      members.push(raws[members[members.length - 1].j + 1]!)
    }
    const first = members[0]
    const last = members[members.length - 1]
    // a barra do grupo: o que o engenheiro ajustou (o maior, se ajustou em mais
    // de um apoio); sem ajuste, o maior arranjo entre os apoios atendidos
    const manualBars = members.some((r) => r.manualBars)
    const pool = manualBars ? members.filter((r) => r.manualBars) : members
    const big = pool.reduce((a, b) => (b.n * area(b.phi) > a.n * area(a.phi) ? b : a))
    const n = big.n
    const phi = big.phi
    const asReq = Math.max(...members.map((r) => r.asReq))
    const asEf = manualBars || members.length > 1 ? Math.max(n * area(phi), 0) : first.asEf

    // apoios de extremidade: entrada além do nó e o que o gancho acrescenta
    const embS = ctx.edge?.start?.embed ?? TOP_EDGE_EMBED
    const embE = ctx.edge?.end?.embed ?? TOP_EDGE_EMBED
    const legS = ctx.edge?.start ? ctx.edge.start.leg(phi) : spans[0].leg
    const legE = ctx.edge?.end ? ctx.edge.end.leg(phi) : spans[N - 1].leg
    /** quanto a barra entra no vão a partir do apoio, pelo diagrama daquele lado */
    const sideOf = (s: Side, half: boolean): number => {
      const sp = spans[s.span]
      const lbHook = ctx.lb(phi, s.f.as, asEf, true, s.span)
      const byZero = s.f.cutZero !== undefined && s.f.cutZero > 0
      const full = Math.min(byZero ? s.f.cutZero! + sp.al + lbHook : 0.25 * sp.length + sp.al + lbHook, sp.length)
      if (!half) return Math.max(full, lbHook)
      return Math.max(Math.min((s.f.cutHalf ?? 0) + sp.al + lbHook, full), lbHook)
    }
    /** alcances para a esquerda e para a direita do apoio de um membro, sem prolongamento */
    const reach = (r: Raw, half: boolean): { l: number; r: number } => {
      const a = r.sides.find((s) => s.slot === 'negRight')
      const b = r.sides.find((s) => s.slot === 'negLeft')
      if (r.j === 0) return { l: embS, r: round5(sideOf(b!, half) + embS) - embS }
      if (r.j === N) return { l: round5(sideOf(a!, half) + embE) - embE, r: embE }
      // lado sem momento: espelha o outro, sem passar do vão vizinho
      const l = a ? sideOf(a, half) : Math.min(sideOf(b!, half), spans[r.j - 1].length)
      const rr = b ? sideOf(b, half) : Math.min(sideOf(a!, half), spans[r.j].length)
      const slack = (round5(l + rr) - (l + rr)) / 2
      return { l: l + slack, r: rr + slack }
    }
    const legOf = (r: Raw, sideLeft: boolean): number =>
      r.j === 0
        ? sideLeft
          ? legS
          : spans[0].leg
        : r.j === N
          ? sideLeft
            ? spans[N - 1].leg
            : legE
          : sideLeft
            ? spans[r.j - 1].leg
            : spans[r.j].leg

    // pontas: corte pelo diagrama, ou ancoragem no apoio aonde a barra prolongada chega
    let x0: number
    let legStart: number
    const farLeft = first.thruL && first.j >= 1 // prolongada p/ a esquerda sem emendar com o vizinho
    if (farLeft) {
      const m = first.j - 1
      if (m === 0) {
        x0 = X[0] - embS
        legStart = legS
      } else {
        x0 = X[m] - ctx.lb(phi, asReq, asEf, false, m)
        legStart = 0
      }
    } else {
      x0 = X[first.j] - reach(first, false).l
      legStart = legOf(first, true)
    }
    let x1: number
    let legEnd: number
    const farRight = last.thruR && last.j <= N - 1
    if (farRight) {
      const m = last.j + 1
      if (m === N) {
        x1 = X[N] + embE
        legEnd = legE
      } else {
        x1 = X[m] + ctx.lb(phi, asReq, asEf, false, m - 1)
        legEnd = 0
      }
    } else {
      x1 = X[last.j] + reach(last, false).r
      legEnd = legOf(last, false)
    }
    const through = members.length > 1 || farLeft || farRight
    const single = members.length === 1 && !through
    const edge = single && (first.j === 0 || first.j === N)

    const lengthAuto = round5(x1 - x0 + legStart + legEnd)
    const ovLen = members.map((r) => r.ovLen).find((l) => l !== undefined)
    const length = ovLen !== undefined ? Math.round(ovLen * 100) / 100 : lengthAuto
    if (ovLen !== undefined) {
      // comprimento informado: a ponta ancorada no apoio de extremidade fica; o resto acompanha
      const run = Math.max(length - legStart - legEnd, 0.1)
      const atStart = first.j === 0 || (farLeft && first.j - 1 === 0)
      const atEnd = last.j === N || (farRight && last.j + 1 === N)
      if (atStart && !atEnd) x1 = x0 + run
      else if (atEnd && !atStart) x0 = x1 - run
      else {
        const c = single ? X[first.j] : (x0 + x1) / 2
        const k = run / Math.max(x1 - x0, 1e-9)
        x0 = c - (c - x0) * k
        x1 = c + (x1 - c) * k
      }
    }

    // escalonamento: metade das barras cortada a 50% do momento do apoio
    let cut: TopBarGroup['cut']
    if (
      single &&
      ovLen === undefined &&
      n >= 4 &&
      first.sides.every((s) => s.f.cutHalf !== undefined && s.f.cutZero !== undefined && s.f.cutZero > 0)
    ) {
      const rs = reach(first, true)
      const lenShort = round5(rs.l + rs.r + legStart + legEnd)
      if (lenShort < length - 0.1) {
        cut = { n: Math.floor(n / 2), length: lenShort, x0: X[first.j] - rs.l, x1: X[first.j] + rs.r }
      }
    }

    // o registro (e os ajustes do editor) fica no primeiro apoio que não é uma
    // ponta absorvida: ajustar a negativa da ponta desfaria a barra corrida
    const absorbed = (r: Raw) =>
      members.length > 1 && ((r.j === 0 && !r.thruR) || (r.j === N && !r.thruL))
    const keeper = members.find((r) => !absorbed(r)) ?? first
    const home = { span: keeper.sides[0].span, slot: keeper.sides[0].slot }
    const slots = members.flatMap((r) => r.sides.map((s) => ({ span: s.span, slot: s.slot })))
    out.push({
      supports: members.map((r) => r.j),
      home,
      refs: slots.filter((s) => s.span !== home.span || s.slot !== home.slot),
      n: cut ? n - cut.n : n,
      phi,
      x0,
      x1,
      legStart,
      legEnd,
      length,
      lengthAuto,
      manual: members.some((r) => r.manual),
      manualBars,
      manualLength: ovLen !== undefined,
      through,
      edge,
      edgeStart: first.j === 0 || (farLeft && first.j - 1 === 0),
      edgeEnd: last.j === N || (farRight && last.j + 1 === N),
      asRequired: asReq,
      byDiagram: members.every((r) => r.sides.every((s) => s.f.cutZero !== undefined && s.f.cutZero > 0)),
      cut,
    })
  }
  return out
}

export interface HangerPlan {
  /** posição do vão na lista */
  span: number
  /** trecho reto, m ao longo da viga */
  x0: number
  x1: number
  /** centro do trecho sem negativas, m — a barra de comprimento informado fica centrada aqui */
  center: number
}

/**
 * Porta-estribos de cada vão: cobrem o trecho da face superior sem negativas,
 * com traspasse `lap` sobre as barras que encontram; onde não há negativa,
 * entram `HANGER_EMBED` no apoio. Vão já coberto pelas negativas: sem porta-estribo.
 */
export function planHangers(
  spans: { length: number }[],
  bars: { x0: number; x1: number }[],
  /** traspasse do porta-estribo do vão i sobre as negativas, m */
  lap: (span: number) => number,
): HangerPlan[] {
  const X = supportStations(spans)
  const out: HangerPlan[] = []
  spans.forEach((_, i) => {
    const a = X[i]
    const b = X[i + 1]
    if (b - a < HANGER_MIN_GAP) return
    // maior trecho de [a, b] fora de todas as barras
    const cover = bars
      .map((g) => [Math.max(g.x0, a), Math.min(g.x1, b)] as [number, number])
      .filter(([c0, c1]) => c1 - c0 > 1e-9)
      .sort((p, q) => p[0] - q[0])
    let best: [number, number] | null = null
    let cur = a
    const take = (u0: number, u1: number) => {
      if (u1 - u0 > HANGER_MIN_GAP && (!best || u1 - u0 > best[1] - best[0])) best = [u0, u1]
    }
    for (const [c0, c1] of cover) {
      take(cur, c0)
      cur = Math.max(cur, c1)
    }
    take(cur, b)
    if (!best) return
    const [u0, u1] = best as [number, number]
    out.push({
      span: i,
      x0: u0 > a + 1e-6 ? u0 - lap(i) : a - HANGER_EMBED,
      x1: u1 < b - 1e-6 ? u1 + lap(i) : b + HANGER_EMBED,
      center: (u0 + u1) / 2,
    })
  })
  return out
}
