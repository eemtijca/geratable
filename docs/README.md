# Documentação do GeraTable

Esta pasta reúne a documentação técnica humana do GeraTable. Na Fase 0 foram estabelecidos os documentos arquiteturais iniciais; guias operacionais específicos de cada camada serão adicionados nas fases correspondentes.

## Documentos disponíveis

- [Arquitetura](arquitetura.md): decisões arquiteturais, quatro pilares funcionais, fluxo Local-First com SSE, stack, estratégia de port Python para C# e orçamento da VPS compartilhada.
- [Contrato `.grade.json` v1](contrato-grade-json.md): visão humana inicial do contrato portátil, seções, tempo híbrido, diretrizes globais, templates polimórficos, diagnóstico IIS, perturbação mínima e `RequisicaoOtimizacao`.
- [Implantação na VPS](implantacao-vps.md): premissas de deploy na VPS compartilhada, isolamento de contêineres, proxy reverso com SSE sem buffering, proteção antiabuso, configuração da Fase 4 e observabilidade Zero-PII.
- [Contrato HTTP, SSE e Redis](contrato-api-sse-redis.md): rotas da `ApiWeb`, eventos SSE, `Last-Event-ID`, snapshot mobile, topologia e TTL de chaves Redis, fluxo sem disco do trabalhador, watchdog e configuração de ambiente da Fase 4.
- [Benchmarks sintéticos](../benchmarks/README.md): cenários, contagens, metas, ajustes pós-CP-SAT, resultados Python, comparativo Python × C# e gabaritos congelados das Fases 2 e 3.
- [Laboratório Python](../laboratorio-python/README.md): contrato Python puro, nove módulos CP-SAT, auditor independente, semântica operacional e comandos em contêineres.
- [Arquitetura](arquitetura.md#port-c-verificado-auditor-independente-e-motorcli-fase-3): port C# do motor, auditor independente, protocolo NDJSON e contrato de parada graciosa do `MotorCli`.
- [Identidade visual e UX](identidade-visual-e-ux.md): pesquisa de Modern Web Guidance, Base UI, WCAG 2.2 AA, anti-*AI slop*, tokens de `#008241`, contraste auditado, tipografia local e padrões de ergonomia das Fases 5, 6 e 7 (grade, Pick & Place, Rule Builder, SSE, IIS, Central de Exportação, P&B, ícones PWA e modo offline).

## Documentos de governança na raiz

- [README](../README.md)
- [Como contribuir](../CONTRIBUTING.md)
- [Guia para agentes](../AGENTS.md)
- [Segurança](../SECURITY.md)
- [Código de Conduta](../CODE_OF_CONDUCT.md)
- [Changelog](../CHANGELOG.md)
- [Licença](../LICENSE)

A especificação executiva local de referência não é versionada e não deve ser adicionada a esta pasta.
