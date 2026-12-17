import { useCallback, useMemo, useState } from "react";
import { Check, Pause, Play, Shuffle, SkipForward, Trophy, X } from "lucide-react";
import { TeamLogo } from "@/components/TeamLogo";
import { LEAGUES, teamById, type LeagueId } from "@/data/teams";
import type { DrawCeremony } from "@/lib/drawCeremonies";
import { PreDrawPanel } from "@/components/PreDrawPanel";
import {
  DrawExtractionStage,
  DrawPotsPanel,
  TeamMediaBadge,
  useAutoReveal,
} from "@/components/drawCeremonyShared";
import { sortTeamsByMedia } from "@/lib/drawPots";

function safeTeam(id: string) {
  try {
    return teamById(id);
  } catch {
    return { id, name: id, league: "premier" as LeagueId };
  }
}

function TeamMark({ id, size = 28 }: { id: string; size?: number }) {
  const team = safeTeam(id);
  return (
    <TeamLogo
      teamName={team.name}
      leagueName={LEAGUES[team.league as LeagueId]?.name ?? team.league}
      size={size}
    />
  );
}

/**
 * Ceremonia común para Libertadores, Sudamericana, AFC, Concacaf,
 * clasificatorias europeas y semifinales de supercopa (España y Arabia Saudí). Revela grupos/cruces uno a
 * uno, marca el camino del usuario y deja el cuadro completo consultable.
 * También sirve para ver el resultado de un sorteo automático sin usuario.
 */
