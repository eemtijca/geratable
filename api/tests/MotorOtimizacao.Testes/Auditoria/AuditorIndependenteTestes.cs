using ContratosCompartilhados;

namespace AuditoriaIndependente;

public sealed class AuditorIndependenteTestes
{
    [Fact]
    public void AuditoriaPositivaEmResultadoSinteticoBasico()
    {
        var requisicao = CriarRequisicaoMinima();
        var resultado = CriarResultado(
            [CriarAlocacao("a1", "ev_a", 1, "manha", 0)]);

        var relatorio = AuditorIndependente.Auditar(requisicao, resultado);

        Assert.True(relatorio.Valido);
        Assert.Empty(relatorio.Erros);
        Assert.Empty(relatorio.ItensAuditoria);
        Assert.Equal(0.0, relatorio.PenalidadeObrigatoria);
        Assert.Equal(0.0, relatorio.PenalidadePreferencial);
        Assert.Equal(0.0, relatorio.CustoTotal);
        Assert.Equal(0, Assert.IsType<int>(relatorio.Contagens["janelasTotais"]));
    }

    [Fact]
    public void ChoqueEmMinutosAbsolutosEntreTurnosComDuracoesDiferentes()
    {
        var turnos = new[]
        {
            CriarTurno(
                "manha",
                "Manhã",
                CriarTempo(0, 420, 50),
                CriarTempo(1, 470, 50)),
            CriarTurno(
                "noite",
                "Noite",
                CriarTempo(0, 430, 60),
                CriarTempo(1, 490, 60)),
        };
        var eventos = new[]
        {
            CriarEvento("ev_a", "disc_a", ["turma_manha"], ["prof_1"]),
            CriarEvento("ev_c", "disc_c", ["turma_noite"], ["prof_1"]),
        };
        var requisicao = CriarRequisicaoMinima(turnos: turnos, eventos: eventos);
        var resultado = CriarResultado(
        [
            CriarAlocacao("a1", "ev_a", 1, "manha", 0),
            CriarAlocacao("a3", "ev_c", 1, "noite", 0),
        ]);

        var relatorio = AuditorIndependente.Auditar(requisicao, resultado);

        Assert.False(relatorio.Valido);
        Assert.Contains(
            relatorio.Erros,
            erro => erro.Contains("choque em minutos absolutos", StringComparison.Ordinal));
    }

    [Fact]
    public void DuasAulasDaTurmaNoMesmoHorario()
    {
        var eventos = new[]
        {
            CriarEvento("ev_a", "disc_a", ["turma_manha"], ["prof_1"]),
            CriarEvento("ev_b", "disc_b", ["turma_manha"], ["prof_2"]),
        };
        var requisicao = CriarRequisicaoMinima(
            eventos: eventos,
            professores: [CriarProfessor("prof_1"), CriarProfessor("prof_2")]);
        var resultado = CriarResultado(
        [
            CriarAlocacao("a1", "ev_a", 1, "manha", 0),
            CriarAlocacao("a2", "ev_b", 1, "manha", 0),
        ]);

        var relatorio = AuditorIndependente.Auditar(requisicao, resultado);

        Assert.Equal(["turma turma_manha: duas aulas no mesmo slot (1, 'manha', 0)"], relatorio.Erros);
    }

