/**
 * Previa de un partido continental por jugar (Libertadores / Sudamericana /
 * AFC): fecha, ronda/grupo, clasificación del grupo y forma reciente de
 * ambos equipos dentro de la competición. Si es la vuelta de una llave,
 * muestra el resultado de la ida y el global provisional.
 *
 * Los partidos ya jugados no pasan por aquí: se abren con el mismo
 * detalle que la Champions (`MatchStatsModal`).
 */
import { CalendarDays, Play } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TeamLogo } from "@/components/TeamLogo";
import { CompetitionLogo } from "@/components/CompetitionLogo";
import { LEAGUES, teamById } from "@/data/teams";
import type { Fixture, Standing } from "@/lib/season";
import {
  CONTINENTAL_NAMES,
  formatContinentalDate,
  parseGroupRound,
  teamForm,
  type ContinentalKey,
  type FormResult,
} from "@/lib/continentalView";

function teamName(id: string): string {
  try {
    return teamById(id).name;
  } catch {
    return id;
  }
}
function leagueNameOf(id: string): string {
  try {
    const t = teamById(id);
    return LEAGUES[String(t.league)]?.name ?? String(t.league);
  } catch {
    return "";
  }
}

export function FormChips({ form }: { form: FormResult[] }) {
  if (form.length === 0) {
    return <span className="text-[0.65rem] text-muted-foreground">Sin partidos aún</span>;
  }
  const styles: Record<FormResult, string> = {
    W: "bg-emerald-500/20 text-emerald-300 border-emerald-400/40",
    D: "bg-zinc-500/20 text-zinc-300 border-zinc-400/40",
    L: "bg-red-500/20 text-red-300 border-red-400/40",
  };
  const labels: Record<FormResult, string> = { W: "V", D: "E", L: "D" };
  return (
    <span
      className="inline-flex items-center gap-1"
      aria-label={`Forma: ${form.map((f) => labels[f]).join(" ")}`}
    >
      {form.map((f, i) => (
        <span
          key={i}
          className={`flex h-4 w-4 items-center justify-center rounded-full border text-[0.55rem] font-black ${styles[f]}`}
        >
          {labels[f]}
        </span>
      ))}
    </span>
  );
}

type Props = {
  fixture: Fixture | null;
  comp: ContinentalKey;
  /** Todos los fixtures de la competición (forma e ida de la llave). */
  fixtures: Fixture[];
  /** Tabla del grupo del partido, si es de fase de grupos. */
  groupTable?: { letter: string; rows: Standing[] } | null;
  myTeamId?: string;
  /** Solo si es el próximo del usuario y ya llegó su fecha: jugarlo en vivo (fase L). */
  onPlay?: () => void;
  onClose: () => void;
};

