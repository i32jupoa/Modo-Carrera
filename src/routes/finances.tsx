import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { loadSave, type SaveGame } from "@/lib/store";
import { LEAGUES, teamById } from "@/data/teams";
import { getRealisticTeamObjectives } from "@/lib/teamObjectives";
import { transfersForClub } from "@/lib/transfers/TransferHistory";
import { usePlayersStore } from "@/store/playersStore";
import { FinancesPage } from "@/components/finance/FinancesPage";

/**
 * Finanzas (Fase J, P1-11) + Vida del club (Fase L). Envoltorio de
 * ruta: lee el save y el presupuesto de playersStore y delega en
 * FinancesPage. El save es estado local para que las acciones del
 * panel (prensa, entrenamiento, ofertas) se reflejen al momento.
 */
export const Route = createFileRoute("/finances")({ component: FinancesRoute });

function FinancesRoute() {
  const navigate = useNavigate();
  const [save, setSave] = useState<SaveGame | null>(() => loadSave());
  const budget = usePlayersStore((s) => s.budget);
  const wageBudget = usePlayersStore((s) => s.wageBudget);
  const wageBill = usePlayersStore((s) => s.wageBill);

  const club = useMemo(() => {
    if (!save?.myTeamId) return null;
    try {
      return teamById(save.myTeamId, { teamLeagueOverrides: save.teamLeagueOverrides });
    } catch {
      return null;
    }
  }, [save?.myTeamId, save?.teamLeagueOverrides]);

  const objectives = useMemo(
    () =>
      club
        ? getRealisticTeamObjectives(club, {
            teamLeagueOverrides: save?.teamLeagueOverrides,
          })
        : [],
    [club, save?.teamLeagueOverrides],
  );

  const clubTransfers = useMemo(
    () => (save?.myTeamId ? transfersForClub(save.myTeamId) : []),
    [save?.myTeamId],
  );

  return (
    <FinancesPage
      save={save}
      clubName={club?.name}
      leagueName={club ? (LEAGUES[String(club.league)]?.name ?? String(club.league)) : undefined}
      budget={budget}
      wageBudget={wageBudget}
      wageBill={wageBill}
      objectives={objectives}
      clubTransfers={clubTransfers}
      onSaveChange={setSave}
      onNavigate={(to) => {
        void navigate({ to: to as never });
      }}
    />
  );
}