    [Fact]
    public void DeslocamentoInsuficienteEntreUnidades()
    {
        var unidades = new[]
        {
            CriarUnidade("unidade_a", "Unidade A", new Dictionary<string, int> { ["unidade_b"] = 20 }),
            CriarUnidade("unidade_b", "Unidade B", new Dictionary<string, int> { ["unidade_a"] = 20 }),
        };
        var turmas = new[]
        {
            CriarTurma("turma_manha", "manha"),
            CriarTurma("turma_b", "manha", "unidade_b"),
        };
        var eventos = new[]
        {
            CriarEvento("ev_a", "disc_a", ["turma_manha"], ["prof_1"]),
            CriarEvento("ev_b_temp", "disc_b", ["turma_b"], ["prof_1"]),
        };
        var requisicao = CriarRequisicaoMinima(
            unidades: unidades,
            turmas: turmas,
            eventos: eventos);
        var resultado = CriarResultado(
        [
            CriarAlocacao("a1", "ev_a", 1, "manha", 0),
            CriarAlocacao("a2", "ev_b_temp", 1, "manha", 1),
        ]);

        var relatorio = AuditorIndependente.Auditar(requisicao, resultado);

        Assert.False(relatorio.Valido);
        Assert.Contains(
            relatorio.Erros,
            erro => erro.Contains("deslocamento insuficiente", StringComparison.Ordinal));
    }

    [Fact]
    public void GeminacaoRigidaPartidaPorIntervalo()
    {
        var turnos = new[]
        {
            CriarTurno(
                "manha",
                "Manhã",
                CriarTempo(0, 420, 50, intervaloApos: 15),
                CriarTempo(1, 485, 50),
                CriarTempo(2, 535, 50)),
            CriarTurno(
                "noite",
                "Noite",
                CriarTempo(0, 1140, 50),
                CriarTempo(1, 1185, 50)),
        };
        var eventos = new[]
        {
            CriarEvento(
                "ev_g",
                "disc_a",
                ["turma_manha"],
                ["prof_1"],
                aulasSemanais: 2,
                padraoBlocos: [2],
                modo: ModoGeminacao.Rigido,
                permiteDividir: false,
                maximoAulasPorDia: 2),
        };
        var requisicao = CriarRequisicaoMinima(turnos: turnos, eventos: eventos);
        var resultado = CriarResultado(
        [
            CriarAlocacao("a1", "ev_g", 1, "manha", 0),
            CriarAlocacao("a2", "ev_g", 1, "manha", 1),
        ]);

        var relatorio = AuditorIndependente.Auditar(requisicao, resultado);

        Assert.False(relatorio.Valido);
        Assert.Contains(
            relatorio.Erros,
            erro => erro.Contains("blocos rígidos", StringComparison.Ordinal));
    }

    [Fact]
    public void JanelasSaoPorTurnoEDiaSemSomarEntreTurnos()
    {
        var turnos = new[]
        {
            CriarTurno(
                "manha",
                "Manhã",
                CriarTempo(0, 420, 50),
                CriarTempo(1, 470, 50),
                CriarTempo(2, 520, 50)),
            CriarTurno(
                "noite",
                "Noite",
                CriarTempo(0, 1140, 45),
                CriarTempo(1, 1185, 45),
                CriarTempo(2, 1230, 45)),
        };

        var eventosFalsa = new[]
        {
            CriarEvento("ev_a", "disc_a", ["turma_manha"], ["prof_1"]),
            CriarEvento("ev_c", "disc_c", ["turma_noite"], ["prof_1"]),
        };
        var requisicaoFalsa = CriarRequisicaoMinima(turnos: turnos, eventos: eventosFalsa);
        var resultadoFalsa = CriarResultado(
        [
            CriarAlocacao("a1", "ev_a", 1, "manha", 0),
            CriarAlocacao("a3", "ev_c", 1, "noite", 2),
        ]);

        var relatorioFalsa = AuditorIndependente.Auditar(requisicaoFalsa, resultadoFalsa);

        Assert.True(relatorioFalsa.Valido);
        Assert.Equal(0, Assert.IsType<int>(relatorioFalsa.Contagens["janelasTotais"]));

        var eventosReais = new[]
        {
            CriarEvento("ev_a", "disc_a", ["turma_manha"], ["prof_1"]),
            CriarEvento("ev_b", "disc_b", ["turma_manha"], ["prof_1"]),
            CriarEvento("ev_c", "disc_c", ["turma_noite"], ["prof_1"]),
        };
        var requisicaoReal = CriarRequisicaoMinima(turnos: turnos, eventos: eventosReais);
        var resultadoReal = CriarResultado(
        [
            CriarAlocacao("a1", "ev_a", 1, "manha", 0),
            CriarAlocacao("a2", "ev_b", 1, "manha", 2),
            CriarAlocacao("a3", "ev_c", 1, "noite", 1),
        ]);

        var relatorioReal = AuditorIndependente.Auditar(requisicaoReal, resultadoReal);

        Assert.True(relatorioReal.Valido);
        Assert.Equal(1, Assert.IsType<int>(relatorioReal.Contagens["janelasTotais"]));
    }

