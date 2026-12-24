# HyperFrame — Roadmap

> Norte: dominar **o edifício de concreto armado de 4–15 pavimentos** de ponta a ponta
> antes de expandir para qualquer outra tipologia. Cada fase termina em algo demonstrável.

## v0.1 — Fundação técnica ✅ (hoje)

- [x] Monorepo (engine TypeScript puro + app Tauri/React/Three.js)
- [x] Modelagem 2D em planta: eixos, pilares, vigas (polilinha), lajes (detecção automática de contorno), cargas de parede
- [x] Visualização 3D com seleção sincronizada, isolamento de pavimento
- [x] Pórtico espacial (6 GDL/nó) com diafragma rígido mestre-escravo, solver skyline LDLᵀ próprio
- [x] Cargas: peso próprio, revestimento/sobrecarga NBR 6120 (quinhões 45°), alvenaria, vento NBR 6123 (S1/S2/S3, Ca)
- [x] Combinações NBR 8681 (13 ELU + 6 ELS), dois passes de rigidez (§15.7.3)
- [x] Estabilidade global: γz, α, deslocamentos limites (tab. 13.3)
- [x] Dimensionamento de vigas NBR 6118 (flexão + cisalhamento modelo I, escolha de barras)
- [x] Verificação simplificada de pilares, quantitativos, relatório imprimível
- [x] 80 testes automatizados (âncoras analíticas + equilíbrio global)

## v0.2 — Confiabilidade e detalhamento ✅ (núcleo entregue)

- [x] Dimensionamento completo de **pilares**: flexo-compressão oblíqua (curva de interação por integração da seção com bloco retangular + domínios), pilar-padrão com curvatura aproximada, αb por momentos de extremidade, momentos mínimos (§11.3.3.4.3), escolha automática de arranjo (4–20 barras, ρ 0,4–4%)
- [x] Dimensionamento de **lajes maciças** (Marcus sem redução por torção, condições de contorno automáticas por continuidade) + flechas com Branson + fluência (αf=1,32)
- [x] Flechas de vigas ELS (elástica do pórtico via Hermite + Branson + diferida) com limite L/250
- [x] Fundações: reações de serviço → **sapatas rígidas** (bielas/CG, núcleo central, presets de solo) — orientativo, exige SPT
- [x] **Detalhamento preliminar** (posições, estribos, ancoragens NBR §9.4) + tabela de aço por bitola
- [x] **Pranchas**: planta de forma, armação de vigas e seções de pilares — SVG no app + exportação **DXF** (writer R12 próprio)
- [x] **Importação DXF** como underlay do editor (parser próprio com blocos/INSERT) p/ modelar sobre a arquitetura
- [x] **Múltiplas plantas de forma** (térreo ≠ tipo ≠ cobertura) com gerenciador
- [x] Regiões de carga: **escadas e reservatório/caixa d'água** (distribuição às lajes por interseção de polígonos)
- [ ] **Validação cruzada** (ver VALIDATION.md): 5 edifícios-referência vs Ftool/Eberick/planilhas → publicar relatório — **bloqueante p/ venda**
- [x] Diagramas 2D por barra no inspetor (M, V, N com valores e seletor de combinação)
- [x] Memorial de cálculo completo em **PDF** (writer PDF próprio no engine, zero deps,
  15 seções, multipágina, pesquisável) — botão "Memorial PDF" no painel de resultados
- [x] Salvar/abrir **nativo** (plugins Tauri dialog/fs; ⌘S/⇧⌘S/⌘O; fallback browser) +
  **autosave** a cada edição com recuperação na tela inicial
- [x] Pé-direito variável por pavimento na UI (gerenciador de plantas/níveis)

## v0.2.1 — Paridade com o tour do TQS ✅ (entregue)

> Cobertura dos módulos do "Tour pelo TQS" (docs.tqs.com.br id 3124): Ações, Análise,
> Vigas, Pilares, Lajes, **Escadas**, **Reservatórios**, Fundações (**estacas**),
> **Incêndio**. 177 testes.

- [x] **Ações**: desaprumo global (§11.3.3.4.1) com θ1/θa e regra de combinação com o
  vento pelos momentos de tombamento (somente vento / somente desaprumo / soma)
- [x] **Análise**: 2ª ordem global aproximada — majoração 0,95·γz dos esforços
  horizontais ELU p/ 1,1 < γz ≤ 1,3 (§15.7.2); aviso p/ γz > 1,3
- [x] **Vigas**: torção (§17.5 — seção vazada equivalente, TRd2, estribos+longitudinal,
  interação c/ cortante), fissuração ELS-W (wk estádio II, comb. frequente, tab. 13.4)
  e armadura de pele (§17.3.5.2.3)
- [x] **Escadas**: dimensionamento do lance (laje inclinada em 1 direção — cargas NBR
  6120, flexão, flecha c/ Branson, Blondel) com parâmetros no inspetor da região
- [x] **Reservatórios**: paredes sob empuxo hidrostático (estanqueidade wk ≤ 0,2 mm),
  fundo engastado c/ coluna d'água, tampa; volume e peso em operação
- [x] **Fundações**: blocos rígidos sobre estacas pelo método das bielas (Blévot,
  1–5 estacas: tirantes, bielas no pilar/estaca, α 45–55°), presets de estacas,
  alternância sapata×estaca nas configurações
- [x] **Incêndio**: TRRF automático (NBR 14432 tab. A.1 por ocupação×altura) +
  método tabular NBR 15200 (vigas tab. 4/5, lajes tab. 6/7) + método analítico p/
  pilares (TRF ≥ TRRF) — aba própria e seção no relatório
- [x] **Escadas e reservatórios no 3D**: lance com degraus + laje inclinada + patamar
  (sentido de subida configurável) e caixa d'água com fundo/paredes/tampa — seleção
  sincronizada 2D↔3D e isolamento de pavimento
- [x] **Furos/aberturas de laje** (paridade com furos do modelador TQS): elemento
  próprio (FUR, shaft/elevador) + escada abre furo automático no pavimento
  (desligável). Desconta g/q e concreto/fôrma, vira furo real no 3D, X de vazio na
  planta (editor e DXF) e nota de reforço de borda no dimensionamento

## v0.2.2 — Paridade com o TQS Passo-a-Passo ✅ (entregue)

> Cobertura do tutorial "TQS Passo-a-Passo" (docs.tqs.com.br id 3131): elementos
> estruturais (pilares L/circulares, transferências, furos de viga, seção variável),
> interação solo-estrutura (SISES-like), cargas na fundação, desenho de formas com corte,
> plotagem com moldura/carimbo e resumo com custo. 244 testes.

- [x] **Pilares circulares e em L** (+ rotação 0/90/180/270°): propriedades geométricas
  exatas, flexo-compressão oblíqua por integração do contorno (polígono/48-gon), barras
  em anel/vértices+perímetro, esbeltez por raio de giração real, fôrma/3D/DXF/detalhe
- [x] **Pilar nasce/morre em qualquer nível** (UI): transferência em viga detectada
  (aviso) e validada na consistência
- [x] **Furos na alma de vigas** com verificação de dispensa da NBR 6118 §13.2.5.2
  (face, dimensão, apoio, furo vizinho) — inspetor, planta, forma e memorial
- [x] **Seção variável por trecho** da viga (corta o vão de dimensionamento na mudança)
- [x] **Carga de parede por trecho** [x₀, x₁] da viga
- [x] **Interação solo-estrutura**: sondagem SPT por camadas → Es = α·K·NSPT (Teixeira &
  Godoy), molas CRV/CRH/rotacionais de sapatas e blocos (capacidade e mola de estaca por
  **Aoki–Velloso** com F1/F2 por execução), apoios elásticos no solver (GDL com mola),
  re-análise em 2 passes, recalques ELS-QP + distorção angular (alerta > 1/500)
- [x] **Planta de cargas na fundação**: reações características por caso (G/Q/vento) e
  envoltória ELU por pilar — aba, memorial e prancha DXF
- [x] **Corte esquemático** (elevação com níveis cotados, pilares, vigas seccionadas)
- [x] **Moldura + carimbo ABNT** nas pranchas (A0–A4, escala auto/fixa, dados da obra)
- [x] **Estimativa de custo** nos quantitativos e memorial (R$/m³, R$/kg, R$/m²)
- [x] **Verificação de consistência** tipificada (grave/média/leve) com seleção do
  elemento apontado
- [x] Bordas livres de laje: quinhão redistribuído às bordas apoiadas (força conservada)

## v0.2.3 — Primeira fatia da paridade CypeCAD ✅ (entregue)

- [x] **Lajes nervuradas** moldadas in loco (bi/unidirecionais): peso próprio real
  (capa + nervuras + enchimento com presets), geometria §13.2.4.2, dimensionamento por
  nervura (Marcus × espaçamento, seção T com bloco verificado na capa), cisalhamento
  como laje (§19.4.1, dispensa de estribo p/ l0 ≤ 65 cm) ou como viga, flecha com
  inércia da seção T + Branson, incêndio simplificado, quantitativos com volume real
- [x] **Tubulões a céu aberto** (3º tipo de fundação): fuste não armado pela tensão do
  concreto, base alargada pela σadm com rasante 60°, limites executivos da NBR 6122,
  molas de ISS pela base equivalente
- [x] **Punção §19.5** (módulo verificado c/ âncoras — núcleo do futuro módulo de lajes
  lisas): contornos C/C′, τRd2/τRd1, pilares retangulares e circulares internos
- [x] Consistência aponta **laje lisa não modelada** (pilar interno sem viga) e
  **pilar-parede** (b/h ≥ 5 — §15.9)

## v0.2.4 — Copiloto IA ✅ (entregue)

- [x] **Copiloto (Claude API)**: painel de chat com ferramentas de leitura (resumo do
  projeto, elementos, consistência, resultados, rodar análise) e de mutação (adicionar/
  atualizar/remover pilares, vigas, lajes; configurações) — **toda mutação exige
  aprovação manual** (cartão aprovar/recusar) e entra no undo/redo
- [x] **Modo planejamento**: só ferramentas de leitura + plano numerado (estilo plan mode
  do Claude Code)
- [x] Chave da API por máquina (localStorage — nunca no arquivo do projeto), seleção de
  modelo (Opus 4.8 padrão, Sonnet 5, Haiku 4.5), thinking adaptativo, tratamento de
  erros/recusas, botão parar

## v0.2.5 — Copiloto local (modelos baixáveis) ✅ (entregue)

- [x] **Provedor local via Ollama**: abstração de provedores (Claude API ×
  local) com formato neutro de conversa; chat com ferramentas validado contra o
  Ollama real (tool_calls + role:"tool"/tool_call_id)
- [x] **Download de modelos DENTRO do app**: recomendados com suporte a tools
  (qwen3:4b leve, qwen3:8b recomendado, llama3.1:8b) com barra de progresso e
  cancelamento (/api/pull NDJSON); detecção automática do servidor; seleção do
  modelo padrão entre os instalados — o release continua leve (o app não embute pesos)
- [x] Painel indica o modo (local = offline/privado) e orienta instalação
  (`brew install ollama` + `ollama serve`) quando o servidor está parado
- [ ] Runtime embutido (llama.cpp sidecar, sem depender do Ollama) → v0.4
- [ ] Streaming de texto no chat + contexto de seleção (elemento selecionado vai junto) → v0.3

## v0.2.6 — Grelha de lajes + baldrames Winkler ✅ (engine entregue)

> Analogia de grelha p/ lajes maciças (contorno qualquer, furos e **lajes lisas**) e
> vigas baldrame sobre apoio elástico de Winkler. Núcleo no engine — falta expor na UI.
> 283 testes.

- [x] **Grelha de pavimento** (`analysis/grid.ts`): malha regular de barras cruzadas com
  3 GDL/nó (w, θx, θy), flexão EI + torção GJ, mesmo solver skyline LDLᵀ do pórtico —
  âncoras: faixa unidirecional = viga (exata) e placa quadrada apoiada (Timoshenko)
- [x] **`slabMethod: 'marcus' | 'grelha'`** nas configurações do projeto: no modo grelha
  os quinhões a 45° dão lugar às reações reais por borda (força conservada) e pilares
  **internos** à laje recebem carga nodal direta — laje lisa/cogumelo funciona
- [x] **Dimensionamento pela grelha**: momentos por metro (vão/apoio, X/Y), malhas
  escolhidas, flecha com I_eq (Branson) + fluência e **punção §19.5 com o Fsd real** de
  cada pilar interno; consistência orienta a troca de método (aviso vira leve na grelha)
- [x] **Baldrames sobre Winkler** (vigas no nível da fundação): ks manual > sondagem
  (Es médio) > heurística 120·σadm; refino ≤ 0,5 m com molas kz = ks·B·Ltrib em nós
  livres (solver aceita mola fora de apoio), alvenaria de embasamento no nível 0,
  pressão no solo × σadm (aviso) e baldrame dimensionado como viga
- [x] ~~Expor na UI~~ → entregue na v0.2.7

## v0.2.7 — Grelha e baldrames na UI ✅ (entregue)

> A grelha e os baldrames Winkler da v0.2.6 ficam acessíveis sem copiloto. 284 testes.

- [x] **Configurações**: seletor do método de lajes maciças (Marcus × grelha) na seção
  Análise; ks de Winkler dos baldrames (manual ou automático) na seção Fundações
- [x] **Aba Lajes**: tabela própria da grelha — momentos por metro (vão/apoio, X/Y),
  malhas, punção por pilar interno (τSd/τRd2 e τSd/τRd1 no hover), flecha × limite —
  + malhas da grelha no resumo do relatório imprimível
- [x] **Memorial**: título da seção 9 ciente do método, subseção **9.1 Punção** (Fsd
  real, contornos C/C′, studs × dispensada) e premissas atualizadas
- [x] **Copiloto**: resumo do projeto informa o método de lajes; exemplos da ferramenta
  de configurações incluem `slabMethod`/`groundBeamKs`

## v0.2.8 — Armação executiva de vigas (fatia 1) + acabamento de UI ✅ (entregue)

> Primeira fatia do detalhamento executivo + três correções apontadas em uso real.
> 290 testes.

- [x] **Armação de vigas rumo ao executivo**: decalagem al do diagrama (§17.4.2.2,
  função com âncora manual), negativos cobrindo 2·(0,25·ℓ + al) com **ganchos
  verticais** desenhados, positivos com ganchos nas pontas extremas (ancoragem α=0,7
  §9.4.2), **estribos na distribuição real** e **QUADRO DE FERROS na prancha**
  (N/φ/quant./C unit./C total/kg) com numeração casada entre desenho e tabela (por viga)
- [x] **Cotas proporcionais na prancha**: altura de texto explícita no `DDim` escala
  com o conteúdo (antes o piso legível saturava e a cota travava ~100 mm no papel,
  gigante em A4/A1); título da forma sem escala fixa (a real fica no carimbo)
- [x] **Furos no 3D**: furo de laje encostado na borda não some mais (encolhimento
  ~1,5 cm p/ triangulação robusta do earcut; furo fora do contorno é descartado) e
  **furos na alma de vigas** agora recortam o sólido 3D (extrusão da elevação c/ holes)
- [x] **Painel "Exibição" do 3D recolhível** (lajes/escadas/deformada/diagramas)

## v0.2.9 — Cortes reais, emendas e editor de armaduras ✅ (entregue)

> Fatia 2 do detalhamento executivo. 295 testes.

- [x] **Cortes pelo diagrama REAL**: a envoltória de Mz amostrada do vão dá o ponto de
  momento nulo e o de 50% do momento do apoio (`cutZero`/`cutHalf`); negativos cortam em
  x₀ + al + lb,nec (§18.3.2.4) e, com ≥ 4 barras, **escalonam** (metade corta a 50%)
- [x] **Emendas por traspasse** (§9.5.2): barra > 12 m divide em peças iguais com
  l0t = 2·lb,nec ≥ l0t,mín (0,6·lb; 15φ; 20 cm) — marcas de emenda no desenho e peças
  no quadro de ferros (`planSplices` com âncoras manuais)
- [x] **Editor de armaduras** (aba Pranchas → Vigas): n/φ por posição (positivo,
  negativos) e passo do estribo por vão — ajustes entram no ARQUIVO do projeto
  (`rebarOverrides`), recalculam o detalhamento ao vivo (sem invalidar a análise) e
  chip **"As!"** acusa As efetivo < calculado; "Restaurar automático" por viga
- [x] Projeto de exemplo sem `author` fixo — **RESP. TÉCNICO nunca é preenchido pelo
  software**; fica "—" até o engenheiro informar o seu nome

## v0.2.10 — Furos completos (§19.5.1/§13.2.5) + site open source ✅ (entregue)

> Fecha o tema "furos em laje" e materializa a decisão de 15/07/2026:
> **HyperFrame é 100% open source** (binários por SO + fonte no site). 302 testes.

- [x] **Punção × aberturas (§19.5.1)**: furo a menos de 8d do pilar desconta o setor
  entre as tangentes (do centro do pilar) dos perímetros C/C′ —
  `openingPerimeterReduction` com âncora manual; desconto saturado em 50%; ligado ao
  pipeline da grelha (nota por pilar afetado)
- [x] **Reforço de borda de furo dimensionado**: reposição da armadura interrompida
  (metade por lado, φ10) nas duas direções + diagonais de canto — nas notas da laje
- [x] **Dispensa §13.2.5 na consistência**: furo ≤ lx/10 → "dispensa verificação";
  maior → "exige verificação/reposição" (média no Marcus, leve na grelha)
- [x] **Site**: seção "Código aberto" + downloads por versão (dmg v0.2.9 hospedado no
  site com sha256; Windows/Linux → GitHub Releases), badge open source no hero/rodapé,
  link do repositório e **versão em inglês** (`site/en/`) com toggle PT↔EN
- [x] BUSINESS.md com o pivô open source (supera §4 — licenciamento)

## v0.2.11 — Punção de borda e canto com K·MSd (§19.5.2) ✅ (entregue)

> Fecha a lacuna nº 1 das lajes lisas. 311 testes.

- [x] **Pilar de BORDA e de CANTO** (§19.5.2.2/19.5.2.3): perímetro crítico REDUZIDO u*
  (trechos a = mín(1,5d; 0,5c) junto às bordas livres), excentricidade e* e momento
  corrigido MSd = (MSd1 − FSd·e*) ≥ 0; canto = verificação de borda nas duas direções
