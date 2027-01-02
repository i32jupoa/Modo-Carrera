import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  GraduationCap,
  House,
  Trophy,
  Users,
} from "lucide-react";
import { overall, type Team } from "@/data/teams";
import { usePlayersStore } from "@/store/playersStore";
import { getSortedStandings, type SaveGame } from "@/lib/store";
import {
  ClubCrest,
  CompetitionHeader,
  CompetitionTabs,
} from "@/components/competition/CompetitionUi";
import { PlayerDetailDialog } from "@/components/PlayerDetailDialogLazy";
import { formatMoney } from "@/components/squad/squadUtils";
import { ClubAcademy } from "./ClubAcademy";
import { ClubOverview } from "./ClubOverview";
import { ClubSquad } from "./ClubSquad";
import { ClubTactics } from "./ClubTactics";
import { leagueClubs, leagueInfo } from "./clubUtils";
import { useClubSquad } from "./useClubSquad";

const TABS = [
  { value: "club", label: "Club", icon: House },
  { value: "plantilla", label: "Plantilla", icon: Users },
  { value: "tactica", label: "Táctica y once", icon: ClipboardList },
  { value: "cantera", label: "Cantera", icon: GraduationCap },
] as const;
export type ClubTab = (typeof TABS)[number]["value"];

/** Ficha de un club: cabecera con sus colores, accesos y cuatro secciones. */
export function ClubView({
  save,
  team,
  tab,
  onTab,
  initialPlayer,
  onOpenTeam,
}: {
  save: SaveGame;
  team: Team;
  tab: ClubTab;
  onTab: (tab: ClubTab) => void;
  /** Jugador elegido en el buscador: su ficha se abre al entrar. */
  initialPlayer?: string | null;
  onOpenTeam: (team: Team) => void;
}) {
  const [player, setPlayer] = useState<{ id: string; ids: string[] } | null>(
    initialPlayer ? { id: initialPlayer, ids: [] } : null,
  );
  const mine = team.id === save.myTeamId;
  const league = leagueInfo(team.league);
  const playerStats = usePlayersStore((s) => s.stats);
  const myTeamId = usePlayersStore((s) => s.myTeamId);
  const { squad, rows } = useClubSquad(save, team.id);

  const table = getSortedStandings(save, team.league);
  const index = table.findIndex((row) => row.teamId === team.id);
  const standing = index >= 0 && table[index].played > 0 ? table[index] : null;
  const siblings = useMemo(() => leagueClubs(save, team.league), [save, team.league]);
  const at = siblings.findIndex((item) => item.id === team.id);
  const value = rows.reduce((sum, row) => sum + row.value, 0);
  const age = rows.length ? rows.reduce((sum, row) => sum + row.age, 0) / rows.length : 0;

  const selected = player ? squad.find((item) => String(item.ID) === player.id) : undefined;
  const place = player ? player.ids.indexOf(player.id) : -1;
  const step = (delta: number) => {
    const next = player?.ids[place + delta];
    return place >= 0 && next ? () => setPlayer({ id: next, ids: player!.ids }) : undefined;
  };
  const openPlayer = (id: string, ids: string[] = []) => setPlayer({ id, ids });
  const sibling = (delta: -1 | 1) => {
    const other = siblings[at + delta];
    const Icon = delta < 0 ? ChevronLeft : ChevronRight;
    return (
      <button
        type="button"
        disabled={!other}
        onClick={() => other && onOpenTeam(other)}
        aria-label={other ? `Ver ${other.name}` : "No hay más clubes"}
        title={other?.name}
      >
        {delta < 0 && <Icon aria-hidden="true" />}
        {other && <ClubCrest id={other.id} size={22} />}
        {delta > 0 && <Icon aria-hidden="true" />}
      </button>
    );
  };

  return (
    <>
      <CompetitionHeader
        emblem={<ClubCrest id={team.id} size={72} />}
        eyebrow={[league.country, league.name].filter(Boolean).join(" · ")}
        title={team.name}
        status={mine ? "Tu equipo" : undefined}
        meta={team.city}
        stats={[
          { label: "Media", value: overall(team), tone: "accent" },
          { label: "Jugadores", value: squad.length },
          { label: "Edad media", value: age ? age.toFixed(1).replace(".", ",") : "—" },
          { label: "Valor", value: value ? formatMoney(value) : "—", size: "sm" },
          ...(league.playable
            ? [
                {
                  label: "Puesto",
                  value: standing ? `${index + 1}.º` : "—",
                  hint: standing
                    ? `${standing.points} puntos en ${standing.played} partidos`
                    : undefined,
                },
              ]
            : []),
        ]}
        action={
          <div className="cl-actions">
            {league.playable && (
              <>
                <Link
                  to="/standings"
                  search={{ league: team.league, highlight: team.id }}
                  className="ct-btn ct-btn--ghost ct-btn--sm"
                >
                  <Trophy className="h-3.5 w-3.5" /> Clasificación
                </Link>
                <Link
                  to="/fixtures"
                  search={{ league: team.league, team: team.id }}
                  className="ct-btn ct-btn--ghost ct-btn--sm"
                >
                  <CalendarDays className="h-3.5 w-3.5" /> Calendario
                </Link>
              </>
            )}
            {mine && (
              <Link to="/lineup" className="ct-btn ct-btn--primary ct-btn--sm">
                <ClipboardList className="h-3.5 w-3.5" /> Editar mis tácticas
              </Link>
            )}
          </div>
        }
      />

      <div className="cl-nav">
        <CompetitionTabs
          label={`Secciones de ${team.name}`}
          value={tab}
          onChange={onTab}
          tabs={[...TABS]}
        />
        <div className="cl-siblings" role="group" aria-label="Otros clubes de la liga">
          {sibling(-1)}
          <span>
            {at + 1}/{siblings.length}
          </span>
          {sibling(1)}
        </div>
      </div>

      {tab === "club" && (
        <ClubOverview
          save={save}
          team={team}
          rows={rows}
          onOpenTeam={onOpenTeam}
          onOpenPlayer={openPlayer}
        />
      )}
      {tab === "plantilla" && <ClubSquad rows={rows} onOpen={openPlayer} />}
      {tab === "tactica" && (
        <ClubTactics team={team} squad={squad} mine={mine} onOpenPlayer={openPlayer} />
      )}
      {tab === "cantera" && <ClubAcademy save={save} team={team} mine={mine} />}

      <PlayerDetailDialog
        open={!!selected}
        onClose={() => setPlayer(null)}
        player={selected ?? null}
        team={team}
        stats={selected ? playerStats[String(selected.ID)] : undefined}
        privateMode={false}
        fixtures={[]}
        myTeamId={myTeamId}
        showMorale={false}
        onPrev={step(-1)}
        onNext={step(1)}
        navLabel={place >= 0 ? `${place + 1} de ${player!.ids.length}` : undefined}
      />
    </>
  );
}
