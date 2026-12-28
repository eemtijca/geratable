# Implantação e operação

O GeraTable é uma aplicação **Local-First**: os projetos escolares vivem no dispositivo do usuário (IndexedDB e arquivos `.grade.json`) e o servidor executa apenas o recorte temporário de otimização. A infraestrutura pode rodar em um servidor modesto da escola, em uma VPS compartilhada ou dedicada, em máquina virtual de nuvem ou atrás de um Caddy já gerenciado pelo systemd. Não há banco de dados persistente, contas de usuário nem volume de dados escolares no servidor.

## Arquitetura de produção

```mermaid
flowchart LR
  U[Usuário / PWA] -->|HTTPS 443| C[Caddy<br/>TLS, HSTS, CSP, 2 MB, SSE]
  C -->|estáticos| W[web/out + build/caddy/seguranca.caddy]
  C -->|HTTP interno| A[ApiWeb]
  A --> R[(Redis volátil<br/>somente memória)]
  R --> T[TrabalhadorOtimizacao]
  T -->|stdin/stdout| M[MotorCli descartável]
```

### Dois modos de implantação com Caddy

| Modo | Contêineres da stack | Entrada pública | Segurança e TLS |
| :--- | :--- | :--- | :--- |
| **Caddy em contêiner** (padrão autônomo) | `caddy`, `api`, `trabalhador`, `redis` | `caddy` publica as portas HTTP/HTTPS configuradas | TLS automático pelo Caddy oficial (ACME) ou CA interna; apenas `caddy` publica portas; `redis`, `api` e `trabalhador` ficam sem portas no host |
| **Caddy do systemd (host)** | `api`, `trabalhador`, `redis` | Caddy do host publica 80/443 e faz proxy para `127.0.0.1:PORTA_API_HOST` | Nenhum contêiner de Caddy sobe; `api` publica apenas em `127.0.0.1`; `web/out` e o snippet CSP são lidos diretamente pelo Caddy do host |

Os dois modos compartilham o mesmo bloco de site `infra/proxy/site.caddy`, o mesmo snippet gerado `build/caddy/seguranca.caddy` e os mesmos arquivos estáticos `web/out/`. O script `infra/scripts/preparar-web.sh` constrói esses artefatos em contêiner Docker descartável a partir de `infra/docker/Dockerfile.web`:

1. o build Next.js gera `web/out/` com o Service Worker determinístico `sw.js`;
2. `web/scripts/gerar-csp.mjs` lê todos os HTMLs e extrai hashes SHA-256 dos scripts inline do Next.js e dos atributos `style` inline (páginas 404), gravando `build/caddy/seguranca.caddy` e o resumo `build/caddy/seguranca.json`;
3. o mesmo arquivo `seguranca.caddy` é importado pelo Caddy em contêiner (via bind mount) e pelo Caddy do host (via variável `GERATABLE_SEGURANCA_CADDY`). Assim a CSP não diverge entre os modos: os hashes correspondem exatamente aos HTMLs servidos.

A política CSP resultante não usa `'unsafe-inline'` nem `'unsafe-eval'`: `script-src 'self'` + hashes SHA-256 dos scripts inline gerados no build, `style-src 'self'` + `style-src-attr` com `'unsafe-hashes'` apenas para os estilos estáticos das páginas 404, `img-src 'self' data: blob:` (brasão local e pré-visualização), `connect-src 'self'` (fetch e SSE na mesma origem), `worker-src 'self'`, `font-src 'self'`, `object-src 'none'`, `base-uri 'self'` e `frame-ancestors 'none'`. O Zod do frontend opera com `z.config({ jitless: true })` para não tentar compilação dinâmica.

### Proxy, SSE e cabeçalhos

