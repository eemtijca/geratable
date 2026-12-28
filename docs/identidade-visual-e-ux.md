# Identidade visual e UX do GeraTable

Este documento registra a pesquisa, as decisões de design e as regras de interface aplicadas na Fase 5. A identidade nasceu do verde institucional `#008241` e foi desenhada para parecer um **instrumento editorial de trabalho escolar**, não uma página promocional.

## 1. Fontes consultadas

A pesquisa foi feita antes da criação dos tokens e dos componentes:

- **Google Modern Web Guidance e Core Web Vitals:** [Modern Web Guidance — Chrome for Developers](https://developer.chrome.com/docs/modern-web-guidance), [Web Vitals — web.dev](https://web.dev/articles/vitals), [LCP](https://web.dev/articles/lcp), [INP](https://web.dev/articles/inp), [CLS](https://web.dev/articles/cls), [Defining Core Web Vitals thresholds](https://web.dev/articles/defining-core-web-vitals-thresholds) e [Font best practices](https://web.dev/articles/font-best-practices).
- **Acessibilidade:** [WCAG 2.2 — W3C](https://www.w3.org/TR/WCAG22/), [Understanding SC 1.4.3 Contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html), [What's New in WCAG 2.2](https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/) e [How to Meet WCAG 2.2](https://www.w3.org/WAI/WCAG22/quickref/).
- **Base UI e shadcn/ui:** [Base UI — Styling](https://base-ui.com/react/handbook/styling), [Dialog](https://base-ui.com/react/components/dialog), [Drawer](https://base-ui.com/react/components/drawer), [Popover](https://base-ui.com/react/components/popover), [Select](https://base-ui.com/react/components/select), [Combobox](https://base-ui.com/react/components/combobox), [Tabs](https://base-ui.com/react/components/tabs), [Switch](https://base-ui.com/react/components/switch), [Tooltip](https://base-ui.com/react/components/tooltip), [shadcn/ui — Base UI como padrão desde julho/2026](https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default) e [Tailwind v4 — Theme variables](https://tailwindcss.com/docs/theme).
- **Next.js:** [Static Exports](https://nextjs.org/docs/app/guides/static-exports) e [`next/font` local](https://nextjs.org/docs/app/api-reference/components/font).
- **Ferramentas densas e tabelas:** [GOV.UK Table](https://design-system.service.gov.uk/components/table), [USWDS Table](https://designsystem.digital.gov/components/table/), [USWDS Table accessibility tests](https://designsystem.digital.gov/components/table/accessibility-tests/) e [MOJ Numeric data](https://design-patterns.service.justice.gov.uk/components/numeric-data).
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

## 4. Regras absolutas contra *AI slop*

São proibidos em todas as telas e verificados por teste estático:

- gradientes decorativos (`linear-gradient`, `radial-gradient`, `bg-gradient-*`) e texto com preenchimento em gradiente;
- *glassmorphism* (`backdrop-blur`, `backdrop-filter`);
- paleta roxa/índigo de biblioteca (`indigo`, `violet`, `purple`, `fuchsia`);
- sombras difusas em cartões (`shadow-sm/md/lg/xl/2xl`); apenas overlays (`shadow-overlay`) em diálogos, gavetas, popovers, seletores e dicas;
- emojis na interface;
- *hero* promocional com frases genéricas de marketing em uma ferramenta de trabalho;
- cartões idênticos com ícones coloridos em caixas arredondadas, animações espalhafatosas e espaçamento inflado;
- botões brilhantes, cantos excessivamente arredondados e bordas laterais coloridas decorativas.

No lugar, o GeraTable usa bordas de 1px, superfícies planas, tipografia com hierarquia clara, um monograma geométrico próprio (grade com célula verde) e ícones Lucide somente para ações funcionais. As cores de disciplina aparecem onde codificam categoria real (badges e colunas da matriz).

## 5. Modern Web Guidance aplicado

| Diretriz | Aplicação concreta no GeraTable |
| :--- | :--- |
| **LCP ≤ 2,5 s** | Páginas estáticas pré-renderizadas, sem imagem hero, fonte local pequena com preload e HTML semântico útil no primeiro paint. |
| **CLS ≈ 0** | `next/font/local` gera fallback com métricas ajustadas; estados de carregamento reservam altura; não há conteúdo que altere o layout ao carregar. |
| **INP ≤ 200 ms** | Componentes cliente restritos às ilhas interativas; estado global com seletores; grade de disponibilidade e matriz usam atualizações locais; ExcelJS só é baixado sob demanda. |
| **HTML semântico** | `header`, `nav`, `main`, `section`, `table`/`caption`/`th scope`, formulários com `label` associado e listas de etapas com `aria-current`. |
| **WCAG 2.2 AA** | Texto `≥ 4,5:1`; bordas de controle e foco `≥ 3:1`; foco visível de 2px com offset; alvos de toque com 40–44px nas ações críticas; estados nunca só por cor; `prefers-reduced-motion` desliga transições. |
| **Formulários acessíveis** | Rótulos visíveis, `aria-invalid`, `aria-describedby` apontando para dica/erro, mensagens `role="alert"` e foco gerenciado por Base UI em diálogos/gavetas. |
| **Base UI em vez de Radix** | Dialog, Drawer, Popover, Select, Tabs, Switch e Tooltip vêm de `@base-ui/react`; estilização por atributos `data-*` e componentes reutilizáveis em `web/src/componentes/ui/`. |
| **Tailwind v4 CSS-first** | Tokens em `@theme`/`@theme inline`, paleta padrão de cores desativada (`--color-*: initial`) e raios reduzidos para impedir classes acidentais fora da identidade. |
| **Estratégia de bundle** | O módulo `web/src/dominio/importacao/planilha.ts` é o único que importa `exceljs`; é carregado apenas por `await import(...)` no assistente de importação, nunca em barrel ou tela inicial/cadastros. |

## 6. Ergonomia para ferramentas escolares densas

- **Tabelas:** alinhamento de texto à esquerda, números à direita com `tabular-nums`, cabeçalhos fixos e primeira coluna fixa nas matrizes/tabelas longas, contêiner rolável focável por teclado, contagem de resultados visível e estados vazios explicativos.
- **Formulários:** coluna única no mobile; campos com rótulo persistente, dica abaixo e erro imediatamente abaixo do campo; ações primárias claras e ações destrutivas com confirmação.
- **Densidade:** linhas compactas no desktop (`~36–40px`), alvos de toque confortáveis no mobile (`≥ 40–44px`); navegação inferior fixa para as quatro áreas no celular e faixa horizontal de etapas de cadastro.
- **Disponibilidade docente:** grade pintável com três pincéis (Disponível, Indisponível, Preferencial), arraste por mouse/toque, atalhos “Bloquear dia”, “Liberar turno” e “Inverter”, armazenamento esparso das exceções e barra de saldo que fica vermelha no instante em que os horários livres ficam abaixo das aulas atribuídas.
- **Matriz curricular:** visão Planilha Cruzada no desktop com células compactas e `Popover` de edição rápida (docentes habilitados com folga visível, requisito de sala, blocos e geminação) e visão Lista de Eventos no mobile; barra fixa inferior resume carga por turma e sobrecarga docente.
- **Importação:** assistente em 4 etapas com dropzone, separador/codificação visíveis, prévia das 5 primeiras linhas, mapeamento por sinônimos escolares, abas Prontas/Ajustes/Erros com edição inline e política de mesclagem com Desfazer imediato.

## 7. Rotas estáticas e recarga na VPS

Todas as rotas são estáticas fixas, compatíveis com `output: "export"` e com atualização de página (F5) quando servidas pelo proxy da Fase 8:

- `/`
- `/importar`
- `/projeto/cadastros`
- `/projeto/cadastros/espacos`
- `/projeto/cadastros/disciplinas`
- `/projeto/cadastros/turmas`
- `/projeto/cadastros/professores`
- `/projeto/cadastros/matriz`
- `/projeto/regras`, `/projeto/grade` e `/projeto/cenarios` (telas de transição da Fase 6)

Nenhuma rota usa segmento dinâmico `[id]`: o projeto ativo é restaurado do IndexedDB no cliente. Com `trailingSlash: true`, cada rota gera `index.html` próprio dentro de `web/out/`.

## 8. Auditoria automatizada

`web/src/testes/identidadeVisual.test.ts` verifica:

1. o token principal exatamente `#008241` e os contrastes mínimos de texto (`4,5:1`) e de controles/foco (`3:1`);
2. os quatro pares semânticos com `≥ 4,5:1`;
3. os 12 pares de disciplinas com `≥ 4,5:1` e cores únicas;
4. ausência de gradientes, glassmorphism, paleta roxa, emojis e sombras difusas nas fontes de UI;
5. presença das seis telas de cadastro, da home e do assistente;
6. carregamento dinâmico e isolamento do módulo ExcelJS.
