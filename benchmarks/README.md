# Benchmarks sintéticos e gabaritos congelados — Fases 1 e 2

Esta pasta contém oito cenários sintéticos completos no formato `.grade.json` v1 em `benchmarks/cenarios/` e os gabaritos congelados da Fase 2 em `benchmarks/gabaritos/`. Todos os nomes de escolas, turmas, professores e disciplinas são fictícios; nenhum dado real de pessoas ou escolas é utilizado.

Os cenários são consumidos pelos testes de contrato em C# (`api/tests/Contratos.Testes/`), em TypeScript/Zod (`web/src/testes/`) e no laboratório Python (`laboratorio-python/testes/`). Todos passam por validação estrita de esquema, integridade referencial e round-trip. O laboratório Python executa o motor CP-SAT, o auditor independente e a validação cruzada dos `ResultadoOtimizacao` contra C# e Zod.

## Visão geral

| Cenário | Arquivo | Turmas | Professores | Disciplinas | Eventos | Aulas semanais | Regras personalizadas | Travas | Metas principais |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **01 — Escola Pequena** | `01_escola_pequena_referencia.grade.json` | 8 | 12 | 10 | 80 | 200 | 0 | 0 | Ótimo em até 3 s; zero janelas |
| **02 — Média Multiturno** | `02_escola_media_multiturno.grade.json` | 24 | 38 | 13 | 272 | 580 | 4 | 0 | Viável em até 5 s; polida em até 45 s; RAM < 800 MB |
| **03 — Tempo Integral / Técnico** | `03_tempo_integral_tecnico.grade.json` | 12 regulares + 8 subgrupos | 32 | 22 | 180 | 540 tempos-turma; 620 aulas-evento | 2 | 0 | Polida em até 90 s; zero geminadas partidas; até 5 janelas totais |
| **04 — Turnos Assíncronos** | `04_turnos_duracoes_diferentes.grade.json` | 14 | 24 | 11 | 152 | 340 | 1 | 0 | Até 30 s; zero choques em minutos absolutos |
| **05 — Grande Estresse VPS** | `05_escola_grande_estresse_vps.grade.json` | 36 | 58 | 14 | 504 | 900 | 15 | 45 | Montagem em C# até 2 s; busca até 120 s; pico < 3,2 GB |
| **06 — Inviável IIS** | `06_inviavel_iis_combinatorio.grade.json` | 12 | 20 | 10 | 118 | 300 | 3 | 0 | Inviável + núcleo mínimo exato em até 15 s |
| **07 — Perturbação Mínima** | `07_perturbacao_minima_meio_semestre.grade.json` | 24 | 38 | 13 | 272 | 580 | 4 | 87 | Até 45 s; 100% travas e ≥ 90% da rotina preservados |
| **08 — Catálogo Completo** | `08_catalogo_completo_regras.grade.json` | 6 regulares + 2 subgrupos | 11 | 8 | 49 | 150 tempos-turma; 154 aulas-evento | 16 | 0 | Ótimo em até 10 s; diferença zero entre solver e auditoria |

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

## Ajustes sintéticos após a execução real do CP-SAT

A auditoria da Fase 1 era aritmética e discreta; a execução real do CP-SAT revelou inviabilidades combinatórias não percebidas. Seguindo a regra de não enfraquecer o motor, os cenários foram ajustados minimamente e todos continuam válidos em C# e Zod nos campos, enums e invariantes do contrato v1:

