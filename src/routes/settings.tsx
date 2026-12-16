import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { loadSave, saveSave, type SaveGame } from "@/lib/store";
import { DEFAULT_SETTINGS, normalizeSettings, type GameSettings } from "@/lib/gameSettings";
import { dispatchSettingsChanged } from "@/lib/settingsUi";
import { NoSaveState } from "@/components/NoSaveState";
import { TutorialOverlay } from "@/components/TutorialOverlay";

export const Route = createFileRoute("/settings")({ component: SettingsPage });

type SaveWithSettings = SaveGame & { settings?: GameSettings };

/** Lee los ajustes de la partida activa (o los de por defecto sin partida). */
export function readCurrentSettings(): { save: SaveWithSettings | null; settings: GameSettings } {
  const save = loadSave() as SaveWithSettings | null;
  return { save, settings: normalizeSettings(save?.settings ?? DEFAULT_SETTINGS) };
}

/**
 * Persiste los ajustes en la partida activa vía el contrato de la fase J:
 * loadSave() + modificar settings + saveSave(save). Devuelve false si no
 * hay partida (no se inventa un guardado global fuera de contrato).
 */
export function persistSettings(next: GameSettings): boolean {
  const save = loadSave() as SaveWithSettings | null;
  if (!save) return false;
  save.settings = normalizeSettings(next);
  const ok = saveSave(save);
  if (ok) dispatchSettingsChanged(save.settings);
  return ok;
}

const SIM_OPTIONS: { value: GameSettings["simDifficulty"]; label: string; hint: string }[] = [
  {
    value: "facil",
    label: "Fácil",
    hint: "Rivales más blandos: ideal para aprender o para una carrera relajada.",
  },
  { value: "normal", label: "Normal", hint: "El equilibrio de siempre: la plantilla manda." },
  { value: "dificil", label: "Difícil", hint: "Rivales más exigentes y partidos más apretados." },
  {
    value: "leyenda",
    label: "Leyenda",
    hint: "Modo castigo: cada punto cuesta. Solo para valientes.",
  },
];

const MARKET_OPTIONS: { value: GameSettings["marketDifficulty"]; label: string; hint: string }[] = [
  { value: "facil", label: "Fácil", hint: "Negociaciones más amables y precios más accesibles." },
  { value: "normal", label: "Normal", hint: "Mercado realista: ni regalos ni imposibles." },
  { value: "dificil", label: "Difícil", hint: "Clubes duros negociando y estrellas muy caras." },
];

const SPEED_OPTIONS: { value: GameSettings["matchSpeed"]; label: string; hint: string }[] = [
  { value: 1, label: "1×", hint: "Ritmo normal del partido en directo." },
  { value: 2, label: "2×", hint: "El doble de rápido." },
  { value: 4, label: "4×", hint: "Para volar por los partidos sin perder el marcador." },
];

const TEXT_OPTIONS: { value: GameSettings["textSize"]; label: string; hint: string }[] = [
  { value: "normal", label: "Normal", hint: "Tamaño de texto habitual." },
  { value: "grande", label: "Grande", hint: "Textos más grandes en toda la app, al instante." },
];