export function DrawCeremonyModal({
  ceremony,
  myTeamId,
  auto = false,
  currentDate,
  onClose,
  onComplete,
}: {
  ceremony: DrawCeremony;
  myTeamId: string;
  auto?: boolean;
  /**
   * Fecha actual del juego. Si el acceso se abre antes del sorteo, el modal
   * es solo consulta previa (clasificados y fecha), nunca revela cruces ni
   * permite adelantar la ceremonia. Sin fecha se asume el día del sorteo.
   */
  currentDate?: string;
  onClose: () => void;
  onComplete: () => void;
}) {
  const beforeDraw = Boolean(currentDate && currentDate < ceremony.date);
  const items = useMemo(() => {
    if (ceremony.groups?.length) {
      return ceremony.groups.map((group, index) => ({
        id: `group-${index}`,
        title: `Grupo ${String.fromCharCode(65 + index)}`,
        teams: group,
        mine: group.includes(myTeamId),
      }));
    }
    return (ceremony.pairings ?? []).map(([home, away], index) => ({
      id: `tie-${index}`,
      title: `Cruce ${index + 1}`,
      teams: [home, away],
      mine: home === myTeamId || away === myTeamId,
    }));
  }, [ceremony, myTeamId]);
  const [started, setStarted] = useState(auto && !beforeDraw);
  const [visible, setVisible] = useState(auto && !beforeDraw ? items.length : 0);
  const [autoPlay, setAutoPlay] = useState(false);
  const done = started && visible >= items.length;
  const revealNext = useCallback(
    () => setVisible((value) => Math.min(items.length, value + 1)),
    [items.length],
  );
  // Extracción automática paso a paso (pausable y saltable, nunca bloquea).
  useAutoReveal({
    active: autoPlay && started && !done,
    visible,
    total: items.length,
    onNext: revealNext,
  });
  // Bombos de grupos: la columna i de cada grupo es el bombo i (cada grupo
  // recibe un equipo de cada bombo); se enseñan con medias sin revelar qué
  // grupo toca a cada uno.
  const groupPots = useMemo(() => {
    if (!ceremony.groups?.length) return null;
    const width = Math.max(...ceremony.groups.map((group) => group.length));
    return Array.from({ length: width }, (_, potIndex) =>
      ceremony.groups!.map((group) => group[potIndex]).filter(Boolean),
    ).filter((pot) => pot.length > 0);
  }, [ceremony.groups]);
  const participantsByMedia = useMemo(
    () => sortTeamsByMedia(ceremony.participants),
    [ceremony.participants],
  );
  const lastRevealed = started && visible > 0 ? items[Math.min(visible, items.length) - 1] : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-2 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={ceremony.label}
      data-comp={ceremony.comp}
    >
      <div className="flex max-h-[calc(100vh-1rem)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
        <header
          className="flex shrink-0 items-center gap-3 px-5 py-4 text-white"
          style={{
            background:
              "linear-gradient(90deg, color-mix(in oklab, var(--comp-c-bright, var(--primary)) 58%, black), #09090b 88%)",
          }}
        >
          <span className="grid h-11 w-11 place-items-center rounded-full bg-white/12 ring-1 ring-white/25">
            <Trophy className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[0.65rem] font-black uppercase tracking-[0.22em] text-white/65">
              {beforeDraw
                ? "Sorteo pendiente · consulta previa"
                : auto
                  ? "Sorteo automático · resultado"
                  : "Ceremonia de sorteo"}
            </p>
            <h2 className="truncate text-lg font-black">{ceremony.label}</h2>
            <p className="text-xs text-white/70">
              {participantsByMedia.length} equipos · {ceremony.date}
              {ceremony.userParticipates ? " · tu club participa" : " · tu club no participa"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-white/80 transition hover:bg-white/10 hover:text-white"
            aria-label="Cerrar sorteo"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        <div className="shrink-0 border-b border-border px-5 py-3">
          <div className="flex items-center justify-between gap-3 text-xs font-bold">
            <span>{ceremony.note}</span>
            <span className="shrink-0 text-muted-foreground">
              {started ? `${Math.min(visible, items.length)} / ${items.length}` : "Sin revelar"}
            </span>
          </div>
          <div
            className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={items.length}
            aria-valuenow={started ? Math.min(visible, items.length) : 0}
          >
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{
                width: `${items.length ? ((started ? Math.min(visible, items.length) : 0) / items.length) * 100 : 0}%`,
                background: "var(--comp-c-bright, var(--primary))",
              }}
            />
          </div>
        </div>

        <main className="min-h-0 flex-1 overflow-y-auto p-4">
          {beforeDraw ? (
            <PreDrawPanel
              title={ceremony.label}
              date={ceremony.date}
              participants={ceremony.participants}
              myTeamId={myTeamId}
              pots={groupPots ?? undefined}
              note={ceremony.note}
            />
          ) : !started ? (
            <div className="mx-auto flex max-w-2xl flex-col items-center py-8 text-center">
              <span
                className="mb-4 grid h-16 w-16 place-items-center rounded-full shadow-lg"
                style={{
                  background: "var(--comp-c-bright, var(--primary))",
                  color: "var(--comp-c-fg, #fff)",
                }}
              >
                <Shuffle className="h-7 w-7" aria-hidden="true" />
              </span>
              <h3 className="text-xl font-black">Todo listo para el sorteo</h3>
              <p className="mt-2 text-sm text-muted-foreground">
                {ceremony.groups?.length
                  ? "Se revelarán los grupos uno a uno. Tu grupo quedará destacado."
                  : "Se revelarán los cruces uno a uno. Tu eliminatoria quedará destacada."}
              </p>
              {groupPots ? (
                <div className="mt-5 w-full text-left">
                  <DrawPotsPanel pots={groupPots} myTeamId={myTeamId} />
                </div>
              ) : null}
              <ul
                className={`mt-5 flex max-w-xl flex-wrap justify-center gap-1.5 ${groupPots ? "hidden" : ""}`}
                aria-label="Participantes"
              >
                {participantsByMedia.map((id) => (
                  <li
                    key={id}
                    className={`flex items-center gap-1.5 rounded-full border px-2 py-1 text-[0.68rem] font-semibold ${
                      id === myTeamId
                        ? "border-primary bg-primary/15 text-primary"
                        : "border-border bg-muted/40 text-muted-foreground"
                    }`}
                  >
                    <TeamMark id={id} size={14} />
                    {safeTeam(id).name}
                    {id === myTeamId ? " · TÚ" : ""}
                    <TeamMediaBadge id={id} />
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="space-y-4">
              {lastRevealed && (
                <DrawExtractionStage
                  label={lastRevealed.title}
                  teams={lastRevealed.teams}
                  myTeamId={myTeamId}
                />
              )}
              {groupPots && !done && <DrawPotsPanel pots={groupPots} myTeamId={myTeamId} />}
              <div
                className={`grid gap-3 ${ceremony.groups?.length ? "sm:grid-cols-2 lg:grid-cols-4" : "sm:grid-cols-2"}`}
              >
                {items.map((item, index) => {
                  const revealed = index < visible;
                  return (
                    <section
                      key={item.id}
                      aria-hidden={!revealed}
                      className={`rounded-2xl border p-3 transition-all duration-500 ${
                        revealed
                          ? "translate-y-0 opacity-100"
                          : "pointer-events-none translate-y-3 opacity-0"
                      } ${
                        item.mine
                          ? "border-primary/70 bg-primary/10 shadow-[0_0_24px_-10px_var(--primary)]"
                          : "border-border bg-muted/25"
                      }`}
                    >
                      <h3 className="mb-2 flex items-center justify-between text-[0.68rem] font-black uppercase tracking-[0.18em] text-muted-foreground">
                        {item.title}
                        {item.mine && <span className="text-primary">Tu camino</span>}
                      </h3>
                      {ceremony.groups?.length ? (
                        <ul className="space-y-1.5">
                          {item.teams.map((id, teamIndex) => (
                            <li
                              key={id}
                              className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm ${
                                id === myTeamId
                                  ? "bg-primary/15 font-black text-primary"
                                  : "bg-background/45"
                              }`}
                            >
                              <span className="w-4 text-center text-[0.65rem] font-black text-muted-foreground">
                                {teamIndex + 1}
                              </span>
                              <TeamMark id={id} size={22} />
                              <span className="min-w-0 flex-1 truncate">{safeTeam(id).name}</span>
                              <TeamMediaBadge id={id} />
                              {id === myTeamId && (
                                <span className="text-[0.6rem] font-black">TÚ</span>
                              )}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                          {[item.teams[0], item.teams[1]].map((id, side) => (
                            <div
                              key={`${item.id}-${side}`}
                              className={`flex min-w-0 flex-col items-center gap-1 text-center ${
                                side === 1 ? "order-3" : "order-1"
                              }`}
                            >
                              <TeamMark id={id} size={38} />
                              <span
                                className={`w-full truncate text-xs ${
                                  id === myTeamId ? "font-black text-primary" : "font-semibold"
                                }`}
                              >
                                {safeTeam(id).name}
                              </span>
                              <span className="flex items-center gap-1 text-[0.58rem] font-bold uppercase tracking-wider text-muted-foreground">
                                {id === myTeamId ? "Tú · " : ""}
                                {side === 0 ? "Ida en casa" : "Vuelta en casa"}
                                <TeamMediaBadge id={id} />
                              </span>
                            </div>
                          ))}
                          <span className="order-2 rounded-full bg-background/60 px-2 py-1 text-[0.65rem] font-black text-muted-foreground">
                            VS
                          </span>
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
            </div>
          )}
          {done && (
            <p className="mt-4 flex items-center justify-center gap-2 text-sm font-black text-emerald-500">
              <Check className="h-4 w-4" aria-hidden="true" />
              Sorteo completado: cuadro completo generado
            </p>
          )}
        </main>

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-sm font-semibold text-muted-foreground transition hover:bg-muted"
          >
            {done ? "Cerrar" : "Cancelar"}
          </button>
          <div className="flex flex-wrap gap-2">
            {!started && !beforeDraw && (
              <button
                type="button"
                onClick={() => {
                  setStarted(true);
                  setVisible(items.length ? 1 : 0);
                  setAutoPlay(true);
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2 text-sm font-black text-primary-foreground transition hover:brightness-110"
              >
                <Shuffle className="h-4 w-4" aria-hidden="true" />
                Realizar sorteo
              </button>
            )}
            {started && !done && (
              <>
                <button
                  type="button"
                  onClick={() => setAutoPlay((value) => !value)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border px-4 py-2 text-sm font-bold transition hover:bg-muted"
                  aria-label={
                    autoPlay ? "Pausar extracción automática" : "Reanudar extracción automática"
                  }
                >
                  {autoPlay ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                  {autoPlay ? "Pausar" : "Automático"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAutoPlay(false);
                    setVisible(items.length);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border px-4 py-2 text-sm font-bold transition hover:bg-muted"
                >
                  <SkipForward className="h-4 w-4" aria-hidden="true" />
                  Saltar al resultado
                </button>
                <button
                  type="button"
                  onClick={revealNext}
                  className="rounded-lg bg-primary px-5 py-2 text-sm font-black text-primary-foreground transition hover:brightness-110"
                >
                  Revelar siguiente
                </button>
              </>
            )}
            {done && (
              <button
                type="button"
                onClick={onComplete}
                className="rounded-lg bg-primary px-5 py-2 text-sm font-black text-primary-foreground transition hover:brightness-110"
              >
                Continuar
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}
