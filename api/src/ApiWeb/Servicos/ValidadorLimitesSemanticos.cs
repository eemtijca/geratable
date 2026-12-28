// Tetos semânticos de domínio aplicados antes de qualquer enfileiramento.
using ApiWeb.Configuracao;
using ContratosCompartilhados;

namespace ApiWeb.Servicos;

public static class ValidadorLimitesSemanticos
{
    public static IReadOnlyList<string> Validar(RequisicaoOtimizacao requisicao, OpcoesLimites limites)
    {
        var erros = new List<string>();
        var turmas = requisicao.Entidades?.Turmas;
        if (turmas is not null && turmas.Count > limites.MaxTurmas)
            erros.Add($"entidades.turmas: máximo de {limites.MaxTurmas} turmas excedido ({turmas.Count}).");
        var professores = requisicao.Entidades?.Professores;
        if (professores is not null && professores.Count > limites.MaxProfessores)
            erros.Add($"entidades.professores: máximo de {limites.MaxProfessores} professores excedido ({professores.Count}).");
        var turnos = requisicao.Calendario?.Turnos;
        if (turnos is not null)
        {
            if (turnos.Count > limites.MaxTurnos)
                erros.Add($"calendario.turnos: máximo de {limites.MaxTurnos} turnos excedido ({turnos.Count}).");
            var indice = 0;
            foreach (var turno in turnos)
            {
                if (turno?.Tempos is not null && turno.Tempos.Count > limites.MaxTemposPorTurno)
                {
                    erros.Add($"calendario.turnos[{indice}].tempos: máximo de {limites.MaxTemposPorTurno} tempos por turno excedido ({turno.Tempos.Count}).");
                }
                indice++;
            }
        }
        var eventos = requisicao.MatrizCurricular;
        if (eventos is not null && eventos.Count > limites.MaxEventos)
            erros.Add($"matrizCurricular: máximo de {limites.MaxEventos} eventos excedido ({eventos.Count}).");
        var regras = requisicao.Restricoes?.RegrasPersonalizadas;
        if (regras is not null && regras.Count > limites.MaxRegras)
            erros.Add($"restricoes.regrasPersonalizadas: máximo de {limites.MaxRegras} regras excedido ({regras.Count}).");
        return erros;
    }
}
