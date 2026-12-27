import { useId } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, Crosshair, Flag, Shield, ShieldAlert, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Momento interactivo tipo penalti (ocasión, parada o falta): el partido
 * se para, el jugador elige entre opciones grandes y claras, y luego se
 * muestra el resultado con un único botón para seguir jugando.
 *
 * Presentacional puro, con el mismo estilo que PenaltyDecisionModal:
 * overlay con blur, tarjeta centrada y botones grandes. Sin emojis como
 * iconos: se usan iconos de lucide y texto en palabras.
 */

export type InteractiveMomentKind =
  "ocasion-propia" | "parada-rival" | "falta-propia" | "falta-rival";

export interface InteractiveMomentChoice {
  id: string;
  label: string;
  detail: string;
}

export interface InteractiveMomentResolution {
  success: boolean;
  headline: string;
  detail: string;
}

export interface InteractiveMoment {
  kind: InteractiveMomentKind;
  minuteLabel: string;
  title: string;
  body: string;
  playerName?: string;
  choices: InteractiveMomentChoice[];
  resolution?: InteractiveMomentResolution | null;
}

export interface InteractiveMomentModalProps {
  moment: InteractiveMoment | null;
  onChoose: (id: string) => void;
  onContinue: () => void;
}

const KIND_META: Record<InteractiveMomentKind, { label: string; Icon: typeof Crosshair }> = {
  "ocasion-propia": { label: "Ocasión propia", Icon: Crosshair },
  "parada-rival": { label: "Parada ante el rival", Icon: Shield },
  "falta-propia": { label: "Falta a favor", Icon: Flag },
  "falta-rival": { label: "Falta en contra", Icon: ShieldAlert },
};

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60";

export function InteractiveMomentModal({
  moment,
  onChoose,
  onContinue,
}: InteractiveMomentModalProps) {
  const titleId = useId();
  const bodyId = useId();

  return (
    <AnimatePresence>
      {moment && (
        <motion.div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-background/80 p-3 backdrop-blur-md"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={bodyId}
            initial={{ opacity: 0, y: 28, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 15, scale: 0.98 }}
            className="max-h-[92vh] w-full max-w-xl min-w-0 overflow-y-auto rounded-2xl border border-primary/40 bg-card shadow-2xl"
          >
            <MomentContent
              moment={moment}
              titleId={titleId}
              bodyId={bodyId}
              onChoose={onChoose}
              onContinue={onContinue}
            />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function MomentContent({
  moment,
  titleId,
  bodyId,
  onChoose,
  onContinue,
}: {
  moment: InteractiveMoment;
  titleId: string;
  bodyId: string;
  onChoose: (id: string) => void;
  onContinue: () => void;
}) {
  const meta = KIND_META[moment.kind];
  const KindIcon = meta.Icon;
  const resolution = moment.resolution ?? null;

  return (
    <>
      <div className="border-b border-border/60 bg-primary/5 p-4 text-center">
        <p className="inline-flex max-w-full items-center justify-center gap-1.5 text-xs font-black uppercase tracking-[0.18em] text-primary">
          <KindIcon aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span className="min-w-0 truncate">
            {moment.minuteLabel} · {meta.label}
          </span>
        </p>
        <h2 id={titleId} className="mt-1.5 break-words text-2xl font-black text-foreground">
          {moment.title}
        </h2>
        <p
          id={bodyId}
          className="mx-auto mt-1.5 max-w-md break-words text-sm leading-snug text-muted-foreground"
        >
          {moment.body}
        </p>
        {moment.playerName ? (
          <p className="mt-3 inline-flex max-w-full items-center gap-1.5 rounded-full border border-border/70 bg-background/40 px-3 py-1 text-xs font-extrabold text-foreground">
            <span className="shrink-0 text-muted-foreground">Protagonista:</span>
            <span className="min-w-0 truncate">{moment.playerName}</span>
          </p>
        ) : null}
      </div>

      <div className="p-4">
        {resolution ? (
          <div className="space-y-3">
            <div
              role="status"
              className={cn(
                "rounded-xl border px-3.5 py-3",
                resolution.success
                  ? "border-emerald-400/40 bg-emerald-500/10"
                  : "border-rose-400/40 bg-rose-500/10",
              )}
            >
              <p
                className={cn(
                  "flex min-w-0 items-center gap-2 text-base font-black leading-snug",
                  resolution.success ? "text-emerald-300" : "text-rose-300",
                )}
              >
                {resolution.success ? (
                  <CheckCircle2 aria-hidden="true" className="h-5 w-5 shrink-0" />
                ) : (
                  <XCircle aria-hidden="true" className="h-5 w-5 shrink-0" />
                )}
                <span className="min-w-0 break-words">{resolution.headline}</span>
              </p>
              <p className="mt-1 break-words text-sm leading-snug text-muted-foreground">
                {resolution.detail}
              </p>
            </div>
            <button
              type="button"
              autoFocus
              onClick={onContinue}
              className={cn(
                "min-h-12 w-full rounded-xl bg-primary px-4 text-sm font-black text-primary-foreground transition hover:brightness-110",
                focusRing,
              )}
            >
              Seguir jugando
            </button>
          </div>
        ) : moment.choices.length > 0 ? (
          <>
            <p className="mb-2 text-sm font-black text-foreground">Elige qué hacer</p>
            <div className="grid min-w-0 gap-2">
              {moment.choices.map((choice, index) => (
                <button
                  key={choice.id}
                  type="button"
                  autoFocus={index === 0}
                  onClick={() => onChoose(choice.id)}
                  className={cn(
                    "min-h-14 w-full min-w-0 rounded-xl border border-border bg-background/40 px-3.5 py-2.5 text-left transition hover:border-primary/60 hover:bg-primary/10",
                    focusRing,
                  )}
                >
                  <span className="block break-words text-base font-black leading-snug text-foreground">
                    {choice.label}
                  </span>
                  {choice.detail ? (
                    <span className="mt-0.5 block break-words text-sm leading-snug text-muted-foreground">
                      {choice.detail}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          </>
        ) : (
          <button
            type="button"
            autoFocus
            onClick={onContinue}
            className={cn(
              "min-h-12 w-full rounded-xl bg-primary px-4 text-sm font-black text-primary-foreground transition hover:brightness-110",
              focusRing,
            )}
          >
            Seguir jugando
          </button>
        )}
      </div>
    </>
  );
}
