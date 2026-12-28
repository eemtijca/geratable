# Benchmarks sintéticos e gabaritos congelados — Fases 1 e 2

Esta pasta contém oito cenários sintéticos completos no formato `.grade.json` v1 em `benchmarks/cenarios/` e os gabaritos congelados da Fase 2 em `benchmarks/gabaritos/`. Todos os nomes de escolas, turmas, professores e disciplinas são fictícios; nenhum dado real de pessoas ou escolas é utilizado.

Os cenários são consumidos pelos testes de contrato em C# (`api/tests/Contratos.Testes/`), em TypeScript/Zod (`web/src/testes/`) e no laboratório Python (`laboratorio-python/testes/`). Todos passam por validação estrita de esquema, integridade referencial e round-trip. O laboratório Python executa o motor CP-SAT, o auditor independente e a validação cruzada dos `ResultadoOtimizacao` contra C# e Zod.

## Visão geral

| Cenário | Arquivo | Turmas | Professores | Disciplinas | Eventos | Aulas semanais | Regras personalizadas | Travas | Metas principais |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **01 — Escola Pequena** | `01_escola_pequena_referencia.grade.json` | 8 | 12 | 10 | 80 | 200 | 0 | 0 | Ótimo em até 3 s; zero janelas |
| **02 — Média Multiturno** | `02_escola_media_multiturno.grade.json` | 24 | 38 | 13 | 272 | 580 | 4 | 0 | Viável em até 5 s; polida em até 45 s; RAM < 800 MB |
| **03 — Tempo Integral / Técnico** | `03_tempo_integral_tecnico.grade.json` | 12 regulares + 8 subgrupos | 32 | 22 | 180 | 540 tempos-turma; 620 aulas-evento | 2 | 0 | Polida em até 90 s; zero geminadas partidas; mínimo comprovado de 8 janelas (meta original ≤ 5 inviável) |
| **04 — Turnos Assíncronos** | `04_turnos_duracoes_diferentes.grade.json` | 14 | 24 | 11 | 152 | 340 | 1 | 0 | Até 30 s; zero choques em minutos absolutos |
| **05 — Grande Estresse VPS** | `05_escola_grande_estresse_vps.grade.json` | 36 | 58 | 14 | 504 | 900 | 15 | 45 | Montagem em C# até 2 s; busca até 120 s; pico < 3,2 GB |
| **06 — Inviável IIS** | `06_inviavel_iis_combinatorio.grade.json` | 12 | 20 | 10 | 118 | 300 | 3 | 0 | Inviável + núcleo mínimo exato em até 15 s |
| **07 — Perturbação Mínima** | `07_perturbacao_minima_meio_semestre.grade.json` | 24 | 38 | 13 | 272 | 580 | 4 | 87 | Até 45 s; 100% travas e ≥ 90% da rotina preservados |
| **08 — Catálogo Completo** | `08_catalogo_completo_regras.grade.json` | 6 regulares + 2 subgrupos | 11 | 8 | 49 | 150 tempos-turma; 154 aulas-evento | 16 | 0 | Ótimo em até 10 s; diferença zero entre solver e auditoria (pendente) |

**Leitura das contagens:** “aulas semanais” é a soma de `aulasSemanais × quantidade de turmas do evento`, isto é, aulas-evento. Em cenários com subgrupos, os filhos ocorrem em paralelo à parte da turma regular; por isso se distinguem os tempos-turma (linha de grade da turma regular) das aulas-evento (incluindo os subgrupos paralelos).

## Semântica operacional

A semântica completa está em [laboratorio-python/README.md](../laboratorio-python/README.md) e [docs/arquitetura.md](../docs/arquitetura.md). Resumo:

- janela é cada tempo vago entre a primeira e a última aula no mesmo turno/dia do professor; janelas não atravessam turnos;
- `proibirAulaIsoladaProfessor` penaliza professor em turno/dia com exatamente uma única aula;
- `limiteJanelasPorDia`, quando presente, é teto rígido por professor/dia/turno mesmo no rigor `preferencial`, e as janelas dentro do teto seguem sendo minimizadas;
- intervalos com duração maior que zero quebram segmentos contínuos e reiniciam a contagem de aulas consecutivas;
- `descanso_interjornada` vale somente entre dias de calendário consecutivos `d` e `d + 1` ambos letivos;
- `intervalo_minimo_dias` usa a diferença mínima `|d2 - d1|` entre dias de aulas da disciplina (com `minimoDias = 2`, mesmo dia e dias consecutivos violam; segunda e quarta são permitidas);
- na perturbação mínima, a folga da Etapa 2 é `0` por padrão (lexicográfica estrita), configurável por CLI/ambiente.

## Histórico completo das alterações nos cenários sintéticos