- [x] **Transferência de momento K·MSd** (§19.5.2.1): K interpolado da tab. 19.2
  (borda: c1/2c2), Wp = ∫|e|·dl por **integração numérica do contorno** — validada nos
  testes contra as fórmulas fechadas (interno e EC2 6.45); MSd desbalanceado tomado da
  envoltória ELU do pórtico (pilar acima × abaixo da ligação, a favor da segurança)
- [x] **Caminho de carga corrigido**: pilar sobre borda LIVRE (sem viga) agora entra na
  grelha como apoio (antes a reação dele simplesmente não existia) — classificador
  interno/borda/canto compartilhado entre análise e dimensionamento
- [x] Composição com §19.5.1 (aberturas reduzem u e Wp), posição/MSd na aba Lajes
  (hover) e no memorial 9.1 (colunas Pos. e MSd)

## v0.2.12 — Armadura de punção dimensionada (§19.5.3.3/4) ✅ (entregue)

> Fecha o pacote "laje lisa profissional". 315 testes.

- [x] **Conectores (studs, α = 90°) dimensionados**: Asw por linha a partir de
  τRd3 = 0,10·(1+√(20/d))·(100ρfck)^⅓ + 1,5·(d/sr)·Asw·fywd/(u·d), com fywd ≤ 300 MPa
  elevado linearmente até 435 MPa p/ 15 < h ≤ 35 cm (§19.4.2) e u reduzido em
  borda/canto — âncora manual: 40×40, d=16, F=800 ⇒ 4 linhas × 14 φ8
- [x] **Extensão até o contorno C″** (§19.5.3.4): linhas adicionadas até
  τSd(C″) ≤ τRd1, com u″/Wp″/e*″ integrados no contorno a 2d da última linha
  (mesma máquina de contornos — funciona em interno/borda/canto e compõe com
  furos §19.5.1 e momento K·MSd)
- [x] **Detalhamento fig. 20.2**: s0 ≤ 0,5d, sr ≤ 0,75d, espaçamento ≤ 2d na linha
  externa; bitola escolhida (φ8–16); esmagamento em C não se "resolve" com armadura
  (nota manda p/ capitel/maior d)
- [x] Spec nas notas da laje, hover da aba Lajes e memorial 9.1 (Arm. = linhas ×
  conectores × φ; falha se C″ não dispensar)

## v0.2.13 — Colapso progressivo (§19.5.4) ✅ (entregue)

- [x] fyd·As,ccp ≥ 1,5·FSd por pilar de laje lisa: área exigida de armadura INFERIOR
  atravessando o pilar (ancorada além de C′) + sugestão em φ16 — nas notas da laje,
  no hover da aba Lajes e no memorial 9.1 (âncora: 800 kN ⇒ 27,6 cm² = 14 φ 16).
  316 testes. Módulo de lajes lisas §19.5 COMPLETO (interno/borda/canto, K·MSd,
  aberturas, studs até C″, colapso progressivo)

## v0.2.14 — PDF das pranchas + zoom acessível (feedback do smoke test Windows) ✅

- [x] **Pranchas em PDF vetorial** (`drawingPdf.ts`): MediaBox = folha exata (A0–A4 em
  pontos, 1:1 com o composeSheet ⇒ imprime NA ESCALA do carimbo), linhas por camada
  com espessura técnica, tracejados, círculos em bézier, textos rotacionados
  (`PdfDoc.textRotated` + páginas com tamanho próprio) e cotas com geometria
  COMPARTILHADA com o DXF (`drawing/dim.ts`) — botão "Baixar PDF" na aba Pranchas
- [x] **Zoom descobrível**: botões +/−/⛶ no editor 2D e no viewer de pranchas (a roda
  já funcionava, mas não era descobrível no Windows) e **zoom da interface inteira**
  com Ctrl/⌘ +/−/0, persistido por máquina (telas com escala alta)

## v0.2.15 — Zoom por botões também no 3D ✅

- [x] Botões +/−/⛶ (vista inicial) no viewer 3D via OrbitControls — fecha o feedback
  de zoom do smoke test Windows nas três superfícies (2D, pranchas e 3D)

## v0.2.16 — Identidade visual ✅

- [x] Logo oficial (pilar em planta com eixos e bolacha Ⓐ/2): remake vetorial fiel em
  `design/logo.svg`, ícones do app regenerados (`tauri icon`), marca inline `IconLogo`
  no TopBar/boas-vindas e no site (nav/rodapé/favicon, PT/EN/downloads)
- [x] `site/tools/publish.mjs`: publicação de versão automatizada com asserts
  (binários, sha256 e patch das 3 páginas) — fim dos seds manuais

## v0.2.17 — Fundações editáveis (fase 1) ✅

- [x] `FoundationOverride` no modelo (por pilar): tipo sapata/estacas/tubulão,
  a×b fixado, nº de estacas fixado, offset do CG (divisa) e prof. de assentamento
- [x] Engine em modo VERIFICAÇÃO: `designFooting({fixed})` e
  `designPileCap({nPilesFixed})` checam as dimensões do engenheiro (σ>σadm /
  sobrecarga de estaca ⇒ falha) em vez de redimensionar; offset vira momento
  N·e somado às sapatas/blocos
- [x] `foundationShape()` (geometria em planta) + **planta de fundações**
  (`buildFoundationPlanDrawing`: eixos, contornos, estacas, S#/B#/T#, cotas de
  assentamento e resumo) — nova opção em Pranchas (SVG/DXF/PDF)
- [x] Inspetor do pilar ganha seção **Fundação** (editar tipo/dimensões/nº de
  estacas/offset/cota + restaurar automático) com recálculo ao vivo sem re-análise
- [x] 2D: contornos tracejados das fundações no nível térreo (cor por status)
- [x] 3D: sólidos de sapatas/blocos/estacas/tubulões sob o térreo (checkbox
  "Fundações"), arranque quando há profundidade de assentamento
- [x] 10 testes novos (verificação fixada, N·e, geometria, planta) — 327 no total
- [ ] Fase 2: sapata de divisa com viga alavanca, sapatas associadas/corridas,
  blocos ≥ 6 estacas (CEB), armadura detalhada de sapatas/blocos em prancha

## v0.2.18 — Viga alavanca + detalhamento de fundações ✅

- [x] `designStrapBeam` (nbr6122/strapBeam.ts): modelo clássico da viga de
  equilíbrio (Alonso) — R1 = N·L/(L−e), alívio N·e/(L−e), M = N·e com tração
  superior; seção h = L/8 crescendo até caber, flexão §17 + estribos (mín. φ6,3)
- [x] `FoundationOverride.strapToColumnId`: no inspetor, sapata com offset ganha
  select "Viga alavanca até (pilar interno)" — sapata passa a ser dimensionada
  CENTRADA p/ R1 amplificada (só a componente perpendicular do offset vira N·e);
  alívio comparado com a reação real do pilar interno (>50% ⇒ atenção) e NÃO
  descontado da fundação dele (a favor da segurança)
- [x] Desenhos: planta de fundações traça o eixo da VA com bw×h; nova prancha
  **Detalhamento de fundações** (célula por fundação com armaduras da sapata
  dir. a/b, tirantes de bloco, tubulão, cotas de assentamento + QUADRO das VAs
  com seção/armadura/estribos/R1/alívio) — SVG/DXF/PDF
- [x] 2D: eixo tracejado da VA com rótulo; 3D: sólido da viga entre a sapata e o
  pilar interno (topo alinhado ao topo da sapata)
- [x] 5 testes novos com âncoras à mão (R1/alívio/M, As 19,43 cm² → 4 φ 25,
  estribo mínimo φ6,3 c/ 20, crescimento de h, e > L/4) — 332 no total
- [ ] Restante da fase 2: sapatas associadas/corridas, blocos ≥ 6 estacas (CEB)

## v0.2.19 — Sapatas associadas + blocos 6–16 estacas (CEB) ✅

- [x] `designCombinedFooting`: sapata associada p/ 2 pilares — retângulo com CG
  na resultante (σ uniforme), estática exata da viga invertida (M− máx. onde o
  cortante zera; M+ nos balanços), altura rígida §22.6.1 crescendo até a flexão
  caber, armaduras long. superior/inferior + transversal, modo verificação com
  `fixed` e avisos (A/B > 5 ⇒ baldrame; resultante perto do bordo)
- [x] `FoundationOverride.combineWithColumnId`: select "Sapata associada com" no
  inspetor; pilar parceiro vira secundário (aponta o dono, espelha status)
- [x] `designPileCap` sem clamp de 5: **6–16 estacas pelo CEB-70** (apud
  Bastos/UNESP) — malha `pileGridDims` linhas×colunas, h ≥ (a−ap)/3 (§22.7.1),
  flexão na seção S1 (0,15·ap) por direção via §17, cortante na S2 (d/2) × VRd2,
  esmagamento no apoio, armadura distribuída sobre as estacas + malha mínima
- [x] `pileLayout` estendido p/ malha retangular (n ≥ 6, linha incompleta centrada)
- [x] Geometria/desenhos: retângulo ROTACIONADO da associada na linha dos
  pilares (2D/3D/plantas), rótulo SA, célula no detalhamento com as 3 armaduras,
  resumo aponta o dono no pilar secundário
- [x] 11 testes novos (âncoras: CEB 2×3 M_S1 = 739 kN·m → As 20,6 cm²;
  associada 2×500 kN → 3,65×1,45, M− 308 kN·m) — 343 no total

## v0.2.20 — Armação de lajes em planta ✅

- [x] `buildSlabRebarDrawing` (drawing/slabRebar.ts): prancha executiva por
  planta de forma — POSITIVAS (face inferior) com barra representativa por
  direção dentro de cada laje (φ c/ s do dimensionamento + L≈ do vão, direção
  da faixa A = 1ª borda do polígono; grelha usa eixos globais X/Y);
  NEGATIVAS (face superior) detectadas por BORDAS COINCIDENTES entre lajes
  vizinhas — barra perpendicular ao apoio estendendo 0,25·ℓ p/ cada lado
  (ℓ = vão perpendicular de CADA laje), spec do lado com maior As de apoio
- [x] Fontes: Marcus (spanSpec/supportSpec), nervurada (barras por nervura +
  negativa na capa) e grelha (malhas X/Y ± superiores)
- [x] Nova opção "Armação de lajes" em Pranchas com seletor de planta —
  SVG/DXF/PDF na escala, com notas executivas (§9.4)
- [x] 4 testes novos (adjacência no projeto exemplo, positivas 2×/laje,
  negativas com 0,25·ℓ, notas) — 347 no total

## v0.2.21 — Grelha de pavimento UNIFICADA ✅

- [x] `analyzeFloorGrid` (analysis/floorGrid.ts): todas as lajes MACIÇAS da
  planta numa malha única — nós compartilhados na borda comum dão CONTINUIDADE
  real entre lajes vizinhas; VIGAS viram barras da grelha com EI real da seção
  (por trecho) e torção fissurada 0,15·GJ (§17.5.1.2); apoios verticais SÓ nos
  pilares do nível (reações diretas p/ punção)
- [x] Dois padrões de carga (g+q e quase-permanente) com UMA fatoração;
  extração POR LAJE: momentos de vão/apoio por direção (fim de barra em linha
  de viga = negativo), flecha RELATIVA ao contorno, reações por pilar
- [x] Degradação controlada: viga fora dos eixos X/Y → apoio rígido; região sem
  caminho a pilar → linhas de viga pinadas (nota); mecanismo → fallback
  automático p/ a grelha por laje (comportamento anterior)
- [x] slabRun: método "grelha" agora usa a unificada por planta quando
  disponível (punção filtrada aos pilares que apoiam a LAJE diretamente);
  Marcus continua disponível como método
- [x] Âncora analítica: 2 lajes 4×8 contínuas ⇒ M⁻ na borda comum ∈ [16;24]
  ≈ w·l²/8 = 20 kN·m/m, M+ ≈ 9/128·w·l², Σreações = carga total; a grelha
  por laje rotulada reporta < 70% do negativo real — 7 testes novos, 354 total

## v0.2.22 — Mesa colaborante (seção T §14.6.2.2) ✅

- [x] `effectiveFlange`: bf = bw + Σ mín(0,5·b2; 0,10·a) por lado com laje;
  a = l / 0,75·l / 0,60·l conforme continuidade do vão (detectada pelos
  negativos reais da envoltória)
- [x] `designTBeamFlexure` (§17): tenta retangular bf (LN na mesa); senão
  decompõe abas (Mf = 0,85·fcd·(bf−bw)·hf·(d−hf/2)) + alma retangular bw;
  x/d ≤ 0,45; As mínima na alma
- [x] analyze/designBeams: detecção automática das lajes coladas ao vão
  (borda colinear ≥ 50%, por lado; nervurada usa a capa como hf), distância
  livre b2 ≈ extensão ⊥ da laje − bw; POSITIVO usa a seção T (campo
  `flange` + nota "Mesa colaborante bf = … (§14.6.2.2)"); negativos seguem
  retangulares (mesa tracionada)
- [x] Âncoras: bf 92 cm p/ bw 20/vão 6 m contínuo; Md 200 ⇒ As 8,74 cm²
  (T) vs 9,79 cm² (retangular) — economia ~11%; LN na alma Md 420 ⇒
  As 20,44 cm² — 7 testes novos, 361 no total
- [ ] Futuro: inércia T também na ANÁLISE (rigidez do pórtico) — hoje o
  pórtico segue retangular (conservador p/ flechas)

## v0.2.23 — Pilar-parede / núcleo rígido (§15.9 + §18.5) ✅

- [x] `designWallColumn`: parede (maior dimensão > 5× espessura) decomposta em
  LÂMINAS de ≈ 3·h (§15.9.3); N por lâmina pela distribuição linear
  σ = N/A ± M_forte·y/I (flexão forte vira diferença de normais); esbeltez
  local λi = 3,46·le/h na espessura com momento mínimo + pilar-padrão; quinhão
  do momento fraco por largura; lâmina TRACIONADA vira tirante (As = |N|/fyd)
- [x] Mínimos §18.5: malha vertical por face (passo ≤ mín(20 cm; 2·h)) e
  horizontal ≥ máx(25% da vertical; 0,15%·Ac) por metro — specs prontas
- [x] columnRun: detecção automática (retangular com razão > 5); As das
  lâminas vira PISO do dimensionamento à flexo-composta oblíqua (interação
  continua valendo p/ desenho); λ > 90 ⇒ método rigoroso (nota); seção L com
  aba > 5× ganha alerta p/ verificação por abas
- [x] UI: tag "PAREDE" na aba Pilares com tooltip (lâminas, λ, malhas)
- [x] Âncoras: parede 150×25 ⇒ 2 lâminas de 75 com N 2400/600 (Σ ✓),
  λ = 38,8, tirante de borda −1500 kN — 6 testes novos, 367 no total

## v0.2.24 — Pilares executivos (elevação) ✅

- [x] `buildColumnElevationDrawing`: elevação executiva por pilar —
  fundação esquemática com ARRANQUES (l0 acima da fundação + gancho),
  emendas por TRASPASSE em cada pavimento (§9.5.2; comprimento = lb, a favor
  da segurança p/ emenda comprimida), estribos na distribuição real por
  tramo, cotas de nível e pé-direito, gancho no topo (10φ), seção
  transversal em escala real com as barras e QUADRO DE FERROS (C por tramo,
  kg por posição, arranques, total)
- [x] Pranchas: nova opção "Pilar — elevação" com seletor de pilar
  (SVG/DXF/PDF na escala, carimbo)
- [x] 5 testes (traspasse = tramos − 1, estribos ≥ Σ real, pontos da seção
  = barsN, C = pé-direito + lap) — 372 no total

## v0.2.25 — Refinamentos de análise (item 7) ✅

- [x] **Inércia T no pórtico** (§14.6.2.2): vigas com laje colada ganham
  `props` com Iz da seção T bruta (a = 0,75·l típico; área p/ peso próprio
  segue retangular — a laje já pesa por conta própria); flechas e
  distribuição de esforços mais realistas (aviso no modelo)
- [x] **Excentricidade do vento 7,5% da face** (NBR 6123 §6.6): momento
  torsor no nó mestre do diafragma por pavimento (sinal único por caso; a
  envoltória ±X/±Y cobre os dois giros em plantas ~simétricas — nota p/
  plantas muito assimétricas); teste do diafragma atualizado p/ cinemática
  de corpo rígido COM rotação
- [x] **Redistribuição de M⁻ das vigas** (§14.6.4.3): δ ∈ [0,75; 1] nas
  configurações (padrão = sem); alívio médio volta ao vão (equilíbrio) e
  x/d ≤ (δ − 0,44)/1,25 verificado por apoio (falha se violado)
- [x] γz > 1,30 já tinha guarda ('inválido' + aviso de P-Δ rigoroso) ✓
- [x] 6 testes novos (I_T = 0,006473 m⁴ = 1,80× retangular; δ = 0,85 nos
  negativos com alívio no vão; rz ≠ 0 no diafragma) — 377 no total
- [ ] Fica p/ o futuro: P-Δ iterativo por combinação (γz cobre §15.7.2 até
  1,30), Ca da Fig. 4 digitalizado, quinhão trapezoidal explícito no Marcus

## v0.2.26 — Escadas em L e U com patamar ✅

- [x] `StairParams.kind` (reto/L/U) + `landingDepth`; select no inspetor
- [x] `designStairLanding`: lance + patamar CONTÍNUOS (patamar sem apoio
  próprio — esquema conservador clássico): cargas por trecho (lance ×1/cosθ
  + meia altura de degraus; patamar plano), reações exatas e Mmax onde
  V = 0; flecha Branson, Blondel, nota da DOBRA (barras cruzando o canto —
  empuxo ao vazio)
- [x] 3D: U = dois lances paralelos (sobe/volta) + patamar a meia altura;
  L = lance no lado maior + patamar de canto + lance ⊥ — degraus e mísulas
  reais nos dois lances
- [x] Âncora: lance 2,40 + patamar 1,20 ⇒ RA = 22,55 kN, Mmax = 19,6 kN·m/m
  em x = 1,74 m — 4 testes novos, 381 no total
- [ ] Futuro: autoportante, viga central, caracol; patamar com apoio próprio

## v0.2.27 — Vigas-parede e consolos (§22.4/§22.5) ✅

- [x] `designDeepBeam`: detecção l/h < 2 (biap.)/< 3 (contínua); tirante
  CEB (z = 0,2·(l+2h) | 0,6·l | 0,2·(l+1,5h)) concentrado na base com
  ancoragem total, malha de alma 0,075%·b/face e biela do apoio ≤ 0,85·αv·fcd
