# Benchmarks sintéticos — Fase 1

Esta pasta contém oito cenários sintéticos completos no formato `.grade.json` v1, em `benchmarks/cenarios/`. Todos os nomes de escolas, turmas, professores e disciplinas são fictícios; nenhum dado real de pessoas ou escolas é utilizado. Os gabaritos de métricas e tempos serão congelados na Fase 2, em `benchmarks/gabaritos/`.

Os cenários são consumidos pelos testes de contrato em C# (`api/tests/Contratos.Testes/`) e em TypeScript/Zod (`web/src/testes/`). Todos passam pela validação de esquema, integridade referencial e round-trip. A auditoria matemática descartável da Fase 1 verificou somas curriculares, capacidade de salas e grupos, disponibilidade docente, blocos, travas e o núcleo de inviabilidade do Cenário 06.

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

## Detalhes por cenário

### 01 — Escola pequena de referência

- 8 turmas de 6º a 9º ano (A/B), 1 turno manhã com 5 tempos de 50 minutos e recreio de 20 minutos após o 3º tempo.
- 10 disciplinas, 12 professores, 8 salas base, 1 quadra e 1 laboratório de ciências.
- Exatamente 200 aulas semanais; Português e Matemática usam blocos geminados rígidos `[2, 2]` sem cruzar o recreio.
- Aproximadamente 14,7% de indisponibilidades docentes (44 exceções em 300 slots), concentradas nas bordas dos dias; a diretriz global de janelas de professores está ativa em rigor obrigatório com limite 0 por dia.

### 02 — Escola média multiturno

- 24 turmas: 10 manhã, 10 tarde e 4 noite/EJA (4 tempos); 580 aulas semanais.
- 38 professores, dos quais 16 atuam em mais de um turno e 10 têm disponibilidade reduzida (aproximadamente 30% de exceções, contra 15% dos demais).
- 13 disciplinas, 12 salas base, 1 grupo com 2 laboratórios de informática e 1 quadra.
- Todas as seis diretrizes globais estão ativas. Há mistura de geminadas rígidas (Matemática) e preferenciais (Português, Ciências, Física), além de regras de `descanso_interjornada` obrigatória, `maximo_dias_trabalho`, `evitar_apos_disciplina` e `preferencia_faixa_horaria`.

### 03 — Tempo integral técnico

- 12 turmas regulares (1ª a 3ª série de quatro cursos técnicos) em turno integral de 9 tempos diários: 3 segmentos de 3, 3, 2 e 1 tempos separados por recreio da manhã (20 min), almoço (80 min) e recreio da tarde (15 min). Total: **540 tempos-turma** (12 × 45).
- 8 subgrupos filhos (`idTurmaPai`), dois para cada uma de quatro turmas regulares divididas. Para cada turma dividida, os eventos da turma inteira somam 25 tempos e cada subgrupo tem 20 tempos próprios em paralelo; 25 + 20 = 45 tempos. O total de **aulas-evento é 620**: 360 das oito turmas inteiras + 100 da parte comum das quatro turmas divididas + 160 dos oito subgrupos (2 × 20 cada).
- 32 professores, 22 disciplinas (11 da base comum, 8 técnicas e 3 eletivas), 12 salas base, 2 grupos de recursos com 4 laboratórios no total e 1 quadra.
- Blocos de 2 e 3 tempos rígidos não cruzam intervalos ou almoço; há duas regras obrigatórias de `eventos_sincronizados` para eletivas e diretriz de proibição de aula isolada ativa em rigor preferencial.

### 04 — Turnos com durações diferentes

- 14 turmas: 6 do Fundamental II (5 tempos de 45 min a partir das 07:00), 6 do Ensino Médio manhã (5 tempos de 50 min a partir das 07:10) e 2 do Ensino Médio noite (4 tempos de 45 min); 340 aulas semanais.
- 24 professores: 8 compartilhados entre Fundamental e Médio no período da manhã e 4 circulando entre duas unidades com 20 minutos de deslocamento em cada sentido. Há 1 quadra única disputada pelos segmentos e uma regra de `descanso_interjornada`.
- As salas base pertencem à mesma unidade de suas turmas e não há compartilhamento de sala base entre turnos sobrepostos.

### 05 — Grande estresse da VPS

- 36 turmas (18 manhã e 18 tarde, 5 tempos por dia), 900 aulas semanais, 58 professores, 14 disciplinas, 18 salas base, 1 grupo com 3 laboratórios de informática, 2 quadras e 1 auditório.
- Cada docente tem entre 26% e 34% de indisponibilidades nos turnos em que atua (média próxima de 30%), com capacidade disponível sempre superior à carga.
- 15 regras personalizadas distribuídas pelos oito templates, geminadas obrigatórias em Português, Matemática e Ciências e 45 travas (5% das 900 aulas) consistentes entre si, com a disponibilidade docente e com as salas.
- O `RequisicaoOtimizacao` projetado tem **254.563 bytes (aproximadamente 248,6 KiB)** no JSON reemitido pelo C# e 247,7 KiB na projeção Zod/JavaScript, bem abaixo do teto de 2 MB.

### 06 — Inviável por conflito combinatório (IIS)

O Cenário 06 passa por todas as verificações aritméticas individuais:

- cada turma soma 25 tempos semanais;
- nenhum professor tem carga maior que seus slots disponíveis ou que `maximoAulasDiarias × dias`;
- a demanda do laboratório único é de 20 aulas (10 eventos de bloco rígido de 2 tempos) contra 25 slots semanais do laboratório;
- todas as salas comportam os alunos e as travas não existem.

O turno tem 5 tempos com intervalos após o 2º e o 4º tempos. Assim, os únicos blocos de 2 tempos consecutivos que não cruzam intervalo são `[0,1]` e `[2,3]` por dia, totalizando **10 blocos de laboratório por semana** — exatamente a demanda dos 10 eventos de Ciências.

**Núcleo mínimo de inviabilidade:** três regras obrigatórias de `preferencia_faixa_horaria` (`iis_restricao_lab_1`, `iis_restricao_lab_2` e `iis_restricao_lab_3`), com ação `proibir`, restringem três eventos de laboratório distintos aos mesmos dois blocos: dia 1 em `[0,1]` e dia 2 em `[2,3]`. Os outros sete eventos de laboratório não são afetados por nenhuma regra ou trava. Como os 10 eventos precisam ocupar os 10 blocos disponíveis e três deles só podem ocupar dois blocos, o problema é inviável por pigeonhole. A auditoria exaustiva descartável confirmou que remover qualquer uma das três regras torna o problema viável. O núcleo é composto exclusivamente por essas três regras somadas à restrição estrutural do laboratório único, sem conflitos paralelos acidentais.

### 07 — Perturbação mínima no meio do semestre

O arquivo contém dois cenários sobre a mesma estrutura de 24 turmas e 580 aulas:

1. **`cenario_07_linha_base_publicada`** — situação `publicado`, com `resultado` completo contendo 580 alocações. A grade base foi construída e validada sem choques de turma, professor ou sala, respeitando blocos rígidos e preferenciais, intervalos e disponibilidade da equipe anterior. Ela tem 10 itens de auditoria (6 diretrizes globais e 4 regras personalizadas).
2. **`cenario_07_perturbacao_abril`** — modo `perturbacao_minima`, `perturbacao.ativa = true`, referenciando a linha de base e pesos hierárquicos 1000/100/10. Possui 87 travas (15,0% das 580 aulas), todas derivadas da grade base.

**Incidente simulado em abril:** o docente `07_prof_fisica_1` (20 aulas) foi substituído por `07_prof_fisica_substituto`, que tem dois dias indisponíveis (dias 1 e 3, em todos os turnos). Na grade base, 6 aulas de Física do docente substituído caem nesses dias, exigindo perturbação; os demais professores não têm conflito com a grade base. As disponibilidades de `07_prof_geografia_2` e `07_prof_matematica_2` também foram alteradas apenas em horários livres da grade base. Nenhuma das 87 travas colide com a nova disponibilidade do substituto ou dos outros dois docentes.

### 08 — Catálogo completo de regras

- 6 turmas regulares (3 manhã e 3 noite, 5 tempos por dia) = **150 tempos-turma**; 1 turma manhã dividida em 2 subgrupos para Ciências, resultando em **154 aulas-evento** (8 aulas adicionais nos dois subgrupos).
- 11 professores, 8 disciplinas, 2 turnos manhã/noite, 1 grupo de recursos com 2 laboratórios e 1 subgrupo dividido.
- As 6 diretrizes globais estão ativas. Os 8 templates polimórficos aparecem em 16 regras: cada tipo é exercitado uma vez em rigor `obrigatoria` e uma vez em `preferencial`.
- As regras obrigatórias foram construídas para permanecerem viáveis (por exemplo, máximo de consecutivas 5, sincronização de Ciências entre turmas com professores distintos, descanso obrigatório para docentes sem atuação noturna e proibição de Educação Física no primeiro tempo apenas para o docente com folga de horários).

## Metas de tempo e memória

Todas as metas são avaliadas sob o orçamento de 4 vCPUs e 4 GB de RAM e serão medidas oficialmente na Fase 2 (Python) e na Fase 3 (C#):

- **01:** ótimo em até 3 s; zero janelas.
- **02:** viável em até 5 s; solução polida em até 45 s; RAM abaixo de 800 MB.
- **03:** solução polida em até 90 s; zero geminadas partidas; até 5 janelas totais.
- **04:** até 30 s; zero choques em minutos absolutos.
- **05:** montagem em C# até 2 s; busca até 120 s; pico de memória abaixo de 3,2 GB.
- **06:** inviável com núcleo mínimo exato de 3 a 4 regras em até 15 s.
- **07:** até 45 s; 100% das travas respeitadas e pelo menos 90% da rotina preservada.
- **08:** ótimo em até 10 s; diferença zero entre solver e auditoria.

## Verificação local

As suítes de contrato devem rodar em contêineres Docker. A verificação cruzada usa os JSONs reemitidos pelo C#:

```bash
docker run --rm -v "$PWD:/repo" -w /repo -e GERATABLE_SAIDA_ROUNDTRIP=/repo/artifacts/roundtrip-csharp \
  mcr.microsoft.com/dotnet/sdk:10.0 dotnet test api/GeradorHorarios.slnx --configuration Release

docker run --rm -v "$PWD:/repo" -w /repo/web -e GERATABLE_ROUNDTRIP_CSHARP=/repo/artifacts/roundtrip-csharp \
  node:24-bookworm-slim sh -c 'npx --yes pnpm@12.11.2 exec tsc --noEmit && npx --yes pnpm@12.11.2 test'
```