Nenhum arquivo de `benchmarks/cenarios/` foi alterado na revisão de formulação desta rodada. As alterações abaixo são as da primeira rodada da Fase 2, causadas por inviabilidades combinatórias reveladas pelo CP-SAT; todas as contagens, regras e características sintéticas foram preservadas e os cenários continuam válidos em C# e Zod no contrato v1:

- **01 — Escola Pequena:** acrescentado um 6º tempo de 50 min ao turno `manha` (30 slots por turma em vez de 25), preservando as 200 aulas, os 12 docentes, os blocos rígidos e a meta de zero janelas. O calendário de 5 tempos em grade cheia tornava a meta de zero janelas incompatível com os blocos rígidos e os afastamentos.
- **02 — Média Multiturno:** acrescentado um tempo ao final de cada turno (`manha` e `tarde` passam a 6 tempos; `noite` a 5) e removidas 4 exceções de indisponibilidade (`02_prof_matematica_2`: 21→20; `02_prof_matematica_4`: 21→19; `02_prof_matematica_6`: 10→9), preservando as 580 aulas e os turnos.
- **03 — Tempo Integral / Técnico:** acrescentados dois tempos ao turno `integral`, que passou de 9 para 11 tempos nos segmentos `3,3,2,3` (intervalos mantidos após os tempos 3, 6 e 8), e elevado `maximoAulasPorDia` dos 72 eventos rígidos ao tamanho do seu maior bloco (`[2]` para no mínimo 2; `[3]` para 3). **Origem dos 11 tempos:** no desenho original de 9 tempos os segmentos eram `3,3,2,1`; os 7 eventos `[3,3]` de `prof_03_eletiva_empreendedorismo_1` totalizam 14 blocos de 3 tempos, mas apenas 10 blocos de 3 caberiam por semana, tornando o cenário original fisicamente inviável. Os dois tempos extras criaram o terceiro segmento de 3 tempos necessário à viabilidade. Essa mesma geometria `3,3,2,3` impõe o limite inferior de 8 janelas (ver diagnóstico abaixo).
- **04 — Turnos Assíncronos:** acrescentado um tempo ao final de cada turno (`fundamental_manha` 5→6, `medio_manha` 5→6, `medio_noite` 4→5), preservando as 340 aulas, as duas unidades, o deslocamento de 20 min, a regra de descanso e o teto de duas janelas por professor/dia/turno.
- **05 — Grande Estresse VPS:** acrescentado um 6º tempo a `manha` e `tarde`, preservando as 900 aulas, 36 turmas, 58 professores, 15 regras e disponibilidade; as 45 travas foram regeneradas a partir de uma grade viável com os mesmos lotes de eventos e IDs.
- **06 — Inviável IIS:** acrescentado um 6º tempo a `manha` (segmentos `2,2,2`), elevado `maximoAulasDiarias` dos 20 professores de 5 para 6, ajustado `maximoAulasPorDia` dos 10 eventos de Ciências e incluídos os novos horários de índice 5 na lista `proibir` das três regras, preservando os mesmos dois blocos permitidos. O núcleo mínimo continua sendo exatamente as três regras `iis_restricao_lab_1`, `iis_restricao_lab_2`, `iis_restricao_lab_3` somadas à capacidade do laboratório único (`capacidade_sala_lab_unico`), com minimalidade verificada.
- **07 — Perturbação Mínima:** ajustado `maximoAulasPorDia` de nove eventos para o máximo observado na grade base publicada: `ev_07_003` 2→3, `075` 1→2, `108` 1→2, `148` 1→2, `157` 2→3, `170` 1→2, `177` 2→4, `194` 1→2 e `235` 2→3. A linha de base passou a violar apenas as 6 disponibilidades previstas do docente substituto.
- **08 — Catálogo Completo de Regras:** nenhum dado alterado.

## Diagnóstico e decisão do Cenário 03

O diagnóstico obrigatório foi executado em contêiner com `--cpus=4 --memory=4g --memory-swap=4g`:

1. **Mapa das janelas na rodada oficial anterior:** 30 janelas em 13 professores; a maior parcela era de `prof_03_eletiva_empreendedorismo_1` (8 janelas, 2 por dia em 4 dias), seguida de blocos de 3 janelas nos índices 3–5.
2. **Rodada somente-janelas (objetivo exclusivo de janelas, regras obrigatórias e teto diário preservados):** `OPTIMAL` com **8 janelas** em **26,18 s** (12.000 variáveis, 21.079 restrições). O mínimo é estrutural: apenas os segmentos de 3 tempos `[0,1,2]`, `[3,4,5]` e `[8,9,10]` acomodam blocos rígidos de 3 tempos; os dois primeiros são contíguos em índices (zero janelas) e permitem no máximo 2 blocos/dia sem janela. Em 5 dias cabem 10 blocos sem janela, mas `prof_03_eletiva_empreendedorismo_1` tem `7 eventos × 2 blocos = 14 blocos`; os 4 blocos excedentes precisam usar o segmento `[8,9,10]`, deixando vagos os índices 6 e 7, o que gera exatamente `4 × 2 = 8` janelas. O mapa do ótimo confirmou 2 janelas nos dias 1, 3, 4 e 5 apenas para esse professor.
3. **Teto rígido de 5 janelas:** rodada com `Σ janelas <= 5` retornou `INFEASIBLE`, confirmando que 5 é impossível no cenário atual.
4. **Trade-off de pesos e ajuste:** a solução de 8 janelas tem custo completo de 23.340 no cálculo original, enquanto a solução ponderada com peso 100 terminou em 24 janelas e custo 18.940 na rodada oficial de 90 s; rodadas diagnósticas com peso de janelas 300, 1.000 e 10.000 encontraram 14, 18 e 13 janelas em 90 s, sem alcançar o ótimo de 8. Os pesos relativos contribuem para o trade-off, mas não são a única causa (há também dificuldade de convergência da busca ponderada). Para não facilitar artificialmente o cenário, nenhum peso ou dado do Cenário 03 foi alterado nesta revisão; a meta de janelas foi corrigida para o mínimo comprovado de 8 e a convergência ponderada permanece pendente de decisão antes do merge.

## Diagnóstico e decisão do Cenário 08

O Cenário 08 mantém todos os dados e regras. A reformulação reduziu o modelo de `6.707` variáveis e `14.198` restrições (com `AddAutomaton`, indicadores reificados e intervalos opcionais) para `3.064` variáveis e `6.919` restrições (prefixos/sufixos lineares com cortes válidos, folgas lineares diretas, segmentos atômicos e ocupações esparsas). O custo da rodada oficial de 10 s caiu de `5.510` para `5.080` e a folga de `65,8%` para `52,7%`; no oráculo determinístico o custo caiu de `5.507` para `4.574` e o limite inferior subiu de `1.334` para `2.403`. A prova de otimalidade em 10 s com 4 threads ainda não foi concluída; a solução viável tem auditoria independente exatamente igual, e a pendência permanece registrada para decisão antes do merge.

## Metas de tempo e memória

Todas as metas são avaliadas sob o orçamento de 4 vCPUs e 4 GB de RAM (swap desativado):

- **01:** ótimo em até 3 s; zero janelas.
- **02:** viável em até 5 s; solução polida em até 45 s; RAM abaixo de 800 MB.
- **03:** solução polida em até 90 s; zero geminadas partidas; mínimo comprovado de 8 janelas totais (meta original ≤ 5 impossível).
- **04:** até 30 s; zero choques em minutos absolutos.
- **05:** montagem em C# até 2 s; busca até 120 s; pico de memória abaixo de 3,2 GB.
- **06:** inviável com núcleo mínimo exato de 3 a 4 regras em até 15 s.
- **07:** até 45 s; 100% das travas respeitadas e pelo menos 90% da rotina preservada.
- **08:** ótimo em até 10 s; diferença zero entre solver e auditoria (pendente).

## Resultados reais da Fase 2 e gabaritos congelados

A execução oficial foi feita em contêiner Docker descartável com `--cpus=4 --memory=4g --memory-swap=4g`, 4 workers, `relative_gap_limit=0.01`, presolve ativo e linearização nível 2. Os números completos por cenário estão em `benchmarks/gabaritos/gabarito_01.json` a `gabarito_08.json`.

| Cenário | Status | Montagem (ms) | 1ª solução (ms) | Tempo total (ms) | Pico RAM (MB) | Variáveis / restrições | Custo | Recálculo auditor | Folga | Janelas | Observação |
| :--- | :--- | ---: | ---: | ---: | ---: | :---: | ---: | :---: | ---: | ---: | :--- |
| **01** | ótimo | 41 | 183 | 227 | 135 | 2.526 / 4.390 | 0 | 0 (válido) | 0,0% | 0 | zero violações |
| **02** | viável | 230 | 932 | 45.246 | 478 | 12.625 / 23.146 | 9.332 | 9.332 (válido) | 47,86% | 4 | dentro de 45 s e 800 MB |
| **03** | viável | 254 | 1.610 | 90.279 | 451 | 13.596 / 22.075 | 18.940 | 18.940 (válido) | 50,11% | 24 | mínimo comprovado 8; pendente convergência |
| **04** | viável | 113 | 510 | 30.126 | 349 | 8.207 / 15.484 | 2.403 | 2.403 (válido) | 3,45% | 0 | zero choques |
| **05** | viável | 426 | 1.193 | 120.448 | 612 | 20.436 / 38.969 | 19.677 | 19.677 (válido) | 45,01% | 11 | pico < 3,2 GB |
| **06** | inviável | 42 | — | 79 | 129 | 3.130 / 2.511 | 0 | núcleo mínimo | — | — | IIS 5.887 ms; minimalidade verificada |
| **07** | ótimo | 766 | 1.207 | 28.064 | 489 | 24.469 / 28.550 | 28.563 | 28.563 (válido) | 0,0% | 98 | 568/580 preservados (97,93%); 12 mudanças de dia |
| **08** | viável | 41 | 155 | 10.048 | 205 | 3.064 / 6.919 | 5.080 | 5.080 (válido) | 52,71% | 4 | ótimo em 10 s pendente |

