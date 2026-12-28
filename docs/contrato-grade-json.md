# Contrato `.grade.json` — versão 1

## Status deste documento

Documento humano inicial da versão 1 do contrato portátil `.grade.json`, produzido na Fase 0. Os esquemas executáveis em Zod e C# (`System.Text.Json`), os testes negativos de polimorfismo e os oito cenários sintéticos serão implementados e normatizados na Fase 1. Este texto consolida o propósito, as seções, o tempo híbrido, as diretrizes globais, os oito templates polimórficos, as saídas de diagnóstico e perturbação e o recorte de rede, sem substituir os esquemas normativos.

## Propósito e fonte única de verdade

O `.grade.json` é o arquivo portátil de um projeto escolar do GeraTable. Ele permite abrir, validar, editar, versionar, compartilhar e arquivar um projeto sem depender de conta ou banco de dados no servidor. Também é o formato de entrada e saída do motor de otimização.

O contrato deve permanecer sincronizado entre:

1. `web/src/contratos/` — esquemas Zod e tipos TypeScript;
2. `api/src/ContratosCompartilhados/` — contratos e validação C# com `System.Text.Json`;
3. `laboratorio-python/` — leitura, escrita e validação Python;
4. `docs/contrato-grade-json.md` — esta documentação humana;
5. `benchmarks/` — cenários e gabaritos que exercitam o contrato.

Qualquer alteração em campo, tipo, enum, regra ou semântica deve atualizar os cinco pontos no mesmo trabalho e passar pela validação dos benchmarks.

## Versionamento e compatibilidade

A raiz possui `versaoEsquema` para identificar a versão do contrato. A versão 1 é a linha inicial e cobre o MVP e a preparação de V2/V3. Regras de compatibilidade:

- campos novos opcionais devem ter comportamento padrão documentado;
- mudanças incompatíveis exigem incremento de versão do esquema e estratégia explícita de migração ou rejeição legível;
- arquivos desconhecidos ou versões futuras não podem ser silenciosamente reinterpretados;
- a validação deve produzir erros em português, com caminho do campo e motivo, sem expor dados pessoais em logs de servidor.

## Tempo híbrido

O calendário escolar combina duas representações complementares:

- **Índice discreto do tempo:** posição ordinal do tempo dentro do turno, usada para aulas, geminação, autômato de janelas e edição visual da grade;
- **Minutos absolutos:** horário de início e fim em minutos desde a meia-noite, usados para durações variadas, intervalos, almoço, turnos com tempos diferentes e deslocamento entre unidades.

O tempo híbrido permite que turnos de 45 minutos e 50 minutos coexistam na mesma escola, que turnos assíncronos sejam comparados sem ambiguidade e que a sobreposição docente seja calculada em minutos reais. Intervalos e almoço são explícitos no calendário e não podem ser ocupados por aulas comuns. Blocos geminados rígidos não podem cruzar intervalos ou almoço.

## Convenções do arquivo

- Chaves JSON, enums e identificadores usam português sem acentos e sem cedilha, em `camelCase` ou `snake_case`.
- Valores textuais exibidos ao usuário usam português acentuado normalmente.
- Identificadores referenciam entidades de forma estável; a exclusão de uma entidade referenciada deve ser bloqueada ou tratada explicitamente pela validação local.
- Datas e instantes usam formato ISO 8601, coerente com o restante do repositório.
- O arquivo é sintético nos testes e nunca contém dados reais de pessoas ou escolas.

## Seções da raiz

| Seção | Conteúdo principal |
| :--- | :--- |
| **`projeto`** | Identificador, nome da escola, ano letivo e datas de criação/atualização. |
| **`calendario`** | Dias letivos ativos e turnos com tempos de índice, rótulo, início/fim em minutos e duração do intervalo posterior. |
| **`entidades`** | Unidades com matriz de deslocamento, disciplinas, grupos de recursos, salas, turmas e professores. |
| **`matrizCurricular`** | Lista de eventos que vinculam disciplinas, turmas, professores, carga semanal, blocos, geminação e requisito de sala. |
| **`restricoes`** | Seis diretrizes globais e oito templates polimórficos de regras personalizadas. |
| **`cenarios`** | Cenários A/B com opções do otimizador, travas, configuração de perturbação e bloco `resultado`. |

### `projeto`

Identifica o projeto local e o contexto escolar: identificador estável, nome da escola, ano letivo, data de criação e data de atualização. O nome da escola é dado de exibição e nunca deve ser enviado a logs de observabilidade.

### `calendario`

Define os dias letivos ativos e os turnos. Cada turno possui tempos ordenados, com:

- índice discreto do tempo no turno;
- rótulo de exibição;
- início e fim em minutos absolutos;
- intervalo posterior ao tempo, incluindo a possibilidade de almoço.

Turnos independentes podem ter quantidades de tempos, durações e horários diferentes. O calendário é a base para cálculo de janelas, aulas geminadas, intervalos e descanso.

### `entidades`

- **Unidades:** prédios ou campi, com matriz de deslocamento em minutos entre unidades.
- **Disciplinas:** nome, sigla, cor, carga cognitiva e demais atributos pedagógicos necessários às regras.
- **Grupos de recursos:** pools de salas intercambiáveis, como laboratórios de ciências ou salas de informática, com capacidade agregada.
- **Salas:** salas individuais, capacidade, tipo e vínculo opcional a um grupo de recursos.
- **Turmas:** turmas regulares e subgrupos hierárquicos. O vínculo `idTurmaPai` identifica um subgrupo pertencente a uma turma pai, base para eletivas e itinerários formativos.
- **Professores:** limites contratuais, carga, unidades de atuação e disponibilidade esparsa. A disponibilidade registra apenas exceções, como blocos `indisponivel` e blocos `preferencial`, reduzindo o tamanho do arquivo.

### `matrizCurricular`

Cada evento da matriz curricular relaciona:

- disciplina;
- uma ou mais turmas, incluindo turmas conjuntas para eletivas e itinerários;
- professores responsáveis;
- número de aulas semanais;
- padrão de blocos, como aulas simples ou geminadas de 2 ou 3 tempos;
- modo de geminação, rígido ou preferencial;
- requisito de sala: sala base da turma, sala específica ou grupo de recursos (`grupo_recursos`).

A matriz é validada contra turnos, disponibilidade, carga docente e capacidade de salas antes da fila de otimização.

### `restricoes`

O contêiner de restrições separa diretrizes globais de regras personalizadas. Restrições obrigatórias geram inviabilidade quando não podem ser cumpridas; restrições preferenciais compõem a função objetivo com pesos configuráveis. A natureza e a prioridade são apresentadas em degraus humanos no construtor visual.

#### Seis diretrizes globais

1. **Janelas:** controlar ou evitar tempos vagos na grade de turmas e docentes, incluindo a contagem exata de janelas.
2. **Compactação de dias:** concentrar aulas para reduzir dias fragmentados e deslocamentos desnecessários.
3. **Evitar disciplina em dias consecutivos:** reduzir repetições indesejadas da mesma disciplina em dias seguidos, conforme configuração.
4. **Carga cognitiva alta no início:** favorecer disciplinas de maior carga cognitiva nos tempos iniciais do turno.
5. **Proibir aula isolada:** impedir que uma turma ou professor tenha uma única aula isolada em determinada configuração de jornada, quando a diretriz estiver ativa.
6. **Preferências docentes:** respeitar blocos preferenciais e evitar blocos indisponíveis declarados na disponibilidade esparsa.

#### Oito templates polimórficos de regras personalizadas

As regras personalizadas ficam em `regrasPersonalizadas` e são discriminadas pelo campo `tipo`. Todas compartilham a estrutura conceitual do construtor em quatro blocos: escopo, condição, parâmetros e natureza/prioridade. Os nomes exatos dos campos de cada template serão definidos na Fase 1.

| `tipo` | Finalidade conceitual |
| :--- | :--- |
| **`maximo_consecutivas`** | Limitar a quantidade máxima de aulas consecutivas no escopo escolhido, como professor, turma ou disciplina. |
| **`maximo_dias_trabalho`** | Limitar a quantidade máxima de dias com atividades no período para o professor ou escopo selecionado. |
| **`evitar_apos_disciplina`** | Restringir a ocorrência de uma disciplina ou evento após outra disciplina ou evento de referência. |
| **`descanso_interjornada`** | Garantir intervalo mínimo de descanso entre jornadas ou dias de trabalho do docente. |
| **`eventos_sincronizados`** | Sincronizar eventos que devem ocorrer no mesmo instante ou turno entre turmas, professores ou recursos. |
| **`preferencia_faixa_horaria`** | Expressar preferência ou restrição por faixas de horário para professor, turma, disciplina ou evento. |
| **`intervalo_minimo_dias`** | Exigir intervalo mínimo de dias entre ocorrências de uma disciplina, evento ou padrão selecionado. |
| **`maximo_aulas_dia_disciplina`** | Limitar a quantidade máxima de aulas de uma disciplina por dia no escopo definido. |

Cada template deve declarar explicitamente se é obrigatório ou preferencial e qual peso utiliza quando preferencial. A validação de polimorfismo deve rejeitar `tipo` desconhecido, campos obrigatórios ausentes e campos incompatíveis com o template.

