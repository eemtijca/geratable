## Descrição

Descreva o problema, a solução e o motivo da mudança.

## Issue relacionada

Closes #

## Tipo de mudança

- [ ] Correção de bug
- [ ] Funcionalidade nova
- [ ] Refatoração ou manutenção
- [ ] Documentação
- [ ] Testes ou CI

## Etiquetas

Aplique ao menos uma etiqueta de tipo e uma de área com `gh pr create --label` ou `gh pr edit --add-label`. Pull requests do Dependabot recebem `dependencies` e dispensam as demais.

- Tipo: `bug`, `enhancement`, `documentation`, `dependencies`, `refactor`, `testes`, `ci`, `desempenho` ou `manutencao`
- Área: `area: api`, `area: web`, `area: laboratorio-python`, `area: benchmarks`, `area: infra`, `area: docs` ou `area: governanca`
- Impacto de versão, quando aplicável: `versao: maior`, `versao: menor` ou `versao: correcao`

Aplique as etiquetas obrigatórias por ação humana via `gh`. O classificador automático não redispara o check `validar`, porque o `GITHUB_TOKEN` não gera novos eventos `pull_request`.

## Commits

- [ ] Cada commit é uma mudança lógica completa e revisável, sem trabalho em andamento.
- [ ] O histórico exposto passou por `git rebase -i --autosquash` e está limpo.
- [ ] Todos os commits do assunto estão neste único pull request.
- [ ] O título segue Conventional Commits, no formato `tipo(escopo): descrição`.

## Como validar

Informe os comandos executados em contêineres Docker e, quando aplicável, os passos de interface. Inclua capturas somente com dados sintéticos.

## Riscos e migrações

Descreva riscos, mudanças de contrato, migrações, variáveis de ambiente novas e impactos na VPS. Use "Não se aplica" quando não houver.

## Impacto de versão

Aplique a etiqueta `versao:` correspondente quando o título indicar impacto: `versao: maior` para mudança incompatível, `versao: menor` para funcionalidade nova compatível e `versao: correcao` para correção compatível. Não aplique etiqueta de versão quando o título não tiver impacto de versão.

## Contrato e qualidade

- [ ] A mudança respeita as fronteiras de camadas e os invariantes operacionais documentados em `AGENTS.md`.
- [ ] Se o contrato `.grade.json` mudou, atualizei os cinco pontos de sincronia e validei contra `benchmarks/`.
- [ ] Se o contrato `.grade.json` não mudou, marque esta opção: não se aplica.
- [ ] Mudanças de infraestrutura validaram `docker compose config`, Caddy e o smoke de produção aplicável.

## Uso de IA

Informe se houve apoio de ferramentas de IA e como o resultado foi revisado. A responsabilidade pela mudança é de quem envia. Commits com geração relevante levam o rodapé `Assisted-by: ferramenta:modelo`.

## Checklist

- [ ] Abri o pull request somente com o trabalho finalizado.
- [ ] Se precisei mexer depois da abertura, converti para rascunho com `gh pr ready --undo` e só marquei como pronto com tudo verde.
- [ ] Segui o padrão de branches e commits do [CONTRIBUTING.md](../CONTRIBUTING.md).
- [ ] Revisei o próprio diff antes de pedir revisão.
- [ ] Executei as validações aplicáveis exclusivamente em contêineres Docker.
- [ ] Atualizei a documentação correspondente e o `CHANGELOG.md`.
- [ ] Não incluí segredos, credenciais nem dados reais de escolas, turmas, professores ou estudantes.
- [ ] Não versionei `.env` nem arquivos locais de ambiente ou certificados.