export function ContinentalMatchPreview({
  fixture,
  comp,
  fixtures,
  groupTable,
  myTeamId,
  onPlay,
  onClose,
}: Props) {
  if (!fixture) return null;
  const group = parseGroupRound(fixture.round);
  const firstLeg = fixture.id.endsWith("-l2")
    ? fixtures.find((f) => f.id === fixture.id.replace(/-l2$/, "-l1"))
    : undefined;
  const isMine = fixture.homeId === myTeamId || fixture.awayId === myTeamId;

  const side = (teamId: string) => (
    <div className="flex min-w-0 flex-1 flex-col items-center gap-1.5 text-center">
      <TeamLogo teamName={teamName(teamId)} leagueName={leagueNameOf(teamId)} size={52} />
      <span
        className={`text-sm leading-tight ${teamId === myTeamId ? "font-black text-primary" : "font-bold"}`}
      >
        {teamName(teamId)}
      </span>
      <span className="text-[0.65rem] uppercase tracking-wide text-muted-foreground">
        {leagueNameOf(teamId)}
      </span>
      <FormChips form={teamForm(fixtures, teamId)} />
    </div>
  );

  return (
    <Dialog open={!!fixture} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto border-border/70 bg-background/95 backdrop-blur-xl sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-black">
            <CompetitionLogo competition={comp} className="h-8 w-8" />
            Previa del partido
          </DialogTitle>
          <DialogDescription>
            {CONTINENTAL_NAMES[comp]} · {fixture.round ?? "Eliminatoria"}
            {isMine ? " · Tu partido" : ""}
          </DialogDescription>
        </DialogHeader>

        <div
          className="rounded-xl border p-4"
          style={{
            borderColor: "color-mix(in srgb, var(--comp-accent) 45%, transparent)",
            background: "color-mix(in srgb, var(--comp-accent) 8%, transparent)",
          }}
        >
          <div className="flex items-start justify-between gap-3">
            {side(fixture.homeId)}
            <span
              className="shrink-0 pt-4 text-xs font-black uppercase tracking-widest"
              style={{ color: "var(--comp-accent)" }}
            >
              vs
            </span>
            {side(fixture.awayId)}
          </div>
          <p className="mt-4 flex items-center justify-center gap-1.5 border-t border-border/60 pt-3 text-xs text-muted-foreground">
            <CalendarDays className="h-3.5 w-3.5" />
            {formatContinentalDate(fixture.date)}
            {group ? ` · Grupo ${group.group} · Jornada ${group.matchday}` : ""}
          </p>
          {firstLeg?.result && (
            <p className="mt-2 text-center text-xs font-semibold">
              Ida: {teamName(firstLeg.homeId)} {firstLeg.result.homeGoals}–
              {firstLeg.result.awayGoals} {teamName(firstLeg.awayId)}
              <span className="text-muted-foreground">
                {" "}
                · Global provisional: {teamName(fixture.homeId)} {firstLeg.result.awayGoals}–
                {firstLeg.result.homeGoals} {teamName(fixture.awayId)}
              </span>
            </p>
          )}
          {onPlay && (
            <>
              <button
                type="button"
                onClick={onPlay}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-black text-black transition hover:brightness-110"
                style={{ background: "var(--comp-accent)" }}
              >
                <Play className="h-4 w-4" /> Jugar en vivo
              </button>
              <p className="mt-2 text-center text-[0.65rem] leading-snug text-muted-foreground">
                Minuto a minuto, como la liga o Europa.
              </p>
            </>
          )}
        </div>

        {groupTable && (
          <section aria-label={`Clasificación del grupo ${groupTable.letter}`}>
            <h3 className="mb-2 text-sm font-bold">Clasificación · Grupo {groupTable.letter}</h3>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[0.65rem] uppercase tracking-wide text-muted-foreground">
                  <th className="py-1 pr-2">#</th>
                  <th>Equipo</th>
                  <th className="text-center">PJ</th>
                  <th className="text-center">DG</th>
                  <th className="text-right">Pts</th>
                </tr>
              </thead>
              <tbody>
                {groupTable.rows.map((row, i) => {
                  const inMatch = row.teamId === fixture.homeId || row.teamId === fixture.awayId;
                  return (
                    <tr
                      key={row.teamId}
                      className={`border-t border-border/40 ${inMatch ? "font-bold" : "text-muted-foreground"}`}
                      style={
                        inMatch
                          ? {
                              background: "color-mix(in srgb, var(--comp-accent) 10%, transparent)",
                            }
                          : undefined
                      }
                    >
                      <td className="py-1.5 pr-2">{i + 1}</td>
                      <td>
                        <span className="flex items-center gap-2">
                          <TeamLogo
                            teamName={teamName(row.teamId)}
                            leagueName={leagueNameOf(row.teamId)}
                            size={20}
                          />
                          <span className="truncate">{teamName(row.teamId)}</span>
                        </span>
                      </td>
                      <td className="text-center">{row.played}</td>
                      <td className="text-center">{row.gd > 0 ? `+${row.gd}` : row.gd}</td>
                      <td className="text-right font-bold">{row.points}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        )}
      </DialogContent>
    </Dialog>
  );
}