### `cenarios`

O arquivo pode conter múltiplos cenários A/B. Cada cenário reúne:

- opções do otimizador;
- travas rígidas de alocações em células ou eventos (`travas`);
- configuração de perturbação mínima;
- bloco `resultado` com status, métricas, alocações, auditoria detalhada, `diagnosticoInviabilidade` e `diferencaPerturbacao`.

O cenário ativo pode ser comparado localmente com outro cenário, sem enviar o projeto inteiro ao servidor.

## Saídas do motor

### `resultado`

O bloco de resultado é o único retorno do motor para a API e para o navegador. Ele contém:

- **status:** estado final da execução, como ótimo comprovado, solução viável dentro do limite, inviável, tempo esgotado ou cancelado;
- **métricas:** tempo de montagem, tempo de busca, qualidade, penalidades, folga e pico de memória;
- **alocações:** aulas e eventos posicionados em dia, tempo e recurso;
- **auditoria detalhada:** verificação independente de cada restrição obrigatória e preferencial, com penalidades;
- **`diagnosticoInviabilidade`:** presente quando o problema é inviável;
- **`diferencaPerturbacao`:** presente quando o modo de perturbação mínima é usado.

### Diagnóstico de inviabilidade (IIS)

O modelo principal roda sem variáveis de suposição para não prejudicar o presolve. Quando a busca comprova inviabilidade, o motor reconstrói apenas as regras rígidas com uma variável de suposição por regra semântica e executa minimização por *shrink*/MUS.

- O resultado é um núcleo mínimo inconsistente: retirar qualquer regra do núcleo o torna satisfazível.
- Em escolas grandes, o diagnóstico usa recorte em dois níveis para manter o custo sob controle.
- O núcleo é devolvido em linguagem humana, com identificação das regras e entidades envolvidas, sem jargão matemático desnecessário.
- A interface pode oferecer correções de um clique sobre o núcleo, mas qualquer alteração continua local e reversível.
- A auditoria independente deve confirmar que o núcleo é realmente inconsistente e mínimo.

### Perturbação mínima

O modo de perturbação mínima é usado para ajustes no meio do semestre, preservando ao máximo a rotina existente.

1. A grade vigente é injetada como dica inicial (*warm start*).
2. A distância de Hamming é minimizada em camadas hierárquicas: acima de tudo, evitar novo dia de trabalho para docente; depois, evitar mudança de dia para a turma; por fim, evitar troca de horário no mesmo dia.
3. A otimização ocorre em duas etapas: reparo mínimo para obter viabilidade e depois polimento das preferências com folga controlada.
4. `diferencaPerturbacao` descreve o que mudou para permitir o *diff* visual e a conferência de que travas e rotina foram preservadas.

## Recorte de rede `RequisicaoOtimizacao`

Para respeitar o limite de 2 MB e manter o Redis leve, a API não recebe o arquivo `.grade.json` completo. Ela recebe `RequisicaoOtimizacao`, um recorte do cenário ativo com os dados estritamente necessários à execução, tipicamente entre 80 e 250 KB.

- A requisição contém o cenário selecionado, as opções normalizadas e os recortes de calendário, entidades, matriz curricular, restrições, travas e configuração de perturbação necessários.
- O cliente não escolhe livremente tempo acima de 180 s nem threads diferente de 4: o servidor sobrescreve esses valores.
- A API valida tamanho, profundidade JSON, tamanhos de texto, esquema e tetos semânticos antes de enfileirar: até 60 turmas, 150 professores, 6 turnos, 15 tempos por turno, 1.500 eventos e 100 regras.
- A resposta contém somente o bloco `resultado`; o cliente incorpora esse bloco ao cenário local.
- O servidor não persiste a requisição, o resultado, o projeto ou arquivos. A fila e o progresso no Redis são voláteis e expiram em até 15 minutos.

## Regras de validação e critérios de pronto da Fase 1

Na Fase 1, este contrato será implementado de forma executável e verificada com:

- 100% dos oito cenários sintéticos validando em Zod e passando em round-trip no .NET;
- testes negativos para `tipo` desconhecido, campos obrigatórios ausentes e polimorfismo inválido;
- validação de tempo híbrido, referências entre entidades, matriz curricular e disponibilidade esparsa;
- validação de `RequisicaoOtimizacao` com limite de 2 MB e recusa de campos de controle não permitidos;
- igualdade semântica entre o validador TypeScript e o auditor Python/C# nos casos aplicáveis;
- documentação e schemas atualizados simultaneamente nos cinco pontos de sincronia.