    [Fact]
    public void QuebraDeTravaGeraErro()
    {
        var trava = new Trava
        {
            Id = "tr1",
            IdEvento = "ev_a",
            Dia = 1,
            IdTurno = "manha",
            IndiceTempo = 1,
        };
        var requisicao = CriarRequisicaoMinima(travas: [trava]);
        var resultado = CriarResultado(
            [CriarAlocacao("a1", "ev_a", 1, "manha", 0)]);

        var relatorio = AuditorIndependente.Auditar(requisicao, resultado);

        Assert.False(relatorio.Valido);
        Assert.Contains(
            relatorio.Erros,
            erro => erro.Contains("trava tr1", StringComparison.Ordinal));
    }

    [Fact]
    public void DivergenciaArtificialDeMetricasECusto()
    {
        var requisicao = CriarRequisicaoMinima();
        var resultado = CriarResultado(
            [CriarAlocacao("a1", "ev_a", 1, "manha", 0)],
            custoTotal: 123);

        var relatorio = AuditorIndependente.Auditar(requisicao, resultado);

        Assert.False(relatorio.Valido);
        Assert.Contains(
            relatorio.Erros,
            erro => erro.Contains("metricas.custoTotal", StringComparison.Ordinal));
        Assert.Equal(0.0, relatorio.CustoTotal);
    }

    [Fact]
    public void ItensDeAuditoriaEmitidosDevemCoincidirComRecalculo()
    {
        var globais = CriarGlobaisPadrao() with
        {
            ProibirAulaIsoladaProfessor = new DiretrizProibirAulaIsolada
            {
                Ativa = true,
                Rigor = Rigor.Preferencial,
                Peso = 10,
            },
        };
        var requisicao = CriarRequisicaoMinima(globais: globais);
        var itemEsperado = new ItemAuditoria
        {
            Id = "aud_global_proibirAulaIsoladaProfessor",
            IdRegra = "proibirAulaIsoladaProfessor",
            Origem = OrigemRegra.Global,
            Rigor = Rigor.Preferencial,
            Satisfeita = false,
            Violacoes = 1,
            Penalidade = 10,
            Descricao = "Ocorrências de professor em turno/dia com exatamente uma aula.",
        };
        var resultadoValido = CriarResultado(
            [CriarAlocacao("a1", "ev_a", 1, "manha", 0)],
            custoTotal: 10,
            penalidadePreferencial: 10,
            auditoria: [itemEsperado]);

        var relatorioValido = AuditorIndependente.Auditar(requisicao, resultadoValido);

        Assert.True(relatorioValido.Valido);
        Assert.Empty(relatorioValido.Erros);
        var itemRecalculado = Assert.Single(relatorioValido.ItensAuditoria);
        Assert.Equal("aud_global_proibirAulaIsoladaProfessor", itemRecalculado.Id);
        Assert.Equal("proibirAulaIsoladaProfessor", itemRecalculado.IdRegra);
        Assert.Equal(OrigemRegra.Global, itemRecalculado.Origem);
        Assert.Equal(Rigor.Preferencial, itemRecalculado.Rigor);
        Assert.False(itemRecalculado.Satisfeita);
        Assert.Equal(1, itemRecalculado.Violacoes);
        Assert.Equal(10.0, itemRecalculado.Penalidade);
        Assert.Equal(10.0, relatorioValido.PenalidadePreferencial);
        Assert.Equal(10.0, relatorioValido.CustoTotal);
        Assert.Equal(1, Assert.IsType<int>(relatorioValido.Contagens["proibirAulaIsoladaProfessor"]));

        var itemDivergente = itemEsperado with { Penalidade = 999 };
        var resultadoDivergente = CriarResultado(
            [CriarAlocacao("a1", "ev_a", 1, "manha", 0)],
            custoTotal: 10,
            penalidadePreferencial: 10,
            auditoria: [itemDivergente]);

        var relatorioDivergente = AuditorIndependente.Auditar(requisicao, resultadoDivergente);

        Assert.False(relatorioDivergente.Valido);
        Assert.Contains(
            relatorioDivergente.Erros,
            erro => erro.Contains(
                "auditoria.item[proibirAulaIsoladaProfessor].penalidade",
                StringComparison.Ordinal));
        Assert.Equal(10.0, relatorioDivergente.CustoTotal);
    }