- [x] Integração automática no designBeams: viga curta e alta troca a flexão
  pelo tirante (As = máx) com notas §22.4 no vão
- [x] `designCorbel`: curto (biela-tirante z = 0,8·d, Hd ≥ 0,2·Fd, costura
  0,4·As em estribos horizontais), muito curto (atrito-cisalhamento μ = 1,4)
  e a/d > 1 vira balanço comum — exportado p/ uso via Copiloto/API (UI de
  consolo como elemento fica p/ o futuro)
- [x] 6 testes com âncoras à mão — 387 no total

## v0.2.28 — Consolo como elemento do pilar ✅

- [x] `CorbelDef` no modelo (nível, face 0/90/180/270, b×d, a, Fd, Hd)
- [x] Inspetor do pilar: seção "Consolos" com adicionar/editar/remover e
  VERIFICAÇÃO AO VIVO via designCorbel (tirante, costura, biela OK/FALHA)
- [x] 3D: caixa do consolo na face do pilar com topo no nível escolhido
- [x] Nota honesta: Fd é de cálculo e não entra no pórtico automaticamente
- [ ] Futuro: consolo na prancha do pilar (elevação) e carga → pórtico

## v0.2.29 — Consolo no pórtico + elevação do pilar ✅

- [x] buildModel: carga do consolo entra no caso G como Fd/1,4 (característica)
  no nó do pilar do nível, COM o momento da excentricidade (e = meia seção + a)
  — o consolo flete o pilar; aviso no modelo; ΣFz fecha exato no teste
- [x] Elevação do pilar: caixa do consolo (face ±) com face inclinada, tirante
  com alça desenhado e texto de verificação (tirante + costura + regime §22.5,
  alerta de biela)
- [x] 3 testes (equilíbrio +100 kN exato, momento no pilar, desenho) — 390

## v0.2.30 — Muro de arrimo + radier (engine) ✅

- [x] `designRetainingWall`: Rankine (Ka), tombamento/deslizamento FS ≥ 1,5,
  σ na base (núcleo central), fuste/talão como balanços por metro, notas de
  drenagem (barbacãs) e face tracionada — âncora Ea = 37 kN/m, FS tomb = 3,0
- [x] `designRaft` (rígido): planta pelos eixos + balanço, pressão linear
  pela resultante (ex/ey), punção §19.5 com a carga real de cada pilar,
  flexão por faixas (M ≈ σd·l²/10) com malha dupla — nota honesta de
  pré-dimensionamento (flexível/Winkler no futuro)
- [x] Exportados p/ Copiloto/API; 7 testes — 397 no total
- [x] Muro como ELEMENTO desenhável (2D/3D/prancha) — feito na v0.2.69
- [ ] Futuro: radier como elemento desenhável e radier flexível sobre Winkler

## v0.2.31 — Geometrias reais: sapata piramidal e consolo trapezoidal ✅

- [x] `FootingResult.h0` = máx(h/3; 15 cm): sapata TRONCOPIRAMIDAL por padrão
  (rodapé h0 + faces inclinadas até h junto ao pilar) com nota executiva;
  select "Forma da sapata" (piramidal/reta) no inspetor
- [x] 3D: FrustumMesh (tronco de pirâmide real sobre o rodapé) p/ sapatas
- [x] Consolo: `CorbelDef.tipH` (altura da ponta ≥ h/2, §22.5) com campo no
  inspetor; 3D com WedgeMesh (perfil trapezoidal — retângulo + mísula)
- [x] 398 testes

## v0.2.32 — Radier visível no modelo ✅

- [x] `FoundationParams.raft` (espessura + balanço) nas Configurações de
  fundação: liga o radier sob todo o edifício
- [x] 3D: placa do radier (bounding dos pilares + balanço) substitui os
  sólidos das fundações diretas quando ativa
- [x] Cálculo continua via `designRaft` (rígido, punção por pilar) —
  Copiloto/API; card na aba Fundações e muro DESENHÁVEL ficam p/ a próxima

## v0.2.33 — Modo unifilar no 3D (PR #1 — @danubiolagoa) ✅

- [x] PRIMEIRA CONTRIBUIÇÃO EXTERNA: modo unifilar (só os eixos do pórtico)
  p/ visualizar diagramas — obrigado @danubiolagoa!
- [x] Aplicado sobre o main atual (o branch estava 15 versões atrás) com
  co-autoria no commit; ajustes de review: checkbox só com análise rodada
  (evitava cena vazia), acesso O(1) aos nós, linewidth removido (WebGL ignora)

## v0.2.34 — Vibração de piso (§23.3) ✅

- [x] `checkFloorVibration`: f₁ = 18/√δ (Rayleigh; δ = flecha IMEDIATA
  quase-permanente — fluência removida, fissuração mantida a favor da
  segurança) ≥ 1,2·fcrit; `fcritForUse` pelo rótulo NBR 6120 (academia 8 ·
  dança 7 · escritório 4 · demais 3,5 Hz — Tabela 23.1, valores adotados)
- [x] Integrado ao runSlabDesign p/ TODOS os métodos (Marcus, grelha
  unificada, nervurada): campo `vibration`, nota §23.3 e status atenção
- [x] UI: coluna f₁ (Hz) na aba Lajes com chip ok/err e tooltip do limite
- [x] 4 testes (âncora 18/√4 = 9 Hz) — 402 no total

## v0.2.35 — Pacote de geometria curva ✅

- [x] `arcPoints`/`arcLength` (corda + flecha, R = c²/8s + s/2): discretização
  com erro de corda ≤ 2 cm (2–24 subdivisões automáticas)
- [x] Inspetor da VIGA: "Curvar trecho" (nº + flecha em cm, + = esquerda do
  sentido) — o trecho vira polilinha em arco; seções por trecho preservadas;
  a torção da viga curva o pórtico já captura (§17.5 dimensiona)
- [x] Inspetor da LAJE: "Curvar borda" (+ = p/ FORA, detecção automática do
  lado pelo centróide) — Marcus sai (não retangular) e a grelha assume
- [x] Tudo desfazível (⌘Z); 4 testes de âncora geométrica — 406 no total
- [ ] Futuro: ferramenta de arco no ato do desenho + arco reeditável (metadado)

## v0.2.36 — ALVENARIA ESTRUTURAL Fase 1 (NBR 16868) ✅

- [x] `MasonryWall` no modelo (polilinha, bloco concreto/cerâmico, t 14/19,
  fpk de prisma) + ferramenta "Parede estrutural" no editor (polilinha c/
  snap/orto, Enter finaliza), camada 2D roxa e paredes no 3D
- [x] `checkMasonryWall`: compressão simples da 16868 — fk = 0,7·fpk
  (concreto)/0,6 (cerâmico) área bruta, γm = 2,0, λ = hef/tef ≤ 24 (não
  armada), NRd = fd·t·[1 − (λ/40)³]; fpk mínimo sugerido
- [x] `runMasonry`: acúmulo vertical por pavimento (pp 14 kN/m³ + meia
  distância livre das lajes coladas) por parede idêntica entre plantas
  compartilhadas; aba "Alvenaria" com tabela por parede×pavimento e
  ESPECIFICAÇÃO de fpk por pavimento; edição na lista do inspetor do projeto
- [x] Âncora: bloco 14/pé 2,80/fpk 6 ⇒ λ=20, R=0,875, NRd=257,25 kN/m —
  7 testes novos, 410 no total
- [ ] Fase 2: grupos de paredes c/ aberturas, contraventamento ao vento,
  flexocompressão/cisalhamento, graute+armadura; Fase 3: modulação
  1ª/2ª fiada + elevações + quantitativo de blocos; site: seção "Módulos"

## v0.2.37 — ALVENARIA Fase 2: aberturas + vento ✅

- [x] `masonryPiers`: aberturas (x + largura no inspetor) criam trechos
  (grupos isolados) com concentração de carga pela tributária das vergas —
  pior trecho governa a compressão
- [x] `checkMasonryShearFlex`: cisalhamento fvk = 0,15+0,5·σpre ≤ 1,4 MPa
  (σ = 0,9·Gk/A), flexocompressão linear σ = N/A ± M/W, borda comprimida
  ≤ fd e borda TRACIONADA ⇒ bloco triangular exato (Lt, T) → graute +
  As = T/fyd (aço integral, 16868)
- [x] runMasonry F2: G/Q separados no acúmulo; vento por pavimento
  (computeWind reaproveitado) distribuído às paredes alinhadas por I = t·L³;
  coluna "Vento τd/fvd" na aba Alvenaria com tooltip (Vd, Md, As de graute)
- [x] Âncoras: porta central ⇒ concentração 1,20; parede 4 m c/ Md=180 ⇒
  σmin = −160,8 kPa, T = 5,71 kN, As = 0,13 cm² — 5 testes, 415 no total
- [ ] Fase 3: modulação 1ª/2ª fiada + elevações + quantitativo de blocos

## v0.2.38 — ALVENARIA Fase 3: modulação + elevações + blocos ✅

- [x] `modulateWall`: módulo M-20 (bloco 39+1, meio 19+1, fiada 20 cm),
  amarração defasada (fiada A começa com inteiro, B com meio), aviso de
  comprimento não modular, última fiada em CANALETA (cinta de respaldo)
- [x] `buildMasonryElevationDrawing`: elevação com TODOS os blocos fiada a
  fiada, aberturas recortadas + VERGA em canaleta (apoio 30 cm, 1 φ 10),
  cotas (módulos e fiadas) e QUADRO DE BLOCOS por pavimento
- [x] Pranchas: "Alvenaria — elevação" com seletor de parede (sem exigir
  análise) — SVG/DXF/PDF com carimbo
- [x] Âncora: 4,00×2,80 ⇒ 20 módulos, 14 fiadas, A=10 int/B=9+2 meios,
  canaletas 9+2 — 4 testes, 419 no total
- [ ] Futuro: janelas c/ peitoril (contraverga), pontos de graute do vento
  desenhados na elevação, quantitativo global de blocos no Quantitativos

## v0.2.39 — ALVENARIA Fase 4: integração ✅

- [x] Lajes reconhecem PAREDES como apoio (nearBeam → vigas OU alvenaria)
  — pavimento 100% alvenaria dimensiona a laje normalmente
- [x] TRANSFERÊNCIA alvenaria→concreto: masonryWallStackLoads (g/q
  acumulados na base) aplicados como carga linear nas vigas colineares do
  pavimento inferior de planta diferente — mesmo mecanismo das cargas de
  parede; efeito arco NÃO abatido (a favor da segurança)
- [x] `archEffect` (calculadora, padrão Alvest): h ≥ 0,6·L ⇒ wViga = w·L/(4h),
  resto vai aos apoios
- [x] Janelas: peitoril no inspetor (0 = porta) + CONTRAVERGA em canaleta na
  elevação; juntas de controle: aviso quando parede > 15 m
- [x] 4 testes (laje só-paredes dimensiona; ΣFz cresce com a transferência;
  arco w=50/L=4/h=2,8 ⇒ 17,86 kN/m) — 423 no total
- [ ] Fase 5: interação/uniformização de grupos, catálogo de fabricantes,
  paredes λ > 24 armadas

## v0.2.40 — Ícone próprio da alvenaria na barra ✅

- [x] `IconMasonry` (tijolos com amarração): a ferramenta "Alvenaria
  estrutural" deixou de dividir o ícone com "Carga de parede" (pareciam
  botões duplicados na sidebar)

## v0.2.41 — P-Δ iterativo real (análise avançada 1/5) ✅

- [x] `assembleElasticSystem`/`makeNodalSolver` (solve.ts): K do passe ELU
  fatorizada uma vez; cada iteração P-Δ é só um back-substitution
- [x] `runPDelta`: por direção de vento, na combinação ELU governante —
  cortantes fictícios V_i = P_acum·drift_i/h_i nos mestres do diafragma,
  re-resolvidos até convergir (tol 0,5%, máx 12 it., detecção de divergência)
- [x] Fator adotado = MÁX(0,95·γz; P-Δ); γz > 1,30 com P-Δ convergido ⇒
  o P-Δ assume (análise de 2ª ordem §15.7.3) em vez de só avisar; divergência
  ⇒ alerta de instabilidade
- [x] Validação física: no projeto exemplo o P-Δ converge em poucas iterações
  e fica a ±10% do γz (teoria: γz É estimativa de P-Δ); monotônico com a
  carga — 3 testes, 426 no total
- [ ] Próximos da análise avançada: NLF por barra (Branson iterativo),
  etapas construtivas, protensão, modal/sismo

## v0.2.43 — Análise modal + sismo NBR 15421 (análise avançada 2/5) ✅

- [x] `nbr/nbr15421/seismic.ts`: zonas (tab. 1), Ca/Cv (tab. 3 c/ interpolação
  0,10–0,15g), espectro de projeto Sa(T) (§5.3), I (§7), R/Ω0/Cd (tab. 6),
  Ta = CT·hn^x e Cup (§9.2), Cs com teto ags1/(T·R/I) e piso 0,01 (§9.1),
  distribuição vertical Cvx com expoente k (§9.3), θ de estabilidade (§9.6)
- [x] `analysis/modal.ts`: análise modal por FLEXIBILIDADE condensada nos
  mestres do diafragma (ux/uy por pavimento; K ELS fatorizada — cada carga
  unitária é um back-substitution) + autovalores por Jacobi cíclico; períodos,
  formas, massa efetiva por direção (critério ≥ 90%)
- [x] `analysis/seismic.ts`: forças horizontais equivalentes com T modal
  limitado a Cup·Ta, zona 0 isenta, zona 1 processo simplificado (1%·Wx),
  drifts δx = Cd·δxe/I contra limites por categoria (0,020/0,015/0,010·hsx)
  e θ ≤ 0,5/Cd — relatório por direção e pavimento
- [x] UI: Configurações → "Sismo (NBR 15421)" (zona, ag do mapa, terreno,
  categoria, sistema, fração de Q); aba Estabilidade com modos + tabelas
  sísmicas; memorial com bloco modal/sismo
- [x] 26 testes novos (452 no total): âncoras à mão do espectro/Ca/Cv/Cs/k,
  Jacobi e shear building 2 GDL com solução fechada, massa efetiva = 100%,
  H = Cs·W, ΣFx = H, teto Cup·Ta, monotonicidade com solo mais mole
- [x] ~~Fase 2: sismo nas combinações + torção acidental~~ → v0.2.44

## v0.2.44 — Sismo fase 2: EQ± no pórtico + combinações excepcionais ✅

- [x] Casos EQXP/EQXN/EQYP/EQYN reais: forças do FHE aplicadas nos mestres
  no MESMO solvePass dos demais casos (modal roda ANTES do solve; molas de
  fundação ⇒ modal + forças recalculados no 2º passe)
- [x] Torção acidental de 5% (§9.4): Mta = Fx·0,05·L⊥ no diafragma (sinal
  único por caso; envoltória ±X/±Y cobre os dois giros)
- [x] Combinações últimas EXCEPCIONAIS (NBR 8681 §4.3.3): 8 combos ELU 5 —
  1,2G + E + ψ2·Q (desfav.) e 1,0G + E (fav.) — na envoltória e no
  dimensionamento de vigas, pilares e fundações; planta de cargas com EQ
- [x] Relatório §9.5/§9.6 reaproveita os deslocamentos dos casos resolvidos
  (uma fonte só de verdade); e (excentricidade) exibido por direção
- [x] +8 testes (460): 8 combos excepcionais com fatores exatos, equilíbrio
  Σreações = H por direção, e = 5%·L⊥ conferido no bbox, relatório ≡ caso
  resolvido, envoltória Mz obrigada a crescer em zona 4/solo E, planta de
  cargas com EQ, zona 0 sem casos/combos
- [x] ~~Fase 3: método espectral (SRSS, 0,85·H)~~ → v0.2.45

## v0.2.45 — Sismo fase 3: método espectral §10 ✅

- [x] `analysis/spectral.ts`: resposta por modo p_k = (I/R)·Sa(T_k)·g·Γ_k·M·φ_k
  (Γ·φ invariante à normalização), cortantes de pavimento por modo, combinação
  SRSS (§10.3) com modos até ≥90% de massa (§10.1), forças estáticas
  equivalentes das diferenças dos cortantes SRSS, regra do cortante mínimo
  0,85·H (§10.4)
- [x] Integração: `method: 'equivalente' | 'espectral'` nos parâmetros; as
  forças espectrais entram nos MESMOS casos EQ± (torção acidental 5% e
  combinações excepcionais preservadas); zona 1 mantém o simplificado;
  fallback p/ FHE sem modos (com nota)
- [x] UI: seletor de método nas Configurações; linha espectral por direção
  (modos, % massa, Ht, fator 0,85·H/Ht) na aba Estabilidade e no memorial
- [x] +9 testes (469): âncora SRSS à mão (2 GDL, Γ e cortantes por modo,
  hypot na base e no topo), 1 modo ≡ FHE com Sa constante, regra 0,85·H
  exata, equilíbrio Σreações = H espectral, piso 0,85·H vs FHE no projeto
  exemplo, combos excepcionais mantidos

## v0.2.46 — Fundações em desnível (aclive/declive) + tutorial no site ✅

- [x] Cota de assentamento ESTRUTURAL: o `depth` do editor de fundações
  rebaixa o nó de apoio (z = nível 0 − depth) e cria um tramo de ARRANQUE
  no pórtico (spanIndex −1, mesma seção) — rigidez, esbeltez do tramo e
  reações passam a sentir o desnível; baldrames seguem no nível 0
- [x] `nbr/nbr6122/adjacentFootings.ts`: verificação §7.7 de sapatas
  vizinhas em cotas diferentes — reta entre bordos com α mínimo da
  VERTICAL (60° solos pouco resistentes / 45° resistentes / 30° rochas
  ⇒ a ≥ Δh·tan α), classe estimada da σadm, aviso com ordem executiva
  ("a mais profunda primeiro"); tabela na aba Fundações
- [x] +7 testes (476): a_min à mão por classe (tan 45/30/60), gap de
  retângulos (sobreposição ⇒ 0), pares distantes ignorados, apoio
  rebaixado com arranque de comprimento exato, equilíbrio com peso do
  arranque, §7.7 disparando no analyze (Δh 2 m passa / 3,5 m reprova)
- [x] Site: página /tutorial/ (manual passo a passo) + PDF gerado
  (downloads/HyperFrame-Tutorial.pdf) com visualização no navegador

## v0.2.47 — Viga alavanca inclinada entre cotas diferentes ✅

