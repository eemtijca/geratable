namespace MotorOtimizacao;

public sealed class ErroContrato : Exception
{
    public ErroContrato(string codigo, string mensagem, IReadOnlyList<string>? problemas = null)
        : base(mensagem)
    {
        Codigo = codigo;
        Problemas = problemas ?? [];
    }

    public string Codigo { get; }
    public IReadOnlyList<string> Problemas { get; }
}

public sealed class ErroPreProcessamento : Exception
{
    public ErroPreProcessamento(IReadOnlyList<string> erros)
        : base(string.Join("; ", erros))
    {
        Erros = erros;
    }

    public IReadOnlyList<string> Erros { get; }
}