- **01 — Escola Pequena:** acrescentado um 6º tempo de 50 min ao turno `manha` (30 slots por turma em vez de 25), preservando as 200 aulas, os 8 docentes, os blocos rígidos e a meta de zero janelas. O calendário de 5 tempos em grade cheia tornava a meta de zero janelas incompatível com os blocos rígidos e os 44 afastamentos.
- **02 — Média Multiturno:** acrescentado um tempo ao final de cada turno (`manha` e `tarde` passam a 6 tempos; `noite` a 5) e removidas 4 exceções de indisponibilidade: duas de `02_prof_matematica_4` em turnos em que atua e as exceções de `02_prof_matematica_2` e `02_prof_matematica_6` em `dia=1, noite, indiceTempo=3`. As 580 aulas, os turnos e as 490 exceções originais permanecem representados, agora sem déficit de docentes elegíveis.
- **03 — Tempo Integral / Técnico:** acrescentados dois tempos ao turno `integral`, que passa a 11 tempos em segmentos `3,3,2,3` (intervalos mantidos após os tempos 3, 6 e 8), e elevado `maximoAulasPorDia` dos eventos rígidos para pelo menos o tamanho do maior bloco (`[2]` de 1 para 2; `[3]` de 1 para 3). Sem isso, blocos rígidos não podiam preencher todos os 45 tempos semanais das turmas integrais nem caber nos limites diários.
- **04 — Turnos Assíncronos:** acrescentado um tempo ao final de cada turno (`fundamental_manha` e `medio_manha` com 6 tempos; `medio_noite` com 5), preservando as 340 aulas, as duas unidades, o deslocamento de 20 min, a regra de descanso e o teto de duas janelas por professor/dia/turno. A grade cheia com tempos de durações diferentes e o teto rígido de janelas eram incompatíveis.
- **05 — Grande Estresse VPS:** acrescentado um 6º tempo a `manha` e `tarde`, preservando as 900 aulas, 36 turmas, 58 professores, 15 regras e disponibilidade. As 45 travas foram regeneradas a partir de uma grade viável com os mesmos lotes de eventos e IDs, pois as travas aleatórias originais violavam limites diários/estruturais e não admitiam grade viável.
- **06 — Inviável IIS:** acrescentado um 6º tempo a `manha` (segmentos `2,2,2`), incluídos os novos horários de índice 5 na lista `proibir` das três regras para preservar os mesmos dois blocos permitidos, elevado `maximoAulasPorDia` dos blocos rígidos de 1 para 2 e elevado `maximoAulasDiarias` dos professores de 5 para 6. O núcleo mínimo continua sendo exatamente as três regras `iis_restricao_lab_1`, `iis_restricao_lab_2` e `iis_restricao_lab_3` somadas à capacidade do laboratório único (`lab_unico`), agora sem conflitos estruturais paralelos, com minimalidade verificada.
- **07 — Perturbação Mínima:** ajustado `maximoAulasPorDia` de nove eventos para o máximo observado na própria grade base publicada (`ev_07_003`, `075`, `108`, `148`, `157`, `170`, `177`, `194` e `235`). Assim a linha de base só viola as 6 disponibilidades previstas do docente substituto, e a perturbação mínima encontra o reparo sem deslocar dezenas de aulas alheias.
- **08 — Catálogo Completo de Regras:** dados do cenário preservados; a execução real registra solução viável com auditoria zerada em 10 s, mas a comprovação de ótimo fica pendente de mais tempo de busca (ver resultados abaixo).

## Metas de tempo e memória

Todas as metas são avaliadas sob o orçamento de 4 vCPUs e 4 GB de RAM (swap desativado):

- **01:** ótimo em até 3 s; zero janelas.
- **02:** viável em até 5 s; solução polida em até 45 s; RAM abaixo de 800 MB.
- **03:** solução polida em até 90 s; zero geminadas partidas; até 5 janelas totais.
- **04:** até 30 s; zero choques em minutos absolutos.
- **05:** montagem em C# até 2 s; busca até 120 s; pico de memória abaixo de 3,2 GB.
- **06:** inviável com núcleo mínimo exato de 3 a 4 regras em até 15 s.
- **07:** até 45 s; 100% das travas respeitadas e pelo menos 90% da rotina preservada.
- **08:** ótimo em até 10 s; diferença zero entre solver e auditoria.

## Resultados reais da Fase 2 e gabaritos congelados

A execução oficial foi feita em contêiner Docker descartável com `--cpus=4 --memory=4g --memory-swap=4g`, 4 workers, `relative_gap_limit=0.01`, presolve ativo e linearização nível 2. Os números completos por cenário estão em `benchmarks/gabaritos/gabarito_01.json` a `gabarito_08.json`.

