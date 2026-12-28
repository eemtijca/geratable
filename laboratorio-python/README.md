# Laboratório Python — Fase 2

Laboratório de pesquisa operacional pura do GeraTable, com Google OR-Tools CP-SAT, auditor independente sem OR-Tools, scripts de benchmark e testes `pytest`. Não há framework web, fila, Redis ou serviço de rede nesta pasta.

## Estrutura

- `contrato/` — leitura, validação estrita, projeção e serialização do `.grade.json` v1 em Python puro, sem OR-Tools (`validacao.py`, `erros.py`, `utilidades.py`).
- `motor/` — nove módulos do motor:
  1. `pre_processador.py` (`PreProcessador`);
  2. `construtor_modelo.py` (`ConstrutorModelo`);
  3. `restricoes_geminadas.py` (`RestricoesGeminadas`);
  4. `automato_janelas.py` (`AutomatoJanelas` — nome histórico preservado; implementa a formulação linear exata de janelas com cortes válidos);
  5. `compilador_regras.py` (`CompiladorRegras`);
  6. `quebra_simetria.py` (`QuebraSimetria`);
  7. `otimizador_perturbacao.py` (`OtimizadorPerturbacao`);
  8. `diagnostico_iis.py` (`DiagnosticoIis`);
  9. `pos_processador.py` (`PosProcessador`).
- `validador/auditor.py` — auditor independente, sem importar OR-Tools nem o motor.
- `scripts/` — execução individual (`executar_cenario.py`), bateria (`executar_benchmarks.py`) e validação de saídas (`validar_saidas.py`).
- `testes/` — suíte `pytest`.
- `requirements.txt` — dependências diretas fixadas (`ortools==9.15.6755`, `pytest==9.2.0`).
- `requirements.lock` — lockfile reproduzível com hashes, gerado por `pip-compile --generate-hashes`.

## Semântica operacional

As regras abaixo são compartilhadas entre motor e auditor independente:

- **Janelas:** cada tempo vago entre a primeira e a última aula conta como uma janela, dentro do mesmo turno e dia do professor, e janelas não atravessam turnos. A formulação substituiu o autômato finito por uma identidade linear exata: para ocupações `o_i`, prefixos `S_i = OR_{j<=i} o_j`, sufixos `E_i = OR_{j>=i} o_j` e ativação `A = S_{n-1} = E_0`, o total de janelas é `W = soma_i (S_i + E_i - A) - soma_i o_i`. As bordas de prefixo e sufixo coincidem com a mesma variável `A`, que tem limite superior pela soma das ocupações. Cada posição recebe o corte válido `S_i + E_i >= A + o_i` e o total recebe `W + soma_i o_i <= n`, impedindo janelas negativas na relaxação LP e mantendo exatidão integral.
- **Aula isolada (`proibirAulaIsoladaProfessor`):** o professor comparece a um turno/dia para ministrar exatamente uma aula no total. Turnos sem aula ou com duas ou mais aulas não são penalizados.
- **Limite de janelas:** quando `limiteJanelasPorDia` está presente em `janelasProfessores`, ele é teto rígido por professor/dia/turno, inclusive no rigor `preferencial`; abaixo ou dentro do teto as janelas continuam sendo minimizadas pelo peso da diretriz.
- **Intervalos e aulas consecutivas:** um intervalo (`intervaloAposMinutos > 0`) encerra o segmento contínuo. Blocos rígidos não cruzam intervalos quando `permiteDividirNoIntervalo` é falso, e as contagens de aulas consecutivas (campos do professor e `maximo_consecutivas`) reiniciam em cada segmento.
- **Descanso interjornada:** aplicado estritamente entre dias de calendário consecutivos (`d` e `d + 1`), ambos presentes em `diasLetivos`. Sexta para segunda não é par consecutivo.
- **Intervalo mínimo de dias:** representa a diferença mínima `|d2 - d1|` entre dias de aulas da disciplina na turma. Com `minimoDias = 2`, duas aulas no mesmo dia (diferença 0) ou em dias consecutivos (diferença 1) violam; segunda e quarta (diferença 2) são permitidas.
- **Perturbação mínima:** inicia com dica da grade base, minimiza a distância de Hamming com os pesos hierárquicos (`novoDiaProfessor`, `mudancaDiaTurma`, `trocaHorarioMesmoDia`) na Etapa 1 e, na Etapa 2, fixa `custo <= custo_etapa1 + folga` e otimiza as preferências pedagógicas. A folga padrão é `0` (lexicográfica estrita) e pode ser configurada por `--folga-perturbacao` ou `GERATABLE_FOLGA_PERTURBACAO`.
- **Pontuação:** `custoTotal = penalidadeObrigatoria + penalidadePreferencial`; a soma das penalidades dos itens de `auditoria` coincide exatamente com as métricas e com o recálculo independente. Na perturbação, o custo ponderado entra como item estrutural `perturbacao_minima`.
- **IIS:** o modelo principal nunca cria suposições. Em inviabilidade, `DiagnosticoIis` reconstrói as restrições rígidas com suposições, extrai um conjunto suficiente com `SufficientAssumptionsForInfeasibility` e aplica minimização por remoção (*deletion-based shrink*) com 1 thread e limite curto por iteração, verificando que remover cada item do núcleo e cada regra listada torna o problema viável. Para o Cenário 06 o núcleo é composto por `iis_restricao_lab_1`, `iis_restricao_lab_2`, `iis_restricao_lab_3` e pela exclusividade do laboratório único (`capacidade_sala:lab_unico`).