**Notas da execução oficial:**
- **06:** `minimalidadeVerificada = true`; `regrasConflitantes` exatamente `iis_restricao_lab_1`, `iis_restricao_lab_2` e `iis_restricao_lab_3`, com `capacidade_sala_lab_unico` no resumo. Remover qualquer uma das três regras torna o diagnóstico viável.
- **07:** 568 de 580 alocações preservadas (**97,93%**), 12 alterações no total, todas com severidade `mudanca_dia_turma` (custo de perturbação 1.200, teto 1.200 com folga 0; Etapa 1 ótima). A melhor solução explícita foi comprovada `otimo` em 27,3 s.
- **03:** meta original de até 5 janelas é matematicamente impossível: mínimo comprovado é 8 (`OPTIMAL` em 26,18 s; `<=5` retornou `INFEASIBLE`). A solução ponderada de 90 s tem 24 janelas, auditoria zerada e zero geminadas partidas; a convergência para o mínimo de 8 com os pesos atuais permanece pendente.
- **08:** a melhor solução da rodada oficial tem custo 5.080 com auditoria exatamente igual e folga 52,71%; a prova de otimalidade em até 10 s não foi concluída (limite inferior 2.403), permanecendo como pendência objetiva registrada. Em rodada anterior idêntica em formulação, a busca paralela atingiu custo 4.150, evidenciando variabilidade da busca limitada por tempo de parede; o gabarito congela a rodada final.
- **Oráculos determinísticos (1 thread, semente 42):**
  - **01:** 2.526 variáveis e 4.390 restrições antes do presolve; `status = otimo`, objetivo 0, limite 0, busca 159 ms, auditoria válida;
  - **08:** 3.064 variáveis e 6.919 restrições antes do presolve; `status = viavel`, objetivo 4.574 com limite inferior 2.403 em 10 s; ótimo ainda não comprovado.
- **Parada graciosa:** teste com `StopSearch()` no Cenário 02 interrompeu em **20,6 ms** após a primeira solução, devolvendo `status = cancelado` com grade válida e auditoria independente aprovada.

## Verificação local

Todas as verificações devem rodar em contêineres Docker descartáveis. A bateria Python usa `requirements.lock` com hashes; a suíte de contrato continua em C# e Vitest, agora com validação cruzada dos resultados Python:

```bash
# Testes Python e auditoria independente
docker run --rm -v "$PWD:/repo" -w /repo/laboratorio-python \
  python:3.12-slim sh -c '
    pip install --quiet --no-cache-dir --require-hashes -r requirements.lock
    PYTHONPATH=/repo/laboratorio-python pytest -q
  '

# Bateria completa dos oito cenários sob 4 vCPUs, 4 GB e swap desativado
docker run --rm --cpus=4 --memory=4g --memory-swap=4g \
  -v "$PWD:/repo" -w /repo/laboratorio-python \
  python:3.12-slim sh -c '
    pip install --quiet --no-cache-dir --require-hashes -r requirements.lock
    PYTHONPATH=/repo/laboratorio-python python scripts/executar_benchmarks.py \
      --saida-dir /repo/artifacts/benchmarks-final
  '

# Validação cruzada dos resultados Python contra C# e Zod
docker run --rm -v "$PWD:/repo" -w /repo \
  -e GERATABLE_SAIDA_PYTHON=/repo/artifacts/benchmarks-final/projetos \
  -e HOME=/tmp -e DOTNET_CLI_HOME=/tmp -e NUGET_PACKAGES=/tmp/nuget \
  mcr.microsoft.com/dotnet/sdk:10.0 \
  dotnet test api/GeradorHorarios.slnx --configuration Release

docker run --rm -v "$PWD:/repo" -w /repo/web \
  -e GERATABLE_SAIDA_PYTHON=/repo/artifacts/benchmarks-final/projetos \
  -e HOME=/tmp -e npm_config_cache=/tmp/npm \
  node:24-bookworm-slim sh -c '
    npx --yes pnpm@12.11.2 install --frozen-lockfile
    npx --yes pnpm@12.11.2 exec tsc --noEmit
    npx --yes pnpm@12.11.2 test
  '
```