    [Fact]
    public void IdSeguroUsaSha1QuandoUltrapassaCemCaracteres()
    {
        Assert.Equal("aud_global_chave", AuditorIndependente.IdSeguro("aud_global_", "chave"));
        Assert.Equal(
            "aud_regra__7f900025",
            AuditorIndependente.IdSeguro("aud_regra_", new string('a', 100)));
    }

    private static RequisicaoOtimizacao CriarRequisicaoMinima(
        IReadOnlyList<int>? diasLetivos = null,
        IReadOnlyList<Turno>? turnos = null,
        IReadOnlyList<Unidade>? unidades = null,
        IReadOnlyList<Disciplina>? disciplinas = null,
        IReadOnlyList<GrupoRecursos>? grupos = null,
        IReadOnlyList<Sala>? salas = null,
        IReadOnlyList<Turma>? turmas = null,
        IReadOnlyList<Professor>? professores = null,
        IReadOnlyList<EventoMatriz>? eventos = null,
        RestricoesGlobais? globais = null,
        IReadOnlyList<RegraPersonalizadaBase>? regras = null,
        IReadOnlyList<Trava>? travas = null,
        ConfiguracaoPerturbacao? perturbacao = null,
        OpcoesOtimizador? opcoes = null,
        IReadOnlyList<Alocacao>? alocacoesBase = null)
    {
        return new RequisicaoOtimizacao
        {
            VersaoEsquema = 1,
            Calendario = new Calendario
            {
                DiasLetivos = diasLetivos ?? [1],
                Turnos = turnos ??
                [
                    CriarTurno(
                        "manha",
                        "Manhã",
                        CriarTempo(0, 420, 50),
                        CriarTempo(1, 470, 50)),
                    CriarTurno(
                        "noite",
                        "Noite",
                        CriarTempo(0, 1140, 45),
                        CriarTempo(1, 1185, 45)),
                ],
            },
            Entidades = new Entidades
            {
                Unidades = unidades ?? [CriarUnidade("unidade_a", "Unidade A")],
                Disciplinas = disciplinas ??
                [
                    CriarDisciplina("disc_a", carga: CargaCognitiva.Baixa),
                    CriarDisciplina("disc_b", carga: CargaCognitiva.Media),
                    CriarDisciplina("disc_c", carga: CargaCognitiva.Baixa),
                ],
                GruposRecursos = grupos ?? [],
                Salas = salas ?? [CriarSala("sala_1", "unidade_a")],
                Turmas = turmas ??
                [
                    CriarTurma("turma_manha", "manha"),
                    CriarTurma("turma_noite", "noite"),
                ],
                Professores = professores ?? [CriarProfessor("prof_1")],
            },
            MatrizCurricular = eventos ??
            [
                CriarEvento("ev_a", "disc_a", ["turma_manha"], ["prof_1"]),
            ],
            Restricoes = new Restricoes
            {
                Globais = globais ?? CriarGlobaisPadrao(),
                RegrasPersonalizadas = regras ?? [],
            },
            OpcoesOtimizador = opcoes ?? new OpcoesOtimizador
            {
                LimiteTempoSegundos = 10,
                LimiteFolgaRelativa = 0.01,
                Modo = ModoOtimizador.DoZero,
            },
            Travas = travas ?? [],
            Perturbacao = perturbacao ?? new ConfiguracaoPerturbacao
            {
                Ativa = false,
                Pesos = new PesosPerturbacao
                {
                    NovoDiaProfessor = 1000,
                    MudancaDiaTurma = 100,
                    TrocaHorarioMesmoDia = 10,
                },
            },
            AlocacoesBase = alocacoesBase,
        };
    }

