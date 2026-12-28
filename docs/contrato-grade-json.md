# Contrato `.grade.json` — versão 1

## Status

Contrato v1 implementado em `web/src/contratos/` (Zod), `api/src/ContratosCompartilhados/` (C# com `System.Text.Json`) e `laboratorio-python/contrato/` (Python puro, sem OR-Tools), com testes negativos, oito cenários sintéticos em `benchmarks/cenarios/`, gabaritos em `benchmarks/gabaritos/` e verificação cruzada C# → Zod e Python → C#/Zod. O esquema de campos, tipos, enums e regras de integridade não foi alterado na Fase 2; a semântica operacional das regras está detalhada em `laboratorio-python/README.md` e `docs/arquitetura.md`.

## Propósito e sincronia

O `.grade.json` é o arquivo portátil de um projeto escolar e a fonte única de verdade compartilhada entre:

1. `web/src/contratos/` — esquemas Zod, integridade, migração e projeção;
2. `api/src/ContratosCompartilhados/` — records C#, opções estritas de `System.Text.Json` e validador;
3. `laboratorio-python/` — leitura, escrita e validação Python (Fase 2);
4. `docs/contrato-grade-json.md` — este documento;
5. `benchmarks/cenarios/` — oito cenários sintéticos de referência.

Qualquer alteração de campo, tipo, enum, faixa, regra ou semântica deve ser refletida simultaneamente nos cinco pontos e validada contra os benchmarks.

## Convenções de serialização

- **Nomes:** propriedades JSON em `camelCase`; valores de enum e discriminadores `tipo` em `snake_case`; tudo em português sem acentos ou cedilha.
- **Identificadores:** texto de 1 a 100 caracteres no padrão `^[A-Za-z0-9][A-Za-z0-9_.:-]*$`.
- **Textos:** limites mínimo/máximo por campo; textos obrigatórios não podem conter apenas espaços.
- **Datas e horas:** ISO 8601 com deslocamento (`offset`), por exemplo `2026-02-01T09:00:00-03:00`.
- **Números inteiros:** quando indicado `inteiro`; enums nunca aceitam número.
- **Objetos estritos:** propriedades desconhecidas são rejeitadas nos dois lados.
- **Opcionais:** campos opcionais são **omitidos quando ausentes e nunca `null`**. C# usa `WhenWritingNull` e rejeita `null` explícito na leitura; Zod usa `.optional()` e rejeita `null`.
- **Profundidade máxima:** 16 níveis, tanto no `System.Text.Json` (`ContratoJson.ProfundidadeMaxima = 16`) quanto no limite JSON do proxy/API.
- **C#:** `PropertyNamingPolicy = CamelCase`, `UnmappedMemberHandling = Disallow`, `AllowOutOfOrderMetadataProperties = true`, `JsonStringEnumConverter` com `allowIntegerValues: false`, `MaxDepth = 16`, sem comentários ou vírgulas finais.
- **Polimorfismo C#:** `[JsonPolymorphic(TypeDiscriminatorPropertyName = "tipo")]` com oito `[JsonDerivedType]` explícitos; discriminador desconhecido falha na desserialização. Metadados (`tipo`) podem aparecer fora da primeira posição.
- **Polimorfismo Zod:** `z.discriminatedUnion("tipo", [...])` em objetos estritos.
- **Tempo híbrido:** cada tempo tem índice discreto (`indice`) e minutos absolutos (`inicioMinutos`, `fimMinutos`) desde a meia-noite. O índice é **0-based** (`0..n-1`). Turnos podem ter durações e quantidades de tempos diferentes.

## Raiz `ProjetoGrade`

| Campo | Tipo | Obrigatório | Regras |
| :--- | :--- | :---: | :--- |
| `versaoEsquema` | inteiro | sim | exatamente `1` |
| `projeto` | objeto | sim | ver abaixo |
| `calendario` | objeto | sim | ver abaixo |
| `entidades` | objeto | sim | ver abaixo |
| `matrizCurricular` | lista | sim | 1 a 1500 eventos |
| `restricoes` | objeto | sim | ver abaixo |
| `cenarios` | lista | sim | 1 a 50 cenários |

### `projeto`

| Campo | Tipo | Obrigatório | Regras |
| :--- | :--- | :---: | :--- |
| `id` | texto | sim | identificador |
| `nomeEscola` | texto | sim | 1 a 160 caracteres |
| `anoLetivo` | inteiro | sim | 2000 a 2100 |
| `criadoEm` | data/hora | sim | ISO 8601 com offset |
| `atualizadoEm` | data/hora | sim | ISO 8601 com offset; não pode ser anterior a `criadoEm` |

### `calendario`

| Campo | Tipo | Obrigatório | Regras |
| :--- | :--- | :---: | :--- |
| `diasLetivos` | lista de inteiros | sim | 1 a 7 dias; valores `1..7`; sem duplicatas |
| `turnos` | lista | sim | 1 a 6 turnos; `id` único |

Cada `turno` contém `id`, `nome` (1..80) e `tempos` (1..15). Cada `tempo` contém:

| Campo | Tipo | Regras |
| :--- | :--- | :--- |
| `indice` | inteiro | sequencial iniciando em `0` |
| `rotulo` | texto | 1 a 40 caracteres |
| `inicioMinutos` | inteiro | 0 a 1439 |
| `fimMinutos` | inteiro | 1 a 1440; estritamente maior que `inicioMinutos` |
| `intervaloAposMinutos` | inteiro | 0 a 240; o início do tempo seguinte deve ser maior ou igual a `fimMinutos + intervaloAposMinutos` do tempo anterior |

### `entidades`

#### `unidades` (1 a 20)

| Campo | Tipo | Regras |
| :--- | :--- | :--- |
| `id` | texto | identificador único |
| `nome` | texto | 1 a 120 |
| `deslocamentosMinutos` | mapa texto → inteiro | chaves são IDs de outras unidades existentes; não pode referenciar a própria unidade; valores 0 a 600 |

#### `disciplinas` (1 a 200)

| Campo | Tipo | Regras |
| :--- | :--- | :--- |
| `id` | texto | identificador único |
| `sigla` | texto | 1 a 12 |
| `nome` | texto | 1 a 120 |
| `corHex` | texto | `^#[0-9A-Fa-f]{6}$` |
| `cargaCognitiva` | enum | `alta`, `media`, `baixa` |

#### `gruposRecursos` (0 a 100)

`id`, `nome` (1..120), `idsSalas` (1 a 200 salas existentes, sem duplicatas).

#### `salas` (1 a 200)

| Campo | Tipo | Regras |
| :--- | :--- | :--- |
| `id`, `nome` | texto | id único; nome 1 a 120 |
| `idUnidade` | texto | unidade existente |
| `capacidade` | inteiro | 1 a 1000 |
| `tipo` | enum | `regular`, `laboratorio`, `quadra`, `auditorio`, `outro` |
| `disciplinasExclusivas` | lista de IDs | até 200; disciplinas existentes; sem duplicatas |

#### `turmas` (1 a 60)

| Campo | Tipo | Obrigatório | Regras |
| :--- | :--- | :---: | :--- |
| `id`, `nome` | texto | sim | id único; nome 1 a 120 |
| `serie` | texto | sim | 1 a 80 |
| `segmento` | enum | sim | `fundamental_1`, `fundamental_2`, `medio`, `medio_integral`, `eja` |
| `idTurno` | texto | sim | turno existente |
| `idUnidade` | texto | sim | unidade existente |
| `quantidadeAlunos` | inteiro | sim | 1 a 200 |
| `idSalaBase` | texto | não | sala existente, da mesma unidade da turma, com capacidade ≥ `quantidadeAlunos` |
| `idTurmaPai` | texto | não | turma existente, diferente da própria, sem ciclo na hierarquia |

#### `professores` (0 a 150)

| Campo | Tipo | Obrigatório | Regras |
| :--- | :--- | :---: | :--- |
| `id`, `nome` | texto | sim | id único; nome 1 a 120 |
| `disciplinasHabilitadas` | lista de IDs | sim | 1 a 200 disciplinas existentes; sem duplicatas |
| `cargaSemanalMinima`, `cargaSemanalMaxima` | inteiro | sim | 0 a 150; máxima ≥ mínima |
| `maximoAulasDiarias` | inteiro | sim | 1 a 15 |
| `maximoAulasConsecutivas` | inteiro | sim | 1 a 15; ≤ `maximoAulasDiarias` |
| `maximoDiasTrabalho` | inteiro | sim | 1 a 7 |
| `disponibilidade` | lista | sim | até 500 exceções esparsas; horários omitidos equivalem a disponível |

Cada item de `disponibilidade` contém `dia` (`1..7`, dia letivo), `idTurno` (turno existente), `indiceTempo` (índice existente no turno) e `status` (`disponivel`, `indisponivel` ou `preferencial`). A combinação `dia + idTurno + indiceTempo` não pode se repetir.

### `matrizCurricular`

Cada `evento` contém:

| Campo | Tipo | Regras |
| :--- | :--- | :--- |
| `id` | texto | identificador único |
| `idDisciplina` | texto | disciplina existente |
| `idTurmas` | lista | 1 a 200 turmas existentes, sem duplicatas |
| `idProfessores` | lista | 1 a 200 professores existentes, sem duplicatas; cada professor deve ser habilitado na disciplina |
| `aulasSemanais` | inteiro | 1 a 100 |
| `padraoBlocos` | lista de inteiros | 1 a 50 blocos, cada um entre 1 e 3; a soma deve ser igual a `aulasSemanais` |
| `modoGeminacao` | enum | `rigido`, `preferencial`, `proibido`, `livre` |
| `permiteDividirNoIntervalo` | booleano | obrigatório |
| `maximoAulasPorDia` | inteiro | 1 a 15; não pode exceder `aulasSemanais` |
| `requisitoSala` | objeto | `modo` + identificadores opcionais coerentes |

`requisitoSala.modo`:

- `sala_base`: sem `idSala`/`idGrupoRecursos`; todas as turmas do evento precisam possuir `idSalaBase`;
- `sala_especifica`: somente `idSala` (sala existente);
- `grupo_recursos`: somente `idGrupoRecursos` (grupo existente);
- `qualquer`: sem `idSala` e sem `idGrupoRecursos`.

### `restricoes`

Contém `globais` (objeto com as seis chaves abaixo) e `regrasPersonalizadas` (0 a 100 regras).

#### `globais`

Cada diretriz possui `ativa` (booleano), `rigor` (`obrigatoria` ou `preferencial`) e `peso` (inteiro de 0 a 1.000.000). Chaves exatas:

| Chave | Parâmetro específico |
| :--- | :--- |
| `janelasProfessores` | `limiteJanelasPorDia` opcional, inteiro de 0 a 15; quando presente atua como teto obrigatório de janelas por dia |
| `compactacaoDiasProfessores` | nenhum |
| `evitarMesmaDisciplinaDiasConsecutivos` | nenhum |
| `priorizarCargaCognitivaAltaInicio` | `indiceMaximoTempo` obrigatório, inteiro de 0 a 14 |
| `proibirAulaIsoladaProfessor` | nenhum |
| `respeitarPreferenciasProfessores` | nenhum |

#### `regrasPersonalizadas`

Campos-base comuns a todos os templates: `tipo` (discriminador), `id` (único entre regras), `ativa` (booleano), `rigor`, `peso` (0 a 1.000.000) e `rotulo` (1 a 160 caracteres).

| `tipo` | Campos específicos e regras |
| :--- | :--- |
| `maximo_consecutivas` | `tipoAlvo` (`professor` ou `turma`), `idsAlvos` (1 a 200 IDs existentes do tipo escolhido, sem duplicatas), `maximoTempos` (1 a 15) |
| `maximo_dias_trabalho` | `idsProfessores` (1 a 200 existentes), `maximoDias` (1 a 7) |
| `evitar_apos_disciplina` | `idsTurmas` (1 a 200 existentes), `idDisciplinaPrimeira` e `idDisciplinaSegunda` (disciplinas existentes e diferentes), `ignorarSeSeparadasPorIntervalo` (booleano) |
| `descanso_interjornada` | `idsProfessores` (1 a 200), `idTurnoFinal`, `indicesTemposFinais` (1 a 15 índices válidos no turno final), `idTurnoInicial`, `indicesTemposIniciais` (1 a 15 índices válidos no turno inicial) |
| `eventos_sincronizados` | `idsEventos` (2 a 200 IDs de eventos existentes, sem duplicatas) |
| `preferencia_faixa_horaria` | `tipoAlvo` (`professor`, `turma`, `disciplina`, `evento`), `idsAlvos` (1 a 200 IDs existentes do tipo), `acao` (`proibir`, `priorizar`, `evitar`), `horarios` (1 a 105 objetos `{ dia, idTurno, indiceTempo }` com dia letivo, turno existente, índice válido e sem duplicatas) |
| `intervalo_minimo_dias` | `idsTurmas` (1 a 200), `idDisciplina` existente, `minimoDias` (1 a 7) |
| `maximo_aulas_dia_disciplina` | `idsTurmas` (1 a 200), `idDisciplina` existente, `maximoAulasPorDia` (1 a 15) |

### `cenarios`

Cada cenário contém:

| Campo | Tipo | Obrigatório | Regras |
| :--- | :--- | :---: | :--- |
| `id` | texto | sim | identificador único |
| `nome` | texto | sim | 1 a 160 |
| `situacao` | enum | sim | `rascunho`, `em_revisao`, `publicado`, `arquivado` |
| `criadoEm` | data/hora | sim | ISO 8601 com offset |
| `opcoesOtimizador` | objeto | sim | `limiteTempoSegundos` inteiro 1 a 180; `limiteFolgaRelativa` número 0 a 1; `modo` (`do_zero`, `completar_destravadas`, `perturbacao_minima`) |
| `travas` | lista | sim | objetos abaixo; sem limite fixo de quantidade |
| `perturbacao` | objeto | sim | `ativa` (booleano), `idCenarioBase` opcional, `pesos` |
| `resultado` | objeto | não | `ResultadoOtimizacao`; omitido quando ausente |

#### `travas`

Cada trava fixa uma alocação: `id` (único), `idEvento` (existente), `dia` (letivo), `idTurno` (existente), `indiceTempo` (válido no turno) e `idSala` opcional (sala existente). A combinação `idEvento + dia + idTurno + indiceTempo` não pode se repetir.

#### `perturbacao`

- `pesos` contém `novoDiaProfessor`, `mudancaDiaTurma` e `trocaHorarioMesmoDia`, inteiros de 0 a 1.000.000, com hierarquia estrita `novoDiaProfessor > mudancaDiaTurma > trocaHorarioMesmoDia`.
- Quando `ativa` é `true`, `idCenarioBase` é obrigatório, deve referenciar outro cenário existente, não pode ser o próprio cenário e o cenário-base deve possuir `resultado`.
- Quando `ativa` é `false`, `idCenarioBase` deve ser omitido.
- `perturbacao.ativa` deve ser verdadeira exatamente quando `opcoesOtimizador.modo == "perturbacao_minima"`.

### `resultado` — `ResultadoOtimizacao`

| Campo | Tipo | Obrigatório | Regras |
| :--- | :--- | :---: | :--- |
| `status` | enum | sim | `otimo`, `viavel`, `inviavel`, `tempo_esgotado_sem_solucao`, `cancelado` |
| `versaoMotor` | texto | sim | 1 a 80 |
| `resolvidoEm` | data/hora | sim | ISO 8601 com offset |
| `metricas` | objeto | sim | ver abaixo |
| `alocacoes` | lista | sim | `Alocacao` |
| `auditoria` | lista | sim | `ItemAuditoria` |
| `diagnosticoInviabilidade` | objeto | condicional | obrigatório se `status == "inviavel"`; proibido nos demais status |
| `diferencaPerturbacao` | objeto | não | permitido somente com perturbação ativa; `idCenarioBase` deve coincidir com o do cenário |

#### `metricas`

| Campo | Tipo | Regras |
| :--- | :--- | :--- |
| `tempoMontagemMs` | inteiro | 0 a 86.400.000 |
| `tempoBuscaMs` | inteiro | 0 a 86.400.000 |
| `picoMemoriaMb` | número | 0 a 65.536 |
| `custoTotal` | número | 0 a 1.000.000.000 |
| `penalidadeObrigatoria` | número | 0 a 1.000.000.000 |
| `penalidadePreferencial` | número | 0 a 1.000.000.000 |
| `folgaRelativa` | número | opcional; 0 a 1 |
| `otimoComprovado` | booleano | obrigatório |

#### `alocacoes`

Cada alocação contém `id` (único), `idEvento` (existente), `dia` (letivo), `idTurno` (existente), `indiceTempo` (válido no turno) e `idSala` opcional (sala existente). A combinação `idEvento + dia + idTurno + indiceTempo` não pode se repetir.

#### `auditoria`

Cada item contém:

- `id` único; `idRegra` (identificador);
- `origem`: `global`, `personalizada` ou `estrutural`;
- `rigor`: `obrigatoria` ou `preferencial`;
- `satisfeita` (booleano); `violacoes` (inteiro 0 a 1.000.000); `penalidade` (número 0 a 1.000.000.000); `descricao` (1 a 500).

Referências: origem `personalizada` exige regra personalizada existente; origem `global` exige uma das seis chaves globais; origem `estrutural` aceita identificador de 1 a 100 caracteres.

#### `diagnosticoInviabilidade`

| Campo | Tipo | Regras |
| :--- | :--- | :--- |
| `tempoCalculoMs` | inteiro | 0 a 86.400.000 |
| `minimalidadeVerificada` | booleano | obrigatório |
| `resumo` | texto | 1 a 1000 |
| `regrasConflitantes` | lista | 1 a 100 regras do núcleo |
| `acoesSugeridas` | lista | 1 a 50 ações |

Cada `regraConflitante` contém `origem` (`global` ou `personalizada`, nunca `estrutural`), `idRegra` existente na origem, `entidades` (1 a 50 identificadores de entidades/eventos/turnos existentes) e `descricao` (1 a 500). Cada `acaoSugerida` contém `id` único, `descricao` (1 a 300) e `idsRegras` (1 a 20 IDs de regras globais ou personalizadas existentes).

#### `diferencaPerturbacao`

| Campo | Tipo | Regras |
| :--- | :--- | :--- |
| `idCenarioBase` | texto | cenário existente, diferente do atual e igual a `perturbacao.idCenarioBase` quando definido |
| `totaisPreservados` | inteiro | 0 a 1.000.000 |
| `totaisAlterados` | inteiro | 0 a 1.000.000; igual à quantidade de `alteracoes` |
| `percentualPreservado` | número | 0 a 100; compatível com `preservados / (preservados + alterados) * 100` com tolerância de 0,01 |
| `contagemPorSeveridade` | objeto | `novoDiaProfessor`, `mudancaDiaTurma`, `trocaHorarioMesmoDia` (inteiros 0 a 1.000.000), iguais às contagens das alterações |
| `alteracoes` | lista | `AlteracaoPerturbacao` |

Cada `alteracao` contém `id` único, `idEvento` existente, `severidade` (`novo_dia_professor`, `mudanca_dia_turma`, `troca_horario_mesmo_dia`), `origem` e `destino` (`PosicaoAlocacao`: `dia`, `idTurno`, `indiceTempo`, `idSala` opcional, todos referenciando valores existentes).

## Recorte de rede `RequisicaoOtimizacao`

`RequisicaoOtimizacao` contém exatamente:

| Campo | Tipo | Obrigatório | Regras |
| :--- | :--- | :---: | :--- |
| `versaoEsquema` | inteiro | sim | `1` |
| `calendario` | objeto | sim | igual ao contrato raiz |
| `entidades` | objeto | sim | igual ao contrato raiz |
| `matrizCurricular` | lista | sim | igual ao contrato raiz |
| `restricoes` | objeto | sim | igual ao contrato raiz |
| `opcoesOtimizador` | objeto | sim | igual ao cenário |
| `travas` | lista | sim | igual ao cenário |
| `perturbacao` | objeto | sim | igual ao cenário |
| `alocacoesBase` | lista de `Alocacao` | condicional | obrigatória quando `perturbacao.ativa == true`; omitida caso contrário |

A projeção pura em `web/src/contratos/requisicaoOtimizacao.ts` (`projetarRequisicaoOtimizacao`) monta o recorte a partir do cenário ativo; em perturbação, `alocacoesBase` recebe as alocações do `resultado` do cenário-base. O contrato não possui campo de threads; o servidor sobrescreve tempo máximo (180 s) e threads (4). O limite de 2 MB é verificado no envio/testes (o Cenário 05 gera 254.563 bytes, aproximadamente 248,6 KiB, no JSON reemitido pelo C#, bem abaixo do teto).

## Leitura versionada e mensagens de erro

`carregarProjetoGrade` em `web/src/contratos/migracao.ts` é o ponto de entrada versionado:

- JSON inválido ou raiz não objeto → `codigo: "json_invalido"`;
- `versaoEsquema` ausente ou diferente de `1` → `codigo: "versao_nao_suportada"`, com `versaoRecebida` e `caminho: "versaoEsquema"`;
- falha de schema/integridade → `codigo: "validacao"`, com lista `problemas` contendo `caminho` e `mensagem`.

Versões futuras deverão adicionar migrações explícitas antes da validação; arquivos versão 1 são lidos diretamente.

## Invariantes de integridade

Além dos tipos e faixas:

- IDs são únicos por coleção e referências apontam para entidades existentes;
- o mapa de deslocamento não referencia a própria unidade;
- a hierarquia de turmas não possui ciclos nem autorreferência;
- `idSalaBase` pertence à mesma unidade da turma e comporta seus alunos;
- professores só são vinculados a eventos de disciplinas que lecionam;
- a soma de `padraoBlocos` é igual a `aulasSemanais`;
- `maximoAulasPorDia` não excede `aulasSemanais`;
- requisitos de sala respeitam o modo e os identificadores correspondentes;
- disponibilidade e horários referenciam dias letivos, turnos e índices existentes sem duplicatas;
- travas, alocações, auditoria, IIS e diferença referenciam entidades, regras, cenários e posições existentes segundo as regras acima.

## Semântica operacional das regras (Fase 2)

- Janela é cada tempo vago entre a primeira e a última aula no mesmo turno/dia do professor; janelas não atravessam turnos.
- `limiteJanelasPorDia`, quando presente, é teto rígido por professor/dia/turno mesmo com rigor `preferencial`; as janelas dentro do teto continuam sendo minimizadas pelo peso.
- `proibirAulaIsoladaProfessor` penaliza professor em turno/dia com exatamente uma única aula.
- `intervalo_minimo_dias` usa a diferença mínima `|d2 - d1|` entre dias de aulas da disciplina na turma; por exemplo, `minimoDias = 2` proíbe mesmo dia (0) e dias consecutivos (1), permitindo segunda e quarta (2).
- `descanso_interjornada` aplica-se somente entre dias de calendário consecutivos `d` e `d + 1` ambos em `diasLetivos`.
- Intervalos com `intervaloAposMinutos > 0` quebram os segmentos contínuos para geminação rígida e para a contagem de aulas consecutivas.
- Na perturbação mínima, `custoTotal` inclui o custo ponderado das alterações e a soma dos itens de `auditoria` coincide exatamente com as métricas e com o auditor independente.