| Cenário | Status | Montagem (ms) | 1ª solução (ms) | Busca (ms) | Pico RAM (MB) | Variáveis / restrições | Custo | Janelas | Auditoria |
| :--- | :--- | ---: | ---: | ---: | ---: | :---: | ---: | ---: | :---: |
| **01** | ótimo | 37 | 529 | 541 | 198 | 4.373 / 7.647 | 0 | 0 | válida |
| **02** | viável | 279 | 1.655 | 45.074 | 762 | 28.785 / 56.109 | 12.089 | 8 | válida |
| **03** | viável | 270 | 3.024 | 90.050 | 754 | 26.382 / 45.249 | 20.950 | 30 | válida |
| **04** | viável | 159 | 3.921 | 30.023 | 497 | 17.712 / 35.147 | 3.647 | 0 | válida |
| **05** | viável | 470 | 7.473 | 120.054 | 993 | 38.968 / 73.583 | 23.348 | 16 | válida |
| **06** | inviável | 63 | — | 96 | 150 | 7.513 / 13.124 | 0 | — | núcleo mínimo validado |
| **07** | viável | 890 | 2.001 | 44.567 | 863 | 38.061 / 55.756 | 28.563 | 98 | válida |
| **08** | viável (ótimo não comprovado em 10 s) | 57 | 416 | 10.009 | 287 | 6.707 / 14.198 | 5.510 | 4 | válida |

**Notas da execução oficial:**
- **06:** `minimalidadeVerificada = true`, tempo de IIS 6.162 ms; `regrasConflitantes` exatamente `iis_restricao_lab_1`, `iis_restricao_lab_2` e `iis_restricao_lab_3`, com explicação da capacidade do laboratório único (`capacidade_sala_lab_unico`) no resumo. Remover qualquer uma das três regras torna o diagnóstico viável.
- **07:** 568 de 580 alocações preservadas (**97,93%**), 12 alterações no total, todas com severidade `mudanca_dia_turma` (custo de perturbação 1.200, teto 1.200 com folga 0; Etapa 1 ótima).
- **03:** a meta original de até 5 janelas totais não foi atingida na rodada de 90 s (30 janelas; nenhuma violação obrigatória e zero blocos rígidos partidos).
- **08:** a melhor solução da rodada oficial tem custo 5.510 com auditoria exatamente igual; a prova de otimalidade em até 10 s não foi concluída pelo CP-SAT (limite inferior 2.780 na última verificação), portanto a meta de “ótimo em até 10 s” permanece como pendência objetiva registrada para revisão.
- **Oráculos determinísticos (1 thread, semente 42):**
  - **01:** 4.373 variáveis e 7.647 restrições antes do presolve; `status = otimo`, objetivo 0, auditoria válida, com dica inicial viável obtida em busca paralela para acelerar a prova;
  - **08:** 6.707 variáveis e 14.198 restrições antes do presolve; `status = viavel`, objetivo 5.507 com limite inferior 1.334 em 10 s; ótimo ainda não comprovado.
- **Parada graciosa:** teste com `StopSearch()` no Cenário 02 interrompeu em **65,4 ms** após a primeira solução, devolvendo `status = cancelado` com grade válida e auditoria independente aprovada.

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
      --saida-dir /repo/artifacts/benchmarks-oficial
  '

# Validação cruzada dos resultados Python contra C# e Zod
docker run --rm -v "$PWD:/repo" -w /repo \
  -e GERATABLE_SAIDA_PYTHON=/repo/artifacts/benchmarks-oficial/projetos \
  -e HOME=/tmp -e DOTNET_CLI_HOME=/tmp -e NUGET_PACKAGES=/tmp/nuget \
  mcr.microsoft.com/dotnet/sdk:10.0 \
  dotnet test api/GeradorHorarios.slnx --configuration Release

docker run --rm -v "$PWD:/repo" -w /repo/web \
  -e GERATABLE_SAIDA_PYTHON=/repo/artifacts/benchmarks-oficial/projetos \
  -e HOME=/tmp -e npm_config_cache=/tmp/npm \
  node:24-bookworm-slim sh -c '
    npx --yes pnpm@12.11.2 install --frozen-lockfile
    npx --yes pnpm@12.11.2 exec tsc --noEmit
    npx --yes pnpm@12.11.2 test
  '
```