- `site.caddy` desativa `Server`, aplica CSP, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `Permissions-Policy` restritiva e `Strict-Transport-Security: max-age=31536000; includeSubDomains`.
- HTTP em porta não criptografada é redirecionado automaticamente para HTTPS pelo Caddy (comportamento padrão do Caddy para o site; o perfil interno de testes usa CA interna).
- Corpo máximo de **2 MB** via `request_body { max_size 2MB }`; a `ApiWeb` também aplica 2.097.152 bytes. Payload acima do limite recebe `413` no proxy antes de chegar à API.
- `/metricas` responde `404` na borda pública; o acesso interno continua possível pela rede privada/loopback da API. `/saude` é encaminhado para a API.
- A rota `^/api/otimizacoes/[^/]+/eventos$` usa `flush_interval -1`, `Accept-Encoding: identity`, `X-Accel-Buffering: no` (enviado pela API), timeouts de leitura/escrita de 210 s e buffering desativado somente nela. As demais rotas da API usam buffering normal e timeouts curtos.
- O Caddy sobrescreve `X-Forwarded-For` com `{remote_host}` e envia `X-Real-IP`; a `ApiWeb` só confia nos cabeçalhos encaminhados vindos das sub-redes Docker internas (`ForwardedHeaders` restrito, `ForwardLimit=1`).
- Cache: `/_next/static/*` imutável por um ano; `/sw.js` e `/manifest.webmanifest` com `no-store`; HTML com `no-cache`; `.webmanifest` servido como `application/manifest+json`.
- Logs do Caddy usam formato JSON filtrado: sem `remote_ip`, sem cabeçalhos (incluindo tokens), sem query string (`code`, `state`, `token`, `tokenAcesso`, `access_token`) e sem `resp_headers`. A rotação dos contêineres é `json-file` com `max-size: 10m` e `max-file: 3`.
- O Caddy padrão do host ou do contêiner não exige plugins: o rate limit de criação/job é nativo da `ApiWeb` (3 criações/10 min por IP, 1 job ativo por IP, teto global de 10 pendentes). Ambientes com rate limit adicional no proxy podem usar módulo compatível no Caddy do host sem alterar o snippet padrão.

### Redes e isolamento

- `interna` (`internal: true`): conecta `redis`, `trabalhador`, `api` e, no modo Caddy contêiner, também `caddy`. Nenhuma porta de `redis`, `trabalhador` ou `api` é publicada nesse modo.
- `borda`: usada apenas pelo `caddy` no modo autônomo (portas públicas). No modo host, a `api` entra também em `borda` apenas para publicar a porta em `127.0.0.1`; `redis` e `trabalhador` continuam exclusivamente em `interna`.
- O Redis não usa volume: `/data` e `/tmp` são `tmpfs`; a imagem roda como `999:1000` com `read_only`, `--save ""`, `--appendonly no`, `--maxmemory 200mb`, `--maxmemory-policy allkeys-lru` e senha obrigatória.
- Todos os contêineres da aplicação e do proxy executam como não root, com `read_only: true`, `cap_drop: [ALL]`, `no-new-privileges:true`, `tmpfs` mínimos e `memswap_limit` igual a `mem_limit` (zero swap). O trabalhador ainda usa `cpu_shares` baixo (`256` por padrão), `ulimits.core: 0` e `pids_limit` explícito.

## Presets portáteis de recursos

Os limites são parametrizados por variáveis no `.env` e podem ser ajustados a qualquer hardware. O padrão entregue é conservador e adequado a servidores compartilhados de pequeno porte:

| Perfil | Trabalhador (`CPUS`/`MEMORIA`/`CPU_SHARES`) | API (`CPUS`/`MEMORIA`) | Redis (`CPUS`/`MEMORIA`) | Caddy (`CPUS`/`MEMORIA`) | Uso típico |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Escolar pequeno** | `2.0` / `2g` / `128` | `0.25` / `192m` | `0.15` / `192m` | `0.15` / `96m` | Servidor escolar compartilhado com outros serviços |
| **Padrão equilibrado** (`.env.example`) | `4.0` / `4g` / `256` | `0.5` / `256m` | `0.25` / `256m` | `0.25` / `128m` | VPS compartilhada ou servidor dedicado modesto |
| **Dedicado / nuvem** | `6.0` / `8g` / `512` | `0.75` / `384m` | `0.25` / `256m` | `0.25` / `128m` | Máquina dedicada ou VM com mais núcleos |