- [x] 3D: a viga alavanca liga o TOPO da sapata de divisa ao TOPO da
  fundação do pilar interno — inclinada quando as cotas diferem
  (rotationZ = atan2(Δz, L), comprimento hypot; euler [0, yaw, pitch]);
  validado numericamente na app (0,40489 rad p/ Δz 1,5 m / L 3,5 m)
- [x] Sapata ASSOCIADA com cotas diferentes: adota a MAIS FUNDA do par
  com nota explicando a decisão (+1 teste, 477)
- [x] Label do inspetor corrigido: "Prof. de assentamento" agora diz que
  o apoio desce no pórtico (era "— desenho/3D", desatualizado da v0.2.46)

## v0.2.48 — Associada em desnível: o par desce junto ✅

- [x] Bug do print do Cândido: associada com cota funda deixava o pilar
  PARCEIRO parado no nível 0 e a placa flutuando lá embaixo. Agora a cota
  é única do par (máx das duas) em TRÊS lugares coerentes: buildModel
  (ambos os apoios descem + arranque nos dois), foundationRun (item
  secundário carrega a cota) e 3D (arranque desenhado também p/ o
  secundário — movido antes do skip de shape)
- [x] Validação numérica in-app: dois arranques h = 2 m e placa com topo
  em −2,0 m; +1 teste (478) — apoios do par em base−1,8, arranques nos
  dois, secundário com depth herdado

## v0.2.49 — Ca do vento: Fig. 4 digitalizada de verdade ✅

- [x] Feedback de usuário: coeficientes de arrasto incorretos. A grade
  antiga (5×5, interpolação linear) capava h/l1 em 6 e Ca em 1,6 —
  lâmina alta (l1/l2=4, h/l1=20) recebia 1,6 quando a figura dá ~1,9–2,2
  (INSEGURO) e torre estreita (l1/l2=0,2) recebia 1,02 quando a figura
  dá 0,7 (+45% desperdício)
- [x] Fig. 4 da NBR 6123:1988 digitalizada da própria norma (página 20
  rasterizada + extração das iso-curvas com erosão morfológica da grade
  + âncoras da borda esquerda: 1,3@h/l1=0,80 … 2,1@38,8): grade 10×8
  (l1/l2 0,2–4 × h/l1 0,5–40, Ca 0,7–2,2), interpolação BILINEAR EM LOG
  (eixos da figura são logarítmicos), clamp no contorno
- [x] Testes reescritos (+2, 480): nós da grade, âncoras de literatura
  (cubo ≈1,14; l1/l2=2 h/l1=1,5 ≈1,3; torre quadrada h/l1=10 ≈1,36),
  interpolação log conferida à mão, teto/piso, monotonicidade nas duas
  direções

## v0.2.50 — Negativa de extremidade ancorada no apoio (feedback de usuário) ✅

- [x] Bug apontado por usuário (print): a negativa do apoio de EXTREMIDADE
  era calculada e desenhada SIMÉTRICA (2·lado, centrada no eixo) — metade
  da barra saía da viga flutuando na horizontal, e o quadro de ferros
  levava o comprimento dobrado nesse trecho
- [x] detailing.ts: extremidade (1º negLeft / último negRight) agora corre
  só p/ dentro do vão (corte no momento nulo + al + lb) + embed de 10 cm
  no apoio (NEG_EDGE_EMBED) + gancho vertical; escalonada idem; nota
  própria no quadro; flag edge no BeamDetailSpan
- [x] beamDetail.ts: desenho ancorado na face (entra 10 cm no apoio e corre
  p/ o vão) em vez de centrado no eixo — apoio interno segue cavalgando
- [x] +2 testes (482): extremidades com edge e run ≤ vão + embed; internos
  sem flag

## v0.2.51 — Redesign da UI: tela inicial, dark/light e design system do site ✅

- [x] Tela inicial virou página de verdade (substitui o modal): marca em
  Bricolage Grotesque, chips das normas, badge de versão, card de ações e
  lista de PROJETOS RECENTES (localStorage, registrados ao abrir/salvar no
  desktop, data relativa, remover da lista)
- [x] Design system alinhado ao site (Looper): dark padrão em tinta quente,
  light em papel #fbfaf5; tokens novos (accent-fill/fg, grid-strong,
  el-column-*, tooltip-*); botões pílula, títulos de seção com bolinha
  laranja, modais 14px; fontes do site embutidas offline (Bricolage +
  JetBrains Mono, +117 KB)
- [x] Toggle dark/light na topbar e na tela inicial (persiste por máquina);
  canvases acompanham o tema: fundo/grid/gizmo do 3D e cores da planta 2D
- [x] Tooltips estilizados na sidebar (ferramenta + atalho + como usar) e
  nos ícones da topbar; engrenagem redesenhada (parecia um 2º sol)
- [x] Modo apresentação na statusbar: amplia a UI p/ 130% num clique (mesmo
  mecanismo do ⌘+/⌘−) — projetor/meetup
- [x] Nada de cálculo tocado — 482 testes seguem passando; typecheck ok

## v0.2.69 — Issue #36: muro de arrimo com tela, água, desenho e memorial

> O cálculo do muro existia só no motor, sem tela, sem água e sem saída. Agora
> o muro é um elemento do projeto: lança-se na planta, os números aparecem na
> hora e saem o desenho de armação e o memorial.

**Lançar e editar**
- [x] Ferramenta **Muro de arrimo (A)**: clique os pontos do eixo do fuste e
  Enter; o terrapleno fica à esquerda do traçado (botão inverte o lado)
- [x] O muro é **isolado** (não entra no pórtico): calcula na hora, sem rodar a
  análise, e editar o muro não derruba os resultados do edifício
- [x] Painel do muro: geometria (fuste, base, ponta, talão, cota), terrapleno
  (peso específico, atrito, sobrecarga, talude), água, solo de apoio, dente,
  passivo e critérios — com **Dimensionar base** (menor base que fecha tudo, de
  5 em 5 cm) e **Pré-dimensionar** (espessuras usuais para a altura)
- [x] Seleciona, arrasta, entra na janela de seleção, no Selecionar tudo e no
  mover/alinhar; aparece em planta (fuste, base tracejada, terreno) e **no 3D**
- [x] Lista de muros no painel do projeto e aba **Muros de arrimo** nos
  resultados

**Cálculo (por metro de muro)**
- [x] Empuxo de **Rankine** no plano vertical pela extremidade do talão, ativo
  ou **em repouso** (Jaky), com **terrapleno inclinado** (β ≤ φ, empuxo paralelo
  ao talude)
- [x] **Água**: nível atrás do muro ⇒ solo submerso abaixo dele, pressão
  hidrostática e **subpressão** na base; sem água, a nota de drenagem
  (barbacãs e colchão drenante) vai para o desenho
- [x] **Sobrecarga** no terrapleno entra no empuxo e não como peso
  estabilizante; padrão de 20 kN/m² (NBR 11682), com aviso quando menor
- [x] **Tombamento ≥ 2,0 e deslizamento ≥ 1,5** (NBR 11682), editáveis
- [x] **Tensões na base** (NBR 6122 §7.6.2) sem e com a sobrecarga sobre o
  talão: σmáx ≤ σadm e pelo menos 2/3 da base comprimida; fora do terço
  central vira atenção
- [x] **Dente** sob a base e **empuxo passivo** (não conta · só no dente ·
  altura toda), dividido por um redutor (padrão 2); terra na frente do muro
- [x] **Concreto (NBR 6118)**: fuste, talão, ponta e dente como balanços —
  flexão, armadura mínima, cortante sem estribos (§19.4.1) e **fissuração** na
  combinação frequente (aumenta a armadura até wk caber no limite da classe de
  agressividade); distribuição pela tabela 19.1; ancoragem do fuste na base

**Saídas**
- [x] **Desenho da seção** com as armaduras N1…N10, cotas, diagrama do empuxo,
  tensões na base, **quadro de ferros** e quadro das verificações — na janela
  do muro, em Pranchas (avulso e na composição), em **DXF** e em **PDF** com
  moldura e carimbo
- [x] **Memorial**: seção 12.3 do memorial do edifício e **memorial avulso do
  muro** (dados, quadro de forças, verificações com as contas, diagrama de
  pressão, dimensionamento das seções, quadro de ferros)
- [x] Quantitativos do muro: aço por posição, concreto e fôrma

**Corrigido junto**
- [x] A ferramenta **Alvenaria estrutural** não aceitava os cliques na planta e
  o atalho M do rótulo não existia — os dois funcionam
- [x] Texto alinhado à direita nos desenhos em PDF saía centralizado

**Fora desta versão**
- [ ] Solo em camadas (hoje: um solo no terrapleno e outro no apoio)
- [ ] Muro de subsolo travado pelas lajes (hoje: muro em balanço; o empuxo em
  repouso já existe)
- [ ] Fuste de espessura variável e contrafortes
- [ ] Estabilidade global do talude, recalques e sismo
- [ ] Armadura do muro na vista 3D; muro nos quantitativos e no custo do edifício

## v0.2.86 — Issue #63: faixa de bitolas, estribo, comprimento de barra e ponto fixo por pilar

> Pedidos de @iportugalengenharia-lang. Sem nada escolhido na seção nova, as
> bitolas e os comprimentos seguem os de antes.

- [x] **Faixa de bitolas longitudinais por elemento** (Parâmetros do projeto →
  Armaduras): vigas, pilares, lajes e escadas, fundações. Quando a faixa não
  resolve a peça, ela sai com aviso, nunca como ok
- [x] **Bitola do estribo** de vigas (até bw/10, §18.3.3.2) e de pilares (no
  mínimo φ/4, §18.4.3); estribo mais grosso reduz a altura útil
- [x] **Comprimento máximo da barra**: emenda por traspasse acima dele, nas vigas
  e nos muros de arrimo
- [x] **Comprimento mínimo**: a positiva curta vira barra contínua com a do vão
  vizinho, quando quantidade, bitola e altura são iguais e o total cabe no máximo
- [x] **Ponto fixo guardado em cada pilar** ao mudar a seção
- [x] Barras da viga em 2 camadas: a quantidade agora cobre o momento com a
  posição real das barras (podia faltar cerca de 1%, e a conferência reprovava)

**Fora desta versão**
- [ ] Escolher a posição da emenda (hoje divide a barra em peças iguais)
- [ ] Comprimento mínimo para as negativas
- [ ] Faixa de bitolas em reservatórios, radier e muros de arrimo

## v0.2.85 — Issue #17: armaduras das maciças no 3D e negativa só onde há laje

> Pedido de @Eng-Carlos. **Correção de segurança (treliçada contínua e nervurada
> em uma direção)**: com laje vizinha em metade da borda, o painel inteiro era
> calculado como engastado, e as vigotas do trecho sem vizinha saíam com armadura
> positiva a menos. Painéis assim precisam ser reanalisados.

- [x] **Lajes maciças no 3D**: malha inferior nas duas direções (interrompida nos
  vazios), negativas sobre os apoios contínuos e principal do balanço, com clique
  para ver bitola, passo e comprimento
- [x] **Negativa da treliçada barra a barra**: reta onde há laje do outro lado do
  apoio, dobrada na viga onde não há; na vizinha curta, para antes da borda livre
- [x] **Cessão por trecho**: a negativa que a vizinha já arma sai só do trecho
  comum, na planta, no 3D e na lista de aço (antes a lista contava em dobro com
  vizinha maciça mais armada)
- [x] **Engaste de vigotas e nervuras em uma direção** só com laje vizinha em pelo
  menos 95% da borda
- [x] Beiral mais curto que a laje vizinha não é mais tratado como sem laje do
  outro lado (aviso de torção indevido na v0.2.84)

