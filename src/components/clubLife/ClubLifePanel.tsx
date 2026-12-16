/**
 * Panel «Vida del club» en Central: confianza informativa de la
 * directiva, afición, reputación, rueda de prensa y entrenamiento
 * semanal. Sin despido, ultimátum ni ofertas de cambio de club.
 */
import { Dumbbell, HeartHandshake, Landmark, Mic, Sparkles, Users } from "lucide-react";
import type { SaveGame } from "@/lib/store";
import {
  confidenceLabel,
  normalizeClubLife,
  TRAINING_FOCUS_INFO,
  type TrainingFocus,
} from "@/lib/clubLife";
import { answerPress, chooseTrainingFocus } from "@/lib/clubLifeActions";

const FOCUS_ORDER: TrainingFocus[] = ["fisico", "tecnico", "tactico", "descanso"];

function formatDate(date: string): string {
  const parsed = new Date(`${date}T12:00:00Z`);
  if (!Number.isFinite(parsed.getTime())) return date;
  return new Intl.DateTimeFormat("es-ES", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(parsed);
}

function signed(value: number): string {
  return value > 0 ? `+${value}` : `${value}`;
}

export function ClubLifePanel({
  save,
  onSaveChange,
}: {
  save: SaveGame;
  onSaveChange?: (next: SaveGame) => void;
}) {
  const state = normalizeClubLife(save.clubLife, {
    teamId: save.myTeamId,
    season: save.season,
    date: save.currentDate,
  });
  const apply = (next: SaveGame) => onSaveChange?.(next);

  return (
    <section
      aria-label="Vida del club"
      className="rounded-2xl border border-border/60 bg-card/60 p-4 md:p-5"
    >
      <h2 className="flex items-center gap-2 font-black">
        <Landmark className="h-4 w-4 text-primary" aria-hidden="true" />
        Vida del club
        <span className="ml-auto rounded-full border border-emerald-400/40 bg-emerald-500/10 px-2.5 py-1 text-[0.62rem] font-black uppercase tracking-wide text-emerald-300">
          Tu club, toda la carrera
        </span>
      </h2>

      <div className="mt-4 grid gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-border/50 bg-background/40 p-3">
          <p className="text-[0.6rem] font-black uppercase tracking-wider text-muted-foreground">
            Confianza de la directiva
          </p>
          <p className="mt-1 text-2xl font-black tabular-nums">
            {confidenceLabel(state.confidence)} · {state.confidence}/100
          </p>
          <div
            className="mt-2 h-2 overflow-hidden rounded-full bg-muted/40"
            role="img"
            aria-label={`Confianza de la directiva: ${state.confidence} de 100`}
          >
            <div
              className={`h-full rounded-full ${state.confidence >= 35 ? "bg-emerald-400" : "bg-amber-400"}`}
              style={{ width: `${state.confidence}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Termómetro de tus resultados y objetivos deportivos. Es información del proyecto: no
            puede echarte ni moverte de club.
          </p>
        </div>
        <div className="rounded-xl border border-border/50 bg-background/40 p-3">
          <p className="flex items-center gap-1.5 text-[0.6rem] font-black uppercase tracking-wider text-muted-foreground">
            <Users className="h-3.5 w-3.5" aria-hidden="true" /> Afición
          </p>
          <p className="mt-1 text-2xl font-black tabular-nums">{state.fanMood}/100</p>
          <p className="mt-2 text-xs text-muted-foreground">
            Sube y baja con los resultados y con lo que dices en rueda de prensa.
          </p>
        </div>
        <div className="rounded-xl border border-border/50 bg-background/40 p-3">
          <p className="flex items-center gap-1.5 text-[0.6rem] font-black uppercase tracking-wider text-muted-foreground">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Tu reputación
          </p>
          <p className="mt-1 text-2xl font-black tabular-nums">{state.reputation}/100</p>
          <p className="mt-2 text-xs text-muted-foreground">
            Tu trayectoria en este club, partido a partido y temporada a temporada.
          </p>
        </div>
      </div>

      {state.history.length > 0 && (
        <div className="mt-4">
          <h3 className="text-xs font-black uppercase tracking-wide text-muted-foreground">
            Por qué se mueve la confianza
          </h3>
          <ul className="mt-2 space-y-1.5">
            {[...state.history]
              .slice(-6)
              .reverse()
              .map((entry, index) => (
                <li
                  key={`${entry.date}-${index}`}
                  className="flex flex-wrap items-baseline gap-x-2 rounded-lg border border-border/40 bg-background/30 px-3 py-2 text-xs"
                >
                  <span className="font-bold text-muted-foreground">{formatDate(entry.date)}</span>
                  <span className="min-w-0 flex-1">{entry.reason}</span>
                  {entry.delta !== 0 && (
                    <span
                      className={`font-black tabular-nums ${entry.delta > 0 ? "text-emerald-300" : "text-red-300"}`}
                    >
                      {signed(entry.delta)}
                    </span>
                  )}
                  <span className="tabular-nums text-muted-foreground">{entry.confidence}/100</span>
                </li>
              ))}
          </ul>
        </div>
      )}

      <div className="mt-5 border-t border-border/50 pt-4">
        <h3 className="flex items-center gap-2 text-sm font-black">
          <Mic className="h-4 w-4 text-primary" aria-hidden="true" />
          Rueda de prensa
        </h3>
        {state.pressPending ? (
          <div className="mt-3">
            <p className="rounded-xl border border-border/50 bg-background/40 p-3 text-sm font-semibold">
              «{state.pressPending.question}»
            </p>
            <div className="mt-2.5 grid gap-2 md:grid-cols-3">
              {state.pressPending.options.map((option) => (
                <button
                  key={option.tone}
                  type="button"
                  className="rounded-xl border border-border/60 bg-background/40 p-3 text-left transition hover:border-primary/60 hover:bg-secondary/30"
                  onClick={() => apply(answerPress(save, option.tone))}
                >
                  <span className="block text-sm font-bold">{option.label}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">{option.hint}</span>
                </button>
              ))}
            </div>
            <p className="mt-2 text-[0.65rem] text-muted-foreground">
              Responde antes del {formatDate(state.pressPending.expiresDate)}; si no respondes, la
              pregunta caduca sin castigo.
            </p>
          </div>
        ) : state.pressLastResult ? (
          <p className="mt-2 text-sm text-muted-foreground">
            Última respuesta ({formatDate(state.pressLastResult.date)}): moral de la plantilla{" "}
            {signed(state.pressLastResult.moraleDelta)}, directiva{" "}
            {signed(state.pressLastResult.confidenceDelta)}, afición{" "}
            {signed(state.pressLastResult.fanDelta)}. {state.pressLastResult.text}
          </p>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">
            Tras algunos partidos la prensa te hará una pregunta. Tus respuestas mueven la moral del
            vestuario, la confianza de la directiva y el ánimo de la afición.
          </p>
        )}
      </div>

      <div className="mt-5 border-t border-border/50 pt-4">
        <h3 className="flex items-center gap-2 text-sm font-black">
          <Dumbbell className="h-4 w-4 text-primary" aria-hidden="true" />
          Entrenamiento semanal
        </h3>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {FOCUS_ORDER.map((focus) => {
            const info = TRAINING_FOCUS_INFO[focus];
            const active = state.training.focus === focus;
            return (
              <button
                key={focus}
                type="button"
                aria-pressed={active}
                className={`rounded-xl border p-3 text-left transition ${
                  active
                    ? "border-primary/70 bg-primary/10"
                    : "border-border/60 bg-background/40 hover:border-primary/50"
                }`}
                onClick={() => apply(chooseTrainingFocus(save, focus))}
              >
                <span className="flex items-center gap-1.5 text-sm font-black">
                  {focus === "descanso" && (
                    <HeartHandshake className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {info.label}
                  {active && <span className="text-[0.6rem] uppercase text-primary">Actual</span>}
                </span>
                <span className="mt-1 block text-xs text-muted-foreground">{info.description}</span>
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          El enfoque elegido se aplica a la plantilla al avanzar la semana. Repetir el mismo enfoque
          seguidas semanas reduce su beneficio, pero el coste se paga entero: conviene rotar.
          {state.training.lastSummary ? ` Último aplicado: ${state.training.lastSummary}` : ""}
        </p>
      </div>
    </section>
  );
}