Regras ao personalizar:

- `TRABALHADOR_CPUS` é o teto rígido de CPU; `TRABALHADOR_CPU_SHARES` mantém prioridade relativa baixa para ceder CPU aos demais serviços do host. O `MotorCli` usa sempre 4 threads de busca.
- `*_MEMORIA` e `memswap_limit` são iguais por construção: nunca há swap para os contêineres do GeraTable.
- Aumentar `TRABALHADOR_MEMORIA` acima de `4g` é possível em máquinas dedicadas; o Cenário 05 tem pico real muito abaixo do teto (cerca de 0,6–0,8 GB no contêiner do trabalhador).
- Após alterar o `.env`, recrie os serviços com `docker compose ... up -d --force-recreate`.

## Pré-requisitos

- Linux com Docker Engine e Docker Compose v2 (o plugin `docker compose` é obrigatório; `docker` no PATH para a conta de operação).
- `git`, `curl` e `openssl` no host para operação; Node, .NET, Python e Caddy não precisam estar instalados no host, exceto quando o Caddy já for gerenciado pelo systemd do servidor.
- Domínio com DNS apontando para o servidor (ou nome/IP interno para CA privada), portas 80 e 443 liberadas no firewall para o modo Caddy contêiner/ACME.
- Para o modo Caddy do host: Caddy 2.x padrão com systemd ativo, sem plugins obrigatórios; permissão de leitura do usuário do Caddy nos arquivos de `web/out` e `build/caddy` (o `preparar-web.sh` aplica `a+rX`).
- Portas alternativas: `PROXY_HTTP_PORTA`, `PROXY_HTTPS_PORTA` e `PORTA_API_HOST` evitam conflito com outros sites no host. O modo host publica a API apenas em `127.0.0.1`.

## Configuração inicial

1. Clone o repositório em um diretório estável (ex.: `/opt/geratable`) e entre nele.
2. Gere o `.env` local a partir do exemplo e proteja o arquivo:

```bash
cp .env.example .env
chmod 600 .env
# Gere a senha do Redis (obrigatória e sem valor real no repositório):
openssl rand -hex 32
# Edite .env e preencha REDIS_SENHA, DOMINIO, ACME_EMAIL, ORIGENS_CORS_PERMITIDAS,
# CADDY_UID/CADDY_GID (id -u / id -g), portas e, se quiser, os presets de recursos.
```

3. Gere os artefatos estáticos e a CSP em contêiner descartável:

```bash
infra/scripts/preparar-web.sh
```

Isso cria/atualiza `web/out/`, `build/caddy/seguranca.caddy`, `build/caddy/seguranca.json` e os diretórios `infra/dados/caddy/{data,config}` com permissão restrita. Esses caminhos são ignorados pelo Git.

4. Valide a composição e os Caddyfiles antes de subir:

```bash
infra/scripts/validar-configuracao.sh
```

## Modo A — Caddy em contêiner (autônomo)

### HTTPS público com ACME

No `.env`, use `DOMINIO` público, `ACME_EMAIL` válido, `ORIGENS_CORS_PERMITIDAS` igual à origem HTTPS oficial (`https://seu-dominio`), `CADDYFILE=infra/proxy/Caddyfile` e portas públicas (`PROXY_HTTP_PORTA=80`, `PROXY_HTTPS_PORTA=443`).

```bash
docker compose -f docker-compose.yml -f docker-compose.caddy.yml up -d --build --wait
docker compose -f docker-compose.yml -f docker-compose.caddy.yml ps
curl -fsS https://seu-dominio/saude
```

