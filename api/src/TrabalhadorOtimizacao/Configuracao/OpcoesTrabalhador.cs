// Opções próprias do trabalhador e do subprocesso MotorCli.
using ApiWeb.Infraestrutura.Redis.Compartilhado;

namespace TrabalhadorOtimizacao.Configuracao;

public sealed class OpcoesTrabalhador
{
    public OpcoesRedis Redis { get; set; } = new();
    public OpcoesFila Fila { get; set; } = new();
    public OpcoesMotor Motor { get; set; } = new();

    public void Validar()
    {
        Redis.Validar();
        Fila.Validar();
        Motor.Validar();
    }
}

public sealed class OpcoesMotor
{
    public string Executavel { get; set; } = "dotnet";
    public string CaminhoDll { get; set; } = "MotorCli.dll";
    public int Threads { get; set; } = 4;
    public int WatchdogGraciosidadeSegundos { get; set; } = 15;
    public int CancelamentoGraciosidadeSegundos { get; set; } = 5;
    public int IntervaloPollingMs { get; set; } = 100;
    public int LimiteTempoMaximoSegundos { get; set; } = 180;

    public void Validar()
    {
        if (string.IsNullOrWhiteSpace(Executavel))
            throw new InvalidOperationException("Motor:Executavel é obrigatório.");
        if (string.IsNullOrWhiteSpace(CaminhoDll))
            throw new InvalidOperationException("Motor:CaminhoDll é obrigatório.");
        if (Threads is < 1 or > 4)
            throw new InvalidOperationException("Motor:Threads deve estar entre 1 e 4; produção usa 4.");
        if (WatchdogGraciosidadeSegundos is < 1 or > 120)
            throw new InvalidOperationException("Motor:WatchdogGraciosidadeSegundos deve estar entre 1 e 120.");
        if (CancelamentoGraciosidadeSegundos is < 1 or > 60)
            throw new InvalidOperationException("Motor:CancelamentoGraciosidadeSegundos deve estar entre 1 e 60.");
        if (IntervaloPollingMs is < 10 or > 5000)
            throw new InvalidOperationException("Motor:IntervaloPollingMs deve estar entre 10 e 5000.");
        if (LimiteTempoMaximoSegundos is < 1 or > 180)
            throw new InvalidOperationException("Motor:LimiteTempoMaximoSegundos deve estar entre 1 e 180.");
    }
}
