import { cn } from "@/lib/utils";

/**
 * Campo 2D en directo: protagonista visual del partido.
 *
 * Presentacional puro: todo llega por props. Las fichas son círculos de
 * color con el dorsal dentro (sin caras ilustradas) y el nombre corto
 * debajo en pantallas sm+; en móvil el nombre se oculta para que las
 * 22 fichas no saturen el campo.
 *
 * Coordenadas: ballX 0 = portería local (izquierda), 100 = portería
 * visitante (derecha). ballY 0 = banda superior, 100 = banda inferior.
 */

export interface LivePitchPlayer {
  id: string;
  name: string;
  number?: number;
}

export interface LivePitchProps {
  homeName: string;
  awayName: string;
  homeShort: string;
  awayShort: string;
  homeColor: string;
  awayColor: string;
  homePlayers: LivePitchPlayer[];
  awayPlayers: LivePitchPlayer[];
  ballX: number;
  ballY: number;
  attackingSide: "home" | "away" | null;
  playText?: string;
  /** Dominio del equipo local, 0-100. El visitante es 100 - momentum. */
  momentum: number;
  minuteLabel: string;
}

/**
 * Formación genérica 4-4-2 del equipo local (mitad izquierda).
 * El visitante se coloca en espejo: x' = 100 - x.
 * Orden esperado de jugadores: portero, 4 defensas, 4 medios, 2 delanteros.
 */
const HOME_FORMATION: ReadonlyArray<{ x: number; y: number }> = [
  { x: 5, y: 50 }, // Portero
  { x: 18, y: 20 },
  { x: 18, y: 40 },
  { x: 18, y: 60 },
  { x: 18, y: 80 }, // Defensa de 4
  { x: 33, y: 20 },
  { x: 33, y: 40 },
  { x: 33, y: 60 },
  { x: 33, y: 80 }, // Medio de 4
  { x: 44, y: 40 },
  { x: 44, y: 60 }, // Delantera de 2
];

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.max(0, Math.min(100, value));
}

/** Nombre corto para la etiqueta: último apellido, como en MiniPitch. */
function shortPlayerName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : name;
}