## Formulação e reforços da relaxação

- **Excessos lineares diretos:** regras de excesso (`maximo_dias_trabalho`, `maximo_aulas_dia_disciplina`, `compactacaoDiasProfessores`, geminação preferencial) usam variáveis de folga com desigualdades lineares diretas, sem `AddMaxEquality` nem `OnlyEnforceIf`; a violação exata em soluções parciais é reconstruída por avaliadores no pós-processamento.
- **Indicadores mínimos:** em regras binárias lineares, os indicadores de conjunção usam apenas a desigualdade inferior necessária para minimização ou apenas os limites superiores necessários para maximização, com contagem exata reconstruída a partir das variáveis originais.
- **Presenças e ocupações reaproveitadas:** ocupações de turma e professor são expressões lineares canalizadas (sem variáveis auxiliares duplicadas por regra); presenças diárias de disciplina e ativações de professor/turno/dia são compartilhadas entre diretrizes e regras personalizadas.
- **Cortes estruturais:** turmas com carga igual à capacidade semanal fixam ocupação 1 em todos os slots; relações pai/subgrupo com complementariedade total de carga fixam `ocupacao_pai + ocupacao_filho = 1`; capacidades efetivas por turno/dia, limites diários de eventos e blocos rígidos geram cotas inferiores válidas para compactação e excesso diário; sobreposição de professores e recursos usa desigualdades lineares por segmento atômico de tempo.
- **Portabilidade do port:** os nove nomes de módulo foram preservados, inclusive `AutomatoJanelas`, para manter o mapeamento 1-para-1 planejado para a Fase 3.

### Comparativo empírico: `AddAutomaton` versus formulação linear exata

Em contêiner Docker com `--cpus=4 --memory=4g --memory-swap=4g` e 4 workers, a reformulação do Cenário 08 passou de `6.707` variáveis e `14.198` restrições (com `AddAutomaton`, reificações e intervalos opcionais) para `3.064` variáveis e `6.919` restrições (prefixos/sufixos lineares com cortes válidos, folgas lineares diretas, ocupações esparsas e segmentos atômicos), reduzindo o custo de `5.510` para `5.080` e a folga de `65,8%` para `52,7%`; no oráculo determinístico de 1 thread/semente 42 o limite inferior subiu de `1.334` para `2.403` (`objetivo` de `5.507` para `4.574`), mantendo auditoria independente zerada. No Cenário 03, as variáveis/restrições caíram de `26.382/45.249` para `13.596/22.075`, o custo de `20.950` para `18.940` e as janelas de `30` para `24`; a rodada somente-janelas provou mínimo de `8` janelas em `26,18 s` e inviabilidade de teto `5`. A prova de ótimo do Cenário 08 em 10 s permanece pendente; os números completos e as limitações estão em [benchmarks/README.md](../benchmarks/README.md).

## Execução em contêineres Docker

```bash
# Suíte de testes
docker run --rm -v "$PWD:/repo" -w /repo/laboratorio-python \
  python:3.12-slim sh -c '
    pip install --quiet --no-cache-dir --require-hashes -r requirements.lock
    PYTHONPATH=/repo/laboratorio-python pytest -q
  '

# Um cenário
docker run --rm -v "$PWD:/repo" -w /repo/laboratorio-python \
  python:3.12-slim sh -c '
    pip install --quiet --no-cache-dir --require-hashes -r requirements.lock
    PYTHONPATH=/repo/laboratorio-python python scripts/executar_cenario.py \
      --arquivo benchmarks/cenarios/01_escola_pequena_referencia.grade.json
  '

# Bateria completa sob o orçamento da VPS (4 vCPUs, 4 GB, sem swap)
docker run --rm --cpus=4 --memory=4g --memory-swap=4g \
  -v "$PWD:/repo" -w /repo/laboratorio-python \
  python:3.12-slim sh -c '
    pip install --quiet --no-cache-dir --require-hashes -r requirements.lock
    PYTHONPATH=/repo/laboratorio-python python scripts/executar_benchmarks.py \
      --saida-dir /repo/artifacts/benchmarks
  '
```

O CI executa `pytest`, os cenários rápidos 01, 06 e 08, e valida os `projeto_com_resultado_*.grade.json` contra `api/tests/Contratos.Testes/` e `web/src/contratos/` no check `Laboratorio Python`. A bateria pesada dos oito cenários é opcional via `workflow_dispatch`.
