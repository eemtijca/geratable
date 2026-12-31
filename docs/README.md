# Documentação

Esta pasta reúne a documentação técnica e operacional do GeraTable. O produto está completo e pronto para produção, com frontend Local-First/PWA, API stateless, trabalhador com motor CP-SAT, laboratório Python, benchmarks congelados e infraestrutura Docker/Caddy.

- [Implantação e operação](implantacao.md): arquitetura de produção, presets portáteis de recursos, dois modos de Caddy (contêiner e systemd do host), TLS/HSTS, CSP sincronizada, operação, atualização, rollback e os 25 controles de segurança consolidados.
- [Arquitetura](arquitetura.md): visão geral Local-First, fronteiras de camadas, contrato `.grade.json`, motor CP-SAT, API/SSE/Redis, frontend, exportação/PWA, infraestrutura e CI.
- [Contrato `.grade.json` v1](contrato-grade-json.md): campos, enums, integridade, regras, semântica operacional e sincronia entre Zod, C# e Python.
- [Contrato HTTP, SSE e Redis](contrato-api-sse-redis.md): rotas da `ApiWeb`, eventos SSE, `Last-Event-ID`, snapshot mobile, topologia e TTL de chaves Redis, fluxo sem disco do trabalhador, watchdog e configuração de ambiente.
- [Identidade visual e UX](identidade-visual-e-ux.md): identidade `#008241`, Public Sans local, tokens, contraste auditado, diretrizes anti-*AI slop*, regras de texto da interface, grade, regras, Central de Exportação, PWA e CSP estrita.
- [Benchmarks sintéticos](../benchmarks/README.md): oito cenários, contagens, metas, resultados Python, port C# verificado, gabaritos congelados e validação de produção.
- [Laboratório Python](../laboratorio-python/README.md): módulos, auditor independente, scripts de benchmark e testes.
- [README do projeto](../README.md): visão geral, funcionalidades, stack, desenvolvimento com Docker e validação.
- [Segurança](../SECURITY.md), [contribuição](../CONTRIBUTING.md) e [governança para agentes](../AGENTS.md).
