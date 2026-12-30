# Identidade visual e UX do GeraTable

Este documento registra a pesquisa, as decisões de design e as regras de interface da aplicação. A identidade nasceu do verde institucional `#008241` e foi desenhada para parecer um **instrumento editorial de trabalho escolar**, não uma página promocional.

## 1. Fontes consultadas

A pesquisa foi feita antes da criação dos tokens e dos componentes:

- **Google Modern Web Guidance e Core Web Vitals:** [Modern Web Guidance — Chrome for Developers](https://developer.chrome.com/docs/modern-web-guidance), [Web Vitals — web.dev](https://web.dev/articles/vitals), [LCP](https://web.dev/articles/lcp), [INP](https://web.dev/articles/inp), [CLS](https://web.dev/articles/cls), [Defining Core Web Vitals thresholds](https://web.dev/articles/defining-core-web-vitals-thresholds) e [Font best practices](https://web.dev/articles/font-best-practices).
- **Acessibilidade:** [WCAG 2.2 — W3C](https://www.w3.org/TR/WCAG22/), [Understanding SC 1.4.3 Contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html), [What's New in WCAG 2.2](https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/) e [How to Meet WCAG 2.2](https://www.w3.org/WAI/WCAG22/quickref/).
- **Base UI e shadcn/ui:** [Base UI — Styling](https://base-ui.com/react/handbook/styling), [Dialog](https://base-ui.com/react/components/dialog), [Drawer](https://base-ui.com/react/components/drawer), [Popover](https://base-ui.com/react/components/popover), [Select](https://base-ui.com/react/components/select), [Combobox](https://base-ui.com/react/components/combobox), [Tabs](https://base-ui.com/react/components/tabs), [Switch](https://base-ui.com/react/components/switch), [Tooltip](https://base-ui.com/react/components/tooltip), [shadcn/ui — Base UI como padrão desde julho/2026](https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default) e [Tailwind v4 — Theme variables](https://tailwindcss.com/docs/theme).
- **Next.js:** [Static Exports](https://nextjs.org/docs/app/guides/static-exports) e [`next/font` local](https://nextjs.org/docs/app/api-reference/components/font).
- **Ferramentas densas e tabelas:** [GOV.UK Table](https://design-system.service.gov.uk/components/table), [USWDS Table](https://designsystem.digital.gov/components/table/), [USWDS Table accessibility tests](https://designsystem.digital.gov/components/table/accessibility-tests/) e [MOJ Numeric data](https://design-patterns.service.justice.gov.uk/components/numeric-data).
- **Texto de interface:** Windows UX Guide — [User Interface Text](https://learn.microsoft.com/en-us/windows/win32/uxguide/text-ui), [Warning Messages](https://learn.microsoft.com/en-us/windows/win32/uxguide/mess-warn) e [Dialog Boxes](https://learn.microsoft.com/en-us/windows/win32/uxguide/win-dialog-box), [Apple HIG — Writing](https://developer.apple.com/design/human-interface-guidelines/writing), GOV.UK Design System — [Text input](https://design-system.service.gov.uk/components/text-input/) e [Details](https://design-system.service.gov.uk/components/details/), W3C — [Understanding SC 3.3.2](https://www.w3.org/WAI/WCAG22/Understanding/labels-or-instructions.html), [Understanding SC 2.5.3](https://www.w3.org/WAI/WCAG22/Understanding/label-in-name.html) e [Making Content Usable (COGA)](https://www.w3.org/TR/coga-usable/), [plainlanguage.gov — Be concise](https://www.plainlanguage.gov/guidelines/concise/) e a revisão de literatura de [Trypke, Stebner e Wirth (2023)](https://doi.org/10.3389/fpsyg.2023.1148035) sobre redundância em materiais multimídia.
- **Anti-*AI slop*:** [Undefault — The AI look](https://undefaultstudio.com/tells), [badhtml — AI-Slop Website Design](https://badhtml.com/ai-slop-website-design/) e [OIM3690 — The Generic AI Look](https://oim3690.github.io/guides/ai-slop/).

## 2. Tokens de cor ancorados em `#008241`

O verde institucional exato `#008241` é o token de ações primárias, estado ativo e identidade. A escala de apoio foi derivada para hover, texto de alto contraste, foco e fundos de seleção. Os neutros são minerais claros (levemente esverdeados), com superfícies brancas nos painéis e bordas nítidas de 1px.

| Papel | Token | Hex | Combinação auditada | Razão |
| :--- | :--- | :--- | :--- | ---: |
| Marca principal | `marca.principal` | `#008241` | branco sobre marca | `4,92:1` |
| Marca hover | `marca.hover` | `#006A35` | branco sobre hover | `6,75:1` |
| Texto de marca | `marca.texto` | `#005F30` | sobre papel `#F7F8F6` | `7,36:1` |
| Foco | `marca.foco` | `#004F2A` | sobre papel `#F7F8F6` | `9,16:1` |
| Fundo de destaque | `marca.tinta` | `#EEF7F1` | com `#006A35` | `6,17:1` |
| Superfície principal (papel) | `superficies.papel` | `#F7F8F6` | com tinta principal | `15,63:1` |
| Painel | `superficies.painel` | `#FFFFFF` | — | — |
| Superfície secundária | `superficies.secundaria` | `#EEF0ED` | — | — |
| Borda decorativa | `superficies.borda` | `#D5DAD4` | — | — |
| Borda de controle | `superficies.bordaControle` | `#6F7A71` | branco / papel | `4,47:1` / `4,20:1` |
| Tinta principal | `texto.principal` | `#18201B` | sobre papel | `15,63:1` |
| Tinta secundária | `texto.secundaria` | `#4A544D` | sobre papel | `7,39:1` |
| Tinta auxiliar | `texto.auxiliar` | `#5A665E` | sobre papel | `5,64:1` |

### 2.1 Estados semânticos

Os estados usam pares próprios, distintos do verde de ação, e nunca aparecem sozinhos: sempre há ícone, rótulo ou texto além da cor.

| Estado | Texto | Fundo | Contraste |
| :--- | :--- | :--- | ---: |
| Válido / pronto | `#0B6E4F` | `#E6F4EE` | `5,52:1` |
| Atenção / preferencial | `#8A5A00` | `#FBF1DD` | `5,29:1` |
| Erro bloqueante | `#A12A34` | `#FBEAEC` | `6,24:1` |
| Informativo | `#2C5875` | `#E9F0F5` | `6,61:1` |

### 2.2 Paleta pastel de 12 disciplinas

Cada disciplina recebe um par pastel claro × texto escuro, todos acima de `6,3:1`:

| Disciplina de referência | Fundo | Texto | Contraste |
| :--- | :--- | :--- | ---: |
| Língua Portuguesa | `#FDE8E4` | `#8A2C1B` | `7,26:1` |
| Matemática | `#E6EEFB` | `#1E437A` | `8,41:1` |
| Ciências | `#E3F3E8` | `#1F5B3A` | `6,98:1` |
| História | `#F4E8D8` | `#6B4423` | `7,02:1` |
| Geografia | `#E7F1E2` | `#365B2D` | `6,72:1` |
| Biologia | `#E4F4EF` | `#165C4C` | `6,93:1` |
| Física | `#ECEBFA` | `#3B3A7A` | `8,60:1` |
| Química | `#FCE9F0` | `#7A2E4A` | `7,79:1` |
| Inglês | `#E5F3F7` | `#1D5A6B` | `6,78:1` |
| Arte | `#F9EDE1` | `#794B1E` | `6,42:1` |
| Educação Física | `#EAF2DC` | `#455E1C` | `6,35:1` |
| Filosofia | `#EFEAF4` | `#4A3B63` | `8,46:1` |

A paleta está em `web/src/dominio/identidade.ts` e é verificada automaticamente por `web/src/testes/identidadeVisual.test.ts`. Ao criar uma disciplina, a próxima cor não usada é sugerida; em modelos com mais de 12 disciplinas, a paleta é reutilizada sem inventar cores fora da auditoria.

## 3. Tipografia e fontes

- **Família:** Public Sans variável, humanista e de tom institucional, escolhida em vez de Inter/Geist para dar personalidade sem sacrificar legibilidade em telas comuns de escolas públicas.
- **Auto-hospedagem:** o arquivo `web/src/fontes/public-sans-latin-wght-normal.woff2` (27 KB) é versionado junto da licença `web/src/fontes/licenca-ofl-public-sans.txt` (SIL Open Font License 1.1) e carregado por `next/font/local` com `display: "swap"`, `adjustFontFallback: "Arial"` e preload.
- **Sem chamadas externas:** não há `next/font/google`, `fonts.googleapis.com` nem `fonts.gstatic.com`. O build estático gera o JSON de pré-carregamento apenas com o arquivo local em `/_next/static/media/`.
- **Números:** `font-variant-numeric: tabular-nums` é aplicado globalmente a tabelas, campos numéricos e utilitários, além de classes `tabular-nums` em horários, contadores, cargas, saldos, capacidades e percentuais.
- **Classe global:** `--fonte-public-sans` é ligada a `--font-sans` via `@theme inline` no Tailwind v4.

## 4. Linguagem dos componentes

A forma diz o que fazer com cada elemento, e a mesma regra vale em todas as telas:

- **Cápsula ou círculo com contorno é para tocar.** Botões, seletores da grade e alternâncias têm cantos totalmente redondos; numa alternância, a opção em uso é a cápsula branca sobre o fundo cinza.
- **Etiqueta chata, sem contorno, só informa.** Estados, contagens e categorias não têm aparência de botão.
- **Verde cheio é a ação principal**, uma por grupo de ações: “Otimizar” na grade, “Mover ou trocar de horário” na folha da aula.
- **Linha com seta leva a outro lugar.** Listas ficam em cartões com divisórias de 1px, e a linha inteira é a área de toque.
- **Raios:** 6px em etiquetas, 8px nos blocos de aula, 12px em campos e avisos, 18px em cartões e 22px em diálogos, gavetas e folhas (`--radius-sm`, `--radius-bloco`, `--radius-md`, `--radius-lg` e `--radius-xl`).
- **Títulos em caixa normal**, sem letras maiúsculas espaçadas.

### 4.1 Regras absolutas contra *AI slop*

São proibidos em todas as telas e verificados por teste estático:

- gradientes decorativos (`linear-gradient`, `radial-gradient`, `bg-gradient-*`) e texto com preenchimento em gradiente;
- *glassmorphism* (`backdrop-blur`, `backdrop-filter`);
- paleta roxa/índigo de biblioteca (`indigo`, `violet`, `purple`, `fuchsia`);
- sombras difusas em cartões (`shadow-sm/md/lg/xl/2xl`); apenas overlays (`shadow-overlay`) em diálogos, gavetas, popovers, seletores e dicas;
- emojis na interface;
- *hero* promocional com frases genéricas de marketing em uma ferramenta de trabalho;
- cartões idênticos com ícones coloridos em caixas arredondadas, animações espalhafatosas e espaçamento inflado;
- botões brilhantes, cantos fora da escala de raios acima e bordas laterais coloridas decorativas.

No lugar, o GeraTable usa bordas de 1px, superfícies planas, tipografia com hierarquia clara, um monograma geométrico próprio (grade com célula verde) e ícones Lucide somente para ações funcionais. As cores de disciplina aparecem onde codificam categoria real (blocos de aula, etiquetas e colunas da matriz).

### 4.2 Texto da interface

Cada frase da tela diz algo que nada mais diz ali. Uma informação repetida ocupa espaço e disputa atenção com a que é nova.

| Regra | No GeraTable | Base |
| :--- | :--- | :--- |
| Cada informação aparece uma vez por tela, onde é usada | O nome da área fica só na barra; a mensagem de sucesso some quando a própria tela mostra o efeito | Windows UX Guide |
| O que é igual em todas as linhas sobe para o título do grupo | Turno e sala base da turma, valor que falta na planilha inteira, erro comum a todas as linhas | Windows UX Guide |
| A exceção aparece, o padrão fica em silêncio | A aula só cita a sala que foge da sala base; o turno só entra quando há mais de um; o relatório só marca quem está fora da carga | Windows UX Guide |
| O rótulo explica, e a dica só entra quando acrescenta | Uma frase curta, sem ponto final, e nunca o rótulo dito de outro jeito | Apple HIG, GOV.UK, SC 3.3.2 |
| Só o campo opcional se identifica | “(opcional)” no rótulo, sem asterisco nos demais | Windows UX Guide |
| Detalhe de uso raro fica recolhido | Travas em lote, filtros da exportação, regras atendidas; nunca o que a maioria precisa | GOV.UK |
| Controle sem efeito não aparece | Uma aba só vira título; a busca surge com nove itens | COGA |
| Uma causa é um alerta, na etapa em que se corrige | Os lugares em que ela ocorre ficam agrupados embaixo | Windows UX Guide |
| A ajuda de primeiro uso fica na tela vazia | O que falta e o botão que resolve | Apple HIG |
| O nome acessível é completo | Contém o texto visível e diz a que linha o botão pertence | SC 2.5.3 |

- **Contagens** usam `contar()`, que escolhe singular ou plural, sem “(s)”.
- **Listas longas** mostram os primeiros itens e dizem quantos faltam (“e mais 4”); nunca cortam em silêncio.
- **Mensagens do auditor e do contrato** são compartilhadas com Python e C# e citam identificadores. A tela as traduz para nomes e horários da escola em `web/src/dominio/auditoriaLegivel.ts`.
- **Limite da evidência:** os guias tratam de interface; a revisão de 2023 reúne estudos de aprendizagem. Ela mostra que repetir atrapalha quem já conhece o assunto e pode ajudar quem está começando. Por isso a ajuda sai das telas de uso diário e continua nas telas vazias.

## 5. Modern Web Guidance aplicado

| Diretriz | Aplicação concreta no GeraTable |
| :--- | :--- |
| **LCP ≤ 2,5 s** | Páginas estáticas pré-renderizadas, sem imagem hero, fonte local pequena com preload e HTML semântico útil no primeiro paint. |
| **CLS ≈ 0** | `next/font/local` gera fallback com métricas ajustadas; estados de carregamento reservam altura; não há conteúdo que altere o layout ao carregar. |
| **INP ≤ 200 ms** | Componentes cliente restritos às ilhas interativas; estado global com seletores; grade de disponibilidade e matriz usam atualizações locais; ExcelJS só é baixado sob demanda. |
| **HTML semântico** | `header`, `nav`, `main`, `section`, `table`/`caption`/`th scope`, formulários com `label` associado e listas de etapas com `aria-current`. |
| **WCAG 2.2 AA** | Texto `≥ 4,5:1`; bordas de controle e foco `≥ 3:1`; foco visível de 2px com offset; alvos de 40–44px em aparelhos de toque e telas estreitas; estados nunca só por cor; `prefers-reduced-motion` desliga transições. |
| **Formulários acessíveis** | Rótulos visíveis, `aria-invalid`, `aria-describedby` apontando para dica/erro, mensagens `role="alert"` e foco gerenciado por Base UI em diálogos/gavetas. |
| **Base UI em vez de Radix** | Dialog, Drawer, Popover, Select, Tabs, Switch e Tooltip vêm de `@base-ui/react`; estilização por atributos `data-*` e componentes reutilizáveis em `web/src/componentes/ui/`. |
| **Tailwind v4 CSS-first** | Tokens em `@theme`/`@theme inline`, paleta padrão de cores desativada (`--color-*: initial`) e escala própria de raios para impedir classes acidentais fora da identidade. |
| **Estratégia de bundle** | `web/src/dominio/importacao/planilha.ts` e `web/src/servicos/exportacao/planilha.ts` isolam o `exceljs` (importação e exportação), e `web/src/servicos/exportacao/pdf.ts` isola `pdf-lib` + fontkit. Todos são carregados apenas por `await import(...)` sob demanda, nunca em HTMLs iniciais, cadastros, regras, cenários ou grade. |

## 6. Ergonomia para ferramentas escolares densas

- **Tabelas:** alinhamento de texto à esquerda, números à direita com `tabular-nums`, cabeçalhos fixos e primeira coluna fixa nas matrizes/tabelas longas, contêiner rolável focável por teclado, contagem de resultados só enquanto a busca encurta a lista e estados vazios com o próximo passo.
- **Formulários:** coluna única no mobile; campos com rótulo persistente, dica e erro imediatamente abaixo do campo; ações primárias claras e ações destrutivas com confirmação.
- **Densidade:** linhas compactas no desktop (`~36–40px`), alvos de toque confortáveis no mobile (`≥ 40–44px`); a largura inteira do celular fica para o conteúdo, sem barra fixa no pé da tela.
- **Navegação:** uma barra de 56px traz o nome da área, desfazer e refazer. As áreas ficam em três grupos — Horários, Escola e Otimizador — numa barra lateral a partir de 64rem e, abaixo disso, numa gaveta aberta pelo botão redondo da barra. Só as etapas com pendência levam sinal. O item em uso é marcado com `aria-current="page"`.
- **Início (`/projeto`):** diz quanto da matriz já tem horário, aponta o próximo passo, lista as pendências e mostra as turmas com o que falta em cada uma. “Hoje não” esconde uma pendência até o dia seguinte; a escolha fica só no dispositivo, fora do projeto.
- **Disponibilidade docente:** grade pintável com três pincéis (Disponível, Indisponível, Preferencial), pintura contínua com o mouse ou segurando e arrastando o dedo, toque simples para uma única célula, atalhos para bloquear um dia, liberar um turno e inverter tudo, armazenamento esparso das exceções e barra de saldo que fica vermelha no instante em que os horários livres ficam abaixo das aulas atribuídas.
- **Matriz curricular:** visão Planilha no desktop, com células compactas e `Popover` de edição rápida (docentes habilitados com folga visível, requisito de sala, blocos e geminação), e visão Lista no mobile, com as aulas reunidas por turma em grupos que abrem e fecham. A carga da turma fica no título do grupo. Na lista, cada aula traz só o que foge do comum: “2 duplas”, “até 3 por dia”, a sala diferente da base. Uma faixa no pé da tela aparece quando há professor sobrecarregado.
- **Importação:** assistente em 4 etapas — Arquivo, Colunas, Linhas e Resumo — com dropzone, mapeamento por sinônimos escolares, prévia recolhida das 5 primeiras linhas, linhas Prontas, Ajustadas e Com erro com correção no lugar e escolha do que fazer com os cadastros que o projeto já tem, com Desfazer imediato. O que vale para a planilha inteira, como a coluna que falta, aparece uma vez por aba. Em telas de toque, as ações da revisão ficam fixas no rodapé, porque a lista pode ter centenas de linhas.

### 6.1 Celular, tablet e toque

As regras valem a partir de 320px de largura, nas duas orientações. As variantes e as regras globais ficam em `web/src/app/globals.css`:

- **Variantes:** `toque:` cobre ponteiro de toque ou largura abaixo de 48rem e leva os alvos a 40–44px; `cartao:` mede o contêiner da tabela, e não a tela; `tela-baixa:` cobre alturas abaixo de 30rem, em que o cabeçalho rola com a página.
- **Rolagem horizontal contida:** todo contêiner rolável usa a classe `rolagem-fina`, que também é a referência de posição dos descendentes. Sem essa referência, um rótulo `sr-only` escapa do recorte, alarga o documento e leva navegação, diálogos e gavetas para fora da tela.
- **Nomes longos:** os contratos aceitam nomes de até 160 caracteres. A coluna implícita de um `grid` cresce até caber o texto sem quebra, então a camada base a define como `minmax(0, 1fr)`; palavras maiores que a linha quebram, e ícones não encolhem ao dividir a linha com um texto.
- **Tabelas de cadastro:** com menos de 44rem de contêiner, cada linha vira um cartão com título e ações à vista, sem o nome das colunas: cada valor se explica sozinho (“35 alunos”, “2 de 20 aulas”) e, quando não consegue, traz o próprio rótulo. Os papéis ARIA de tabela são declarados nos elementos, porque `display: grid` os retira.
- **Campos:** texto de 16px em telas de toque, já que o iOS amplia a página ao focar um campo menor. Números usam `EntradaNumerica`, que aceita ficar vazia durante a digitação e só propaga valores válidos; ao sair do campo, um valor fora da faixa vira o limite mais próximo.
- **Retorno das ações:** `Aviso` fica fixo no pé da tela em aparelhos de toque, onde uma mensagem no topo da página estaria fora da vista. Nas operações da grade ele traz o botão “Desfazer”. A falha de um diálogo aparece dentro dele, junto dos botões, pela propriedade `erro`; em formulários longos os botões ficam no `rodape`, fixo enquanto o conteúdo rola.
- **Alturas fixas na base:** barra da etapa de importação e convite de atualização publicam a própria altura em `--altura-nav` e `--altura-convite`. Quem fica preso à base da tela se apoia nessas variáveis, e a página reserva o mesmo espaço no fim, para nada cobrir o último botão.
- **Gestos:** arrastar o dedo sempre rola a página; segurar por 250 ms é o que levanta uma aula ou inicia a pintura. Caneta em tela de toque segue o caminho do dedo. Todo gesto tem equivalente por toque simples.
- **Girar o aparelho:** a mudança de orientação troca o arranjo da tela sem descartar o que está sendo editado.

## 7. Rotas estáticas e recarga direta

Todas as rotas são estáticas fixas, compatíveis com `output: "export"` e com atualização de página (F5) quando servidas pelo Caddy em produção:

- `/`
- `/importar`
- `/projeto` (Início do projeto ativo)
- `/projeto/cadastros`
- `/projeto/cadastros/espacos`
- `/projeto/cadastros/disciplinas`
- `/projeto/cadastros/turmas`
- `/projeto/cadastros/professores`
- `/projeto/cadastros/matriz`
- `/projeto/regras`, `/projeto/grade`, `/projeto/cenarios` e `/projeto/exportar` (regras e diretrizes, grade interativa, cenários A/B e Central de Exportação local)

Nenhuma rota usa segmento dinâmico `[id]`: o projeto ativo é restaurado do IndexedDB no cliente. Com `trailingSlash: true`, cada rota gera `index.html` próprio dentro de `web/out/`.

## 8. Auditoria automatizada

`web/src/testes/identidadeVisual.test.ts` verifica:

1. o token principal exatamente `#008241` e os contrastes mínimos de texto (`4,5:1`) e de controles/foco (`3:1`);
2. os quatro pares semânticos com `≥ 4,5:1`;
3. os 12 pares de disciplinas com `≥ 4,5:1` e cores únicas;
4. ausência de gradientes, glassmorphism, paleta roxa, emojis e sombras difusas nas fontes de UI;
5. presença das seis telas de cadastro, da home e do assistente;
6. carregamento dinâmico e isolamento dos módulos ExcelJS, PDF e PWA;
7. ausência de `eval`, `new Function` e scripts inline na Central de Exportação e no Service Worker, para compatibilidade com CSP estrita.

`web/src/testes/toque.test.ts` verifica as regras do item 6.1 que se perdem sem quebrar o build: contêineres roláveis posicionados, tabelas em cartões, campos de 16px, números editáveis, sensores de arraste e anúncios em português. As medidas de tela, com nomes comuns e no limite do contrato, e os gestos são conferidos em `web/e2e/fluxos-e2e.cjs`, com aparelhos de toque emulados em 320×568, 390×844, 844×390 e 768×1024.

`web/src/testes/coerencia.test.ts` verifica que nenhuma edição deixa o projeto gravado ilegível, que toda tela dá retorno do que mudou e que um registro local inconsistente volta a abrir com os ajustes listados.

`web/src/testes/auditoriaLegivel.test.ts` verifica que toda mensagem do auditor chega à tela com nomes e horários da escola, sem identificadores, e que uma causa repetida vira um problema só.

`web/src/testes/apresentacaoGrade.test.ts` verifica a situação mostrada no Início, os recortes do dia e da semana sem perda de aulas e o contraste do texto sobre qualquer cor de disciplina.

## 9. Grade interativa, regras e SSE

As telas de grade, regras e cenários mantêm a mesma linguagem editorial: papel mineral `#F7F8F6`, painéis brancos planos com borda de 1px, tipografia Public Sans local com `tabular-nums` em horários, cargas, pontuações e percentuais, foco visível de 2px e `prefers-reduced-motion` respeitado. Nenhum gradiente decorativo, *glassmorphism*, paleta roxa/índigo, emoji ou sombra difusa foi adicionado; a única sombra continua sendo `shadow-overlay` em overlays.

### 9.1 Workspace da grade

- **Proporção desktop:** a partir de 80rem, uma coluna de 256px (300px a partir de 90rem) reúne bancada de não alocadas, alterações e auditoria, com rolagem própria, e a grade fica com o resto. Abaixo de 80rem a grade usa a largura toda e esses painéis abrem por botões; no celular a bancada vem logo abaixo da grade.
- **Blocos de aula:** a cor da disciplina preenche o bloco inteiro. Nas cores da paleta o texto usa a tinta auditada no item 2.2; em uma cor escolhida pela escola, a tinta da interface, branco ou preto, o primeiro com contraste de 4,5:1. A altura da linha segue a duração do tempo, com um mínimo para o texto e o toque, e tempos seguidos da mesma aula formam um bloco só, que um intervalo separa. O cadeado fica no canto inferior direito, e “travada” entra no nome acessível. O bloco é um botão: clique, toque ou Enter abrem a inspeção, sem exigir arraste.
- **Horário livre:** contorno tracejado. Com aulas da entidade na bancada, ele vira o botão “Ver o que cabe”, que lista primeiro as que entram ali e depois o motivo de cada uma das outras.
- **Folha da aula:** horário, turma, professor e sala em linhas; as três últimas levam à grade correspondente. “Travar neste horário” é um interruptor, e as travas em lote ficam recolhidas. Ao mover, a folha diz o horário atual e lista os destinos do que não mexe em nada ao que troca duas aulas, com os bloqueados recolhidos e reunidos por motivo.
- **Estados de viabilidade do arraste:** usam os quatro pares semânticos já auditados, sempre combinando **cor + ícone + rótulo textual + padrão/contorno**, nunca só cor. O efeito no custo vem com sinal (“+100 no custo”), e só quando existe:
  - Livre: `#0B6E4F` sobre `#E6F4EE` e ícone de confirmação;
  - Aviso: `#8A5A00` sobre `#FBF1DD`, triângulo de atenção e rótulo “Aviso”;
  - Troca direta: `#2C5875` sobre `#E9F0F5`, setas de troca e texto “Troca”, com o nome da aula que sai na lista de destinos;
  - Bloqueado: `#A12A34` sobre `#FBEAEC`, cadeado, motivo objetivo em português e oferta consciente de “Forçar alocação”.
- **Quatro visões:** Turma (dias × tempos, intervalos/almoço em linhas próprias e subgrupos vinculados), Professor (indisponibilidade, preferência, janela marcada em célula vazia e etiquetas de carga, dias e janelas), Sala (lugares da sala, alunos de cada aula e aviso textual de excesso) e Visão Geral virtualizada com cabeçalho e primeira coluna fixos. Nas três visões semanais os dias têm a mesma largura; o texto das aulas recebe reticências em vez de alargar a grade sobre a coluna lateral.
- **WCAG 2.2 SC 2.5.7 (Dragging Movements):** nenhuma movimentação depende exclusivamente de arraste. O painel de inspeção oferece “Mover ou trocar de horário” com uma lista de destinos rotulados e botões acionáveis por teclado, toque ou clique; o arraste é um atalho adicional, com o mouse ou com toque longo na semana. No celular, o *Pick & Place* abre uma gaveta inferior do Base UI com ações de altura mínima de 44px.
- **Mobile:** “Dia” mostra uma linha do tempo com a cor de cada disciplina no trilho, os horários livres e os intervalos; os dias letivos ficam em uma faixa com a contagem de aulas, e o deslize horizontal troca de dia em qualquer ponto. “Semana” põe os cinco dias na largura da tela a partir de 320px, com sigla e primeiro nome, e o nome do dia abre aquele dia. Inspeção e destinos abrem em folha no pé da tela. O documento nunca ganha rolagem horizontal: tabelas e visão geral rolam dentro de seus próprios contêineres focáveis.
- **Travas em lote:** travar/destravar turma, professor ou dia inteiro é um único passo desfazível no Zundo.
- **Auditoria:** o que torna a grade inválida vem primeiro, com uma linha por causa e os horários embaixo; depois, o custo e as regras violadas, com a mesma frase da tela de Regras. As atendidas ficam recolhidas. Os números são recalculados com as regras de agora, e não lidos do resultado gravado.

### 9.2 Regras e otimização

- **Diretrizes globais:** cada uma é uma linha com um seletor só, que vai de “Desligada” a “Obrigatória” passando por quatro prioridades (baixa 25, média 100, alta 500 e crítica 2000). O contrato continua guardando `ativa`, `rigor` e `peso`; um peso entre os degraus, vindo de um arquivo, é lido como o grau mais próximo e só muda quando alguém escolhe outro. As janelas têm ainda um máximo opcional por dia, que vale sempre, e a carga alta, os tempos que contam como início do turno.
- **Regras personalizadas:** a linha mostra a frase da regra, que abre o editor, e o mesmo seletor das diretrizes. O editor cobre os oito templates polimórficos, exibe uma **prévia viva** em português natural em região `aria-live="polite"` e é onde a regra é excluída. A mesma frase identifica a regra na lista, na auditoria e nos conflitos. A partir de nove regras, a lista ganha uma busca, que também encontra pelo modelo e pela prioridade. Toda edição é desfazível por `Ctrl+Z`.
- **Gráfico de convergência:** componente SVG vetorial puro, carregado sob demanda somente no painel do otimizador, com `aria-label` que descreve o resultado, linhas em `#2C5875` (custo) e `#0B6E4F` tracejada (limite inferior), legenda que já traz os valores de agora e uma tabela alternativa em `<details>` com os pontos em `tabular-nums`. Com uma grade só não há curva, e ficam apenas os valores. Não foi usado Recharts: o SVG nativo evita dependências transitivas, tem *peer* limpo com React 19 e atende leitores de tela e teclado sem custo de bundle.
- **Regras em conflito (IIS):** quando nenhuma grade é possível, o painel lista as regras do núcleo, cada uma com suas ações de um clique, e reúne à parte os limites que vêm do cadastro. O título muda para “Nenhuma grade possível” quando não há regra envolvida. Usa a estrutura de `diagnosticoInviabilidade` (`regrasConflitantes`, `acoesSugeridas`, `idsRegras`, `entidades` e `travas`).
- **Alterações (perturbação mínima):** o percentual preservado, um interruptor que destaca as aulas movidas na grade e a lista por tipo de mudança, do que mais pesa ao que menos pesa. Cada linha diz de onde a aula saiu e para onde foi, com o turno e a sala só quando mudaram, e leva ao horário de destino, fechando a gaveta e rolando até a aula quando ela está fora da vista.

### 9.3 Decisões técnicas de interação e bundle

- **Arraste e soltura:** `@dnd-kit/core@6.3.1` com `MouseSensor` (distância mínima de 6px) e `TouchSensor` (segurar por 250 ms, com tolerância de 8px). Um `PointerSensor` único não atende ao toque: o navegador cancela o ponteiro assim que a rolagem começa. Instruções e anúncios para leitores de tela são em português e citam disciplina, dia e tempo. O mapa de viabilidade é calculado **uma única vez** em `onDragStart` por `web/src/dominio/` e armazenado em estado; nenhum evento `pointermove`/`dragover` recalcula o mapa. O mapa continua coberto pelo teste de média abaixo de 10 ms no Cenário 05.
- **Virtualização:** `@tanstack/react-virtual@3.15.4` na Visão Geral, com `overscan` 4 e altura fixa de linha para suportar as 36 turmas/900 aulas do Cenário 05 sem renderizar todas as células.
- **Pacotes E2E isolados:** Playwright não entra em `web/package.json`, não é baixado pelo `pnpm install --frozen-lockfile` do job `Web` e só é instalado no contêiner oficial descartável de E2E com `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`; relatórios, screenshots, downloads de validação e traces ficam no `.gitignore`. Os validadores `pdf-lib` e `exceljs` usados nos testes E2E também são instalados somente nesse contêiner efêmero.

## 10. Central de Exportação, PWA e operação offline

### 10.1 Central de Exportação (`/projeto/exportar`)

- **Layout:** no desktop, coluna de configurações com até 420px à esquerda e pré-visualização fiel à direita, com rolagem própria para páginas longas; no mobile, as mesmas seções viram uma coluna com abas de 44px, botões principais de altura mínima de 44px e nenhuma rolagem horizontal do documento. A grade e o menu de áreas levam diretamente à Central.
- **Abas de saída:** PDF, Excel e Backup `.grade.json`, com estados de foco, `role="status"` para mensagens e `role="alert"` para erros. Ações de download e compartilhamento ficam claras e separadas, sem menus escondidos. O compartilhamento só é oferecido para os formatos que o navegador aceita; quando gerar o arquivo consome a validade do toque, a Central guarda o arquivo pronto e pede um novo toque para abrir o menu do dispositivo.
- **Cabeçalho, brasão e rodapé:** nome da escola, ano letivo e vigência opcional, em um bloco recolhido que só existe na aba PDF, a única que os usa; upload de PNG/JPEG/WebP até 2 MB, normalizado para PNG de até 512px e guardado apenas no IndexedDB local, como diz a mensagem de confirmação. O brasão aparece na pré-visualização, é revogado com `URL.revokeObjectURL` ao trocar ou desmontar e nunca é enviado à API nem gravado no `.grade.json`.
- **Estilo e detalhe:** alternância entre **Colorido Pastel** (pares pastel × tinta já auditados em 2.2) e **Modo Econômico P&B** (fundo branco, texto preto e hierarquia por bordas, hachuras e sombreamento leve de cabeçalhos/intervalos). O bloco recolhido “O que aparece nas aulas” reúne nome completo da disciplina, professores e sala. Sem os professores, os nomes saem das aulas na pré-visualização, nos PDFs e nas abas de grade do Excel. As abas de cada professor, `Resumo e Lotação` e `Base Plana (Dados)` os mantêm, porque são feitas deles, e um aviso diz isso quando a opção está desligada.
- **Pré-visualização:** os mesmos modelos puros de página usados pelos geradores alimentam uma prévia HTML paginada, com seletor de página, sem gerar PDF/Excel a cada tecla e sem travar o navegador em cenários de 36 turmas. A página atual é renderizada em tabela semântica com `<caption>` oculto; o restante fica fora do DOM.
- **Filtros:** turmas, professores, salas, turnos e tipos de espaço combináveis, em um bloco recolhido que diz quantos filtros estão ativos. O seletor múltiplo tem busca a partir de nove opções e “Desmarcar tudo”.

### 10.2 Impressão, planilha e diretrizes visuais

- **O que a célula diz:** só o que o título da folha não disse. A folha da turma traz professores e sala; a do professor, turmas e sala; a do espaço, turmas, lotação e professores. A sala base da turma fica no título, e a célula só cita a sala que foge dela.
- **Relatório de auditoria:** mostra os mesmos problemas do painel de Auditoria, com as mesmas frases e os números recalculados na hora. Na lotação docente, só recebe texto de situação quem está fora da carga; no Excel, a coluna continua completa, porque é filtrável.
- **PDFs:** cinco layouts vetoriais — Mural de Turmas (A4 paisagem, 1 turma por página), Horário Individual de Professores (A4 retrato, 1 ou até 2 por página, janelas marcadas e linha de assinatura opcional), Ocupação de Salas e Laboratórios (A4 paisagem, 1 espaço por página), Quadro Mestre (A3 paisagem padrão por turno ou A4 paisagem com continuação identificada) e Relatório de Auditoria e Lotação (A4 retrato com cabeçalhos repetidos). Cabeçalho institucional em todas as páginas, rodapé opcional com data/hora, cenário e paginação.
- **Excel:** abas `Resumo e Lotação`, `Quadro Geral - [Turno]`, `Turmas`, `Professores`, `Salas e Recursos` e `Base Plana (Dados)`. Cabeçalhos usam o verde institucional em `#008241`/texto branco no modo colorido e cinza/preto no modo P&B; disciplinas usam os mesmos pares pastel auditados; a Base Plana não tem células mescladas e usa filtro automático. As células de disciplina seguem a mesma regra de não depender apenas de cor, com texto escuro de contraste adequado.
- **Contraste e acessibilidade:** a impressão P&B usa preto sobre branco e cinza apenas em cabeçalhos/intervalos; fontes mínimas dos layouts compactos são limitadas por cálculo de largura e os textos longos quebram linha ou recebem reticências, nunca cortando colunas silenciosamente. O PDF não usa fontes padrão WinAnsi: embute Public Sans Regular/Bold (TTF local com licença OFL) via `pdf-lib` + fontkit, com cobertura dos caracteres portugueses e ordinais.

### 10.3 PWA, offline e atualização

- **Manifesto e ícones:** `manifest.webmanifest` com `lang: "pt-BR"`, `display: "standalone"`, `theme_color: "#008241"`, `background_color: "#F7F8F6"` e descrição do GeraTable. Ícones PNG 192, 512, maskable 512 e apple-touch-icon 180 são gerados do monograma geométrico (grade, borda e célula central) com `#008241` e `#F7F8F6`; o maskable usa fundo verde e traço claro dentro da zona segura.
- **Offline:** indicador discreto “Offline” aparece na barra superior quando `navigator.onLine === false`, sem banner de alarme; no celular, ele ocupa a faixa de estado logo abaixo da barra, junto do backup pendente. Edição manual, `Ctrl+Z`, navegação entre rotas estáticas, abertura/salvamento de backup e geração de PDF/Excel continuam funcionando. Ao acionar **Otimizar** offline, o painel mostra mensagem explicativa de que a otimização automática precisa do servidor e que edição/exportação local seguem disponíveis.
- **Atualização:** quando um novo Service Worker fica em espera, surge um aviso sóbrio de nova versão com botão “Atualizar”; nada recarrega a página enquanto o coordenador edita. O botão envia `ATIVAR_ATUALIZACAO` e só então a página é recarregada pelo evento `controllerchange`.
- **Sem *AI slop*:** a Central usa painéis planos, bordas de 1px, tipografia Public Sans local, `tabular-nums`, nenhum gradiente decorativo, *glassmorphism*, emoji, paleta roxa/índigo ou sombra difusa; o único overlay com sombra continua sendo `shadow-overlay` em diálogos/gavetas.

## 11. Produção, CSP estrita e acessibilidade contínua

- O build gera `web/out/` e o snippet `build/caddy/seguranca.caddy` com hashes SHA-256 dos scripts inline do Next.js e dos atributos `style` estáticos das páginas 404; a política não usa `'unsafe-inline'` nem `'unsafe-eval'`.
- O Zod opera em `z.config({ jitless: true })`, evitando compilação dinâmica de schemas no navegador sob CSP estrita.
- O Caddy em contêiner e o Caddy do systemd importam o mesmo snippet e servem os mesmos estáticos, garantindo que a política não divirja entre os modos de implantação.
- O E2E de produção em Playwright percorre home, cadastros, grade, SSE real, parada graciosa, exportação PDF com brasão, Excel e F5 offline registrando zero violações de `securitypolicyviolation` e zero erros de console.
- Os tokens de cor, contrastes, foco visível, alvos de toque, `tabular-nums` e `prefers-reduced-motion` continuam auditados por `web/src/testes/identidadeVisual.test.ts`; nenhuma alteração de produção pode introduzir gradientes decorativos, *glassmorphism*, emojis, paleta roxa/índigo ou sombras difusas.