O Caddy obtém e renova certificados automaticamente e persiste-os em `infra/dados/caddy/data` (volume de certificados, sem dados escolares).

### HTTPS com CA interna (rede escolar ou ensaio local)

Use `CADDYFILE=infra/proxy/Caddyfile.interno`, `DOMINIO` interno (por exemplo `geratable.escola.local` ou `localhost` em teste), portas alternativas se necessário e `ORIGENS_CORS_PERMITIDAS` com a origem exata. O certificado raiz local fica em `infra/dados/caddy/data/caddy/pki/authorities/local/root.crt`; distribua-o aos dispositivos que devem confiar na CA interna (sem ele o PWA não instala e o navegador alerta). Em teste local descartável, use `CURL_TLS=-k` apenas nos scripts de ensaio.

## Modo B — Caddy gerenciado pelo systemd do servidor

Nesse modo o projeto **não sobe Caddy em contêiner**. A stack sobe apenas `api`, `trabalhador` e `redis`, com a API publicada exclusivamente em `127.0.0.1:${PORTA_API_HOST}` (defina `PORTA_API_HOST` no `.env`, por exemplo `18081`).

1. Suba a stack:

```bash
docker compose -f docker-compose.yml -f docker-compose.proxy-host.yml up -d --build --wait
```

2. Configure o Caddy do host. O arquivo `infra/proxy/Caddyfile.host` inclui o bloco de site compartilhado e espera as variáveis de ambiente abaixo no serviço `caddy` do systemd (use um drop-in `systemctl edit caddy` com `Environment=` ou `EnvironmentFile=`):

```ini
[Service]
Environment=GERATABLE_DOMINIO=geratable.escola.exemplo.br
Environment=GERATABLE_SITE_CADDY=/opt/geratable/infra/proxy/site.caddy
Environment=GERATABLE_WEB_DIR=/opt/geratable/web/out
Environment=GERATABLE_API_UPSTREAM=127.0.0.1:18081
Environment=GERATABLE_SEGURANCA_CADDY=/opt/geratable/build/caddy/seguranca.caddy
```

`GERATABLE_DOMINIO` é exclusiva do GeraTable: outros sites do mesmo Caddy podem continuar usando `DOMINIO` sem colisão. Em instalações existentes do modo B, acrescente `GERATABLE_DOMINIO` ao drop-in do serviço `caddy` com o domínio que antes era fornecido por `DOMINIO`, valide o Caddyfile e recarregue o serviço; preserve `DOMINIO` se outro site do host ainda o utilizar.

No Caddyfile principal do host (`/etc/caddy/Caddyfile`), inclua o bloco do GeraTable sem duplicar opções do site e garanta o filtro Zero-PII no logger padrão. O Caddy aceita um único bloco `log default`:

- **Host sem `log default`:** importe o filtro dentro do bloco global de opções.

```caddyfile
{
    # demais opções globais do host...
    import /opt/geratable/infra/proxy/log-zero-pii.caddy
}

import /opt/geratable/infra/proxy/Caddyfile.host
```

- **Host que já define `log default`:** não importe `log-zero-pii.caddy`, pois um segundo bloco `log default` é rejeitado. Preserve `output`, `level`, o formato atual e os filtros próprios do host e acrescente `request delete` e `resp_headers delete` ao filtro existente, mantendo essas regras ao final:

```caddyfile
{
    # demais opções globais do host...
    log default {
        # output, level e filtros existentes do host...
        format filter {
            wrap json  # preserve o formato já usado pelo host
            fields {
                # regras próprias do host...
                request delete
                resp_headers delete
            }
        }
    }
}

import /opt/geratable/infra/proxy/Caddyfile.host
```

Se o `log default` existente ainda não usa `format filter`, envolva o formato atual nesse filtro sem substituí-lo. Em instalações que antes importavam `log-zero-pii.caddy`, remova o import, incorpore as duas regras ao bloco existente, valide e recarregue o Caddy.