function OptionGroup<T extends string | number>({
  legend,
  name,
  options,
  value,
  onChange,
}: {
  legend: string;
  name: string;
  options: { value: T; label: string; hint: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="rounded-2xl border border-border/60 bg-card/60 p-4 md:p-5">
      <legend className="px-1 text-base font-black tracking-tight">{legend}</legend>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {options.map((option) => {
          const id = `${name}-${String(option.value)}`;
          const selected = option.value === value;
          return (
            <label
              key={id}
              htmlFor={id}
              className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
                selected ? "border-primary/70 bg-primary/10" : "border-border/60 hover:bg-accent/50"
              }`}
            >
              <input
                id={id}
                type="radio"
                name={name}
                value={String(option.value)}
                checked={selected}
                onChange={() => onChange(option.value)}
                className="mt-1 h-4 w-4 shrink-0 accent-[var(--primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              />
              <span className="min-w-0">
                <span className="block text-sm font-bold">{option.label}</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                  {option.hint}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function SettingsPage() {
  const [hasSave, setHasSave] = useState<boolean | null>(null);
  const [settings, setSettings] = useState<GameSettings>(() => normalizeSettings(DEFAULT_SETTINGS));
  const [managerName, setManagerName] = useState("");
  const [feedback, setFeedback] = useState("");
  const [tutorialOpen, setTutorialOpen] = useState(false);

  useEffect(() => {
    const { save, settings: current } = readCurrentSettings();
    setHasSave(Boolean(save));
    setSettings(current);
    setManagerName(current.managerName ?? "");
  }, []);

  const update = (patch: Partial<GameSettings>, message = "Ajustes guardados en tu partida.") => {
    const next = normalizeSettings({ ...settings, ...patch });
    setSettings(next);
    setFeedback(persistSettings(next) ? message : "No hay partida activa: no se ha guardado nada.");
  };

  if (hasSave === null) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-10 md:px-6" aria-busy="true">
        <h1 className="text-2xl font-black tracking-tight md:text-3xl">Ajustes</h1>
        <p className="mt-3 text-sm text-muted-foreground">Cargando tus ajustes…</p>
      </div>
    );
  }

  if (!hasSave) {
    const defaults = normalizeSettings(DEFAULT_SETTINGS);
    return (
      <NoSaveState
        title="Ajustes de tu carrera"
        description="Los ajustes se guardan dentro de cada partida. Crea o continúa una carrera para cambiar la dificultad, la velocidad y el tamaño del texto. Mientras tanto, estos son los valores por defecto:"
      >
        <dl className="mt-7 w-full max-w-md space-y-2 rounded-2xl border border-border/60 bg-card/60 p-4 text-left text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Dificultad de simulación</dt>
            <dd className="font-bold">
              {SIM_OPTIONS.find((o) => o.value === defaults.simDifficulty)?.label}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Dificultad de mercado</dt>
            <dd className="font-bold">
              {MARKET_OPTIONS.find((o) => o.value === defaults.marketDifficulty)?.label}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Velocidad de partido</dt>
            <dd className="font-bold">{defaults.matchSpeed}×</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Tamaño de texto</dt>
            <dd className="font-bold">
              {TEXT_OPTIONS.find((o) => o.value === defaults.textSize)?.label}
            </dd>
          </div>
        </dl>
      </NoSaveState>
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 px-4 py-6 md:px-6 md:py-8">
      <header>
        <h1 className="text-2xl font-black tracking-tight md:text-3xl">Ajustes</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Se guardan en esta partida y se aplican al momento. Cada carrera puede tener los suyos.
        </p>
      </header>

      <section
        className="rounded-2xl border border-border/60 bg-card/60 p-4 md:p-5"
        aria-labelledby="manager-name-label"
      >
        <label
          id="manager-name-label"
          htmlFor="manager-name"
          className="text-base font-black tracking-tight"
        >
          Nombre de mánager
        </label>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          Así te llamará el juego en la Central, el Buzón y la prensa.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <input
            id="manager-name"
            type="text"
            value={managerName}
            maxLength={40}
            autoComplete="name"
            placeholder="Tu nombre de mánager"
            onChange={(event) => setManagerName(event.target.value)}
            className="min-h-11 min-w-0 flex-1 rounded-md border border-input bg-background/70 px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          />
          <button
            type="button"
            onClick={() =>
              update({ managerName: managerName.trim() }, "Nombre de mánager guardado.")
            }
            className="min-h-11 rounded-md bg-primary px-5 py-2 text-sm font-bold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Guardar nombre
          </button>
        </div>
      </section>

      <OptionGroup
        legend="Dificultad de simulación"
        name="sim-difficulty"
        options={SIM_OPTIONS}
        value={settings.simDifficulty}
        onChange={(simDifficulty) => update({ simDifficulty })}
      />
      <OptionGroup
        legend="Dificultad de mercado"
        name="market-difficulty"
        options={MARKET_OPTIONS}
        value={settings.marketDifficulty}
        onChange={(marketDifficulty) => update({ marketDifficulty })}
      />
      <OptionGroup
        legend="Velocidad de partido"
        name="match-speed"
        options={SPEED_OPTIONS}
        value={settings.matchSpeed}
        onChange={(matchSpeed) => update({ matchSpeed })}
      />
      <OptionGroup
        legend="Tamaño de texto"
        name="text-size"
        options={TEXT_OPTIONS}
        value={settings.textSize}
        onChange={(textSize) => update({ textSize }, "Tamaño de texto aplicado y guardado.")}
      />

      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/60 bg-card/60 p-4 md:p-5">
        <div className="min-w-0">
          <h2 className="text-base font-black tracking-tight">Tutorial</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            Repasa en cuatro pasos la Central, la plantilla, el mercado y cómo avanzar.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setTutorialOpen(true)}
          className="min-h-11 rounded-md border border-border px-5 py-2 text-sm font-bold transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          Ver tutorial
        </button>
      </section>

      <p aria-live="polite" className="min-h-5 text-sm font-semibold text-primary">
        {feedback}
      </p>

      <TutorialOverlay
        open={tutorialOpen}
        managerName={settings.managerName}
        onClose={() => {
          setTutorialOpen(false);
          if (!settings.tutorialDone) update({ tutorialDone: true }, "Tutorial completado.");
        }}
      />
    </div>
  );
}
