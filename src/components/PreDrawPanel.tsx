import { CalendarDays, Shuffle } from "lucide-react";
import { TeamLogo } from "@/components/TeamLogo";
import { DrawPotsPanel, TeamMediaBadge } from "@/components/drawCeremonyShared";
import { LEAGUES, teamById, type LeagueId } from "@/data/teams";
import { sortTeamsByMedia } from "@/lib/drawPots";

function safeTeam(id: string) {
  try {
    return teamById(id);
  } catch {
    return { id, name: id, league: "premier" as LeagueId };
  }
}

export function formatDrawDate(iso?: string): string {
  if (!iso) return "";
  const date = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("es-ES", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function TeamChip({ id, myTeamId }: { id: string; myTeamId?: string }) {
  const team = safeTeam(id);
  const mine = id === myTeamId;
  return (
    <li
      data-predraw-team={id}
      className={`flex items-center gap-1.5 rounded-full border px-2 py-1 text-xs font-semibold ${
        mine
          ? "border-primary bg-primary/15 text-primary"
          : "border-border bg-muted/40 text-muted-foreground"
      }`}
    >
      <TeamLogo
        teamName={team.name}
        leagueName={LEAGUES[team.league as LeagueId]?.name ?? team.league}
        size={16}
      />
      <span className="truncate">{team.name}</span>
      {mine ? <span className="text-[0.6rem] font-black">TÚ</span> : null}
      <TeamMediaBadge id={id} />
    </li>
  );
}

/**
 * Vista previa de un sorteo aún no celebrado (anti-spoiler): clasificados
 * (y bombos si se conocen), plazas pendientes y fecha. Nunca grupos ni
 * cruces: eso solo se ve tras el sorteo.
 */
export function PreDrawPanel({
  title,
  date,
  participants,
  myTeamId,
  pots,
  pendingSlots = 0,
  pendingLabel = "Plaza por decidir",
  note,
}: {
  title: string;
  /** Fecha ISO del sorteo. */
  date?: string;
  participants: string[];
  myTeamId?: string;
  /** Bombos ya conocidos (cada bombo, lista de equipos). */
  pots?: string[][];
  /** Plazas aún sin dueño (p. ej. ganadores de rondas clasificatorias). */
  pendingSlots?: number;
  pendingLabel?: string;
  note?: string;
}) {
  // Sin duplicados y ordenados por media descendente, igual que los bombos.
  const uniqueParticipants = sortTeamsByMedia(participants);
  const total = uniqueParticipants.length + pendingSlots;
  return (
    <section
      aria-label={title}
      className="cp-draw mx-auto w-full max-w-5xl space-y-4 rounded-2xl border border-border bg-card/50 p-4 md:p-5"
    >
      <header className="flex flex-wrap items-start gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-primary/15 text-primary">
          <Shuffle className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-black">{title}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            <CalendarDays
              className="mr-1.5 inline-block h-4 w-4 align-[-0.2em]"
              aria-hidden="true"
            />
            {date ? (
              <span>
                Sorteo el <strong className="text-foreground">{formatDrawDate(date)}</strong>
              </span>
            ) : (
              <span>Sorteo pendiente</span>
            )}{" "}
            <span>
              · {total} equipos · los cruces se conocerán tras el sorteo, de momento estos son los
              clasificados.
            </span>
          </p>
          {note ? <p className="mt-1 text-xs text-muted-foreground">{note}</p> : null}
        </div>
      </header>

      {pots && pots.length > 0 ? (
        <DrawPotsPanel pots={pots} myTeamId={myTeamId} />
      ) : (
        <div>
          <h3 className="mb-2 text-xs font-black uppercase tracking-widest text-muted-foreground">
            Clasificados para el sorteo · ordenados por media
          </h3>
          <ul className="flex flex-wrap gap-1.5" aria-label="Clasificados para el sorteo">
            {uniqueParticipants.map((id) => (
              <TeamChip key={id} id={id} myTeamId={myTeamId} />
            ))}
          </ul>
        </div>
      )}

      {pendingSlots > 0 && (
        <div>
          <h3 className="mb-2 text-xs font-black uppercase tracking-widest text-muted-foreground">
            Plazas pendientes ({pendingSlots})
          </h3>
          <ul className="flex flex-wrap gap-1.5" aria-label="Plazas pendientes">
            {Array.from({ length: pendingSlots }, (_, index) => (
              <li
                key={index}
                className="rounded-full border border-dashed border-border px-2 py-1 text-xs font-semibold text-muted-foreground"
              >
                {pendingLabel}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