O TLS do host continua sob responsabilidade do Caddy do systemd (ACME automático ou CA interna configurada no Caddyfile principal). O snippet `Caddyfile.host` não usa plugins customizados. Para conferir e recarregar:

```bash
caddy validate --config /etc/caddy/Caddyfile
systemctl reload caddy
```

3. Verifique o bind local e o acesso externo:

```bash
ss -ltn | grep 18081        # deve mostrar apenas 127.0.0.1:18081
curl -fsS https://geratable.escola.exemplo.br/saude
curl -s -o /dev/null -w '%{http_code}\n' https://geratable.escola.exemplo.br/metricas   # 404
```

Não exponha `PORTA_API_HOST` no firewall, em proxy adicional ou CDN. O Caddy do host acessa a `ApiWeb` via loopback; a API confia apenas nas sub-redes Docker internas configuradas (`REDE_INTERNA_SUBREDE` e `REDE_BORDA_SUBREDE`). Em instalações com proxy intermediário adicional, preserve o bloqueio de `/metricas` também nessa camada.

O repositório inclui `infra/scripts/validar-caddy-host.sh`, que valida localmente esse modo com um Caddy externo ao Compose apontando para `127.0.0.1:PORTA_API_HOST`, incluindo redirecionamento HTTP→HTTPS, HSTS, CSP, `/metricas`, smoke e E2E Playwright.

## Variáveis de ambiente principais

| Variável | Obrigatória | Uso |
| :--- | :---: | :--- |
| `DOMINIO` | sim | Nome público/interno do site nos modos com Caddy em contêiner e origem oficial |
| `ORIGENS_CORS_PERMITIDAS` | sim | Origem oficial única (sem `*`) aceita pela API |
| `REDIS_SENHA` | sim | Senha forte do Redis volátil (`openssl rand -hex 32`) |
| `REDIS_PREFIXO_CHAVES` | não | Prefixo das chaves Redis (padrão `geratable`) |
| `ACME_EMAIL`, `ACME_CA` | ACME | Contato e diretório ACME do Caddy contêiner |
| `CADDYFILE` | não | `infra/proxy/Caddyfile` (ACME) ou `Caddyfile.interno` |
| `CADDY_UID`, `CADDY_GID`, `DADOS_CADDY_DIR` | não | Usuário numérico e diretório persistente de certificados do Caddy |
| `PROXY_HTTP_PORTA`, `PROXY_HTTPS_PORTA` | não | Portas publicadas pelo Caddy contêiner (padrão 80/443) |
| `PORTA_API_HOST` | modo host | Porta de loopback da API no modo Caddy do systemd |
| `REDE_INTERNA_SUBREDE`, `REDE_BORDA_SUBREDE` | não | Sub-redes Docker (padrão `172.28.0.0/24` e `172.29.0.0/24`; use `/24` nos ensaios) |
| `*_CPUS`, `*_MEMORIA`, `TRABALHADOR_CPU_SHARES`, `*_PIDS` | não | Tetos de recursos por serviço (ver presets) |
| `LOG_MAX_SIZE`, `LOG_MAX_FILE` | não | Rotação de logs Docker (padrão `10m` × `3`) |
| `GERATABLE_DOMINIO` | modo host | Endereço do site do GeraTable em `infra/proxy/Caddyfile.host`; não colide com `DOMINIO` de outros sites |
| `GERATABLE_SITE_CADDY`, `GERATABLE_WEB_DIR`, `GERATABLE_API_UPSTREAM`, `GERATABLE_SEGURANCA_CADDY` | modo host | Caminhos/variáveis lidos por `infra/proxy/Caddyfile.host` no systemd |

## Operação, monitoramento e logs