/** Texto oscuro o claro según la luminosidad del color de la ficha. */
function contrastTextColor(color: string): string {
  const hex = color.trim().replace(/^#/, "");
  const full =
    hex.length === 3
      ? hex
          .split("")
          .map((c) => c + c)
          .join("")
      : hex;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return "#ffffff";
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.55 ? "#111827" : "#ffffff";
}

function PlayerChip({
  player,
  index,
  side,
  color,
  attacking,
}: {
  player: LivePitchPlayer;
  index: number;
  side: "home" | "away";
  color: string;
  attacking: boolean;
}) {
  const slot = HOME_FORMATION[index];
  const x = side === "home" ? slot.x : 100 - slot.x;
  const dorsal = player.number ?? index + 1;
  return (
    <span
      data-live-pitch-player={side}
      data-player-id={player.id}
      data-attacking={attacking ? "true" : undefined}
      title={player.name}
      className="absolute z-10 -translate-x-1/2 -translate-y-1/2"
      style={{ left: `${x}%`, top: `${slot.y}%` }}
    >
      <span
        aria-hidden="true"
        className={cn(
          "flex h-7 w-7 items-center justify-center rounded-full border-2 border-white/85 text-[0.65rem] font-black tabular-nums shadow-md sm:h-9 sm:w-9 sm:text-xs",
          attacking && "ring-2 ring-amber-300 ring-offset-1 ring-offset-transparent",
        )}
        style={{ backgroundColor: color, color: contrastTextColor(color) }}
      >
        {dorsal}
      </span>
      <span
        aria-hidden="true"
        className="absolute left-1/2 top-full mt-0.5 hidden max-w-[4.5rem] -translate-x-1/2 truncate rounded bg-black/45 px-1 py-px text-center text-[0.6rem] font-bold leading-tight text-white sm:block"
      >
        {shortPlayerName(player.name)}
      </span>
    </span>
  );
}

export function LivePitch({
  homeName,
  awayName,
  homeShort,
  awayShort,
  homeColor,
  awayColor,
  homePlayers,
  awayPlayers,
  ballX,
  ballY,
  attackingSide,
  playText,
  momentum,
  minuteLabel,
}: LivePitchProps) {
  const ballLeft = clampPercent(ballX);
  const ballTop = clampPercent(ballY);
  const homeMomentum = Math.round(clampPercent(momentum));
  const awayMomentum = 100 - homeMomentum;

  const attackingText =
    attackingSide === "home"
      ? `Ataca ${homeShort}`
      : attackingSide === "away"
        ? `Ataca ${awayShort}`
        : "Balón dividido";
  const attackingSentence =
    attackingSide === "home"
      ? `Ataca el ${homeName}.`
      : attackingSide === "away"
        ? `Ataca el ${awayName}.`
        : "Balón dividido en el centro del campo.";

  return (
    <section
      aria-label={`Campo en directo: ${homeName} contra ${awayName}, ${minuteLabel}`}
      className="w-full min-w-0 overflow-hidden rounded-2xl border border-border/70 bg-card/85 p-3 shadow-lg backdrop-blur sm:p-4"
    >
      <div className="mb-2 flex min-w-0 items-center justify-between gap-2">
        <p className="min-w-0 flex-1 truncate text-sm font-black text-foreground" title={homeName}>
          {homeShort}
        </p>
        <span className="shrink-0 rounded-full border border-border/70 bg-background/40 px-2.5 py-0.5 text-xs font-extrabold tabular-nums text-foreground">
          {minuteLabel}
        </span>
        <p
          className="min-w-0 flex-1 truncate text-right text-sm font-black text-foreground"
          title={awayName}
        >
          {awayShort}
        </p>
      </div>

      <div
        role="img"
        aria-label={`Campo de fútbol. ${attackingSentence} ${playText ?? ""}`.trim()}
        className="relative aspect-[16/10] w-full min-w-0 overflow-hidden rounded-xl border-2 border-green-300/30 shadow-inner sm:aspect-[2/1]"
        style={{
          backgroundImage:
            "repeating-linear-gradient(90deg, rgba(255,255,255,.05) 0, rgba(255,255,255,.05) 8.333%, transparent 8.333%, transparent 16.666%), linear-gradient(180deg, #1d6b38 0%, #175c2e 55%, #124a25 100%)",
        }}
      >
        {/* Líneas del campo */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-2 rounded-sm border border-white/40 sm:inset-3"
        >
          <div className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-white/40" />
          <div className="absolute left-1/2 top-1/2 aspect-square h-[42%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/40" />
          <div className="absolute left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/60" />
          {/* Áreas locales (izquierda) */}
          <div className="absolute left-0 top-1/2 h-[58%] w-[14%] -translate-y-1/2 border border-l-0 border-white/40" />
          <div className="absolute left-0 top-1/2 h-[30%] w-[6%] -translate-y-1/2 border border-l-0 border-white/40" />
          <div className="absolute left-[10%] top-1/2 h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/60" />
          {/* Áreas visitantes (derecha) */}
          <div className="absolute right-0 top-1/2 h-[58%] w-[14%] -translate-y-1/2 border border-r-0 border-white/40" />
          <div className="absolute right-0 top-1/2 h-[30%] w-[6%] -translate-y-1/2 border border-r-0 border-white/40" />
          <div className="absolute right-[10%] top-1/2 h-1 w-1 translate-x-1/2 -translate-y-1/2 rounded-full bg-white/60" />
        </div>

        {/* Quién ataca, en palabras y siempre en el mismo sitio */}
        <span
          aria-hidden="true"
          className="absolute left-1/2 top-2 z-20 max-w-[80%] -translate-x-1/2 truncate rounded-full bg-black/55 px-2.5 py-1 text-[0.65rem] font-black text-white sm:top-3 sm:text-xs"
        >
          {attackingText}
        </span>

        {homePlayers.slice(0, 11).map((player, index) => (
          <PlayerChip
            key={player.id}
            player={player}
            index={index}
            side="home"
            color={homeColor}
            attacking={attackingSide === "home"}
          />
        ))}
        {awayPlayers.slice(0, 11).map((player, index) => (
          <PlayerChip
            key={player.id}
            player={player}
            index={index}
            side="away"
            color={awayColor}
            attacking={attackingSide === "away"}
          />
        ))}

        {/* Balón */}
        <span
          aria-hidden="true"
          data-ball="true"
          className="absolute z-30 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-black/30 bg-white shadow-[0_2px_6px_rgba(0,0,0,.45)] transition-[left,top] duration-700 ease-out motion-reduce:transition-none sm:h-4 sm:w-4"
          style={{ left: `${ballLeft}%`, top: `${ballTop}%` }}
        />
      </div>

      <p
        aria-live="polite"
        title={playText ?? attackingSentence}
        className="mt-2 min-h-5 min-w-0 truncate text-sm font-semibold leading-snug text-foreground"
      >
        {playText ?? attackingSentence}
      </p>

      <div className="mt-2 space-y-1">
        <div className="flex min-w-0 items-center justify-between gap-2 text-xs font-bold text-muted-foreground">
          <span className="min-w-0 flex-1 truncate" title={homeName}>
            Dominio: {homeName} {homeMomentum}%
          </span>
          <span className="min-w-0 flex-1 truncate text-right" title={awayName}>
            {awayName} {awayMomentum}%
          </span>
        </div>
        <div
          role="meter"
          aria-label="Dominio del partido"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={homeMomentum}
          aria-valuetext={`Dominio: ${homeName} ${homeMomentum}%, ${awayName} ${awayMomentum}%`}
          className="flex h-3 w-full min-w-0 overflow-hidden rounded-full bg-muted/50"
        >
          <div
            aria-hidden="true"
            data-dominance-fill="home"
            className="h-full shrink-0 transition-[width] duration-500 motion-reduce:transition-none"
            style={{ width: `${homeMomentum}%`, backgroundColor: homeColor }}
          />
          <div
            aria-hidden="true"
            data-dominance-fill="away"
            className="h-full min-w-0 flex-1"
            style={{ backgroundColor: awayColor }}
          />
        </div>
      </div>
    </section>
  );
}
