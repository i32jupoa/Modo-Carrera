import { useEffect, useRef, useState } from "react";

export type TutorialStep = { title: string; body: string };

/** Pasos breves de la primera partida (fase J, parte C). */
export const TUTORIAL_STEPS: TutorialStep[] = [
  {
    title: "Tu Central manda",
    body: "En la Central ves el próximo partido, la fecha y los avisos importantes. Desde ahí avanzas día a día: el botón de avanzar simula el resto de partidos y te lleva a tu siguiente compromiso.",
  },
  {
    title: "Plantilla y alineación",
    body: "En Plantilla revisas a tus jugadores (media, forma, contrato y lesiones) y en Dirección de equipo eliges once, formación y táctica. Un once con los mejores en su posición rinde mucho más.",
  },
  {
    title: "Mercado con cabeza",
    body: "El Mercado está en el menú principal: busca jugadores, negocia y vigila las ofertas por los tuyos. En ventana de fichajes llegan rumores y pujas; fuera de ventana, planifica y renueva contratos.",
  },
  {
    title: "Avanza y compite",
    body: "Juega o simula tus partidos, sigue la clasificación y las copas, y atiende el Buzón: directiva, lesiones y ofertas llegan ahí. En Ajustes puedes cambiar la dificultad y volver a ver este tutorial cuando quieras.",
  },
];

/**
 * Tutorial ligero de primera partida. Se muestra una vez (la raíz lo
 * abre si `settings.tutorialDone` es falso) y puede reabrirse desde
 * Ajustes. `onClose` se llama al terminar o saltar; quien lo monta
 * persiste `tutorialDone: true` para que no reaparezca.
 */
export function TutorialOverlay({
  open,
  managerName,
  onClose,
}: {
  open: boolean;
  managerName?: string;
  onClose: () => void;
}) {
  const [step, setStep] = useState(0);
  const primaryRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) {
      setStep(0);
      primaryRef.current?.focus();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const current = TUTORIAL_STEPS[step];
  const isLast = step === TUTORIAL_STEPS.length - 1;
  const greeting = managerName?.trim() ? `, ${managerName.trim()}` : "";

  return (
    <div
      className="fixed inset-0 z-[90] grid place-items-center bg-black/70 px-4 py-6"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="tutorial-title"
        aria-describedby="tutorial-body"
        className="w-full max-w-md rounded-2xl border border-border/70 bg-card p-6 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <p className="text-xs font-black uppercase tracking-[0.18em] text-primary">
          Bienvenido a Modo Carrera{greeting}
        </p>
        <h2 id="tutorial-title" className="mt-2 text-xl font-black tracking-tight">
          {current.title}
        </h2>
        <p id="tutorial-body" className="mt-3 text-sm leading-relaxed text-muted-foreground">
          {current.body}
        </p>

        <div
          className="mt-5 flex items-center gap-1.5"
          aria-label={`Paso ${step + 1} de ${TUTORIAL_STEPS.length}`}
        >
          {TUTORIAL_STEPS.map((s, i) => (
            <span
              key={s.title}
              aria-hidden="true"
              className={`h-1.5 flex-1 rounded-full ${i <= step ? "bg-primary" : "bg-muted"}`}
            />
          ))}
        </div>
        <p className="mt-2 text-xs text-muted-foreground" aria-live="polite">
          Paso {step + 1} de {TUTORIAL_STEPS.length}
        </p>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 rounded-md px-3 py-2 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Saltar tutorial
          </button>
          <div className="flex gap-2">
            {step > 0 && (
              <button
                type="button"
                onClick={() => setStep((s) => Math.max(0, s - 1))}
                className="min-h-11 rounded-md border border-border px-4 py-2 text-sm font-bold transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                Anterior
              </button>
            )}
            <button
              ref={primaryRef}
              type="button"
              onClick={() => (isLast ? onClose() : setStep((s) => s + 1))}
              className="min-h-11 rounded-md bg-primary px-5 py-2 text-sm font-bold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {isLast ? "Empezar a jugar" : "Siguiente"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
