# Changelog

Todas as mudanças relevantes do GeraTable são registradas neste arquivo. O formato segue Keep a Changelog e o versionamento semântico será aplicado a partir da primeira versão publicada.

## [Não lançado]

### Adicionado

- Fase 0 com governança alinhada à `eemtijca`, documentação arquitetural inicial, estrutura do monorepo, validação estrutural em CI, catálogo de etiquetas e workflows base.
- Guia `AGENTS.md` com invariantes operacionais, fronteiras de camadas, sincronia do contrato `.grade.json` e roteiro sequencial das Fases 0 a 8.
- Documentos `docs/arquitetura.md`, `docs/contrato-grade-json.md` e `docs/implantacao-vps.md`.
- Fase 1 com contrato `.grade.json` v1 implementado em C# (`System.Text.Json` estrito, polimorfismo e validador) e em TypeScript/Zod (esquemas, integridade, migração versionada e projeção de `RequisicaoOtimizacao`).
- Oito cenários sintéticos em `benchmarks/cenarios/`, documentados em `benchmarks/README.md`, incluindo o núcleo combinatório do Cenário 06 e a perturbação mínima do Cenário 07.
- Suítes de contrato em `api/tests/Contratos.Testes/` e `web/src/testes/`, com verificação cruzada dos JSONs reemitidos pelo C# contra o Zod.
- Workflow `contratos.yml` com os checks `Contratos .NET` e `Contratos Web`, além de monitoramento Dependabot para NuGet e npm/pnpm.
- Fase 2 com o laboratório de pesquisa operacional pura em `laboratorio-python/`: camada `contrato/` sem OR-Tools, nove módulos do motor CP-SAT (`PreProcessador`, `ConstrutorModelo`, `RestricoesGeminadas`, `AutomatoJanelas`, `CompiladorRegras`, `QuebraSimetria`, `OtimizadorPerturbacao`, `DiagnosticoIis` e `PosProcessador`), auditor independente sem importar OR-Tools, scripts de benchmark e suíte `pytest`.
- Ambiente Python reproduzível com Python 3.12, OR-Tools `9.15.6755`, `pytest` `9.2.0`, `requirements.txt` e `requirements.lock` com hashes.
- Oito gabaritos congelados em `benchmarks/gabaritos/`, com contagens estruturais, métricas de referência, metas, margens de aprovação, núcleo IIS do Cenário 06, perturbação do Cenário 07 e oráculos determinísticos dos Cenários 01 e 08.
- Workflow `laboratorio-python.yml` com o check `Laboratorio Python`, validação cruzada dos resultados Python contra C# e Zod e bateria pesada opcional dos oito benchmarks por `workflow_dispatch`.
- Monitoramento Dependabot para o ecossistema `pip` em `/laboratorio-python`.
- Fase 3 com o port verificado do motor CP-SAT em C#: biblioteca pura `api/src/MotorOtimizacao/` com os nove módulos homônimos, pacote `Google.OrTools` fixado em `9.15.6755` (mesma versão do laboratório Python), executável descartável `api/src/MotorCli/` com protocolo NDJSON e parada graciosa, auditor independente sem OR-Tools em `api/tests/MotorOtimizacao.Testes/Auditoria/` e suíte `MotorOtimizacao.Testes` com testes unitários, negativos, IIS, perturbação, protocolo, parada de subprocesso e paridade contra os gabaritos Python.
- Workflow `motor-dotnet.yml` com o check `Motor .NET`, validação cruzada dos resultados reais do `MotorCli` contra o Zod estrito em `web/` e bateria completa opcional dos oito benchmarks em C# por `workflow_dispatch`.
- Fase 4 com a `ApiWeb` Minimal API stateless (`POST /api/otimizacoes`, SSE nativo com `Last-Event-ID`, snapshot mobile, parada graciosa, saúde e métricas restritas), validação de 2 MB/profundidade/tetos semânticos, sobrescrita de tempo e threads, rate limit por IP, CORS restrito, proxy confiável e logs Zero-PII.
- Camada Redis 100% volátil com TTL máximo de 15 minutos em todas as chaves, scripts Lua atômicos para fila FIFO/trava por IP/teto global/cancelamento/finalização, histórico ordenado por Stream por job, Pub/Sub para SSE, remoção imediata do payload de entrada no término e travas de IP/job ativo com TTL defensivo.
- `TrabalhadorOtimizacao` serial com `MotorCli` exclusivamente por `stdin`/`stdout` sem disco (`--resultado-no-evento`), leitura concorrente de pipes, `SIGTERM` para parada graciosa, watchdog que mata a árvore do processo e devolve a fila ao próximo job.
- Suíte `ApiWeb.Testes` com Redis 7 efêmero, `MotorCli` real, fluxos E2E dos Cenários 01 e 06, Cenário 05 com requisição/resultado acima de 64 KB sem deadlock de pipes, concorrência de 3 jobs, reconexão SSE, parada graciosa em 107 ms, watchdog, cancelamento na fila, bateria anti-abuso, Zero-PII automatizado, ausência de arquivos e RSS da `ApiWeb` em 80,59 MB em repouso e 97,92 MB sob 3 streams SSE.
- Workflow `api-dotnet.yml` com o check `Api .NET`, Redis 7 sem persistência em RAM e execução das suítes `Contratos.Testes`, `MotorOtimizacao.Testes` e `ApiWeb.Testes`; workflows de contratos e laboratório passam a apontar explicitamente para `Contratos.Testes`.

