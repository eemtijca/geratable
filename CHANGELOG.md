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

### Alterado

- `docs/contrato-grade-json.md` passou a espelhar exatamente todos os campos, enums, faixas, templates e saídas implementados na Fase 1, com a semântica operacional das regras documentada após a Fase 2.
- Script de higiene ajustado para aceitar nomes idiomáticos .NET em `api/` e arquivos TypeScript em camelCase/PascalCase em `web/src/`, além de `README.md` em subdiretórios; a Fase 2 adiciona a exigência de `laboratorio-python/contrato/`, manifesto/lockfile, workflow do laboratório e gabaritos JSON.
- `docs/implantacao-vps.md` explicitou o limite de profundidade JSON de 16 níveis, alinhado ao contrato e ao `System.Text.Json`.
- Gatilhos `push` de `higiene.yml` e `contratos.yml` restritos à branch `main`, mantendo `pull_request` e `workflow_dispatch`.
- Semânticas operacionais registradas em `laboratorio-python/README.md` e `docs/arquitetura.md`: janelas por tempo vago dentro de cada turno/dia, aula isolada como turno/dia com exatamente uma aula, teto rígido de `limiteJanelasPorDia` mesmo no rigor preferencial, intervalos quebrando segmentos consecutivos, descanso apenas entre dias de calendário consecutivos e `intervalo_minimo_dias` como diferença mínima `|d2 - d1|`.
- Cenários sintéticos ajustados minimamente após execução real do CP-SAT (detalhados em `benchmarks/README.md`): capacidade de calendário em 01/02/03/04/05/06, limites diários/faixas inviáveis em 03/06/07 e travas do Cenário 05 regeneradas a partir de uma grade viável.
- `docs/README.md`, `README.md`, `AGENTS.md` e `CONTRIBUTING.md` atualizados para a Fase 2 e para o novo check do laboratório Python.
