import { useEffect } from "react";
import { TeamLogo } from "@/components/TeamLogo";
import { LEAGUES, teamById, type LeagueId } from "@/data/teams";
import { normalizePotsForDisplay, teamMedia } from "@/lib/drawPots";

/**
 * Piezas compartidas de la ceremonia de sorteo (europeas y modal genérico):
 * media visible junto a cada equipo, panel de bombos ordenados por media y
 * escenario de extracción con el último equipo/cruce en grande.
 */

export function safeDrawTeam(id: string) {
  try {
    return teamById(id);
  } catch {
    return { id, name: id, league: "premier" as LeagueId };
  }
}

export function DrawTeamLogo({ id, size = 28 }: { id: string; size?: number }) {
  const team = safeDrawTeam(id);
  return (
    <span
      className="inline-grid shrink-0 place-items-center overflow-hidden"
      style={{ width: size, height: size }}
    >
      <TeamLogo
        teamName={team.name}
        leagueName={LEAGUES[team.league as LeagueId]?.name ?? team.league}
        size={size}
      />
    </span>
  );
}

/** Media del equipo en una pastilla, siempre junto al nombre. */
export function TeamMediaBadge({ id, className = "" }: { id: string; className?: string }) {
  const media = teamMedia(id);
  if (!media) return null;
  return (
    <span
      data-team-media={id}
      title={`Media ${media}`}
      className={`shrink-0 rounded-md bg-foreground/10 px-1.5 py-0.5 text-[0.65rem] font-black tabular-nums ${className}`}
    >
      {media}
    </span>
  );
}

const POT_ACCENTS = [
  "border-yellow-500/50 bg-yellow-500/10",
  "border-slate-400/50 bg-slate-400/10",
  "border-amber-600/50 bg-amber-600/10",
  "border-zinc-500/50 bg-zinc-500/10",
];
const POT_TITLES = ["text-yellow-500", "text-slate-400", "text-amber-500", "text-zinc-400"];

/**
 * Bombos visibles con medias. La composición llega ya decidida (sorteo por
 * media o columnas de grupos ya calculados); aquí solo se ordena cada bombo
 * por media, se eliminan duplicados y se marca tu equipo y tus rivales ya
 * extraídos.
 */
