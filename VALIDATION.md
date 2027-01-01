# HyperFrame — Política de Validação

Software estrutural só tem valor se merecer confiança. Este documento define como o
HyperFrame é validado — e o que ainda falta antes de uso em projeto real.

## Estado atual (v0.2.3)

### Validação automatizada (roda em `npm test` — 266 testes)

**Âncoras analíticas (soluções fechadas):**
- Matriz de rigidez local 12×12: simetria, termos EA/L e 12EI/L³
- Viga biengastada sob carga uniforme: M_apoio = −wL²/12, M_meio = +wL²/24, V = ±wL/2
- Solver skyline LDLᵀ: solução exata de sistema 3×3 conhecido; sistema SPD aleatório 40×40 verificado por resíduo A·x−b ≈ 0; detecção de matriz singular
- Seção retangular: A, Iy, Iz, J (Saint-Venant)

**Normas (valores calculados à mão, NBR):**
- NBR 6118 materiais: fcd, fctm, fctk,inf, fctd, Eci, αi, Ecs p/ C30 granito
- Flexão: caso clássico Md=100 kN·m, 20×50 C25 → As = 5,61 cm², x/d = 0,223
- Cisalhamento: VRd2 = 390,5 kN, Vc = 69,3 kN, Asw/s = 2,88 cm²/m (modelo I)
- Vento NBR 6123: S2 (cat. IV, classe B, z=23 m) = 0,924; q = 0,838 kPa
- γz: 1,087 (nós fixos) / 1,176 (nós móveis); combinações: 13 ELU + 6 ELS

**Propriedades físicas globais (o teste mais forte):**
- ΣFz das reações = peso total aplicado (G, Q e ELU 1,4·(G+Q)) — fecha em 0,1%
- ΣFx das reações = −força total de vento aplicada
- Diafragma rígido: nós do pavimento transladam identicamente (variância < 1e-9)
- Simetria: estrutura simétrica → reações simétricas
- Deslocamento lateral monotônico com a altura
- Edifício de 8 pavimentos: γz ∈ [1,0; 1,5], taxas de aço ∈ [40; 250] kg/m³

**Dimensionamento v0.2 (âncoras adicionais):**
- Pilares: NRd de compressão centrada = 0,85·fcd·(Ac−As) + 420 MPa·As (fórmula fechada);
  curva de interação simétrica p/ seção simétrica; utilização radial linear no momento;
  λ, λ1, αb e momento mínimo por fórmulas (§15.8/§11.3.3.4.3); ρ ∈ [0,4%; 4%] no exemplo
- Lajes (Marcus): laje quadrada biapoiada → quinhão w/2 por direção (caso clássico);
  quinhões conservam a carga total; As ≥ 0,67·ρmin
- Sapatas: σ ≤ σadm em todas; a−b acompanha o pilar; h ≥ (a−ap)/3
- Flechas: fator de fissuração ≥ 1; vigas 20×50 do exemplo ≤ L/250
- Regiões de carga (escada/reservatório): força conservada na distribuição às lajes,
  refletida nos pesos de pavimento (γz) e nas reações
- DXF: roundtrip write→parse preserva entidades; blocos/INSERT com rotação/escala

**Módulos v0.2.1 (paridade com o tour do TQS — âncoras à mão):**
- Desaprumo (§11.3.3.4.1): θ1 com clamps 1/300–1/200; θa p/ n prumadas; forças por nível;
  regra vento×desaprumo pelos momentos de tombamento (3 ramos testados)
- 2ª ordem 0,95·γz (§15.7.2): fator aplicado só p/ 1,1 < γz ≤ 1,3; consistência
  fator↔γz↔rótulos de combinação no edifício exemplo
- Torção (§17.5): he/Ae/TRd2/A90-s/ΔAsl p/ 20×50 C25 (Td = 10 kN·m); interação
  Vd/VRd2 + Td/TRd2; limiar de torção de compatibilidade desprezível
- Fissuração ELS-W (§17.3.3.2): LN estádio II, σs, w1/w2/wk p/ caso de referência;
  limites tab. 13.4 por CAA
- Escadas: cargas do lance inclinado (25·t/cosθ + degraus), Md = wL²/8, As, flecha com
  Branson, fórmula de Blondel
- Reservatórios: M = γw·hw³/6 na parede, estanqueidade wk ≤ 0,2 mm com iteração de As,
  fundo engastado c/ coluna d'água, volume/peso em operação
