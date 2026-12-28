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

O GeraTable é Local-First: não possui contas de usuário nem banco de dados persistente no servidor. Os dados escolares permanecem no dispositivo e no arquivo `.grade.json`, e o servidor recebe apenas o recorte temporário necessário à otimização.

Os controles obrigatórios incluem:

- HTTPS com HSTS, CORS restrito ao domínio oficial e CSP enxuta nos arquivos estáticos;
- Redis e trabalhador isolados em rede Docker privada, sem portas públicas, com Redis exclusivamente em memória e TTL máximo de 15 minutos;
- limite de 2 MB no proxy e na API, profundidade JSON e tamanhos de texto limitados;
- tetos semânticos antes da fila e sobrescrita obrigatória de tempo máximo (180 s) e threads (4) no servidor;
- rate limit por IP, limite de um job ativo ou enfileirado por IP, teto global de jobs pendentes e token efêmero de 128 bits por job;
- trabalhador com no máximo 4 vCPUs, 4 GB de RAM, prioridade baixa de CPU, swap desativado, usuário não root, sistema de arquivos somente leitura e remoção de capacidades;
- `watchdog` encerrando o processo de otimização 15 segundos após o limite interno;
- observabilidade Zero-PII, com logs restritos a métricas técnicas e numéricas, hash de IP com sal rotacionado diariamente e métricas acessíveis apenas pela rede local.

Os detalhes operacionais estão em [docs/implantacao-vps.md](docs/implantacao-vps.md) e [docs/arquitetura.md](docs/arquitetura.md).

## Fora de escopo

- engenharia social e ataques físicos;
- negação de serviço volumétrica contra a infraestrutura de hospedagem;
- vulnerabilidades em dependências já corrigidas em versões posteriores.

## Escopo por fase

Na Fase 0 existem apenas governança, documentação e CI estrutural. Os controles de runtime serão implementados e verificados nas fases correspondentes, sem que a ausência temporária de código seja tratada como autorização para relaxar os invariantes.