export function DrawPotsPanel({
  pots,
  myTeamId,
  rivalIds,
  compact = false,
}: {
  pots: readonly (readonly string[])[];
  myTeamId?: string;
  /** Rivales del usuario ya revelados: se marcan RIVAL en su bombo. */
  rivalIds?: ReadonlySet<string>;
  compact?: boolean;
}) {
  const displayPots = normalizePotsForDisplay(pots).filter((pot) => pot.length > 0);
  if (displayPots.length === 0) return null;
  return (
    <section aria-label="Bombos del sorteo" className="space-y-2">
      <h3 className="text-xs font-black uppercase tracking-widest text-muted-foreground">
        Bombos por media
      </h3>
      <div className={`grid gap-2 ${compact ? "grid-cols-1" : "sm:grid-cols-2 xl:grid-cols-4"}`}>
        {displayPots.map((pot, potIndex) => (
          <div
            key={potIndex}
            className={`rounded-xl border bg-gradient-to-b to-transparent p-2.5 ${POT_ACCENTS[potIndex % POT_ACCENTS.length]}`}
          >
            <h4
              className={`mb-1.5 flex items-baseline justify-between text-[0.68rem] font-black uppercase tracking-widest ${POT_TITLES[potIndex % POT_TITLES.length]}`}
            >
              Bombo {potIndex + 1}
              <span className="text-[0.6rem] font-bold normal-case tracking-normal text-muted-foreground">
                media {teamMedia(pot[0])}–{teamMedia(pot[pot.length - 1])}
              </span>
            </h4>
            <ul className="space-y-0.5" aria-label={`Bombo ${potIndex + 1}`}>
              {pot.map((id) => {
                const mine = id === myTeamId;
                const rival = rivalIds?.has(id) ?? false;
                return (
                  <li
                    key={id}
                    data-pot-team={id}
                    data-predraw-team={id}
                    className={`flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-xs ${
                      mine
                        ? "bg-primary/20 font-black text-primary ring-1 ring-primary/50"
                        : rival
                          ? "bg-emerald-500/15 font-bold ring-1 ring-emerald-500/40"
                          : "text-muted-foreground"
                    }`}
                  >
                    <DrawTeamLogo id={id} size={16} />
                    <span className="min-w-0 flex-1 truncate">{safeDrawTeam(id).name}</span>
                    {mine && <span className="text-[0.58rem] font-black">TÚ</span>}
                    {rival && !mine && (
                      <span className="text-[0.58rem] font-black text-emerald-500">RIVAL</span>
                    )}
                    <TeamMediaBadge id={id} />
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

/**
 * Escenario de extracción: el último equipo o cruce revelado, en grande con
 * escudo, nombre y media. `teams` son los protagonistas (1 = bola extraída,
 * 2 = cruce, 4 = grupo); `mine` destaca el camino del usuario.
 */
export function DrawExtractionStage({
  label,
  teams,
  myTeamId,
  accent,
}: {
  label: string;
  teams: string[];
  myTeamId?: string;
  accent?: string;
}) {
  const uniqueTeams = [...new Set(teams.filter(Boolean))];
  if (uniqueTeams.length === 0) return null;
  const mine = myTeamId ? uniqueTeams.includes(myTeamId) : false;
  return (
    <section
      aria-label={`Última extracción: ${label}`}
      data-extraction-stage
      className={`relative overflow-hidden rounded-2xl border px-4 py-5 text-center shadow-lg ${
        mine ? "border-primary/70 ring-2 ring-primary/40" : "border-border"
      }`}
      style={{
        background: `radial-gradient(ellipse at 50% -20%, color-mix(in oklab, ${accent ?? "var(--comp-c-bright, var(--primary))"} 38%, transparent), transparent 65%), linear-gradient(180deg, color-mix(in oklab, var(--card) 82%, black), var(--card))`,
      }}
    >
      <p className="text-[0.65rem] font-black uppercase tracking-[0.28em] text-muted-foreground">
        {label}
        {mine ? " · tu camino" : ""}
      </p>
      <div className="mt-3 flex flex-wrap items-start justify-center gap-x-6 gap-y-3">
        {uniqueTeams.map((id, index) => (
          <div key={id} className="flex items-start gap-6">
            {index > 0 && uniqueTeams.length === 2 && (
              <span className="mt-8 rounded-full bg-foreground/10 px-2.5 py-1 text-xs font-black text-muted-foreground">
                VS
              </span>
            )}
            <figure className="flex w-32 flex-col items-center gap-1.5">
              <span
                className={`grid h-24 w-24 place-items-center rounded-full bg-white/5 ring-2 ${
                  id === myTeamId ? "ring-primary" : "ring-white/15"
                }`}
              >
                <DrawTeamLogo id={id} size={72} />
              </span>
              <figcaption
                className={`w-full truncate text-base font-black ${
                  id === myTeamId ? "text-primary" : ""
                }`}
              >
                {safeDrawTeam(id).name}
              </figcaption>
              <span className="flex items-center gap-1.5 text-[0.65rem] font-bold uppercase tracking-wider text-muted-foreground">
                {id === myTeamId ? "Tú · " : ""}Media
                <TeamMediaBadge id={id} className="text-xs" />
              </span>
            </figure>
          </div>
        ))}
      </div>
    </section>
  );
}

/**
 * Extracción automática paso a paso: avanza sola cada `intervalMs` mientras
 * queden elementos, sin bloquear (el botón de saltar sigue disponible). Se
 * detiene al llegar al final o si `active` pasa a falso.
 */
export function useAutoReveal({
  active,
  visible,
  total,
  onNext,
  intervalMs = 1100,
}: {
  active: boolean;
  visible: number;
  total: number;
  onNext: () => void;
  intervalMs?: number;
}) {
  useEffect(() => {
    if (!active || visible >= total) return;
    const timer = window.setTimeout(onNext, intervalMs);
    return () => window.clearTimeout(timer);
  }, [active, visible, total, onNext, intervalMs]);
}
