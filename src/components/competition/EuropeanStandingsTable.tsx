import { Fragment } from "react";
import { TeamBadge } from "@/components/TeamBadge";
import { TeamLogo } from "@/components/TeamLogo";
import { TeamForm } from "@/components/TeamForm";
import { teamById, LEAGUES, type LeagueId } from "@/data/teams";
import { sortUCLTable, type UCLTableEntry } from "@/data/ucl";
import type { SaveGame } from "@/lib/store";
import { getTeamFormsForCompetition } from "@/lib/teamForm";

type EuropeanCompetition = "ucl" | "uel" | "uecl";

type EuropeanStandingsTableProps = {
  table: UCLTableEntry[];
  userTeamId: string;
  save: SaveGame;
  competition: EuropeanCompetition;
};

function getLeagueName(leagueId: string): string {
  return LEAGUES[leagueId as LeagueId]?.name || leagueId;
}

/**
 * Clasificación europea con las mismas proporciones compactas que la tabla de
 * liga nacional. Se conservan los cortes UEFA: octavos directos (1–8),
 * play-offs (9–24) y eliminación (25–36).
 */
export function EuropeanStandingsTable({
  table,
  userTeamId,
  save,
  competition,
}: EuropeanStandingsTableProps) {
  const sorted = sortUCLTable(table);
  const formsByTeam = getTeamFormsForCompetition(save, 5, competition);

  return (
    <section className="cp-table">
      <header className="cp-table__head">
        <h2>Clasificación</h2>
        <span>Fase de Liga</span>
      </header>

      <div className="overflow-x-auto">
        <table className="min-w-[34rem]" aria-label="Clasificación · Fase de Liga">
          <thead>
            <tr>
              <th className="w-12 pl-4 text-left">#</th>
              <th className="px-1 text-left">Equipo</th>
              <th className="w-9">PJ</th>
              <th className="w-9">V</th>
              <th className="w-9">E</th>
              <th className="w-9">D</th>
              <th className="hidden w-9 sm:table-cell">GF</th>
              <th className="hidden w-9 sm:table-cell">GC</th>
              <th className="w-10">DG</th>
              <th className="w-11">PTS</th>
              <th className="w-[7rem]">Forma</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((entry, index) => {
              const position = index + 1;
              const isUser = entry.teamId === userTeamId;
              const zone = position <= 8 ? "direct" : position <= 24 ? "playoff" : "out";
              let team: ReturnType<typeof teamById> | null = null;
              try {
                team = teamById(entry.teamId, {
                  teamLeagueOverrides: save.teamLeagueOverrides ?? {},
                });
              } catch {
                team = null;
              }

              return (
                <Fragment key={entry.teamId}>
                  {position === 9 && (
                    <tr className="cp-table__cut" data-zone="playoff">
                      <td colSpan={11}>Acceso a play-offs · posiciones 9–24</td>
                    </tr>
                  )}
                  {position === 25 && (
                    <tr className="cp-table__cut" data-zone="out">
                      <td colSpan={11}>Eliminados · posiciones 25–36</td>
                    </tr>
                  )}
                  <tr
                    title={
                      zone === "direct"
                        ? "Acceso directo a octavos"
                        : zone === "playoff"
                          ? "Acceso a play-offs"
                          : "Eliminado"
                    }
                    data-team={entry.teamId}
                    data-zone={zone}
                    data-mine={isUser || undefined}
                  >
                    <td className="py-2 pl-4 pr-1">
                      <span className="cp-table__pos">{position}</span>
                    </td>
                    <td className="px-1 py-1.5">
                      <span className="flex min-w-0 items-center gap-2">
                        {team ? (
                          <TeamLogo
                            teamName={team.name}
                            leagueName={getLeagueName(team.league)}
                            size={24}
                          />
                        ) : (
                          <TeamBadge teamId={entry.teamId} size={24} />
                        )}
                        <span className="cp-table__team truncate font-semibold">
                          {team?.name ?? entry.teamId}
                        </span>
                      </span>
                    </td>
                    <td className="text-center text-muted-foreground">{entry.played}</td>
                    <td className="text-center">{entry.won}</td>
                    <td className="text-center">{entry.drawn}</td>
                    <td className="text-center">{entry.lost}</td>
                    <td className="hidden text-center sm:table-cell">{entry.gf}</td>
                    <td className="hidden text-center sm:table-cell">{entry.ga}</td>
                    <td
                      className={`text-center font-semibold ${
                        entry.gd > 0 ? "text-emerald-400" : entry.gd < 0 ? "text-destructive" : ""
                      }`}
                    >
                      {entry.gd > 0 ? `+${entry.gd}` : entry.gd}
                    </td>
                    <td className="cp-table__pts text-center">{entry.points}</td>
                    <td className="pr-3 text-center">
                      <TeamForm results={formsByTeam.get(entry.teamId) ?? []} />
                    </td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      <footer className="cp-table__foot">
        <span>
          <i aria-hidden="true" className="cp-key" data-zone="direct" />
          Octavos directos · 1–8
        </span>
        <span>
          <i aria-hidden="true" className="cp-key" data-zone="playoff" />
          Play-offs · 9–24
        </span>
        <span>
          <i aria-hidden="true" className="cp-key" data-zone="out" />
          Eliminados · 25–36
        </span>
        <span>
          <i aria-hidden="true" className="cp-key" data-zone="mine" />
          Tu equipo
        </span>
      </footer>
    </section>
  );
}