**Fora desta versão**
- [ ] Reforço das aberturas no 3D
- [ ] Beiral em laje treliçada
- [ ] Armadura inferior do balanço (item 20.6 citado na #17): falta o texto oficial
- [ ] Armadura em leque no canto do beiral (hoje: nota no resultado)

## v0.2.84 — Issue #17: laje por contorno livre, sem viga auxiliar

> Pedido de @Eng-Carlos. **Correção de segurança (método da grelha)**: a carga
> do beiral com uma só borda apoiada não chegava às vigas, aos pilares nem às
> fundações, sem aviso. Projetos com beiral na grelha precisam ser reanalisados.

- [x] **Ferramenta Laje com três modos**: dentro das vigas (1 clique), retângulo
  (2 cantos) e contorno livre (vértices + Enter)
- [x] **Divisão nas vigas**: o contorno que passa por cima delas vira miolo +
  beirais, sem dobrar as lajes que já existem; borda desenhada na face da viga
  vai para o eixo
- [x] **Editar o contorno**: alças na planta (vértice; meio da borda cria um) e
  coordenadas no painel, que mostra bordas apoiadas, livres e o balanço
- [x] **Consistência**: aponta viga que cruza a laje por dentro (com "Dividir nas
  vigas") e lajes sobrepostas
- [x] **Carga do beiral nas vigas**: na grelha, a distribuída; nos dois métodos, a
  concentrada (parapeito, equipamento) e a do beiral mais curto que a viga
- [x] **Beiral que passa do canto da viga**: a carga do canto entra no momento do
  trecho apoiado

**Fora desta versão**
- [x] Armaduras das lajes maciças no 3D — v0.2.85
- [x] Negativa da treliçada só onde há laje do outro lado — v0.2.85
- [ ] Armadura inferior do balanço (item 20.6 citado na #17): falta o texto oficial
- [ ] Armadura em leque no canto do beiral (hoje: nota no resultado)

## v0.2.83 — Issues #17 e #63: laje em balanço e canto repetido

> Relatos de @Eng-Carlos (#17, beirais) e @iportugalengenharia-lang (#62/#63).
> **Correção de segurança**: a laje com borda livre era calculada como se
> tivesse apoio em todas as bordas. Projetos com beiral precisam ser reanalisados.

- [x] **Bordas livres reconhecidas**: apoio é só onde há viga ou parede
  estrutural; por direção, a faixa vence um vão, fica em balanço ou não tem apoio
- [x] **Laje maciça em balanço** (Marcus e grelha): momento negativo no apoio,
  γn da tabela 13.2, h ≥ 10 cm, flecha na ponta com limite 2L/250 e cargas
  concentradas (parapeito) no momento
- [x] **Vizinha do beiral**: não conta mais com engaste na borda dele, então o
  momento positivo dela não é reduzido
- [x] **Balanço sem laje do outro lado** do apoio: avisa a torção na viga
- [x] **Treliçada e nervurada com ponta sem apoio**: deixam de sair "ok" como
  biapoiadas; ficam sem números, com o motivo na tabela e na prancha
- [x] **Prancha**: a armadura principal do balanço vai da ponta livre até 1,5·L
  dentro da vizinha
- [x] **Contorno com vértice repetido** (#63) ou com ida e volta: a laje
  retangular é reconhecida e dimensionada

**Fora desta versão**
- [x] Desenhar a laje por contorno livre, sem viga auxiliar (#17) — v0.2.84
- [ ] Laje que passa por cima da viga num painel só (hoje: beiral é outra laje)
- [ ] Armadura inferior do balanço (item 20.6 citado na #17) e cálculo do
  beiral treliçado
- [ ] Torção da viga que recebe balanço sem continuidade, no pórtico

## v0.2.82 — Issue #55 (entrega 1): vistas de elevação

> Documento de @Eng-Carlos na #55, dividido em oito entregas. A primeira são
> as vistas ortogonais de elevação com as linhas de nível (itens 2.1, 2.3 e
> 3.1), base gráfica para editar os níveis na entrega seguinte.

- [x] **Quatro elevações** — Norte, Sul, Leste e Oeste — no lugar da planta,
  escolhidas num seletor de orientação (Planta · N · S · L · O). Os três
  modos de vista continuam: a elevação também aparece ao lado do 3D
- [x] **Projeção ortogonal** da estrutura inteira: pilares, vigas e lajes de
  todos os pavimentos, sem perspectiva. As peças mais distantes ficam mais
  apagadas; pilares e vigas inclinados aparecem com a inclinação real
- [x] **Linhas de nível** com nome e cota à esquerda e o pé-direito entre
  elas à direita; o pavimento ativo fica destacado
- [x] **Zoom, deslocar e enquadrar**: roda do mouse, arrastar e botão de
  enquadrar; a vista se reenquadra sozinha ao abrir, ao trocar de lado e ao
  mudar o tamanho da área
- [x] **Seleção sincronizada**: clicar numa peça a seleciona na planta, no 3D
  e no inspetor; clicar numa viga ou laje também ativa o pavimento dela;
  clicar na linha de um nível torna o pavimento ativo
- [x] **Testes**: 16 novos (1427 no total)
- [ ] Entregas seguintes da #55: (2) editar níveis na elevação — arrastar a
  linha, digitar a cota, criar e renomear; (3) plantas × níveis e
  pré-visualização; (4) posição vertical de pilares e lajes; (5) visibilidade
  por categoria e seleção múltipla nas elevações; (6) origem e eixos; (7)
  lajes de contorno irregular; (8) elevações nas pranchas, com PDF e DXF
- [ ] Fica de fora desta entrega: escadas, reservatórios, fundações e cargas
  na elevação; edição de elementos pela elevação

## v0.2.81 — Issue #37: vigas inclinadas (fatia 1)

> Continuação da #37 (pedido de @Eng-Carlos, vindo da #32): depois do pilar
> inclinado da 0.2.76, a viga com as extremidades em cotas diferentes — rampa,
> viga de escada, cobertura em duas águas, viga em desnível.

- [x] **Modelagem**: cada vértice da viga tem um desnível em relação ao
  pavimento (`Beam.dz`, positivo para cima), editado no inspetor da viga.
  Entre dois vértices a viga é uma reta no espaço. Sem desnível, nada muda
- [x] **Análise**: a barra entra no pórtico com o comprimento real e os eixos
  locais do eixo inclinado. Peso próprio por metro de barra; cargas lançadas
  em planta (paredes, lajes) por metro de projeção. As cargas verticais se
  decompõem em flexão e força normal na barra
- [x] **Nó fora do pavimento**: extremo em cota intermediária não participa do
  diafragma rígido. O pilar que passa por ele é dividido nesse ponto; a
  flambagem continua pelo tramo inteiro (a favor da segurança). Na cota de
  outro pavimento, a viga liga os dois andares (rampa)
- [x] **Ligações que não viram nó no pilar**: desnível menor que 20 cm fica no
  nó do pavimento com braço rígido vertical; acima do topo ou abaixo da base
  do pilar, e em pilar inclinado, braço rígido com aviso
- [x] **Dimensionamento**: vão com o comprimento real e esforços nos eixos da
  barra. O resultado traz o ângulo, o desnível e a envoltória da força normal
  (Nd, ν e a armadura que equilibraria a maior tração)
- [x] **Caminho das cargas** fecha com viga inclinada e pilar dividido
- [x] **Consistência**: trecho vertical (erro), inclinação acima de 45°, viga
  abaixo da fundação, vigas que se encontram em planta em cotas diferentes
  (não ficam ligadas) e laje apoiada em viga em desnível
- [x] **Desenhos**: planta de forma com "(inclinada)" e o desnível de cada
  vértice; corte com a viga na cota e na inclinação reais; detalhe da viga
  com a nota de elevação rebatida; memorial com a seção 6.1
- [x] **3D e planta 2D**: sólido inclinado com a seção normal ao eixo; marcas
  de desnível nos vértices; armaduras acompanham o eixo
- [x] **Testes**: 50 novos (1411 no total), com balanço inclinado isostático
  (valores exatos), viga biengastada, duas águas, rampa entre pavimentos e o
  edifício de exemplo com a V1 inclinada nos 7 pavimentos
- [ ] Fica de fora: **flexão composta da viga** (a força normal é informada e
  avisada, mas não entra na armadura); laje inclinada (a laje apoiada em viga
  em desnível é calculada plana); estribos normais ao eixo no 3D (ficam a
  prumo); viga em desnível ligada a pilar inclinado por nó próprio; topo de
  pilar em cota livre (pilarete)

## v0.2.80 — Issue #55 (item 5.3): alinhar pilares sem entortar a viga

> Relato de @Eng-Carlos na #55: P4 e P6 nas pontas, P3 no meio
> com a seção girada, V1 ligando os três — a V1 aparecia inclinada, em "V".
> Reproduzido: o giro sozinho não move a viga. O "V" surgia ao alinhar os
> pilares pela face: o centro do P3 descia 5 cm e levava o vértice da V1.

- [x] **Alinhar mantém a viga reta**: ao alinhar pilares (botões do inspetor
  ou Alt+L/R/T/B/C/E), o vértice da viga fica no eixo dela sempre que a viga
  era reta naquele ponto e o eixo continua passando dentro da seção do pilar.
  O pilar se desloca sob a viga; lajes e vigas que chegam no mesmo nó ficam
  junto
- [x] **Ligação excêntrica na análise**: a diferença entre o eixo da viga e o
  centro do pilar entra por braço rígido (NBR 6118 §14.6.2.1), com o aviso de
  excentricidade que já existia para vigas lançadas fora do centro
- [x] **O que não muda**: viga que já estava torta é endireitada como antes
  (o vértice segue o pilar); deslocamento maior que a seção leva o vértice
  junto, para o modelo seguir conectado; arrastar um pilar à mão continua
  levando os vértices
- [x] Texto do painel "Alinhar" explica o comportamento
- [x] **Testes**: 9 novos (1361 no total), com o pórtico do relato
- [ ] Fica de fora, do restante do item 5 da #55: excentricidade viga–pilar
  definida por valor no inspetor da ligação

## v0.2.79 — Issue #53: vazios na armação de lajes

> Relato de @evandromiqueletto-oss: a planta de forma mostrava o vazio da
> escada ESC1 na L5, mas a armação de lajes o ignorava — uma barra
> representativa atravessava a abertura — e os reforços de borda e de canto
> citados nas notas da grelha não apareciam na prancha.

- [x] **Vazio na prancha de armação**: furos e vãos de escada aparecem com
  contorno, X e nome, como na planta de forma
- [x] **Nenhuma barra atravessa a abertura**: as barras representativas
  (positivas e negativas) são desenhadas fora do vazio; quando não há faixa
  livre, a barra para na borda e o rótulo diz "interrompida no vazio". Lajes
  sem abertura não mudam
- [x] **Reforço de borda e de canto desenhado** quando o dimensionamento o
  fornece (analogia de grelha): barras paralelas a cada borda, com quantidade,
  bitola e comprimento (vazio + 2·lb, §9.4.2.4), e barras a 45° nos cantos
  (§20.2). O resultado da laje passa a trazer esses números (`openings`)
- [x] **Pendência de verificação manual na prancha** quando o método não
  considera a abertura (Marcus, nervurada, treliçada — §13.2.5.2): o aviso vai
  escrito dentro do vazio e na nota geral
- [x] **Nota da grelha corrigida**: com a analogia de grelha, a laje com
  abertura ainda exibia a nota "o método de Marcus não considera aberturas".
  Agora a nota diz que a abertura foi considerada e traz o reforço com os
  comprimentos
- [x] Mesma abertura conferida na forma, no 3D (a laje já era recortada) e
  no DXF; PDF e DXF saem do mesmo desenho
- [x] **Testes**: 19 novos (1352 no total), com a ESC1 da L5 nos dois métodos
  e um furo que atravessa a laje de lado a lado
- [ ] Fica de fora: o reforço das aberturas ainda não entra no quadro de
  ferros nem nos quantitativos; na laje treliçada as vigotas continuam
  desenhadas por cima do vazio (fica a pendência escrita); prancha própria da
  escada (anotada na #32)

## v0.2.78 — Issue #54: diagramas de esforços na vista 3D

> Relato de @evandromiqueletto-oss: o mesmo momento aparecia de um lado da viga
> no 3D e do outro no inspetor, e "Isolar pavimento ativo" não valia para os
> diagramas.

- [x] **Momentos no lado tracionado, como no inspetor**: Mz e My passam a ser
  desenhados do lado da fibra tracionada — nas vigas, positivo embaixo e
  negativo em cima. Antes a fita seguia o eixo local (positivo para cima). Os
  valores e os sinais não mudam, e a cor continua seguindo o sinal (positivo
  laranja, negativo azul). N continua igual
- [x] **"Isolar pavimento ativo" vale para os diagramas**: só as barras que
  tocam o nível — as vigas dele e os tramos de pilar acima e abaixo. A escala
  não muda ao isolar, para os andares continuarem comparáveis
- [x] **Legenda** no canto da vista: esforço, combinação, cores, convenção em
  uso e os valores máximo e mínimo das barras desenhadas
- [x] **Rótulos de máximo e mínimo** do elemento selecionado: numa viga, o
  negativo de cada apoio e o positivo de cada vão, no pavimento ativo; num
  pilar, as pontas de cada tramo
- [x] **Concreto fantasma com diagrama ativo**: com o momento positivo
  embaixo, a fita ficaria escondida dentro da viga; a estrutura fica
  translúcida, como já acontece na deformada e nas armaduras
- [x] **Testes**: 19 novos (1333 no total), incluindo a V1 do relato (+18,56 e
  −35,48 kN·m) e uma conferência física do lado tracionado em pilar inclinado
- [ ] Fica de fora: alternar entre "lado tracionado" e "eixo local". O lado
  tracionado é a convenção do inspetor e das pranchas; uma segunda convenção
  na tela reabriria a divergência que o relato apontou

**Mudança de comportamento:** quem já lia o 3D com o positivo para cima vai
ver o diagrama de momentos espelhado. A legenda diz a convenção.

## v0.2.77 — Correções da revisão da 0.2.76 (pilares)

> Segunda verificação dos pilares inclinados, com sondas novas: pilar "quase
> vertical" comparado com o vertical, equilíbrio global em várias
> configurações e todas as abas com o modelo inclinado. Saíram dois defeitos.

- [x] **Dimensionamento de pilares — combinação que ficava de fora** (defeito
  ANTIGO, de todos os pilares, contra a segurança): a flexo-compressão era
  verificada só em sete solicitações escolhidas entre todas as combinações ×
  tramos (maior Nd, menor Nd, maior Mu, maior Mv…). Quando duas combinações
  empatavam no momento, a de menor normal — a pior abaixo do ponto balanceado
  — podia ficar de fora e a utilização saía menor que a real. Agora entram
  todas as solicitações que não são dominadas por outra com a mesma normal e
  momentos maiores ou iguais (NBR 6118 §11.8.2, NBR 8681 §4.3.3: a segurança
  vale para cada combinação última); na seção em L entram todas. **A
  utilização de alguns pilares sobe** — no edifício de exemplo, P2 e P3 de 55%
  para 66% e P10 e P11 de 75% para 80%, com a mesma armadura; em projetos no
  limite a armadura pode aumentar. A verificação de armadura editada pelo
  engenheiro usa a mesma lista
- [x] **Caminho das cargas com pilar inclinado**: o tramo inclinado entrava
  com a força normal da barra no lugar da carga vertical, e o selo acusava
  "aplicado ≠ reações" com o equilíbrio certo. Agora desce a componente
  vertical (N·cos θ mais a parte vertical dos cortantes); o cartão do tramo
  passa a dizer "Carga vertical no tramo" e aponta a aba Pilares para a normal
- [x] **Testes**: 10 novos (1314 no total) — força bruta da seleção contra
  todas as solicitações em 160 nuvens de 120 pontos (retangular, circular e
  L), o caso real do P8, "quase vertical = vertical" no edifício de exemplo e
  o fechamento do caminho das cargas com pilares inclinados nas duas direções
- [x] Conferido de novo, sem defeito: equilíbrio global (ΣFx = ΣFy = 0 e ΣFz
  = carga + peso próprio pelo comprimento real) em quatro configurações,
  sólido e armaduras 3D do "quase vertical" coincidindo com o vertical em
  todas as formas e rotações, planta em todos os níveis, consistência, todas
  as abas e pranchas, DXF, memorial e salvar/reabrir

**Custo:** o dimensionamento dos pilares verifica mais pontos; a análise do
edifício de exemplo passou de cerca de 80 ms para cerca de 220 ms no motor.

## v0.2.76 — Issue #37 (fatia 1): pilares inclinados

> Pedido do Eng. Carlos (prioridade 2 da #32): pilares inclinados, comuns em
> fachadas, balanços e soluções arquitetônicas diferenciadas. Esta fatia entrega
> o pilar; a viga inclinada fica para a próxima.

- [x] **Modelagem**: o pilar ganha o campo "Topo deslocado Δx · Δy" no
  inspetor — quanto o topo sai da vertical da base. O eixo é uma reta da base
  ao topo; zero nos dois devolve o pilar à vertical e projetos antigos abrem
  iguais. O inspetor mostra o ângulo com a vertical, o comprimento real e onde
  o pilar cruza o nível ativo
- [x] **Inclinação por tramo** com pilares empilhados: num nível em que um
  pilar morre, a ferramenta Pilar sobre o topo dele cria o pilar de cima, que
  nasce ali. Pilares que só se encontram num nível deixam de ser acusados como
  sobrepostos
- [x] **Planta**: a seção aparece onde o eixo cruza o nível ativo, com a
  projeção do eixo tracejada da base (círculo vazado) ao topo (ponto cheio).
  Mover, copiar, girar, alinhar, distribuir e as cotas temporárias trabalham
  com o que está na tela e levam o eixo inteiro; girar gira também o
  deslocamento do topo. Vigas e lajes que chegam no pilar acompanham
- [x] **Análise**: barra do pórtico pelo eixo real (o solver já era espacial),
  com os eixos locais da seção perpendiculares ao eixo; peso próprio pelo
  comprimento real, decomposto nos eixos da barra; lajes, apoios de vão,
  consolos, punção e grelha usam a posição do pilar em cada nível
- [x] **Dimensionamento**: flexo-compressão oblíqua com os esforços nos eixos
  da barra inclinada e esbeltez pelo comprimento real
- [x] **Empuxo horizontal**: em cada nível, Hd = |ΔNd|·sen θ (ΔNd = variação
  da normal de cálculo no nível; na base e no topo, a própria normal), o
  sentido e a armadura de tirante equivalente As = Hd/fyd. Aparece na nota do
  pilar, numa tabela da aba Pilares e na seção 8.1 do memorial
- [x] **Detalhamento**: barras e estribos pelo comprimento real; estribos
  perpendiculares ao eixo; quadro de ferros e quantitativos acompanham
- [x] **Desenhos**: planta de forma com a projeção e o ângulo no rótulo (e
  rótulos de pilares empilhados sem sobrepor), corte com o pilar inclinado,
  elevação rebatida com a nota do ângulo e os comprimentos reais
- [x] **3D**: sólido ao longo do eixo com a seção perpendicular a ele (retangular,
  circular e L) e armaduras no mesmo referencial
- [x] **Avisos de consistência**: pilar inclinado que atravessa vários níveis
  com a mesma planta (cruza cada um num ponto diferente) e inclinação acima de
  45° com a vertical
- [x] **Testes**: 24 no motor e 11 no app; total 1304. Roteiro de navegador
  com cliques reais no edifício de exemplo (inclinar o P1, arrastar, desfazer,
  empilhar, analisar, pranchas, 3D): 30 verificações, 0 erros de console

**Fica de fora desta fatia (continua na #37):**

- [ ] Viga inclinada (extremidades em cotas diferentes)
- [ ] Dimensionar o tirante ou a viga de equilíbrio do pavimento para o empuxo
  — hoje o programa informa Hd e a armadura equivalente; a análise distribui a
  força pelo diafragma rígido
- [ ] Fundação com força horizontal: a sapata e o bloco continuam
  dimensionados só para N e M; a nota do pilar avisa o valor
- [ ] Pilar inclinado com eixo curvo ou quebrado dentro do mesmo pilar (use
  pilares empilhados)
- [ ] Planta compartilhada por vários níveis atravessados pelo mesmo pilar
  inclinado: a planta mostra a posição do nível ativo, mas as vigas da planta
  só o encontram num deles (há aviso; use uma planta por nível)
- [ ] Ancoragem e emenda específicas na mudança de direção entre tramos

**Mudança de comportamento:** com a ferramenta Pilar, clicar sobre um pilar que
morre no nível ativo (ou abaixo dele) agora cria o tramo de cima; antes o
clique era ignorado. Sobre um pilar que continua acima, segue ignorado.

## v0.2.75 — Issue #25 (fatia 3): ancoragens das barras de viga editáveis

> Pedido do Eng. Carlos na lista de detalhamento: escolher o tipo de ancoragem
> de cada barra (reta ou gancho), editar o comprimento e ver a verificação da
> norma, no editor e no 3D.

- [x] **Apoio de cada ponta de vão** gravado pela análise (pilar ou viga, nome,
  largura e distância do eixo às faces) — a ancoragem passa a seguir a
  geometria real do apoio
- [x] **Positivas**: no apoio de extremidade a barra vai até a face externa
  menos o cobrimento — reta quando o comprimento necessário cabe, com gancho a
  90° quando não cabe. Verificação: a partir da face, máx(ℓb,nec; r + 5,5φ;
  6 cm) no apoio extremo e 10φ no intermediário (§18.3.2.4.1), com ℓb,nec =
  α·ℓb·As,calc/As,ef ≥ ℓb,mín (§9.4.2.5) e As,calc da força RSd = (al/d)·Vd
  (§18.3.2.4). **O comprimento de corte automático das positivas mudou** (era
  ℓb,nec além do eixo + perna da altura da viga)
- [x] **Negativas de extremidade**: entram até a face externa menos o
  cobrimento e dobram com a perna que cabe na altura; ℓb com a **zona de
  aderência da barra superior** (§9.3.1 — má aderência, η2 = 0,7, em vigas com
  mais de 30 cm de concreto abaixo da barra). Quando o trecho reto não basta,
  vale a ancoragem completada pela perna da dobra (§9.4.2.1)
- [x] **Ganchos da norma**: ponta reta mínima de 2φ, 4φ e 8φ (180°, 135°, 90°)
  e pino de dobramento da Tabela 9.1 (§9.4.2.3); α = 0,7 só com cobrimento
  ≥ 3φ no plano normal ao do gancho; ℓb ≥ 25φ (§9.4.2.4)
- [x] **Edição por ponta de barra** no editor de armaduras e no cartão da barra
  no 3D: tipo, comprimento a partir da face e ponta reta do gancho, com o
  exigido e o que cabe ao lado; "do programa" volta à solução automática.
  Corte, quadro de ferros, quantitativos, elevação, 3D e memorial acompanham
- [x] **Verificações novas** na lista do vão (ancoragem e gancho de cada
  ponta) e seção **14.3 do memorial** com o critério e as pontas editadas ou
  reprovadas
- [x] **Desfazer/refazer com resultados na tela** (achado no teste desta
  versão): desfazer um ajuste de armadura refaz o detalhamento; desfazer uma
  mudança de modelo depois de analisar derruba os resultados, que eram do
  modelo desfeito
- [ ] Fora desta fatia (seguem na #25): armadura em camadas editável, emendas
  editáveis, ancoragem de pilar por tramo, região nodal e interferência entre
  barras de vigas que se cruzam, diagramas junto do desenho, ancoragem dos
  estribos (§9.4.6), isenção por cobrimento de 70 mm e barras com φ > 32

## v0.2.74 — Issue #44: cotas temporárias editáveis na planta

> Pedido do Eng. Carlos, no espírito das cotas temporárias do Revit: ver as
> medidas do elemento selecionado e mudá-las ali mesmo, sem ir ao painel.

- [x] **Pilar selecionado**: distância, nos quatro sentidos, até o eixo ou o
  pilar mais próximo na mesma faixa, e as duas dimensões da seção (ou o
  diâmetro). Clicar no valor abre o campo; Enter aplica, Tab aplica e vai à
  cota seguinte, Esc cancela
- [x] **Viga selecionada**: comprimento de cada trecho, largura e, na viga
  reta, a distância de cada lado até o eixo ou a viga paralela mais próxima
- [x] **Editar move ou redimensiona**: a referência fica parada e o elemento
  anda a diferença, levando o que chega nele (como no arrastar). No
  comprimento da viga o início fica fixo e o fim anda — com o pilar que
  estiver sob ele; se só o fim estiver em pilar, anda o início livre. Cada
  edição é um passo de desfazer
- [x] **Referência da medida**: entre eixos e centros ou entre faces (barra
  inferior, ao lado de "cotas"); a escolha fica salva
- [x] **Ao inserir pilar**: prévia das distâncias de onde ele vai cair
- [x] **Ao lançar viga, parede, muro ou região**: depois do 1º ponto, digitar
  o comprimento do trecho — o vértice cai a essa distância na direção do cursor
- [x] Barra inferior não quebra mais linha em janela estreita (a dica da
  ferramenta cede com reticências)
- [ ] Cotas temporárias de laje, região de carga e parede (hoje: só o
  comprimento dos lados, sem edição); altura da viga (não aparece em planta)
- [ ] Escolher a referência de cada cota arrastando a linha de chamada para
  outro elemento, como no Revit
- [ ] Cotas temporárias durante o arrastar (hoje: mover e depois ajustar o
  valor, ou a ferramenta Mover com distância digitada)

## v0.2.73 — Issue #34: detalhamento das lajes treliçadas por função + armaduras da laje no 3D

> Pedido do Eng. Carlos: separar as armaduras da treliçada pela função e pela
> posição na laje, e poder conferir a montagem na vista 3D antes da concretagem.

**Detalhamento de montagem** (`design/latticeLayout.ts` — o mesmo para a lista, a prancha e o 3D)
- [x] **Vigotas uma a uma**: quantidade = largura ÷ intereixo, centradas, cada uma
  do tamanho do trecho do contorno em que está (painel em L, em U…)
- [x] **Armação treliçada**: banzo superior, diagonais (sinusoide, passo de 20 cm)
  e os dois fios do banzo inferior, com a posição de cada um na seção
- [x] **Positiva adicional**: n por vigota, na sapata, de apoio a apoio
- [x] **Negativas sobre os apoios**, paralelas às vigotas, com quantidade, passo e
  comprimento do dimensionamento: a de borda com **dobra** na ponta; a de
  continuidade cavalgando o eixo do apoio. No apoio comum a dois painéis a barra
  é UMA só (fica no painel de maior armadura; o outro aponta para ele) — sem aço
  em dobro
- [x] **Distribuição**: tela no meio da capa, nas duas direções, com o fio e a
  malha da designação (Q-61 = φ3,4 c/ 15 … Q-283 = φ6,0 c/ 10)
- [x] **Nervuras de travamento** transversais: 2 barras embaixo + 1 em cima
- [x] **Direção** de cada armadura em relação às vigotas (longitudinal,
  transversal, duas direções), peso por linha, total e kg/m² por painel

**Onde aparece**
- [x] **Resultados → Lajes**: lista de armaduras por função, por planta e painel
- [x] **Prancha "Armação de lajes"**: planta de montagem (vigotas, sentido,
  negativas com faixa de distribuição, nervuras NT), **corte transversal
  ampliado** (sapata, enchimento, capa, treliça, tela, cotas) e **corte
  longitudinal junto ao apoio** (alcance e dobra da negativa), mais a lista
- [x] **Visualização 3D → Armaduras → Lajes treliçadas**: seis camadas com cores
  próprias (treliças, positivas, negativas, tela, travamento, contorno das
  vigotas), na cota e na bitola reais; clicar numa barra mostra a posição N, a
  bitola e o comprimento; "ver só esta laje"
- [ ] Enchimento como bloco sólido no 3D (hoje: o vão entre os contornos das
  nervuras) e furos recortando vigotas e tela
- [ ] Emendas dos painéis de tela e traspasse de vigotas em vãos maiores que o
  comprimento de fábrica
- [ ] Armaduras das lajes maciças e nervuradas in loco na vista 3D

## v0.2.72 — Issue #43 (partes 1 e 2): mover, copiar e rotacionar com ponto-base + referências a objetos

> Pedido de quem vem do AutoCAD: transformar a seleção com ponto-base e valores
> digitados, e escolher em que pontos o cursor se prende.

**Mover, copiar e rotacionar** (barra lateral · Shift+M, Shift+C, Shift+R)
- [x] **Ponto-base + destino**: selecione, clique o ponto-base (com referência a
  objeto) e o destino; a prévia mostra as peças na posição nova e a linha
  elástica. Chamada sem seleção, a ferramenta deixa escolher os elementos
  (clique ou janela) e Enter continua
- [x] **Entrada numérica**: Δx e Δy, ou a distância na direção do cursor —
  basta digitar o número sobre a planta. Vírgula decimal
- [x] **Restrição ortogonal** (F8) no destino; Alt solta por um clique
- [x] **Copiar**: um clique por cópia, do mesmo ponto-base, até Enter; ou o
  deslocamento e o **número de cópias** em fila (δ, 2δ, 3δ…). Nomes novos
  (P13, V8, L7…); a carga de parede vai com a viga
- [x] **Rotacionar** em torno de um centro: direção por clique (de grau em grau;
  com ORTO, de 90 em 90°; exata quando presa a um ponto do modelo) ou ângulo
  digitado, anti-horário positivo, com atalhos de +90°, −90° e 180°. A seção do
  pilar gira junto nos múltiplos de 90° (fora disso o pilar muda de lugar e o
  programa avisa); nervuras numa direção trocam x ↔ y; cota horizontal vira
  vertical
- [x] Como no arrastar, as pontas de vigas e lajes não selecionadas que chegam
  nos pontos transformados acompanham — o modelo continua ligado. Cada operação
  é um passo de desfazer
- [ ] Deslocamento em Z e rotação em torno de eixo horizontal: não se aplicam ao
  modelo por pavimentos (a altura é do nível); fica para os elementos
  inclinados (#37)

**Referências a objetos** (F3 liga/desliga · lista na barra inferior)
- [x] Onze referências, ligadas uma a uma: **Nó** (cruzamento de eixos, carga
  pontual), **Centro** (pilar), **Extremidade**, **Interseção** (viga × viga e
  viga × eixo), **Ponto médio**, **Centro geométrico** (laje, região),
  **Perpendicular**, **Sobre o eixo**, **Sobre a viga**, **Extensão** e
  **Paralela**. Lajes, regiões, muros e cargas pontuais passam a dar referência
- [x] Marcador próprio de cada referência, com o nome ao lado do cursor
- [x] ORTO e referências viraram botões da barra inferior; a escolha fica
  guardada na máquina
- [ ] Faixa de opções (Ribbon) — partes 3 e 4 do pedido: issue própria

## v0.2.71 — Issue #42 (2º relato): estribo do pilar acompanha a bitola escolhida

> Trocar 4 φ 12,5 por 6 φ 10 num pilar — arranjo que atende — aparecia como
> falha: o estribo ficava com o passo calculado para a bitola antiga.

- [x] Ao trocar a **bitola longitudinal do pilar** no editor de armaduras, o
  estribo passa a acompanhar a barra adotada: φt ≥ max(5 mm; φ/4) e passo ≤
  min(20 cm; menor dimensão; 12φ) — NBR 6118 §18.4.3. Quadro de ferros,
  desenho e 3D seguem o estribo novo
- [x] Estribo informado pelo engenheiro continua tendo prioridade (e a
  verificação aponta se ele não atender)
- [x] A regra do estribo do pilar virou função única (`columnStirrups`), usada
  pelo dimensionamento e pelo editor

## v0.2.70 — Issue #42: barras superiores até o pilar, porta-estribos e viga pela face do pilar

> Marcar "até o outro apoio" mudava o comprimento da barra, mas o desenho a
> mantinha centrada no apoio de origem — ela não chegava ao pilar. E a viga só
> podia ser lançada pelo eixo. As duas coisas mudaram.

**Armadura superior das vigas**
- [x] **Uma negativa por apoio**: no apoio interno a barra é uma só, cavalgando
  o pilar, com a maior armadura dos dois lados; cada lado é cortado pelo
  diagrama do seu vão (momento nulo + al + lb,nec — NBR 6118 §18.3.2.4 e
  §9.4.2.5). Antes o programa lançava a negativa do vão da esquerda E a do vão
  da direita sobre o mesmo apoio — **aço em dobro**; o peso das vigas contínuas
  diminui
- [x] **"Até o outro apoio" leva a barra ao pilar**: ela corre o vão inteiro e
  ancora lá. Na ponta da viga entra 10 cm no apoio, dobra em gancho e
  **substitui a negativa de extremidade**; se a barra do apoio vizinho também
  for prolongada, as duas viram **uma barra só** (corrida de pilar a pilar)
- [x] **Porta-estribos** (armadura de montagem): 2 barras no trecho sem
  negativas, com traspasse construtivo de 20 cm e bitola nunca menor que a do
  estribo; não entram no cálculo. Editáveis (quantidade, bitola, comprimento)
  na linha nova do editor; categoria própria no 3D e no quadro de ferros
- [x] Editor de armaduras: o lado do apoio que usa a barra do outro vão mostra
  de qual barra se trata (posição N, vão e lado); o campo **C** aparece sempre
  com o valor calculado, aceita digitação e tem o botão ↺ para voltar
- [x] Desenho da viga, quadro de ferros, quantitativos e 3D seguem a barra
  real (início, fim e ganchos), sem posição repetida

**Viga alinhada pela face do pilar**
- [x] **Alinhamento com os pilares** no painel da viga: Face de um lado · Eixo ·
  Face do outro, ou o deslocamento em cm. O traçado e as ligações não mudam; só
  a seção se desloca
- [x] Várias vigas selecionadas: **Face externa** encosta cada uma na face de
  fora dos pilares (vigas de divisa e de baldrame)
- [x] A **análise considera a excentricidade**: a viga deslocada fica presa ao
  nó do pilar por braço rígido (§14.6.2.1) e a reação gera momento no pilar
- [x] Planta, planta de forma, cortes e 3D desenham a viga na posição real; o
  painel mostra quanto a viga passa da face de cada pilar

**Fora desta versão**
- [ ] Emenda das barras corridas escolhida pelo usuário (hoje: automática acima
  de 12 m)
- [ ] Alinhar pela face já no lançamento (hoje: lança pelo eixo e alinha depois)
- [ ] Laje acompanhar a face deslocada da viga (a borda continua no traçado)

## v0.2.68 — Issue #38: estribos das vigas com passo uniforme ou variável por faixas

> O programa adotava um passo de estribo só por vão, o da seção mais
> solicitada. Atende à norma, mas gasta aço onde o cortante é pequeno.

**Parâmetros do Projeto → Estribos das vigas**
- [x] **Espaçamento uniforme** (padrão, o comportamento de sempre): um passo só
  em cada vão, o da seção mais solicitada
- [x] **Espaçamento variável por faixas**, automático: o vão livre (entre as
  faces dos apoios) é dividido em três faixas; em duas de 1,50 m a 2,50 m; em
  uma abaixo de 1,50 m — o critério K36 = 1 do TQS-Vigas
- [x] **Cada faixa é dimensionada** com o maior cortante e a maior torção da
  envoltória dentro dela: armadura mínima, armadura necessária, passo máximo
  (§18.3.3.2) e passo adotado
- [x] Faixas vizinhas com o mesmo estribo (ou passos a até 2 cm um do outro)
  são **reunidas** num trecho só; se o vão inteiro cai na armadura mínima, o
  resultado é igual ao uniforme
- [x] **Bitola única no vão**, escolhida entre φ5, φ6,3, φ8 e φ10 (φt ≤ bw/10):
  a menor que dá passo de pelo menos 10 cm na faixa mais solicitada — vale
  também para o arranjo uniforme, que antes ficava preso ao φ5
- [x] Estribo de 2 ramos que não resolve nem com φ10 c/ 5 passa a ser apontado
  como falha, em vez de sair com um passo que não atende

**Desenho, editor e conferência**
- [x] Armação da viga: trechos **identificados (T1, T2, T3)** com quantidade e
  passo, **cotas dos trechos** junto da viga e a cota do vão na linha de fora
- [x] Tabela de vigas: a coluna Estribo mostra os passos da esquerda para a
  direita e a dica lista cada faixa com o cortante
- [x] Editor de armaduras: os campos "apoio esq./dir." mostram os trechos do
  programa, e a primeira edição (bitola, ramos, um passo) parte deles
- [x] Conferência por trecho com a torção do próprio trecho; vista 3D e quadro
  de ferros acompanham

**Memorial**
- [x] Resumido: diz qual arranjo foi usado
- [x] Detalhado: vão livre e número de faixas, **tabela por faixa** (posição,
  Vd, Td, Asw/s mínimo e necessário, s,máx, o que definiu o passo, estribo
  adotado, verificação) e os trechos com a quantidade de estribos
- [x] **Diagrama de força cortante com a régua dos trechos** de estribo acima
- [x] Uniforme: o passo adotado, o passo máximo e a armadura efetiva

**Fora desta versão**
- [ ] Redução do cortante junto aos apoios diretos (§17.4.1.2.1)
- [ ] Armadura de suspensão nos apoios indiretos (viga sobre viga), que pode
  pedir um trecho próprio
- [ ] Escolha do arranjo viga por viga (hoje é do projeto; o ajuste por vão é
  no editor de armaduras)

## v0.2.67 — Issue #32 (1ª parte): encontros de vigas fechados e cargas por área em lajes

> No editor e na planta de forma, o canto entre duas vigas ficava aberto por
> fora e riscado por dentro. E não havia como pôr uma carga distribuída só
> numa parte da laje.

**Encontros de vigas (editor e planta de forma)**
- [x] **Canto em L** completo: as faces de fora se encontram na quina de fora e
  as de dentro param na quina de dentro
- [x] **T**: a viga que chega para na face da que passa, e essa face abre na
  largura dela; **cruzamento** sem linhas dentro do nó
- [x] **Encontro oblíquo**: a ponta é aparada rente à face da outra viga
- [x] A viga **para na face do pilar** (antes as faces passavam por dentro dele)
- [x] Ponta livre (balanço) ganha o topo; mudança de seção por trecho fica marcada

**Carga por área em lajes (ferramenta "Carga na laje", tecla C)**
- [x] **Região retangular** (dois cantos), **região poligonal** (vértices +
  Enter) e **laje inteira** (um clique dentro da laje), em kN/m²
- [x] **Permanente e variável** separadas; nome e descrição
- [x] Região preenchida na planta, com o nome e a pressão; seleção pela borda;
  mover arrastando; vértices editáveis no inspetor (acrescentar e remover)
- [x] **Entra na análise**: a carga é repartida pelos apoios da laje pela
  grelha (alavanca nas unidirecionais) e chega às vigas onde ocorre; os
  momentos, a armadura e a flecha da laje acompanham
- [x] Região sobre duas lajes carrega as duas; a parte fora de laje ou sobre
  abertura não é aplicada, e a análise avisa
- [x] Memorial: a carga entra na tabela de cargas sobre laje com a região, a
  pressão e a resultante

**Fora desta versão (continua na #32)**
- [x] Muro de arrimo com tela e pressão de água — feito na v0.2.69 (#36)
- [ ] Pilares inclinados
- [ ] Detalhamento das armaduras no nó viga–pilar (na #25)
- [ ] Desenhar a região poligonal arrastando os vértices na planta
- [ ] Outros casos de carregamento além de G e Q; cargas nas pranchas (#17)

## v0.2.66 — Issue #31: TRRF automático, manual ou isento; pilares de apoio no detalhe da viga

> A verificação de incêndio só conhecia "TRRF da tabela" ou um valor fixo: uma
> edificação dispensada de TRRF aparecia como reprovada. No detalhe da viga, os
> apoios eram hachuras, sem dizer que pilar estava ali.

**Parâmetros do Projeto → Incêndio**
- [x] **Critério do TRRF**: automático (tabela por ocupação e altura), manual
  (começa preenchido com a sugestão do programa) ou **edificação isenta**
- [x] **Isenção declarada pelo responsável técnico**, com norma ou
  regulamentação, item que a fundamenta e justificativa. O programa não decide
  a isenção — as hipóteses variam de estado para estado — e a registra
- [x] **TRRF por grupo de elementos** (vigas, pilares, lajes) no modo manual
- [x] Dados do enquadramento: área construída (informada ou a soma das lajes),
  carga de incêndio específica, pavimentos e classe de altura
- [x] Ocupações de **indústria (I-1 a I-3)** e **depósito (J-1 a J-4)** na
  tabela de TRRF
- [x] Aviso (na tela e na análise) quando a isenção ou um TRRF menor que o da
  tabela fica sem justificativa

**Resultados**
- [x] Quatro situações por elemento: **atende**, **não atende**, **isento** e
  **não verificado** — edificação isenta não aparece mais como reprovada
- [x] "Não verificado": verificação desligada, ou pilar fora dos limites do
  método analítico (antes saía como reprovado)
- [x] Vigas de mesmo nome em plantas diferentes deixam de se confundir na lista
- [x] **Memorial**: seção 13.1 com o critério, a norma, o dispositivo, os dados
  da edificação, o TRRF da tabela e o adotado e a justificativa; 13.2 com a
  situação de cada elemento

**Detalhe da viga (pedido na #28)**
- [x] No lugar das hachuras, o **pilar de apoio** desenhado na largura real,
  com linha de eixo e **balão com o nome** (P1, P2…)
- [x] Viga apoiada em viga: a seção da viga de apoio, com o nome; pilar que
  nasce na viga: desenhado acima dela; ponta em balanço: sem apoio

**Fora desta versão**
- [ ] Enquadramento automático nas hipóteses de isenção (cada estado tem as suas)
- [ ] Reduções automáticas de TRRF (chuveiros, tempo equivalente)
- [ ] TRRF por elemento individual; subsolos; classes acima de 80 m

## v0.2.65 — Issue #25 (1ª parte): armaduras na vista 3D

> As armaduras só apareciam nas pranchas, elemento por elemento; não dava para
> ver o conjunto nem conferir uma barra no lugar dela.

**Vista 3D → Exibição → Armaduras**
- [x] **Barras de vigas e pilares em 3D**, a partir do mesmo detalhamento das
  pranchas e do quadro de ferros: positivas, negativas (com ganchos e as
  escalonadas), estribos trecho a trecho (2, 4 ou 6 ramos), barras e estribos
  dos pilares por tramo, com o traspasse acima do piso
- [x] Acompanha os **ajustes do editor de armaduras**, vigas curvas e pilares
  girados, circulares e em L
- [x] **Cores por categoria e legenda**; ligar e desligar cada categoria
- [x] **Por pavimento** ("Isolar pavimento ativo") e **por elemento** ("Ver só
  esta viga / este pilar")
- [x] **Clicar numa barra** mostra elemento e vão/tramo, posição (N), quantidade,
  bitola, comprimento de corte e a **linha dela no quadro de ferros**; a barra
  fica em destaque
- [x] O concreto fica translúcido enquanto as armaduras estão à mostra

**Correção**
- [x] O concreto **não ficava translúcido** na "Deformada" nem no "Isolar
  pavimento ativo" (continuava opaco e escondia a deformada) — corrigido

**Fora desta versão (continua na #25)**
- [ ] Armaduras em planta e em cortes; armaduras de lajes e fundações no 3D
- [ ] Posição das barras escolhida pelo engenheiro (camadas, seção do pilar);
  interferência viga × pilar no nó
- [ ] Ganchos por posição, emendas, pilar por tramo, região nodal

## v0.2.64 — Issue #28: DXF com × e Ø corretos; vários desenhos de uma vez na prancha

> No AutoCAD, "N4 16×φ5 c/18" abria como "N4 16Ã—Ï†5 c/18"; e os desenhos
> entravam na prancha um por um, por uma lista suspensa.

**Exportação DXF**
- [x] O arquivo sai na página de códigos **ANSI_1252**, declarada no cabeçalho
  (`$DWGCODEPAGE`) — a que o AutoCAD usa para DXF R12. Antes saía em UTF-8 e
  cada símbolo ou acento virava dois caracteres errados
- [x] **×**, **Ø**, acentos, travessão, ², ³, ° e · chegam inteiros; o diâmetro
  (φ na tela) vai como **Ø**; símbolos que a página não tem são escritos por
  extenso (≥ vira ">=", σmáx vira "sigma-máx") ou, em último caso, como `\U+XXXX`
- [x] Vale para a prancha composta e para o desenho avulso
- [x] **Importar DXF** (underlay) lê arquivos em ANSI_1252 e em UTF-8 e entende
  `%%c`, `%%d`, `%%p` e `\U+XXXX` — textos de arquivos do AutoCAD deixam de vir
  com acento trocado

**Compor prancha — escolha dos desenhos**
- [x] Janela **Adicionar desenhos** com **caixas de seleção**, por categoria
  (plantas de forma, lajes, vigas, pilares, fundações, cortes, alvenaria, tabelas)
- [x] **Selecionar todos**, **desmarcar todos** e a caixa da categoria (marca o
  grupo inteiro)
- [x] **Filtros**: busca por texto, categoria e pavimento
- [x] **Marca do que já foi usado**: "nesta prancha" e "prancha 02"; opção de
  listar só o que ainda não está em nenhuma prancha
- [x] Vários desenhos entram **de uma vez** (um único desfazer); o que não cabe
  na folha vai para **pranchas novas**, no mesmo formato — ou tudo fica na folha
  escolhida, se preferir
- [x] Lugar livre melhor aproveitado: o desenho novo ocupa os cantos que sobram
  entre desenhos de tamanhos diferentes

**PDF das pranchas**
- [x] "ℓ" (vão) deixava um "?" na nota da armação de lajes — corrigido

## v0.2.63 — Issue #23: composição de pranchas (vários desenhos por folha)

> Cada prancha mostrava um desenho por vez; não dava para reunir forma, vigas,
> pilares e tabelas na mesma folha.

**Resultados → Pranchas → Compor prancha**
- [x] **Vários desenhos na mesma folha**: plantas de forma, armação de lajes,
  cortes, cargas e fundações, vigas, pilares (seções e elevação), paredes de
  alvenaria e as tabelas de **resumo de aço** e **quantitativos**
- [x] **Arrastar** cada desenho na folha; duplicar, remover e **girar 90°**
- [x] **Escala própria por desenho**, escrita embaixo dele; "Ajustar à folha"
  escolhe a maior escala-padrão que cabe. Com escalas diferentes, o carimbo
  traz "INDICADA"
- [x] **Organizar automaticamente** em fileiras, mantendo as escalas ou
  reduzindo as dos maiores até caber
- [x] **Conferência**: aponta desenho sobreposto, fora da área útil, sobre o
  carimbo ou indisponível (elemento excluído, análise não rodada)
- [x] Desenho novo entra no primeiro lugar livre (em escala menor, se a folha
  estiver apertada)
- [x] **Várias pranchas por projeto**, com nome e formato (A0–A4) de cada uma;
  numeração "01/03" no carimbo
- [x] As pranchas ficam **salvas no projeto**, com posições e escalas; compor
  não invalida a análise
- [x] **PDF** da prancha e **PDF de todas** (uma página por folha, cada uma no
  seu formato, em tamanho real) e **DXF**
- [x] O desenho avulso continua como antes

**Fora desta versão (registrado na issue de continuação)**
- [ ] Recortar a janela do desenho (mostrar só parte dele); vistas 3D na folha
- [ ] Legendas, notas e detalhes construtivos como itens da folha
- [ ] Margens, carimbo e identificação configuráveis; revisão por prancha na tela
- [ ] Editar eixos e criar cortes em posição livre a partir da prancha
- [ ] Painel de resultados destacável em janela própria

## v0.2.62 — Issue #12: editor de armaduras de vigas e pilares, com reverificação

> O editor só trocava quantidade e bitola das barras e o passo dos estribos
> das vigas, e avisava quando a área ficava menor que a calculada.

**Vigas**
- [x] **Comprimento de corte** de cada posição (positivo e negativos)
- [x] **Negativa prolongada** até o outro apoio (continuidade no vão)
- [x] **Estribos**: bitola, número de ramos (2, 4 ou 6) e **trechos** junto a
  cada apoio com passo próprio, desenhados e contados trecho a trecho

**Pilares**
- [x] Editor na prancha de elevação: quantidade e bitola das barras, bitola e
  passo dos estribos, e **trecho junto aos nós** com passo menor. A seção e a
  elevação redesenham as barras; o traspasse acompanha a bitola

**Verificação com a armadura adotada** (não é comparação de áreas)
- [x] Vigas: momento resistente com a altura útil real (barras em camadas,
  mesa colaborante no positivo), armadura mínima, dutilidade (x/d), barras
  que cabem na largura, comprimento de corte, estribos **por trecho** (VRd3
  contra o cortante do trecho, passo e bitola limites, distância entre
  ramos) e fissuração
- [x] Pilares: flexo-compressão oblíqua na curva de interação com as barras
  adotadas, barras que cabem na seção, taxas mínima e máxima, bitolas e
  estribos
- [x] A solução do próprio programa passa por essas verificações em todo o
  edifício de exemplo
- [x] Cada posição mostra a **solução do programa ao lado** da adotada

**Fluxo**
- [x] **Ver a solução do programa** sem apagar os ajustes, e voltar à editada
- [x] Depois de uma nova análise os ajustes são **reaplicados e reverificados**
  com os esforços novos; o que deixa de atender vira aviso da análise
- [x] Quadro de ferros, quantitativos e pranchas acompanham na hora; o memorial
  lista as armaduras editadas com a situação de cada uma
- [x] Editar armadura continua sem invalidar a análise

**Fora desta versão (registrado na issue de continuação)**
- [ ] Posição das barras em camadas editável; ganchos e dobras configuráveis
- [ ] Posição e alternância das emendas; continuidade das barras do pilar
  entre pavimentos (arranques)
- [ ] Região nodal viga–pilar, blocos e transições de seção
- [ ] Visualização das armaduras em planta e em 3D, com seleção de barra
- [ ] Editor de armaduras de lajes e fundações

## v0.2.61 — Issue #11: memorial resumido ou detalhado, com diagramas

> O memorial trazia só as tabelas de resultado; as contas e a origem das
> cargas ficavam de fora, e os diagramas só existiam na tela.

**Memorial PDF**
- [x] **Nível de detalhe** na geração: resumido (o memorial de sempre) ou
  detalhado (o resumido + Anexo A com a memória de cada elemento)
- [x] **Vigas**: cargas características e a origem de cada parcela (peso
  próprio, paredes, quinhão de cada laje, vigas apoiadas), reações em cada
  apoio, e o desenvolvimento por vão — flexão (x/d, z, As = Md/(fyd·z), mínima,
  adotada), cortante (VRd2, Vc, Asw/s), torção, pele, flecha e fissuração
- [x] **Pilares**: descida de cargas pavimento a pavimento até a fundação,
  solicitação governante, ν, esbeltez, armaduras e notas de 2ª ordem
- [x] **Lajes**: composição de g e q, carga de cálculo, vãos, vínculos,
  quinhões, momentos, armaduras positivas e negativas, flecha e reações em
  cada borda
- [x] **Fundações**: cargas do pilar por caso, tensões, excentricidades,
  estacas e bielas, armaduras
- [x] **Diagramas no PDF** junto de cada viga e pilar: momento, cortante,
  normal e torção (envoltória ELU), com escala, unidade, apoios marcados,
  valores extremos e a **combinação que produz cada extremo**
- [x] **Deformada lateral**: deslocamento horizontal por pavimento nas
  combinações de vento, com o limite
- [x] **Escolha do conteúdo**: quais grupos, quais diagramas, e todos os
  elementos ou só os selecionados na planta
- [x] O rodapé passa a trazer a versão real do programa (estava fixa em 0.2.1)

**Painel de resultados**
- [x] Borda de cima arrastável para redimensionar; a altura fica guardada;
  duplo-clique volta ao padrão (o botão de ampliar veio na 0.2.59)

**Fora desta versão**
- [ ] Editor de composição de pranchas (vários desenhos por folha) — issue própria
- [ ] Diagramas das lajes (momentos da grelha) e deformada 3D no PDF
- [ ] Memória detalhada de escadas, reservatórios e alvenaria estrutural

## v0.2.60 — Issue #10: cotas permanentes, associadas ao modelo

> A ferramenta Medir (D) só consultava: a medida sumia ao sair dela.

**Ferramenta Cota (T)**
- [x] **Linear** horizontal ou vertical (a direção sai do lado para onde a linha
  é puxada, como no CAD) e **alinhada** (distância real, para elementos
  inclinados)
- [x] **Simples** (2 pontos), **em cadeia** (com linha extra do total) e
  **acumulada** a partir de uma origem
- [x] **Associada ao modelo**: o ponto que o snap pega fica preso ao pilar
  (centro, meio de face ou canto), ao vértice da viga ou ao eixo da grelha, e
  acompanha o elemento quando ele é movido, a seção muda ou o eixo é deslocado
  — no mesmo passo de desfazer. Dá para soltar e prender de novo cada ponto;
  com a opção desligada a cota é só anotação
- [x] **Referência perdida** (elemento excluído): a cota fica onde estava,
  tracejada, e é apontada no painel e na Consistência
- [x] **Editar**: selecionar (clique ou janela), arrastar a linha de cota (os
  pontos não mudam), afastamento por valor, inverter lado, trocar direção e
  forma, excluir, mover em grupo, desfazer/refazer. Exibição → Cotas esconde
  todas
- [x] Cotas são anotação: criar, editar e excluir **não invalida a análise**

**Cotagem automática**
- [x] **Cotar a seleção**: uma cadeia por direção, entre eixos ou entre faces
  dos pilares, com total, do lado escolhido. Um ponto por alinhamento (pilares
  na mesma linha não repetem a cota)
- [x] **Cotar todos os pilares** do pavimento em X e em Y, pela ferramenta

**Estilo e saída**
- [x] Estilo do projeto: unidade (cm, m, mm), casas decimais, altura do texto e
  símbolo de extremidade (traço a 45°, seta, ponto)
- [x] Finalidade por cota (locação, dimensão, geral) e "não mostrar nas pranchas"
- [x] **Planta de forma, PDF e DXF** trazem as cotas do usuário, com filtro por
  finalidade; as cotas automáticas entre eixos podem ser desligadas

**Fora desta versão (registrado na issue de continuação)**
- [ ] Cota angular e cota de nível
- [ ] Cotagem por linha de referência (elementos interceptados)
- [ ] Faces de viga e de parede como referência
- [ ] Copiar/colar e agrupar cotas; posição do texto; cor e espessura; estilos
  salvos entre projetos
- [ ] Escolha de cotas por prancha e edição na composição da prancha;
  anticolisão automática com textos e eixos

## v0.2.59 — Issue #9: caminho das cargas (lajes → vigas → pilares → fundações)

> As reações de laje em viga e de viga em pilar já eram calculadas, mas só
> apareciam em tabelas soltas e nos diagramas de cada elemento.

**Resultados → Caminho das cargas**
- [x] **Planta do pavimento** com o quinhão de cada borda de laje (charneiras a
  45°, faixas nas unidirecionais) e a carga que a borda entrega à viga, em kN/m
- [x] **Reações das vigas** em cada apoio, em kN — em pilar ou em outra viga
  (viga sobre viga aparece em azul, com o nome da viga que recebe)
- [x] **Pilares**: o que chega no pavimento e o N acumulado na base do tramo; no
  nível da fundação, a reação de cada apoio
- [x] **Caso ou combinação** à escolha: G + Q característica (padrão), cada caso
  isolado (G, Q, vento, sismo) e todas as combinações ELU/ELS
- [x] **Selecionar um elemento** (na planta, na tabela ou no editor) mostra de
  quem ele recebe e a quem entrega, com os valores; o caminho a montante fica
  em azul e o a jusante em laranja, e a lista leva de um elemento ao vizinho —
  inclusive em outro pavimento
- [x] **Descida de cargas nos pilares**: tabela pilar × pavimento com o N
  acumulado e o acréscimo de cada pavimento, até a fundação
- [x] Conferência sempre à vista: carga aplicada = soma das reações; laje sem
  apoio (carga fora do pórtico) é apontada
- [x] Botão para **ampliar o painel de resultados** (vale para todas as abas)

**Motor**
- [x] `analysis/loadPath.ts`: não é um cálculo novo — lê, nó a nó, o equilíbrio
  que o pórtico já resolveu (cortante das vigas, normal dos pilares, cargas
  nodais e reações). O que cada laje entrega a cada barra é anotado na
  montagem das cargas (`model.loadTransfers`)
- [x] Reação de carga concentrada que cai na divisa de duas barras da viga
  passa a ser repartida entre elas (antes ia sempre para a primeira)

**Fora desta versão**
- [ ] Caminho das cargas no memorial e nas pranchas (#11)
- [ ] Vista 3D do caminho das cargas
- [ ] Parcela exata de cada laje na carga de uma fundação (hoje: quem está a
  montante, sem o rateio)

## v0.2.58 — Issue #8: cargas concentradas e lineares sobre lajes

> Equipamento, pé de reservatório ou parede apoiada direto na laje. Antes só
> havia carga distribuída e a "região de carga" em kN/m².

**Modelo e editor**
- [x] **Carga na laje (C)**: pontual em kN (1 clique) ou linear em kN/m (2
  cliques), com g e q separados; a linear aceita a composição da parede (mesma
  tela das cargas de parede sobre viga). Selecionar, arrastar, mover em grupo,
  alinhar, janela de seleção, excluir, desfazer
- [x] Painel da carga: posição, valores, área carregada (pontual), laje sob a
  carga e, depois da análise, as notas da verificação

**Análise — caminho de carga**
- [x] As reações da laje vêm da **analogia de grelha** da própria laje (malha de
  25 cm) e descem para a viga **na posição em que ocorrem**: uma parede perto
  de uma viga carrega essa viga, não as quatro por igual. As vigas sob lajes
  carregadas são subdivididas (≤ 50 cm) sem alterar a mesa colaborante
- [x] Lajes **unidirecionais** (treliçadas e nervuradas em uma direção): regra
  da alavanca entre os dois apoios da vigota
- [x] Laje lisa (método da grelha): a carga também desce pelos pilares internos
- [x] Avisos: carga fora de laje ou sobre abertura, e carga sem apoio que a receba

**Verificação da laje**
- [x] Bidirecional: razão entre os momentos (e a flecha) da grelha com e sem as
  cargas. Grelha amplifica por direção; Marcus e nervuradas usam a maior razão
  como carga uniforme equivalente nos momentos e a razão própria na flecha
- [x] **Punção** sob cargas pontuais em laje maciça (§19.5, contornos C e C′)
- [x] Treliçadas: esforços na vigota crítica; parede atravessando as vigotas
  redimensiona o painel; carga localizada pede **vigotas justapostas**, contadas
  com a folga real da vigota dimensionada
- [x] Resultados › Lajes e memorial com as tabelas das cargas e da verificação

659 testes (583 motor + 76 app), incluindo um teste de robustez com cargas ao acaso
nos dois métodos de laje (equilíbrio vertical exato).

**Ficou p/ depois** (issue #8): cisalhamento da laje maciça sob carga linear,
punção da capa em lajes nervuradas/treliçadas, reforço local em vez de armar a
laje inteira pelo pico, e desenhar as cargas nas pranchas e no 3D.

## v0.2.57 — Issues #13 e #14: ligação viga–pilar com braço rígido, níveis independentes, alinhar

> Primeiro lote das issues abertas a partir da #6 (Eng-Carlos, razielazureskys).
> A #13 muda resultado: a excentricidade viga–pilar deixa de ser só um aviso.

**Análise — ligação viga–pilar (#13)**
- [x] **Braço rígido** (NBR 6118 §14.6.2.1, nó de dimensões finitas): o extremo
  flexível da viga fica sobre o eixo REAL dela e é ligado ao centro de gravidade
  do pilar por transformação cinemática no elemento (K = Hᵀ·K·H). A reação da
  viga chega ao pilar com o momento V·e — nos dois eixos e com várias vigas no
  mesmo pilar. Viga que passa pelo centro: nada muda
- [x] **Trechos rígidos longitudinais** (opção nas configurações, desligada por
  padrão): vão de cálculo ℓ0 + a1 + a2, a = min(t/2; 0,3·h) (§14.6.2.4); peso
  próprio e cargas do trecho dentro do apoio são conservados
- [x] Avisos: excentricidades consideradas (maiores primeiro), viga com a alma
  além da face do pilar, e ligação em que o braço não pôde ser montado
- [x] Trecho de viga descartado dentro do pilar continua contando como apoio
  da borda da laje (sumiu o falso "borda parcialmente apoiada")
- [x] Memorial descreve o modelo da ligação; planta mostra os braços rígidos
  do modelo analisado (centro do pilar → extremo da viga, com e e trecho rígido)

**Editor (#13)**
- [x] **Ponto de inserção do pilar**: centro, meio de face ou canto (seletor
  3×3). O mesmo ponto fica parado quando a seção ou a rotação mudam
- [x] **Alinhar pela âncora** (último elemento clicado com Shift fica parado):
  esquerda, direita, topo, base e centros — Alt+L/R/T/B/C/E — pelas faces da
  seção do pilar e pela largura da viga; **distribuir** com centros igualmente
  espaçados em X ou Y. Um passo de desfazer

**Níveis (#14)**
- [x] **Nível independente**: cota = nível de referência + distância (pode ser
  negativa), sem deslocar os demais; a cota de cada nível é editável (move só
  aquele nível); remover pode manter as cotas dos outros
- [x] Nível ativo continua válido depois de desfazer a criação de um nível

608 testes (541 motor + 67 app), incluindo um teste de robustez com vigas deslocadas
ao acaso (equilíbrio vertical exato e nenhum NaN).

**Ficou na #13 p/ depois**: verificação da região nodal (ancoragem das barras
na ligação), centralizar na página e vão de cálculo com apoios de larguras
muito diferentes tratados caso a caso.

## v0.2.56 — Issue #6: correções de modelagem, seleção múltipla, medição e detalhamento

> Lote de pedidos do Eng-Carlos e do razielazureskys (issue #6). Três eram
> defeitos de modelagem que afetavam resultado; o resto é produtividade no
> editor e documentação de saída.

**Correções**
- [x] **"Laje não retangular" em painel retangular**: o nó que uma viga em "T"
  deixa na borda criava um vértice colinear no contorno. Dimensionamento,
  quinhões a 45° e o casamento borda–viga agora usam o contorno simplificado
  (vale p/ maciças, nervuradas e treliçadas); continuidade soma a divisa com
  várias lajes vizinhas
- [x] **Viga com carga de parede não era selecionável**: a viga passa a ter
  prioridade no clique; a carga é alcançada pelo 2º clique na viga já
  selecionada, clicando ao lado dela ou pelo painel da viga, que ganhou a
  lista "Cargas de parede nesta viga" (editar, remover, adicionar — inclusive
  mais de uma carga por viga, em trechos diferentes)
- [x] **Trechos de viga dentro do pilar viravam vão**: ponto de viga dentro da
  projeção da seção pertence ao nó do pilar (região nodal rígida, §14.6.2.1) —
  a viga lançada na face fica ligada ao pilar, o vão é eixo a eixo e o trecho
  contido na seção some dos relatórios. Aviso quando a excentricidade ignorada
  passa de 25 cm

**Editor 2D**
- [x] **Seleção múltipla**: Shift+clique, janela (esquerda→direita só o que
  está inteiro dentro; direita→esquerda também o que toca), ⌘/Ctrl+A; mover o
  conjunto arrastando (com ORTO) ou por Δx/Δy no painel; excluir o conjunto —
  sempre em um único passo de desfazer
- [x] **Ferramenta de medição (D)**: distância por trecho com snap, Δx/Δy e
  cota acumulada; laje, viga ou região selecionada mostra a cota de cada lado
  e o painel da laje traz dimensões e perímetro
- [x] **G gira o pilar 90°** (selecionado ou a inserir) e o snap passa a
  oferecer o meio das faces e os cantos da seção dos pilares

**Treliçadas (fase 2 da issue #5)**
- [x] Painel de qualquer forma dimensionado pelo maior vão das vigotas
- [x] **Nervuras transversais de travamento**: automático pelo vão (> 4 m: 1;
  > 6 m: 2) ou informado, com posição, peso próprio e armadura mínima
- [x] **Detalhamento p/ montagem**: nº e comprimento das vigotas, adicionais
  positivas, negativas por apoio (continuidade, construtiva ou de borda) com
  alcance, comprimento e quantidade, área de tela

**Cargas, relatórios e quantitativos**
- [x] **Carga de alvenaria pela composição da parede**: altura, espessura e
  tipo de bloco, peso específico, revestimento por face e desconto de
  aberturas, com a memória de cálculo no memorial
- [x] Memorial: tabelas de vigas com apoio esquerdo/direito em colunas
  próprias (flexão separada de cortante/torção) e **armadura de pele** com
  barras por face, espaçamento vertical e comprimento (teto de 5 cm²/m e
  espaçamento ≤ 20 cm, §17.3.5.2.3)
- [x] **Relação de aço por elemento** na aba Quantitativos: posição, bitola,
  quantidade, comprimento unitário/total e peso, subtotal por elemento, visão
  por pavimento e exportação CSV
- [x] 39 testes novos (569 no total)

**Ficou p/ as próximas versões** (pedidos da mesma issue): cotas permanentes
no desenho, cargas concentradas em lajes, visualização do caminho das cargas,
memorial detalhado com o desenvolvimento das contas e diagramas dentro do PDF,
edição de armaduras com comprimentos/continuidade e estribos por trecho,
~~excentricidade viga–pilar com offset rígido de verdade~~ (v0.2.57).

## v0.2.55 — Lajes treliçadas integradas (issue #5, Eng-Carlos) — fase 1

> Laje de vigota pré-fabricada com armação treliçada (NBR 14859) dimensionada
> DENTRO do modelo: as reações das vigotas descem só nas vigas de apoio e seguem
> para pilares e fundações na análise global.

- [x] Tipo de laje **Treliçada** no inspetor: composições LT 12/16/20/25/30,
  catálogo de armações (TR 8644 … TR 25858, editável = treliça especial), sapata
  bv×hv, enchimento cerâmico/EPS/concreto (he, be, aba, peso), capa, tela soldada
  (Q-61 … Q-283), armadura adicional automática ou informada, sentido das vigotas
- [x] **Corte transversal em escala** atualizado ao vivo (H, hf, bw, intereixo,
  treliça e adicionais) e vigotas desenhadas na planta no sentido do vão
- [x] **Caminho de carga unidirecional** no modelo (`oneWayTributaryAreas`):
  metade da carga em cada viga de apoio (5/8–3/8 com continuidade em um extremo),
  zero nas vigas paralelas às vigotas — vale também p/ nervuradas unidirecionais
  moldadas in loco, que antes descarregavam por quinhões a 45°
- [x] Dimensionamento por vigota (`nbr6118/latticeSlab.ts`): flexão como viga T
  com aço da treliça CA-60 + adicionais em área equivalente, cisalhamento §19.4.1
  e com as diagonais (§19.4.2), negativos por continuidade (aviso de faixa
  maciça) ou negativa construtiva, tela mínima, flecha com Branson + fluência e
  contraflecha sugerida, abertura de fissuras wk na combinação frequente
- [x] Resultados: tabela por vigota + **diagramas de M e V com as reações** por
  metro de apoio; memorial PDF com a seção de treliçadas; prancha de lajes,
  incêndio e quantitativo de aço cientes da tipologia
- [x] Peso próprio real da seção (capa + alma + sapata + enchimento)
- [x] 17 testes novos com âncoras à mão (540 no total)
- [ ] Ainda em aberto: balanço (bordo livre), vigotas justapostas, treliçada
  bidirecional, alvenaria/carga concentrada sobre a laje, verificação da fase
  de montagem (escoramento), prancha de montagem com paginação de vigotas e lajotas

## v0.2.54 — Issue #4 (Eng-Carlos) + Copiloto composer v2

> Primeira release guiada por feedback de engenheiro usuário (issue #4 no GitHub):
> pavimentos em projeto existente, edição com mais liberdade (mover + ORTO) e
> barras das negativas no memorial.

- [x] **Adicionar níveis em projeto existente** (Gerenciar plantas): acima do
  topo (com opção de estender os pilares até o novo nível), intermediário
  (desloca os superiores pelo pé-direito novo) ou abaixo da base (subsolo);
  remover nível livre (sem pilar/consolo ancorado) com os superiores descendo
- [x] **Mover elementos arrastando** no editor 2D (ferramenta selecionar):
  pilar (vértices coincidentes de vigas/lajes/regiões acompanham — modelo
  continua conectado), viga (lajes coladas acompanham) e escada/reservatório;
  preview tracejado durante o gesto, commit único (1 passo de undo), Esc cancela
- [x] **Modo ORTO** (botão ⟂ / F8, como o ORTHOMODE do AutoCAD): trava desenho
  e arrasto nas direções X/Y; Shift inverte o modo durante o gesto
- [x] **Barras das negativas** nos relatórios: coluna "Barras− e/d" na tabela
  de vigas do memorial PDF e do relatório resumido (bitola × quantidade por
  apoio; comprimentos de corte já saíam na tabela de aço §14)
- [x] Copiloto **composer v2** no estilo do app do Claude: streaming com linha
  de raciocínio ao vivo, markdown com chips clicáveis de elementos, @menções,
  pré-visualização fantasma das propostas no editor 2D, retry/copiar, painel
  redimensionável, modelos Claude 5.5
- [x] 18 testes novos (523 no total)

## v0.2.53 — Hotfix: seleção deslocada com zoom da UI

- [x] Com zoom da UI ≠ 100% (⌘+/⌘−/modo apresentação, v0.2.51), o clique no
  editor 2D selecionava deslocado do cursor: `clientX − rect.left` vem em px
  visuais (rect multiplicado pelo CSS zoom), mas o SVG trabalha em px CSS
- [x] Helper `eventPoint`/`cssPxScale` em `ui/zoom.ts` converte pela razão
  `clientWidth / rect.width`; aplicado no hit-test, roda e botões de zoom do
  editor 2D e no pan/zoom do visualizador de pranchas (`DrawingSvg`)
- [x] 4 testes novos (505 no total); 3D não era afetado (r3f normaliza pelo rect)
- [x] Botão ✋ (mover a vista) nos controles do editor 2D — pan com o botão
  esquerdo, descobrível; espaço+arrastar e botão do meio continuam valendo

## v0.2.52 — Telemetria anônima opcional (DAU/WAU)

- [x] Aptabase no desktop (`tauri-plugin-aptabase` + `@aptabase/tauri`): 1 evento
  `app_opened` por abertura (versão + SO, sem ID de usuário, nada dos projetos)
- [x] Opt-out em Configurações → Privacidade + aviso na primeira abertura
  (tela inicial), com "Desativar" ali mesmo; estado em localStorage
- [x] README seção «Telemetria»; chave embutida no binário (`main.rs`) — build
  sem chave e versão web não enviam nada; falha de rede é silenciosa
- [x] Também nesta versão: merge dos 2 primeiros PRs externos (@luizgribeiro) —
  versão web (IndexedDB, `#/p/<uuid>`, `build:web`) e CI com matrix dinâmica
  (`ci-ok` obrigatório na main)

## Versão web (navegador) — sem instalar

- [x] `npm run build:web` gera o app como site estático (base relativa: serve em
  /app/ ou na raiz de um domínio); `npm run serve:web` publica site + app
- [x] Projetos no IndexedDB com URL própria (`#/p/<uuid>`), lista “Meus projetos”,
  Exportar/Importar `.hyperframe.json` (importação validada antes de gravar)
- [x] Salvamento automático com revisão: duas abas no mesmo projeto não se
  sobrescrevem; edições não se perdem ao trocar de projeto ou fechar a aba
- [x] Sem IndexedDB (janela privada/bloqueado) o app segue usável via Exportar
- [x] Recursos só do desktop (Copiloto IA, recentes, diálogos nativos) atrás de
  flags em `src/platform.ts` — desktop inalterado
- [ ] Publicar em produção (GitHub Pages/Netlify) e linkar no site

## Backlog técnico consolidado (18/07/2026 — direcionamentos do Cândido)

> Prioridade nova: **fundações como ELEMENTOS do modelo** (hoje são só resultado
> de cálculo — sem edição de geometria, posição, planta ou 3D). Vibração (§23.3)
> explicitamente adiada p/ o futuro.

1. **Fundações editáveis**: ✅ COMPLETO — v0.2.17 (edição por pilar + planta),
   v0.2.18 (viga alavanca + detalhamento) e v0.2.19 (sapatas associadas +
   blocos 6–16 estacas CEB). Sobrou só sapata corrida sob alinhamento de
   pilares (caso raro em edifícios — baldrame de Winkler já cobre parcial)
2. ✅ Armação de LAJES em planta (v0.2.20)
3. ✅ Grelha de pavimento unificada (v0.2.21) — continuidade real entre lajes
   + vigas flexíveis; restam nervuradas na unificada (hoje seguem por laje)
4. ✅ Mesa colaborante das vigas (v0.2.22) — falta só a inércia T na análise
5. ✅ Núcleo rígido / pilar-parede (v0.2.23) — restam abas de L como paredes
6. ✅ Pilares executivos (v0.2.24)
7. ✅ Refinamentos de análise (v0.2.25): inércia T no pórtico, vento c/
   excentricidade 7,5%, redistribuição §14.6.4.3. Futuro: P-Δ iterativo,
   Ca Fig. 4 digitalizado, trapezoidal no Marcus
8. FUTURO (decisão 18/07): vibração de piso §23.3, vento dinâmico (cap. 9),
   sismo NBR 15421, treliçadas, protensão, aço NBR 8800

## Paridade com o CypeCAD — mapa de módulos e fases

> Referência: lista de módulos do CypeCAD (multiplus.com) + recursos do pacote.
> Estado em v0.2.3 e fase planejada p/ cada lacuna.

| Módulo CypeCAD | HyperFrame hoje | Fase |
|---|---|---|
| Núcleo (modelagem, normas, análise) | ✅ pórtico 3D + NBR 6118/6120/6123/8681 | — |
| Pilares de concreto (ret./circ./seção genérica) | ✅ ret., circular, L (0–270°) | seções poligonais genéricas → v0.4 |
| Pilares-parede (MEF) | ⚠️ barra + aviso §15.9 | cascas/pórtico equivalente → v0.4 |
| Pilares metálicos / mistos / madeira | ❌ | NBR 8800 (aço) → v0.4 · mistos/NBR 7190 → v1.x |
| Vigas de concreto | ✅ flexão/corte/torção/pele/furos | — |
| Vigas metálicas e mistas | ❌ | NBR 8800 + conectores → v0.4 |
| Lajes maciças | ✅ Marcus ou grelha (v0.2.6/7) + flechas + ELS-W | — |
| Lajes nervuradas | ✅ v0.2.3 (in loco, bi/uni) | vigotas/treliçadas → v0.5 |
| Lajes cogumelo/lisas | ✅ grelha c/ pilar interno + punção §19.5 (v0.2.6) | faixas §14.7.8 + armadura de punção detalhada → v0.5 |
| Lajes alveolares / steel-deck | ❌ | catálogos de fornecedores → v1.x |
| Protensão (lajes) | ❌ | perdas + eq. de carga + hiperestático → v1.x |
| Sapatas | ✅ rígidas c/ excentricidade | associadas/corridas → v0.5 |
| Blocos sobre estacas | ✅ Blévot 1–5 | ≥ 6 estacas (CEB) → v0.5 |
| Tubulões | ✅ v0.2.3 | — |
| Radier / vigas sobre apoio elástico | ✅ baldrames Winkler (v0.2.6) | radier (placa) → v1.x |
| Interação solo-estrutura | ✅ SPT → CRV/CRH + recalques | molas por camada em estacas → v0.5 |
| Fundação + superestrutura integrada | ✅ 2 passes c/ molas + baldrames (v0.2.6) | — |
| Cortinas e reservatórios enterrados | ⚠️ reservatórios elevados | empuxo de terra → v0.5 |
| Lançamento automático BIM/IFC | ⚠️ underlay DXF | import/export IFC → v1.0 |
| Cargas de paredes (BIM) | ✅ manuais (inteiras/por trecho) | do IFC → v1.0 |

## v0.3 — Beta fechado (2–3 meses)

- [ ] 10–15 calculistas convidados; telemetria de erros (opt-in) e feedback in-app
- [x] Detalhamento de armaduras de vigas — v0.2.8 (ganchos, al, quadro de ferros) +
  v0.2.9 (cortes pelo diagrama real c/ escalonamento, emendas §9.5.2, editor de
  armaduras); refinamentos futuros: 2ª camada desenhada, emendas alternadas (α0t=1,3)
- [ ] Núcleo rígido / pilares-parede (elemento de casca simplificado ou pórtico equivalente)
- [x] ~~Torção de compatibilidade~~ (v0.2.1) · [ ] redistribuição de momentos
- [x] ~~Desaprumo global (§11.3.3.4.1)~~ (v0.2.1) · [ ] excentricidade de vento (±7,5%)
- [ ] Performance: solver em **Rust/WASM** (mesma interface, 10–50× mais rápido, base da proteção anticópia)
- [ ] Instaladores assinados: notarização macOS (Apple Developer R$ 500/ano) + Authenticode Windows; CI GitHub Actions com matriz mac/win

## v1.0 — Lançamento comercial (6–9 meses)

- [ ] Licenciamento: conta cloud + ativação Ed25519 + graça offline 30 dias (ver BUSINESS.md §4)
- [ ] Site + checkout (Stripe/Pagar.me: Pix, boleto, cartão) + área do assinante
- [ ] Auto-update (plugin updater do Tauri)
- [ ] Versão Estudante (marca d'água, limite 4 pavimentos)
- [ ] Documentação pública + 10 vídeos tutoriais + 3 projetos-exemplo completos
- [ ] IFC import/export (OpenBIM) — paridade com o argumento BIM do Eberick

## v1.x — Expansão

- [ ] IA nativa: "lançar estrutura a partir da planta de arquitetura", crítica automática de modelo ("L3 sem apoio", "P12 esbelto"), memorial redigido por IA
- [ ] Protensão (lajes/vigas), pré-moldados, alvenaria estrutural (NBR 16868), aço (NBR 8800 — reaproveitar know-how do vigaframe/mixlab)
- [ ] Análise dinâmica (vento dinâmico NBR 6123, sismo NBR 15421)
- [x] ~~Interação solo-estrutura (molas de fundação)~~ (v0.2.2 — evoluir p/ molas por
  camada ao longo de estacas e sondagens múltiplas por região)
- [ ] Colaboração em nuvem (projetos compartilhados, versionamento)

## Dívidas técnicas conhecidas (v0.1)

| Item | Impacto | Plano |
|---|---|---|
| ~~Ca do vento: grade aproximada da Fig. 4~~ | — | ✅ resolvido (v0.2.49: figura digitalizada, grade 10×8 log-bilinear 0,7–2,2) |
| Quinhões de laje: uniforme equivalente (não trapezoidal) | Momentos de viga ligeiramente suavizados | Atenuado (v0.2.6): grelha dá o quinhão exato por borda; trapezoidal no Marcus (v0.3) |
| Lajes não entram na rigidez (só carga + diafragma) | Conservador p/ vigas | Grelha (v0.2.6) cobre distribuição/flechas; rigidez no pórtico → casca (v0.4) |
| Apoios sempre engastados na fundação | Usual, mas não configurável | Molas/rotulado (v0.3) |
| V0 das cidades: aproximado das isopletas | Usuário confirma na UI | Mapa interativo (v0.3) |
| ~~Pilar: verificação simplificada~~ | — | ✅ resolvido (v0.2: flexo-compressão oblíqua) |
| ~~Vigas: sem flecha ELS, sem armadura de pele~~ | — | ✅ resolvido (v0.2 flechas; v0.2.1 pele/wk/torção) |