- Saúde: `curl -fsS https://<domínio-configurado>/saude` (API verifica Redis; no modo host, use o valor de `GERATABLE_DOMINIO`) e healthchecks Docker de `redis`, `api` e `caddy`.
- Métricas técnicas: acessíveis apenas de dentro da rede interna/loopback, por exemplo `docker compose ... exec api curl -fsS http://127.0.0.1:8080/metricas`; a borda pública responde `404`.
- Logs da API e do trabalhador são linhas JSON com lista fechada de campos técnicos (`evento`, `nivel`, `idOtimizacao`, `situacao`, tempos, `picoMemoriaMb`, contagens, `codigoErro`, `ipHash`, `statusHttp`). Nunca registram nomes de escola, docente, turma, estudante, disciplina, rótulos de regra, payloads, tokens ou IP em texto claro.
- O Redis é volátil: reinícios perdem jobs em andamento; o projeto continua no dispositivo do usuário e pode ser reenviado. Não há backup de dados escolares no servidor.
- Rotação dos contêineres: `json-file` `10m` × `3` por serviço (JSON em `docker inspect`). No host, mantenha política de retenção curta dos logs do Docker (7 a 14 dias) e monitore o uso de disco; nunca ative log de acesso com query string ou cabeçalhos.
- Alertas de memória: acompanhe `docker stats` e o campo `picoMemoriaMb`; o trabalhador tem teto rígido de memória e zero swap.
- Certificados: no Caddy contêiner o ACME é renovado automaticamente; em CA interna, a rotação é responsabilidade da CA da escola. No modo systemd, a renovação é do Caddy do host.

## Atualização e rollback

1. Faça checkout da tag/commit desejado (ex.: `git fetch --tags && git checkout v1.0.0`).
2. Regenere os artefatos estáticos e a CSP: `infra/scripts/preparar-web.sh`.
3. Reconstrua as imagens e recrie os serviços da aplicação:

```bash
# Modo Caddy contêiner:
docker compose -f docker-compose.yml -f docker-compose.caddy.yml up -d --build --wait
# Modo Caddy do host:
docker compose -f docker-compose.yml -f docker-compose.proxy-host.yml up -d --build --wait
# Recarregue o Caddy do host se o snippet/estáticos mudaram (o Caddy lê os arquivos a cada requisição,
# mas recarregar garante a configuração validada):
caddy validate --config /etc/caddy/Caddyfile && systemctl reload caddy
```

4. Valide `GET /saude`, uma otimização real pelo proxy e o bloqueio externo de `/metricas`.
5. **Rollback:** retorne ao commit/tag anterior, execute novamente `preparar-web.sh`, `up -d --build` e recarregue o Caddy do host. Não há migração de banco nem dados escolares no servidor; o Redis volátil é recriado vazio. Guarde o `.env` e `infra/dados/caddy` fora do controle de versão.

## Validação pós-deploy e scripts

Todos os ensaios rodam em contêineres Docker descartáveis; nenhum SDK é instalado no host.

```bash
# Smoke de produção (saúde, CSP/cabeçalhos, cache, /metricas, 413, SSE real, Zero-PII):
MODO_PROXY=caddy GERATABLE_ENV_FILE=.env CURL_TLS=-k \
  sh infra/scripts/smoke-producao.sh

# Auditoria de endurecimento por docker inspect + Redis:
MODO_PROXY=caddy GERATABLE_ENV_FILE=.env \
  sh infra/scripts/auditar-endurecimento.sh

# Bateria completa (5x Cenário 05 com RAM antes/pico/depois, fila de 3 jobs,
# abuso 413/400/401/429/CORS/XFF/metricas e Zero-PII/Zero-Disco):
MODO_PROXY=caddy GERATABLE_ENV_FILE=.env \
  sh infra/scripts/ensaiar-producao.sh

# E2E Playwright sob CSP estrita (home, cadastros, grade, SSE, parada,
# PDF com brasão, Excel e PWA offline):
E2E_BASE_URL=https://DOMINIO sh infra/scripts/executar-e2e-producao.sh

# Validação do modo sem Caddy em contêiner (com Caddy externo apontando para 127.0.0.1):
MODO_PROXY=host GERATABLE_ENV_FILE=.env \
  sh infra/scripts/validar-caddy-host.sh

# Configuração e Caddyfiles:
sh infra/scripts/validar-configuracao.sh
```