    private static RestricoesGlobais CriarGlobaisPadrao()
    {
        return new RestricoesGlobais
        {
            JanelasProfessores = new DiretrizJanelasProfessores
            {
                Ativa = false,
                Rigor = Rigor.Preferencial,
                Peso = 0,
            },
            CompactacaoDiasProfessores = new DiretrizCompactacaoDias
            {
                Ativa = false,
                Rigor = Rigor.Preferencial,
                Peso = 0,
            },
            EvitarMesmaDisciplinaDiasConsecutivos = new DiretrizEvitarDisciplinaConsecutiva
            {
                Ativa = false,
                Rigor = Rigor.Preferencial,
                Peso = 0,
            },
            PriorizarCargaCognitivaAltaInicio = new DiretrizCargaCognitiva
            {
                Ativa = false,
                Rigor = Rigor.Preferencial,
                Peso = 0,
                IndiceMaximoTempo = 1,
            },
            ProibirAulaIsoladaProfessor = new DiretrizProibirAulaIsolada
            {
                Ativa = false,
                Rigor = Rigor.Preferencial,
                Peso = 0,
            },
            RespeitarPreferenciasProfessores = new DiretrizPreferenciasProfessores
            {
                Ativa = false,
                Rigor = Rigor.Preferencial,
                Peso = 0,
            },
        };
    }

    private static ResultadoOtimizacao CriarResultado(
        IReadOnlyList<Alocacao> alocacoes,
        double custoTotal = 0,
        double penalidadeObrigatoria = 0,
        double penalidadePreferencial = 0,
        IReadOnlyList<ItemAuditoria>? auditoria = null,
        StatusResultado status = StatusResultado.Viavel,
        DiferencaPerturbacao? diferenca = null)
    {
        return new ResultadoOtimizacao
        {
            Status = status,
            VersaoMotor = "teste",
            ResolvidoEm = new DateTimeOffset(2026, 2, 1, 9, 0, 0, TimeSpan.FromHours(-3)),
            Metricas = new MetricasResultado
            {
                TempoMontagemMs = 1,
                TempoBuscaMs = 1,
                PicoMemoriaMb = 10,
                CustoTotal = custoTotal,
                PenalidadeObrigatoria = penalidadeObrigatoria,
                PenalidadePreferencial = penalidadePreferencial,
                OtimoComprovado = false,
            },
            Alocacoes = alocacoes,
            Auditoria = auditoria ?? [],
            DiferencaPerturbacao = diferenca,
        };
    }

    private static Alocacao CriarAlocacao(
        string id,
        string idEvento,
        int dia,
        string idTurno,
        int indiceTempo,
        string? idSala = null)
    {
        return new Alocacao
        {
            Id = id,
            IdEvento = idEvento,
            Dia = dia,
            IdTurno = idTurno,
            IndiceTempo = indiceTempo,
            IdSala = idSala,
        };
    }

