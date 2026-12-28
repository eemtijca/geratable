# Segurança

Reporte vulnerabilidades pelo GitHub, em security advisory privado. Nunca abra issue pública com dados sensíveis e nunca inclua dados reais de escolas, turmas, professores ou estudantes.

## Como reportar

Use o canal privado em [Security Advisories](https://github.com/eemtijca/geratable/security/advisories/new) e inclua, quando possível:

- descrição do problema e impacto potencial;
- passos para reproduzir, com o menor exemplo possível;
- versão ou commit afetado;
- sugestão de correção, se houver.

O retorno é feito pelo próprio canal do GitHub. Vulnerabilidades confirmadas são corrigidas antes da divulgação pública.

## Compromissos de segurança do projeto

O GeraTable é Local-First: não possui contas de usuário nem banco de dados persistente no servidor. Os dados escolares permanecem no dispositivo e no arquivo `.grade.json`; o servidor recebe apenas o recorte temporário necessário à otimização e usa Redis exclusivamente em memória, com TTL máximo de 15 minutos.

Os controles implementados incluem:

- HTTPS com HSTS e redirecionamento HTTP → HTTPS; CORS restrito às origens explícitas configuradas; CSP estrita sem `unsafe-inline`/`unsafe-eval`, com hashes SHA-256 gerados no build e sincronizados entre o Caddy em contêiner e o Caddy do systemd; `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options` e `Permissions-Policy` no proxy;
- Redis e trabalhador isolados em rede Docker privada, sem portas públicas, com Redis sem RDB/AOF/volume, senha obrigatória, `maxmemory 200mb` e `allkeys-lru`;
- limite de 2 MB no proxy e na API, profundidade JSON 16, limites de textos/coleções e tetos semânticos antes da fila (60 turmas, 150 professores, 6 turnos, 15 tempos por turno, 1.500 eventos e 100 regras);
- sobrescrita obrigatória de tempo máximo (180 s) e threads (4) no servidor;
- rate limit por IP (3 criações/10 min), limite de um job ativo ou enfileirado por IP, teto global de 10 jobs pendentes, token efêmero de 128 bits apenas em cabeçalho, rejeição de token em query string e `X-Forwarded-For` sobrescrito pelo Caddy;
- trabalhador com limites parametrizáveis no `.env` (padrão 4 vCPUs / 4 GB), prioridade baixa de CPU (`cpu_shares`), swap desativado, `ulimits.core: 0`, usuário não root, sistema de arquivos somente leitura, `cap_drop: [ALL]` e `no-new-privileges`;
- `MotorCli` descartável com watchdog que encerra a árvore do processo 15 s após o limite interno e devolve a memória nativa ao Linux;
- observabilidade Zero-PII: logs estruturados com lista fechada de campos técnicos, sem nomes, payloads, tokens ou IP em texto claro (inclusive no proxy), hash de IP com sal rotacionado diariamente em memória, métricas acessíveis apenas pela rede interna e bloqueadas externamente (`/metricas` → 404), e rotação rígida de logs Docker (`json-file`, `10m` × `3`);
- páginas detalhadas de erro e core dumps desabilitados em produção, respostas de erro genéricas sem stack trace e `Server` removido pelo Caddy.

Os detalhes operacionais e os 25 controles consolidados estão em [docs/implantacao.md](docs/implantacao.md) e [docs/arquitetura.md](docs/arquitetura.md). As validações reproduzíveis estão em `infra/scripts/` (`auditar-endurecimento.sh`, `smoke-producao.sh`, `ensaiar-producao.sh`, `validar-caddy-host.sh`, `executar-e2e-producao.sh`) e no workflow `Infra Docker`.

## Escopo

O projeto mantém código de produção completo para frontend, API, trabalhador, motor, laboratório Python, contratos, benchmarks, infraestrutura Docker/Caddy e validação contínua. Qualquer alteração deve preservar os controles acima e ser validada em contêineres Docker.

## Fora de escopo

- engenharia social e ataques físicos;
- negação de serviço volumétrica contra a infraestrutura de hospedagem;
- vulnerabilidades em dependências já corrigidas em versões posteriores.