Em produção real, omita `CURL_TLS=-k` e valide com o certificado público/CA confiável.

## Checklist consolidado dos 25 controles

| # | Controle | Como foi materializado | Evidência de validação |
| :---: | :--- | :--- | :--- |
| 1 | HTTPS obrigatório com HSTS e redirecionamento HTTP→HTTPS | Caddy com ACME/CA interna; HSTS no snippet gerado; redirect automático do Caddy | `validar-caddy-host.sh`, E2E TLS local e smoke em HTTPS |
| 2 | CORS restrito ao domínio oficial | `GERATABLE_Cors__OrigensPermitidas__0` obrigatório; API rejeita `*` | `ensaiar-abuso.cjs` (origem invasora sem ACAO; origem oficial liberada) |
| 3 | CSP enxuta nos arquivos estáticos | `gerar-csp.mjs` gera hashes SHA-256; `script-src 'self'`, sem `unsafe-inline`/`unsafe-eval`; Zod `jitless` | Playwright com zero `securitypolicyviolation` nos dois modos Caddy |
| 4 | Proxy e API limitam corpo a 2 MB | Caddy `request_body max_size 2MB`; API `MaxCorpoBytes=2097152` | Abuso: payload >2 MB retorna 413 no proxy; teste de API |
| 5 | Limite de profundidade JSON e tamanhos | `CorpoRequisicao` profundidade 16; contratos com limites de texto/coleção | Abuso: profundidade >16 retorna 400; testes C#/Zod |
| 6 | Tetos semânticos antes da fila | `ValidadorLimitesSemanticos`: 60 turmas, 150 professores, 6 turnos, 15 tempos, 1500 eventos, 100 regras | Abuso: 61 turmas retorna 400 `limite_semantico_excedido` |
| 7 | Sobrescrita de tempo máximo (180 s) e threads (4) | API normaliza `limiteTempoSegundos` para até 180; trabalhador força `--threads 4` | Testes `ApiWeb.Testes` e `motor-dotnet.yml` |
| 8 | IP confiável apenas do proxy local | Caddy sobrescreve `X-Forwarded-For` com `{remote_host}`; API restringe `ForwardedHeaders` às sub-redes internas/borda | Abuso: XFF forjado não burla rate limit; `auditar-endurecimento.sh` |
| 9 | Rate limit de 3 criações/10 min por IP | Rate limiter nativo da `ApiWeb` (`criacao-jobs`) | Abuso: 4ª criação retorna 429 com `Retry-After` |
| 10 | No máximo 1 job ativo/enfileirado por IP | Trava atômica Lua no Redis | Abuso: 2º job do mesmo IP retorna 429 `job_ativo_ou_na_fila` |
| 11 | Teto global de 10 jobs pendentes com 429 | Contagem atômica da fila no Redis (`MaximaPendentes=10`) | Testes `ApiWeb.Testes` de fila e contrato Redis |
| 12 | Token efêmero de 128 bits para SSE e cancelamento | `CriptografiaToken` gera ID/token aleatórios; só hash SHA-256 vai ao Redis | Abuso: token no cabeçalho funciona; ausente/inválido 401 |
| 13 | Barreira anti-bot sem login disponível se houver abuso | Interface `IBarreiraAntiBot` e ponto de extensão sem provedor externo obrigatório | Testes de arquitetura/bateria de segurança da API |
| 14 | Redis com senha, rede privada, sem porta e sem disco | `--requirepass`, `--save ""`, `--appendonly no`, sem volume, `internal: true` | `auditar-endurecimento.sh` e auditoria Zero-Disco |
| 15 | Trabalhador em rede privada sem porta | Somente rede `interna`; nenhuma porta publicada | `auditar-endurecimento.sh` (portas e redes) |
| 16 | Buffering desativado somente na rota SSE | Caddy `flush_interval -1` e `Accept-Encoding: identity` apenas em `/eventos`; API envia `X-Accel-Buffering: no` | Smoke/ensaio mede primeiro evento SSE antes do término; testes E2E |
| 17 | Swap desativado e prioridade baixa no trabalhador | `memswap_limit == mem_limit` em todos; `cpu_shares: 256` no trabalhador | `auditar-endurecimento.sh` (`MemorySwap == Memory`, `CpuShares`) |
| 18 | Watchdog encerra o `MotorCli` 15 s após o limite | `WatchdogGraciosidadeSegundos=15` no worker; `Kill(entireProcessTree)` | Testes `ApiWeb.Testes`/`MotorOtimizacao.Testes` |
| 19 | Contêineres não root, `read_only`, `cap_drop: ALL`, `no-new-privileges` | Dockerfiles e Compose com usuários numéricos, `read_only`, tmpfs, `cap_drop`, `security_opt` | `auditar-endurecimento.sh` (todos os serviços) |
| 20 | Redis em memória com TTL máximo de 15 min e sem volumes | `TtlSegundos<=900`; todas as chaves com TTL; `/data` e `/tmp` em tmpfs | `auditar-endurecimento.sh` + auditoria Zero-Disco |
| 21 | Logs apenas com métricas técnicas permitidas, sem PII | `RegistradorTecnico` com lista fechada de campos; logs do Caddy filtrados | Sentinelas em `smoke-producao.sh`/`ensaiar-producao.sh` sem ocorrência |
| 22 | Hash de IP com sal diário em memória; métricas só na rede local | `HashIpServico` SHA-256 com sal rotativo diário; `/metricas` bloqueado na borda e restrito por rede na API | Abuso (`/metricas` externo 404) e testes de API |
| 23 | Rotação rígida de logs do Docker | `logging: json-file` com `max-size: 10m` e `max-file: 3` nos 4 serviços | `auditar-endurecimento.sh` |
| 24 | Páginas detalhadas de erro e core dumps C++ desligados | `ASPNETCORE_ENVIRONMENT=Production`, middleware de erro genérico, `ulimits.core: 0`, `DOTNET_EnableDiagnostics=0` | `auditar-endurecimento.sh` e testes de erro da API |
| 25 | Testes de abuso e estresse comprovando 4 vCPU/4 GB, RAM devolvida e 429 | Bateria completa local e smoke no CI `Infra Docker` | `ensaiar-producao.sh` (5× Cenário 05, pico e devolução de RAM, fila concorrente, abuso) |

## Solução de problemas

- **Caddy não sobe no modo contêiner:** confirme dono/permissão de `infra/dados/caddy` igual a `CADDY_UID:CADDY_GID` e `web/out`/`build/caddy/seguranca.caddy` gerados por `preparar-web.sh`.
- **CSP bloqueando recurso:** regenere `web/out` e `build/caddy/seguranca.caddy` juntos; nunca edite o snippet manualmente. Rode o E2E de produção para localizar a diretiva violada.
- **`/metricas` acessível externamente:** verifique se o Caddy efetivo é o do repositório e se não há proxy adicional encaminhando a API diretamente; confirme o bind `127.0.0.1` no modo host.
- **`429` inesperado:** o limite é por IP (3 criações/10 min, 1 job ativo). Aguarde a janela ou verifique se o proxy está sobrescrevendo `X-Forwarded-For` corretamente.
- **Job perdido após reinício do Redis:** comportamento esperado; reenvie a otimização pelo navegador, pois o projeto permanece no dispositivo.
