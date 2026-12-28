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

### Alterado

- `docs/contrato-grade-json.md` passou a espelhar exatamente todos os campos, enums, faixas, templates e saídas implementados na Fase 1.
- Script de higiene ajustado para aceitar nomes idiomáticos .NET em `api/` e arquivos TypeScript em camelCase/PascalCase em `web/src/`, além de `README.md` em subdiretórios.
- `docs/implantacao-vps.md` explicitou o limite de profundidade JSON de 16 níveis, alinhado ao contrato e ao `System.Text.Json`.