    private static TempoTurno CriarTempo(
        int indice,
        int inicioMinutos,
        int duracaoMinutos = 50,
        int intervaloApos = 0)
    {
        return new TempoTurno
        {
            Indice = indice,
            Rotulo = $"Tempo {indice + 1}",
            InicioMinutos = inicioMinutos,
            FimMinutos = inicioMinutos + duracaoMinutos,
            IntervaloAposMinutos = intervaloApos,
        };
    }

    private static Turno CriarTurno(string id, string nome, params TempoTurno[] tempos)
    {
        return new Turno
        {
            Id = id,
            Nome = nome,
            Tempos = tempos,
        };
    }

    private static Unidade CriarUnidade(
        string id,
        string nome,
        IReadOnlyDictionary<string, int>? deslocamentos = null)
    {
        return new Unidade
        {
            Id = id,
            Nome = nome,
            DeslocamentosMinutos = deslocamentos ?? new Dictionary<string, int>(),
        };
    }

    private static Disciplina CriarDisciplina(
        string id,
        CargaCognitiva carga = CargaCognitiva.Baixa)
    {
        return new Disciplina
        {
            Id = id,
            Sigla = id.ToUpperInvariant(),
            Nome = $"Disciplina {id}",
            CorHex = "#112233",
            CargaCognitiva = carga,
        };
    }

    private static Sala CriarSala(string id, string idUnidade, int capacidade = 30)
    {
        return new Sala
        {
            Id = id,
            Nome = $"Sala {id}",
            IdUnidade = idUnidade,
            Capacidade = capacidade,
            Tipo = TipoSala.Regular,
            DisciplinasExclusivas = [],
        };
    }

    private static Turma CriarTurma(
        string id,
        string idTurno,
        string idUnidade = "unidade_a",
        string? idSalaBase = null,
        string? idTurmaPai = null)
    {
        return new Turma
        {
            Id = id,
            Nome = $"Turma {id}",
            Serie = "6º ano",
            Segmento = SegmentoEnsino.Fundamental2,
            IdTurno = idTurno,
            IdUnidade = idUnidade,
            QuantidadeAlunos = 20,
            IdSalaBase = idSalaBase,
            IdTurmaPai = idTurmaPai,
        };
    }

    private static Professor CriarProfessor(
        string id,
        IReadOnlyList<string>? disciplinasHabilitadas = null)
    {
        return new Professor
        {
            Id = id,
            Nome = $"Professor {id}",
            DisciplinasHabilitadas = disciplinasHabilitadas ?? ["disc_a", "disc_b", "disc_c"],
            CargaSemanalMinima = 0,
            CargaSemanalMaxima = 30,
            MaximoAulasDiarias = 8,
            MaximoAulasConsecutivas = 8,
            MaximoDiasTrabalho = 7,
            Disponibilidade = [],
        };
    }

    private static EventoMatriz CriarEvento(
        string id,
        string idDisciplina,
        IReadOnlyList<string> idTurmas,
        IReadOnlyList<string> idProfessores,
        int aulasSemanais = 1,
        IReadOnlyList<int>? padraoBlocos = null,
        ModoGeminacao modo = ModoGeminacao.Livre,
        bool permiteDividir = true,
        int? maximoAulasPorDia = null,
        RequisitoSala? requisitoSala = null)
    {
        return new EventoMatriz
        {
            Id = id,
            IdDisciplina = idDisciplina,
            IdTurmas = idTurmas,
            IdProfessores = idProfessores,
            AulasSemanais = aulasSemanais,
            PadraoBlocos = padraoBlocos ?? [.. Enumerable.Repeat(1, aulasSemanais)],
            ModoGeminacao = modo,
            PermiteDividirNoIntervalo = permiteDividir,
            MaximoAulasPorDia = maximoAulasPorDia ?? aulasSemanais,
            RequisitoSala = requisitoSala ?? new RequisitoSala
            {
                Modo = ModoRequisitoSala.Qualquer,
            },
        };
    }
}