- Reservatório enterrado (`designBuriedTank`, issue #68): caixa 8×4 m, hw = 1,50 m,
  parede/fundo 20 cm, H = 1,65 m, γ = 18/γsat = 20 kN/m³, φ = 30°, q = 5 kN/m² —
  Mk cheia = 5,625; vazia repouso K0 = 10,1413125; vazia ativo Ka = 6,760875;
  vazia NA no topo = 14,6334375 kN·m/m; Gperm = 389,4 kN; FS(NA = 1,00 m) = 1,0535
  (critério de projeto ≥ 1,10); `lateralThrust` reaproveitado do muro de arrimo;
  confronto independente com o exemplo numérico PCA/Univ. Colorado (2008), comparando
  momentos característicos: cheia 159,28 vs 157,63 kN·m/m (+1,05%, diferença de γw
  10 vs 62,4 pcf = 9,802 kN/m³), vazia com NA 12,44 vs 12,44 kN·m/m (<0,1%).
  Prescrições: MPS/Sanepar 2025 mód. 7 §7 (wk ≤ 0,2 mm; NBR 6118 §13.4.3/§17.3.3.2),
  §12 (janelas de alívio de subpressão na fase de obra) e §14.2 (FS ≥ 1,10)
- Incêndio (NBR 14432/15200): TRRF por grupo×altura; tabelas 4/5 (vigas) e 6/7 (lajes)
  transcritas e testadas ponto a ponto c/ interpolação; pilares pelo método analítico
  (TRF = 120·(ΣR/120)^1,8) c/ âncora fechada
- Blocos sobre estacas (Blévot): d p/ α∈[45°,55°], tirantes 2/3/4/5 estacas, tensões nas
  bielas vs limites 1,4/1,75/2,1·KR·fcd, capacidade da estaca c/ peso do bloco
- Memorial PDF: writer validado estruturalmente (xref aponta p/ cada objeto, startxref,
  %%EOF), WinAnsi/escapes de acentos, transliteração de símbolos, presença das 15 seções
  e dos dados de dimensionamento no texto (streams sem compressão — pesquisável)
- Furos/aberturas de laje: desconto exato de g/q na interseção (âncoras fechadas com a
  escada do exemplo: Δg = 17,64 kN, Δq = 5,88 kN), recorte dos polígonos pelo contorno
  da laje, escada com/sem furo, nota de reforço de borda no dimensionamento

**Módulos v0.2.2 (paridade com o TQS Passo-a-Passo — âncoras à mão):**
- Seções de pilar: círculo com A/I/J exatos (πd²/4, πd⁴/64, πd⁴/32) e polígono de 48
  lados conservador em área (< 0,3%); L 50×50 t20/20 com centróide/inércias compostas
  (A = 0,16 m², I = 3,1271e-3 m⁴) e J de paredes finas; contorno recuado retilíneo;
  esmagamento centrado do círculo por fórmula fechada; curva de interação ~radial;
  rotação 0/90/180/270 nos eixos locais (yL/zL) e na caixa envolvente
- Furos de viga (§13.2.5): as 4 condições de dispensa testadas isoladamente (face,
  12 cm/h·⅓, apoio 2h, vizinho 2h) + limite h/3 governando em viga baixa + posição
  relativa a pilares no projeto exemplo
- Seção variável por trecho: corte do vão de dimensionamento na mudança de seção
  (com e sem override), seções corretas por barra do pórtico
- Carga de parede parcial: força total conservada (trecho = metade → 50% da carga)
- Borda livre de laje: quinhões redistribuídos conservam TODA a carga (g e q) nas
  3 vigas restantes; aviso de redistribuição emitido
- Geotecnia: Es = α·K·NSPT (areia N20 → 54 MPa; argila N10 → 14 MPa); média ponderada
  por camadas; Aoki–Velloso com âncora integral à mão (hélice ø40, L=10 m, 2 camadas:
  fuste por camada + ponta + FS 2); mola de sapata kv = A·Es/(B(1−ν²)·0,88) exata;
  layouts de 1–5 estacas (braços e Σkv)
- Apoios elásticos no solver: recalque = N/kv exato (mola vertical isolada) e reação
  recuperada; interação solo-estrutura de ponta a ponta no edifício exemplo
  (molas em todos os pilares, recalques em mm, ΣFz = peso total preservado)
- Consistência: modelo saudável sem graves; sem pilares/pilares sobrepostos/viga sem
  apoio/furo ≥ altura/pilar no ar → apontamentos com severidade correta
- Desenhos novos: corte esquemático (níveis, pilares do alinhamento, vigas seccionadas
  com seção, cotas de pé-direito), planta de cargas (G/Q/ELU por pilar + tabela),
  prancha A0–A4 com moldura/carimbo (dimensões exatas do papel, escala automática
  padronizada, conteúdo dentro da moldura, campos preenchidos)

**Módulos v0.2.3 (fatia CypeCAD — âncoras à mão):**
- Nervuradas: fração de nervuras bw(2s−bw)/s² e peso próprio fechado (h25/capa5/bw10/s50
  → 0,122 m³/m² = 3,05 kN/m²); enchimento somando o volume real; checagens §13.2.4.2
  (nervura ≥ 5, capa ≥ max(4; l0/15)); VRd1 de laje (§19.4.1) por fórmula; momento por
  nervura = Marcus × espaçamento (âncora fechada na laje 5×5); bloco na capa; dispensa
  de estribo; unidirecional carrega só a direção das nervuras; análise completa do
  edifício exemplo com todas as lajes nervuradas
- Tubulões: fuste mínimo 0,70 m e por tensão do concreto (√(4N/πσ)); base por σadm com
  arredondamento de 5 cm; rasante 60° fechada; alerta p/ base > 1,80 m; análise completa
  + molas de ISS pela base equivalente
- Punção §19.5: u0/u1 (ret. e circular), τSd nos contornos, τRd2 = 0,27·αv·fcd e
  τRd1 = 0,13(1+√(20/d))(100ρfck)^{1/3} — âncora integral à mão (pilar 40×40, d=16:
  τRd1 = 794 kPa < τSd1 = 1384 kPa ⇒ exige armadura)
- Consistência: pilar interno à laje sem viga (laje lisa não modelada) e pilar-parede
  (b/h ≥ 5) apontados
- Muro de arrimo (v0.2.69): âncora à mão, fuste 2,70 × 0,25, base 2,00 × 0,30 (ponta 0,50),
  γ = 18, φ = 30° (Ka = 1/3), q = 10, μ = 0,5 — Eh = 27 + 10 = 37 kN/m; ΣV = 92,6 kN/m;
  Mest = 109,1 e Mtomb = 42,0 ⇒ FS tombamento 2,60; FS deslizamento 1,25; σ = 84,6 / 8,0 kPa
  sem a sobrecarga no talão e 83,9 / 21,3 com ela; fuste Mk = 31,8 kN·m/m. Com água a 1,50 m
  num plano de 3 m: solo 24,0 kN/m a 1,06 m, água 11,25 kN/m, subpressão 15 kN/m. Ka(30°, 20°)
  = 0,414 e Ka = cos β quando β = φ; K0 = 0,5; dente de 40 cm com passivo/2 = 5,4 kN/m.
  200 muros ao acaso: a base sugerida sempre fecha tombamento, deslizamento e tensão, e as
  tensões na base devolvem a resultante vertical. Fatores e sobrecarga mínima da NBR 11682
  conferidos em fontes secundárias (teses e memoriais), não no texto da norma
- Armadura superior das vigas (v0.2.70): âncoras à mão com lb = 30 cm (gancho) / 40 cm (reta),
  al = 30 cm e ganchos de 44 cm, vãos de 4 e 5 m — apoio interno com momento nulo a 1,00 e
  1,20 m: barra de 2,40 a 5,80 m, C = 3,40 + 0,88 ⇒ 4,30 m; extremidade (0,60): de −0,10 a
  1,20 m, C = 2,20 m; prolongada nos dois vãos: de −0,10 a 9,10 m, C = 10,10 m; só para um
  lado: C = 6,80 m. Porta-estribos com traspasse de 20 cm: 1,00–2,60 m e 5,60–8,00 m.
- Viga alinhada pela face (v0.2.70): viga de 20 sobre pilar de 14 ⇒ deslocamento de ±3 cm e
  sobra de 6 cm de um lado; pórtico de 5 m com 10 kN/m e eixo deslocado 15 cm ⇒ 25 kN por
  pilar e M = 25 × 0,15 = 3,75 kN·m, igual ao da viga lançada 15 cm fora do eixo; a soma das
  reações não muda com as vigas deslocadas.
- Estribo de pilar (v0.2.71, §18.4.3): pilar 14×28 — φ10 ⇒ c/ 12 (12φ); φ12,5 e φ16 ⇒ c/ 14
  (menor dimensão); pilar 30×60 — φ16 ⇒ c/ 19,2; φ25 ⇒ φt 6,3 c/ 20. Trocar 4 φ 12,5 por
  6 φ 10 em 3,00 m: 25 estribos c/ 12 no lugar de 22 c/ 14.
- Rotacionar e copiar (v0.2.72): viga de 4 m girada 30° em torno do meio ⇒ ponta em
  (2 + 2·cos 30°; 2·sen 30°) = (3,732; 1,000), comprimento conservado; laje 4×3 girada 90°
  mantém os 12 m²; o edifício de exemplo girado 90° inteiro dá a mesma soma de reações (G e
  Q); cópias em fila com passo δ caem em δ, 2δ, 3δ. Referências: pé da perpendicular de
  (8; 0) sobre a reta y = x − 6 em (7; 1).
- Detalhamento da treliçada (v0.2.73): painel 4,00 × 4,20 m, LT 16 (12+4), intereixo 42 ⇒
  4,20 ÷ 0,42 = 10 vigotas de 4,00 m (40 m de armação treliçada); tela Q-61 com 28 e 27 fios
  (÷ 0,15) e 16,8 m² × 1,1 de traspasse = 18,48 m²; negativa de borda C = alcance + dobra de
  15 cm. Painel em L (6,00 × 2,10 + 2,00 × 4,20): 15 vigotas — 5 de 6,00 m e 10 de 2,00 m.
  Telas: π·φ²/4 ÷ malha confere com a designação em todas (Q-92: 13,85 mm² ÷ 0,15 = 92,4 mm²/m).
  Três painéis lado a lado: o do meio não repete as negativas dos apoios comuns.
- Cotas temporárias (v0.2.74): pilar 20×40 em (1,50; 2,00) com vizinho em (3,00; 2,10) —
  entre centros 1,50 m, entre faces 1,10 m (1,50 − 0,20 − 0,20); até o eixo A, 1,50 e 1,30.
  Viga em y = 2,00 e paralela de 14 cm em y = 3,50 — entre linhas 1,50, entre faces 1,33
  (1,50 − 0,10 − 0,07). Digitar 1,80 na cota de 1,50 desce a viga 0,30 e a outra fica.
  Comprimento do vão 4,00 → 4,50 com pilar no fim: o pilar vai a x = 4,50 e o balanço de
  1,50 m continua com 1,50 (ponta em 6,00).
- Ancoragem das barras de viga (v0.2.75), C25 / CA-50: fctd = 0,7·0,3·25^(2/3)/1,4 =
  1,2825 MPa; fbd = 2,25·1,0·1,0·fctd = 2,8856 MPa (boa aderência, φ ≤ 32); ℓb =
  (φ/4)·434,78/2,8856 = 37,668φ — 37,7 cm para φ10 e 53,8 cm em má aderência (÷ 0,7);
  piso de 25φ quando fyd/fbd dá menos. Ganchos de φ10 com pino de 5 cm: 90° com ponta de
  8φ soma 2,5 + 1 + 8 = 11,5 cm; 180° com 2φ, π·3 + 2 − 3,5 = 7,92 cm; 135° com 4φ,
  0,75π·3 + 4 − 3,5 = 7,57 cm. Apoio: RSd = (0,225/0,45)·100 = 50 kN; fração da armadura
  do vão 1/3 (|M apoio| ≤ 0,5·M vão) ou 1/4; a partir da face, máx(ℓb,nec; r + 5,5φ; 6 cm)
  — 10 cm, 8 cm (2,5 + 5,5) e 6 cm nos três casos de teste; intermediário 10φ = 12,5 cm
  para φ12,5. No edifício de exemplo, positiva de V1 no pilar de 25 cm: cabem 25 − 3 =
  22 cm, exigidos 10 cm ⇒ reta; negativa da mesma ponta na cobertura: ℓb,nec 26,5 cm >
  22 cm de reto, completada pela perna da dobra.
- Faixa de bitolas, estribos e comprimento de barra (v0.2.86): sem escolha, o
  edifício exemplo dá resultado idêntico ao da v0.2.85 (Marcus e grelha, sapata e
  bloco). Vigas só com φ 8 a 12,5: 34 de 34 vãos passam na conferência de momento
  com a posição real das barras. Altura útil com estribo φ 10: 50 − 3 − 1 − 0,8 =
  45,2 cm. Máximo de 4 m: nenhuma peça de viga passa de 4 m; barra contínua conta
  uma vez na lista de aço
- Negativa da treliçada e lajes maciças no 3D (v0.2.85): painel de 4,00 × 4,50 m
  com vizinha em 2,70 m (60%) da borda → biapoiado, M = q·ℓ²/8, igual ao painel
  isolado; a regra anterior usava 9·q·ℓ²/128, 44% menor. Com a vizinha em toda a
  borda, inteira ou em dois painéis, volta a engastar. Nenhuma negativa passa da
  viga no trecho sem laje. Maciças: barras dentro do concreto, fora dos vazios e
  com passo nunca maior que o especificado, no Marcus e na grelha
- Laje por contorno livre (v0.2.84), valores à mão: casa de 5 × 4 m com beiral de
  1 m em volta → miolo 20 m², beirais 7, 7, 4 e 4 m² (soma 42 = 7 × 6). Beiral de
  5,50 m de borda sobre 4,50 m de viga: Md = 5,075·5,5/4,5 = 6,203 kN·m/m.
  Equilíbrio nos dois métodos, em 7 pavimentos: a soma das reações das fundações
  aumenta exatamente g·A e q·A do beiral (inteiro, passando do canto, mais curto
  que a viga, no meio dela e a 8 cm do pilar) e o valor da carga pontual na ponta.
  Na v0.2.83, a grelha dava aumento zero
- Laje em balanço (v0.2.83), valores à mão: beiral de 1,00 m, h = 10 cm,
  p = 2,5 + 1,0 + 1,5 = 5 kN/m² → Md = γn·1,4·p·L²/2 = 1,45·1,4·2,5 =
  5,075 kN·m/m (exato no Marcus; a versão anterior dava 0,88). Com parapeito de
  2 kN/m a 0,95 m: + 1,45·1,4·1,9 = 3,857. A grelha do pavimento dá 6,13, acima
  do isostático. γn conferido nos 10 valores da tabela 13.2; flecha
  w·L⁴/(8EI)·2,32; as lajes do edifício de exemplo não mudam
- Viga inclinada (v0.2.81), valores à mão:
  - Balanço de 2,00 m em planta descendo 0,50 m, 20×50 (L = √4,25 = 2,0616 m; cos θ = 0,9701;
    sen θ = 0,2425), peso próprio 2,5 kN/m de barra + parede de 10 kN/m em planta:
    W = 2,5·2,0616 + 10·2,00 = 25,154 kN. No engaste: N = +W·sen θ = 6,100 kN (tração),
    V = W·cos θ = 24,403 kN, M = W·1,00 m = 25,154 kN·m. Isostático: o programa reproduz
    os três valores com 6 casas.
  - Biengastada de 4,00 m em planta descendo 1,00 m (L = √17), 10 kN/m em planta entre
    pilares de 4×4 m: M engaste = p·ℓ²/12 = 10·16/12 = 13,33 kN·m (o da projeção em planta);
    N = ±(P/2)·sen θ = ±20/√17 = ±4,85 kN, tração em cima e compressão embaixo. Programa
    dentro de 1% no momento e 2% na normal (os pilares não são infinitamente rígidos).
  - Duas águas de 8 m com cumeeira a +1,50 m e 10 kN/m em planta: reações de 40 kN por
    pilar; normal da água no beiral N = −(H·cos θ + R·sen θ) e na cumeeira N = −H·cos θ,
    com H e R tirados das reações do próprio modelo (fecha com 6 casas).
  - Edifício de exemplo com a V1 (12,5 m) descendo 1,50 m nos 7 pavimentos: a carga total
    sobe só o peso do comprimento a mais, 2,5·(√(12,5² + 1,5²) − 12,5)·7 = 1,569 kN.
- Alinhar pilares pela face (v0.2.80): pórtico de 10 × 3,88 m, pilares 14×24, V1 de
  14×50 em y = 0,12 m passando por P4, P3 e P6. Com o P3 girado e alinhado pela face de
  baixo, o centro dele vai a y = 0,07 m e a V1 fica onde estava: excentricidade de
  12 − 7 = 5 cm, tratada por braço rígido (§14.6.2.1). Nd do P3 com a ligação centrada:
  18,58 kN; com a excêntrica: 18,53 kN (diferença de 0,3%).
- Reforço de abertura em laje (v0.2.79): ESC1 de 1,40 × 2,80 m na L5 do edifício de
  exemplo, analogia de grelha, C30 e CA-50. Ancoragem da barra φ 10 em boa aderência:
  fctd = 0,7·0,3·30^(2/3)/1,4 = 1,448 MPa; fbd = 2,25·1,0·1,0·1,448 = 3,259 MPa;
  lb = (1,0/4)·(434,8/3,259) = 33,4 cm (> 25φ = 25 cm). Barras ∥ X: 140 + 2·33,4 = 207 cm;
  ∥ Y: 280 + 2·33,4 = 347 cm; cantos: 2 φ 10 a 45° com 2·lb = 67 cm. Quantidade por
  borda = armadura interrompida ÷ 2 ÷ 0,785 cm² (mínimo 2): 4 φ 10 nas bordas ∥ X e
  2 φ 10 nas ∥ Y. Na prancha, a barra do relato (y = 6,03 m, de x = 4,855 a 7,645 m)
  cruzava o vazio (x 5,00–6,40 · y 5,50–8,30); agora nenhuma barra entra nele.
- Diagramas no 3D (v0.2.78): V1 do 4º pavimento do edifício de exemplo, ELU 1 — vão
  central com +18,56 kN·m no meio e −35,48 kN·m nas duas pontas; no 3D o positivo fica
  abaixo do eixo e o negativo acima, como no gráfico do inspetor. Lado tracionado
  conferido por um caso físico: pilar isolado, engastado na base e inclinado, só com o
  peso próprio — flete para o lado da inclinação e a fibra tracionada na base é a do
  lado oposto; a fita sai desse lado com o topo deslocado em +x e em −y, com a seção a
  0° e a 90° (cobre Mz e My).
- Combinações do pilar (v0.2.77): seção 25×60, C30, 6 φ 12,5, cobrimento 3 cm. Duas
  combinações com o mesmo Mu = 57,42 kN·m: Nd = 1210 kN com Mv = 39,93 (utilização 60,5%)
  e Nd = 807 kN com Mv = 26,63 (64,6%) — menos normal e MENOS momento, e ainda assim a
  pior, porque as duas estão abaixo do ponto balanceado. A seleção antiga ficava com a
  primeira; a nova entrega 64,6% e a combinação de 807 kN como governante. Em 160 nuvens
  de 120 solicitações ao acaso, a utilização da seleção é igual à de todas as
  solicitações (12 casas). Caminho das cargas com pilar inclinado: pilar 20×40 isolado
  com o topo deslocado 1 m em 6 m, só o peso próprio — W = 25·0,08·√37 = 12,166 kN,
  N = W·cos θ = 12,000 kN e V = W·sen θ = 2,000 kN na base; a carga vertical que desce
  é N·cos θ + V·sen θ = 11,837 + 0,329 = 12,166 kN, igual à reação da fundação (antes
  entrava N = 12,000 e o nó não fechava por 0,166 kN).
- Pilar inclinado (v0.2.76): pilar 20×40 engastado na base e livre no topo, com o topo
  deslocado 1,00 m em 3,00 m de altura — θ = atan(1/3) = 18,43°, L = √10 = 3,1623 m. Só o
  peso próprio: W = 25·0,20·0,40·3,1623 = 6,3246 kN; na base, N = −W·cos θ = −6,00 kN,
  V = W·sen θ = 2,00 kN e M = W·0,50 = 3,1623 kN·m (o motor dá os três); esbeltez pelo
  comprimento real, 3,1623/(0,40/√12) = 27,39 e 3,1623/(0,20/√12) = 54,77; volume de
  concreto 0,08·√10 m³. Pórtico em trapézio (dois pilares inclinados para dentro e uma
  viga com 20 kN/m em 4 m): ΣRz = 80 kN + peso próprio, reações horizontais iguais e
  opostas, e N do pilar = −(Rz·cos θ + Rx·sen θ). No edifício de exemplo, P1 com a base
  0,80 m para fora no térreo (2,88 m): θ = 15,52°, L = 2,989 m, Nd = 923 kN ⇒ empuxo na
  fundação 923·sen θ = 247 kN e no 1º pavimento 908·sen θ = 243 kN, tirante equivalente
  243/43,48 = 5,59 cm².
- Estribos por faixas (v0.2.68): âncora à mão, viga 20×50, d = 45 cm, C25 — Vc = 69,25 kN,
  VRd2 = 390,5 kN, (Asw/s)mín = 2,05 cm²/m; Vd = 180 kN ⇒ 6,29 cm²/m ⇒ φ5 daria 6,2 cm e
  φ6,3 daria 9,9 cm (< 10) ⇒ φ8 c/ 15; faixa central com Vd = 57 kN < Vc ⇒ mínima, manda
  s,máx = 0,6·d = 27 cm; trechos 15 · 27 · 15 contra c/ 15 uniforme = 85,9% do aço. Limites
  de 1,50 m e 2,50 m no vão LIVRE; 200 casos ao acaso: por faixas nunca gasta mais aço que o
  uniforme e toda faixa atende Asw/s e s,máx; no edifício exemplo com 12 kN/m², o resto do
  dimensionamento não muda e a conferência dos estribos passa em todos os vãos
- Cargas por área em lajes (v0.2.67): Σ das forças = pressão × área da região (exato,
  inclusive em L e triângulo); a carga chega inteira às reações (G e Q); região centrada
  dá 1/4 por pilar; laje inteira com +p kN/m² dá as mesmas reações que somar p ao
  revestimento, e os momentos da laje sobem na razão das pressões ((4+3+2)/(4+2) = 1,50);
  região sobre duas lajes reparte 18 kN e 6 kN conforme a área em cada uma
- Encontros de vigas (v0.2.67): perímetro do L de 5,10 × 3,10 × 0,20 m = 16,4 m; cruz de
  braços de 2,90 m = 24,0 m; nenhum trecho de face dentro do nó nem dentro de pilar;
  encontro a 45°: topo de 0,20/sen 45° = 0,283 m rente à face
- TRRF (v0.2.66): tabela conferida linha a linha — grupos A a H contra a NBR 14432
  tab. A.1 e divisões I-1 a I-3 e J-1 a J-4 contra a Tabela A da NPT 008 do CBM/PR;
  classes de altura nos limites (23,00 m = P3; 23,01 m = P4); edificação isenta: todos os
  elementos "isento", nenhum reprovado mesmo com TRRF de 180 min; pilar 15×20
  (b′ = 171 mm < 190 mm) sai "não verificado"; TRRF por grupo reproduz a verificação da
  edificação inteira naquele tempo
- Apoios no detalhe da viga (v0.2.66): um apoio por divisa de vão, com o pilar certo e a
  largura na direção da viga; faces do pilar a meia largura do eixo
- Armaduras em 3D (v0.2.65): toda barra fica dentro do concreto (altura, largura e
  comprimento da viga; contorno do pilar, inclusive girado, circular e em L); a soma das
  barras desenhadas em todos os pavimentos é igual à quantidade do quadro de ferros,
  posição por posição; o comprimento desenhado é o de corte onde a ponta não é limitada
  à viga; estribos no passo do detalhamento (trechos de 10 e 20 cm conferidos)
- DXF (v0.2.64): "N4 16×φ5 c/18" grava os bytes 31 36 D7 D8 35 (× = D7, Ø = D8 em
  ANSI_1252), sem nenhuma sequência UTF-8 (C3 97, CF 86); todos os desenhos do projeto
  de exemplo saem sem caractere perdido nem escapado; arquivo conferido com leitor
  independente (ezdxf: 117 textos com × ou Ø, 0 corrompidos; o da 0.2.63 dava 43
  corrompidos); leitura aceita ANSI_1252 e UTF-8 e decide pelos bytes
- Pranchas — inserção em lote (v0.2.64): um a um ou em lote dá a mesma folha; com
  transbordo, 43 desenhos em A3/A1 sem sobreposição em nenhuma folha e nenhum desenho
  mais que duas escalas-padrão abaixo da que teria sozinho
- Pranchas compostas (v0.2.63): área útil da A1 = folha − margens (25/10 mm) − 5 mm;
  tamanho no papel = desenho ÷ escala (girado troca largura e altura); cada linha do
  desenho cai dentro da caixa do item, com comprimento ÷ escala; organização automática
  sem sobreposição e sem tocar o carimbo; PDF em tamanho real (A1 = 2383,9 × 1683,8 pt)
- Armadura adotada (v0.2.62): 4 φ10 em 20 × (d = 46) cm ⇒ Rs = 136,6 kN, a = 3,75 cm,
  MRd = 60,3 kN·m (à mão); MRd da armadura calculada devolve o Md de entrada (inverso do
  dimensionamento) em 4 níveis de momento; seção T com a LN na mesa e na alma conferidas
  à mão; x/d > 0,45 limita o MRd ao de x = 0,45·d; 20 cm, c = 3, φt = 5 ⇒ 5 φ10 por camada
  e CG a 4,5 cm com a 6ª barra na 2ª camada; estribo φ6,3 c/ 20 ⇒ 3,12 cm²/m (6,23 com 4
  ramos); (150 − 79,2)/(0,9·0,46·435) ⇒ 3,93 cm²/m; a solução do programa atende a todas
  as verificações nos 34 vãos e 12 pilares do edifício de exemplo
- Memorial detalhado (v0.2.61): a conta escrita As = Md/(fyd·z), z = d − 0,4x reproduz a
  armadura calculada de cada apoio de viga do edifício de exemplo; a combinação apontada em
  cada diagrama reproduz o valor extremo da envoltória; a tabela de cargas de cada viga
  fecha com a soma das reações; a descida de cargas de cada pilar termina na reação da
  planta de cargas
- Cotas do usuário (v0.2.60): linear horizontal entre (1;2) e (5;3) mede Δx = 4,00 m com a
  linha em y = 1; alinhada no triângulo 3-4-5 mede 5,00 m com a linha a 1 m na normal;
  cadeia 0–4–8,5–12,5 m ⇒ 400 · 450 · 400 e total 1250 cm; acumulada ⇒ 0 · 400 · 850 · 1250;
  pilar movido 35 cm ⇒ cota +35 cm; pilar 10 cm mais largo dos dois lados ⇒ vão livre
  −10 cm; cotagem automática de 12 pilares ⇒ 4 alinhamentos em X; os mesmos números saem
  na planta de forma e no DXF
- Caminho das cargas (v0.2.59): painel isolado de 4 × 6 m (laje h = 12, g = 4 kN/m²,
  vigas 15×40, pilares 20×20) — quinhões de 4 m² (triângulos) e 8 m² (trapézios) ⇒ 16 e
  32 kN por borda; vigas 22 e 41 kN, metade para cada pilar; 31,5 kN das vigas + 3 kN de
  peso próprio = 34,5 kN por fundação (tudo à mão); viga secundária de 36 kN entrega 18 kN
  a cada principal; em todos os casos e combinações do edifício de exemplo: equilíbrio em
  cada nó (< 10⁻⁶), próprio + recebido = entregue em cada viga, e a soma das fundações
  igual à carga aplicada e à planta de cargas
- Cargas concentradas e lineares sobre lajes (v0.2.58): grelha com força central em
  placa quadrada apoiada — Σ reações = P e flecha 0,0116·P·a²/D (Timoshenko, ±12% da
  analogia); faixa unidirecional com linha a 1/4 do vão — reações 3/4 e 1/4 (estática,
  exato); pórtico de 1 painel — a força chega inteira aos pilares, 1/4 em cada um com a
  carga no centro; treliçada — alavanca 18/6 kN p/ 24 kN a 1 m do apoio em vão de 4 m;
  punção sob carga pontual: u1 = 2(bx+by) + 4πd e τSd = FSd/(u1·d) fechados à mão;
  vigota com parede de 6 kN/m em 3,6 m: M = 10,8·2 − 6·1,8·0,9 = 11,88 kN·m
- Ligação viga–pilar com braço rígido (§14.6.2.1, v0.2.57): movimento de corpo rígido
  dos nós não gera esforço no elemento com offsets (transformação H correta); pórtico
  de 1 vão com viga a 15 cm do eixo dos pilares — parede 10 kN/m × 5 m ⇒ 25 kN por
  pilar e momento 25 × 0,15 = 3,75 kN·m na base (âncora à mão); equilíbrio global de
  momentos com as cargas na posição real; trechos rígidos: pilar t = 50 cm, viga
  h = 40 cm ⇒ ℓef = 4,50 + 2 × 0,12 = 4,74 m (§14.6.2.4), com a força vertical conservada

### Versão web (navegador)

A versão web usa o MESMO engine e o mesmo app; muda só o armazenamento (IndexedDB do
navegador em vez de arquivos) e as funções exclusivas do desktop (`src/platform.ts`).
Os resultados de cálculo são, portanto, os mesmos do desktop. Testes próprios em
`apps/desktop/test/web-*.test.ts` (vitest + fake-indexeddb): rotas, gravação e
revisões (duas abas não se sobrescrevem), importação validada, navegador sem
IndexedDB e UUID sem `crypto.randomUUID`.

### O que os testes NÃO cobrem ainda

- Comparação independente com outro software (Ftool, Eberick, SAP2000)
- Cargas trapezoidais exatas de laje (usamos uniforme equivalente por quinhão)
- Efeitos que o v0.1 não modela (ver ROADMAP: dívidas técnicas)
- Escadas: patamares/apoios reais (lance tratado biapoiado no vão em planta — conservador)
- Reservatórios: placas com tabelas exatas (paredes em balanço na base — conservador);
  empuxo de terra em reservatórios enterrados não modelado
- Incêndio: TRRF automático usa a tab. A.1 genérica — isenções e divisões de ocupação
  específicas exigem confirmação manual; lajes lisas/nervuradas fora do escopo
- Interação solo-estrutura: correlações empíricas (Teixeira & Godoy, Aoki–Velloso) com
  UMA sondagem p/ todo o terreno; CRH por fator prático (0,5·CRV editável); molas de
  estaca sem transferência de carga por camada — recalques são ESTIMATIVAS de análise,
  não previsão geotécnica (NBR 6122 exige laudo)
- Furos de viga: verificada a DISPENSA (§13.2.5.2); a verificação da região não
  dispensada (bielas/tirantes, Vierendeel) é do engenheiro

## Plano de validação v0.2 (pré-beta) — **bloqueante para uso comercial**

1. **5 edifícios-referência** (2, 4, 8, 12, 15 pavimentos; plantas assimétricas incluídas):
   - Pórtico plano equivalente → **Ftool** (grátis, referência acadêmica nacional): momentos e flechas por barra, diferença alvo < 2%
   - Modelo completo → **Eberick/TQS estudante**: reações, γz, As de vigas, diferença alvo < 10% (métodos diferem)
   - Vento: planilhas consagradas de NBR 6123 (diferença < 1% em q(z); Ca comparado à figura da norma)
2. **Exemplos de literatura**: reproduzir exemplos numéricos de livros-texto consagrados de concreto armado e estabilidade global (γz) e de apostilas universitárias públicas
3. Publicar `validation/` no repositório com os modelos, resultados lado a lado e desvios — **transparência é o argumento de venda**

## Princípios permanentes

- Nenhum PR toca `packages/engine/src/analysis` ou `src/nbr` sem teste novo ou atualizado
- Toda correção de cálculo gera entrada no CHANGELOG com número da versão afetada
- O relatório impresso sempre declara versão do software e avisos ativos do modelo
- O software **não substitui o engenheiro responsável**: quem assina ART responde pelo projeto; o EULA e o relatório deixam isso explícito