### Alterado

- `docs/contrato-grade-json.md` passou a espelhar exatamente todos os campos, enums, faixas, templates e saídas implementados na Fase 1, com a semântica operacional das regras documentada após a Fase 2.
- Script de higiene ajustado para aceitar nomes idiomáticos .NET em `api/` e arquivos TypeScript em camelCase/PascalCase em `web/src/`, além de `README.md` em subdiretórios; a Fase 2 adiciona a exigência de `laboratorio-python/contrato/`, manifesto/lockfile, workflow do laboratório e gabaritos JSON.
- `docs/implantacao-vps.md` explicitou o limite de profundidade JSON de 16 níveis, alinhado ao contrato e ao `System.Text.Json`.
- Gatilhos `push` de `higiene.yml` e `contratos.yml` restritos à branch `main`, mantendo `pull_request` e `workflow_dispatch`.
- Semânticas operacionais registradas em `laboratorio-python/README.md` e `docs/arquitetura.md`: janelas por tempo vago dentro de cada turno/dia, aula isolada como turno/dia com exatamente uma aula, teto rígido de `limiteJanelasPorDia` mesmo no rigor preferencial, intervalos quebrando segmentos consecutivos, descanso apenas entre dias de calendário consecutivos e `intervalo_minimo_dias` como diferença mínima `|d2 - d1|`.
- Cenários sintéticos ajustados minimamente após execução real do CP-SAT (detalhados em `benchmarks/README.md`): capacidade de calendário em 01/02/03/04/05/06, limites diários/faixas inviáveis em 03/06/07 e travas do Cenário 05 regeneradas a partir de uma grade viável.
- `docs/README.md`, `README.md`, `AGENTS.md` e `CONTRIBUTING.md` atualizados para a Fase 2 e para o novo check do laboratório Python.
- Revisão de formulação SOTA da Fase 2: `AutomatoJanelas` passou a usar identidade linear exata de prefixos/sufixos com cortes válidos de não negatividade por posição, substituindo o `AddAutomaton`; regras preferenciais usam folgas lineares diretas e indicadores mínimos com avaliadores exatos para soluções parciais; ocupações e presenças foram reaproveitadas; sobreposição de professores e recursos virou desigualdades lineares por segmento atômico; cortes de turmas completas, complementariedade pai/subgrupo, capacidade efetiva de professores e blocos rígidos reforçaram a relaxação. O Cenário 08 caiu de 6.707 variáveis e 14.198 restrições para 3.064 variáveis e 6.919 restrições.
- Workflow `Etiquetas` corrigido sem alterar o padrão de segurança: uma política de Actions de repositório restrita a `.github/workflows/etiquetas.yml` libera `pull_request_target` em repositório público, mantendo ausência de checkout do PR, ações fixadas por SHA e permissões mínimas; o workflow passou a iniciar e concluir com sucesso no PR #3.
- Diagnóstico do Cenário 03 registrou que o mínimo matemático de janelas no cenário atual é 8 (com teto de 5 inviável) e documentou a origem dos 11 tempos do turno integral na primeira rodada da Fase 2; os pesos relativos e a convergência foram analisados sem alterar o cenário de forma artificial.
- Fase 3 adicionou os projetos `MotorOtimizacao`, `MotorCli` e `MotorOtimizacao.Testes` à solução .NET 10, documentou o contrato NDJSON e a parada graciosa do `MotorCli` em `docs/arquitetura.md`, atualizou o comparativo Python × C# em `benchmarks/README.md` e incorporou o contexto `Laboratorio Python` ao ruleset `Qualidade` após o merge da Fase 2.
- Fase 4 adicionou `ApiWeb`, `TrabalhadorOtimizacao` e `ApiWeb.Testes` à solução .NET 10, fixou `StackExchange.Redis` em 3.6.0, documentou o contrato HTTP/SSE/Redis em `docs/contrato-api-sse-redis.md`, atualizou `docs/arquitetura.md`, `docs/implantacao-vps.md`, `README.md` e `AGENTS.md`, e incorporou `Motor .NET` ao ruleset `Qualidade` (6 contextos; `Api .NET` permanece pendente do merge da Fase 4).
