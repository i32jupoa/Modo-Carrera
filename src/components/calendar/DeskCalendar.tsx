import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, CalendarCheck, Shuffle, Star } from "lucide-react";

/**
 * Calendario de sobremesa.
 *
 * El componente dibuja un calendario físico (peana, cartón trasero, espiral y
 * hojas apiladas) y anima el cambio de mes como una hoja real que se levanta
 * por la esquina, se curva, pasa por encima de las anillas y cae por detrás.
 *
 * La hoja que se pasa es una copia estática (clonada del DOM) de la página que
 * se va o que llega, troceada en tiras horizontales anidadas. Cada tira gira un
 * poco más que la anterior, así que el conjunto se comporta como papel curvado.
 * La animación se calcula en requestAnimationFrame y escribe estilos
 * directamente, sin re-renderizar React en cada fotograma.
 */

export type CompKey =
  | "league"
  | "cup"
  | "playoff"
  | "ucl"
  | "uel"
  | "uecl"
  | "libertadores"
  | "sudamericana"
  | "afc"
  | "supercup"
  | "concacaf"
  | "intercontinental";
export type DrawCompKey =
  | "cup"
  | "ucl"
  | "uel"
  | "uecl"
  | "libertadores"
  | "sudamericana"
  | "afc"
  | "concacaf"
  | "supercup";

export interface DayMatch {
  id: string;
  comp: CompKey;
  /** Etiqueta corta impresa en la casilla: J12, Copa, UCL… */
  code: string;
  /** Texto largo para la ficha del día: «Jornada 12», «Octavos de final»… */
  round?: string;
  homeId: string;
  awayId: string;
  isHome: boolean;
  score: string | null;
  note?: string;
}

export interface DayDraw {
  comp: DrawCompKey;
  label: string;
  /** Clave estable para abrir el resultado/ceremonia desde el calendario. */
  id?: string;
  /** true si ya se hizo solo porque el club del usuario no participaba. */
  auto?: boolean;
}

export interface DayInfo {
  iso: string;
  matches: DayMatch[];
  draws: DayDraw[];
  /** Ventana de fichajes: abierta ese día, y si es el primer o último día. */
  market: null | "open" | "start" | "end" | "single";
  specials: string[];
  isToday: boolean;
  isPast: boolean;
}

export const COMP_LABEL: Record<CompKey, string> = {
  league: "Liga",
  cup: "Copa",
  playoff: "Playoff",
  ucl: "Champions League",
  uel: "Europa League",
  uecl: "Conference League",
  libertadores: "Copa Libertadores",
  sudamericana: "Copa Sudamericana",
  afc: "AFC Champions League Elite",
  supercup: "Supercopa",
  concacaf: "Concacaf Champions Cup",
  intercontinental: "Intercontinental",
};

const DRAW_LABEL: Record<DrawCompKey, string> = {
  cup: "Copa",
  ucl: "Champions",
  uel: "Europa L.",
  uecl: "Conference",
  libertadores: "Libertadores",
  sudamericana: "Sudamericana",
  afc: "AFC",
  concacaf: "Concacaf",
  supercup: "Supercopa",
};

const COMP_SHORT_LABEL: Partial<Record<CompKey, string>> = {
  ucl: "Champions",
  uel: "Europa L.",
  uecl: "Conference",
  libertadores: "Libertadores",
  sudamericana: "Sudamericana",
  afc: "AFC Champions",
  supercup: "Supercopa",
  concacaf: "Concacaf",
  intercontinental: "Intercontinental",
};

const MONTHS = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
];
const WEEKDAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

/** Posiciones de las anillas (en % del ancho), con hueco central para colgar. */
const RINGS: number[] = (() => {
  const out: number[] = [];
  const perSide = 11;
  for (let i = 0; i < perSide; i++) out.push(6 + (i * 36) / (perSide - 1));
  for (let i = 0; i < perSide; i++) out.push(58 + (i * 36) / (perSide - 1));
  return out;
})();

const pad2 = (n: number) => String(n).padStart(2, "0");
const isoOf = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const monthIndex = (year: number, month: number) => year * 12 + month;

function monthGrid(year: number, month: number): Date[] {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7;
  const start = new Date(year, month, 1 - offset);
  return Array.from(
    { length: 42 },
    (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i),
  );
}

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  );
}

/* ------------------------------------------------------------------------ */
/* Página impresa                                                           */
/* ------------------------------------------------------------------------ */

interface PageContentProps {
  year: number;
  month: number;
  getDay: (iso: string, date: Date) => DayInfo;
  selectedIso: string | null;
  onSelect?: (iso: string) => void;
  renderCrest: (teamId: string, size: number) => ReactNode;
  clubCrest?: ReactNode;
  clubName?: string;
  seasonLabel?: string;
  legendCompetitions?: CompKey[];
  legendDrawCompetitions?: DrawCompKey[];
}

function DayCell({
  date,
  inMonth,
  info,
  selected,
  onSelect,
  renderCrest,
}: {
  date: Date;
  inMonth: boolean;
  info: DayInfo | null;
  selected: boolean;
  onSelect?: (iso: string) => void;
  renderCrest: (teamId: string, size: number) => ReactNode;
}) {
  const iso = isoOf(date);
  if (!inMonth || !info) {
    return (
      <div className="dc-day" data-out="true" aria-hidden="true">
        <span className="dc-day__num">{date.getDate()}</span>
      </div>
    );
  }

  const weekday = (date.getDay() + 6) % 7;
  const visibleMatches = info.matches.slice(0, 2);
  const hidden = info.matches.length - visibleMatches.length;
  const labelParts = [
    date.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" }),
    info.isToday ? "hoy" : "",
    ...info.matches.map(
      (m) =>
        `${COMP_LABEL[m.comp]} ${m.isHome ? "en casa" : "fuera"}${m.score ? `, ${m.score}` : ""}`,
    ),
    ...info.draws.map((d) => d.label),
    info.market ? "ventana de fichajes abierta" : "",
    ...info.specials,
  ].filter(Boolean);

  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={labelParts.join(" · ")}
      className="dc-day"
      data-today={info.isToday || undefined}
      data-selected={selected || undefined}
      data-past={info.isPast || undefined}
      data-weekend={weekday >= 5 || undefined}
      data-market={info.market ?? undefined}
      onClick={() => onSelect?.(iso)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect?.(iso);
        }
      }}
    >
      {info.market && <span className="dc-day__marker" aria-hidden="true" />}

      <div className="dc-day__top">
        <span className="dc-day__num">
          {date.getDate()}
          {info.isToday && (
            <svg className="dc-day__ring" viewBox="0 0 44 36" aria-hidden="true">
              <path d="M24 3.5c10.5.4 17.6 6.4 16.8 14.1-.9 8.4-10.4 14.6-21 14.5C9.4 32 2.6 26 3.3 18.3 4 10.2 12.2 3.9 22.7 3.4c2 0 4 .2 5.9.7" />
            </svg>
          )}
        </span>
        {info.draws.length > 0 && (
          <span className="dc-day__stamps">
            {info.draws.slice(0, 3).map((draw, i) => (
              <span
                key={`${draw.comp}-${i}`}
                className="dc-stamp"
                data-comp={draw.comp}
                title={draw.label}
              >
                <Shuffle aria-hidden="true" />
              </span>
            ))}
          </span>
        )}
      </div>

      <div className="dc-day__events">
        {visibleMatches.map((match) => {
          return (
            <span
              key={match.id}
              className="dc-match"
              data-comp={match.comp}
              data-played={match.score ? "true" : undefined}
              title={`${COMP_LABEL[match.comp]}${match.round ? ` · ${match.round}` : ""} · ${match.isHome ? "Local" : "Visitante"}${match.score ? ` · ${match.score}` : " · Pendiente"}`}
            >
              {/* Como en un marcador: local a la izquierda, visitante a la derecha. */}
              <span className="dc-match__crest" data-mine={match.isHome || undefined}>
                {renderCrest(match.homeId, 14)}
              </span>
              <span className="dc-match__txt">{match.score ?? match.code}</span>
              <span className="dc-match__crest" data-mine={!match.isHome || undefined}>
                {renderCrest(match.awayId, 14)}
              </span>
            </span>
          );
        })}
        {hidden > 0 && <span className="dc-more">+{hidden}</span>}
        {info.matches.length === 0 && info.specials[0] && (
          <span className="dc-special">
            <Star aria-hidden="true" />
            {info.specials[0]}
          </span>
        )}
      </div>

      {(info.market === "start" || info.market === "single") && (
        <span className="dc-day__note">Abre mercado</span>
      )}
      {info.market === "end" && <span className="dc-day__note">Cierre mercado</span>}
      {info.isToday && <span className="dc-day__today">Hoy</span>}
    </div>
  );
}

export function DeskCalendarLegend({
  competitions = ["league", "cup"],
  drawCompetitions,
}: {
  competitions?: CompKey[];
  drawCompetitions?: DrawCompKey[];
}) {
  const uniqueCompetitions = [...new Set(competitions)];
  // Sorteos: solo los de competiciones en las que participa el club del
  // usuario (p. ej. Madrid: Copa y Champions). Sin lista explícita se
  // deriva de las competiciones de partidos de la leyenda.
  const drawOrder: DrawCompKey[] = [
    "cup",
    "ucl",
    "uel",
    "uecl",
    "libertadores",
    "sudamericana",
    "afc",
    "concacaf",
    "supercup",
  ];
  const uniqueDrawCompetitions = drawOrder.filter((comp) =>
    (drawCompetitions ?? uniqueCompetitions).includes(comp),
  );
  return (
    <div className="dc-legend" aria-label="Leyenda del calendario">
      <div className="dc-legend__group">
        <p className="dc-legend__title">Partidos</p>
        <ul>
          {uniqueCompetitions.map((comp) => (
            <li key={comp} data-legend-comp={comp}>
              <span className="dc-legend__chip" data-comp={comp} aria-hidden="true" />
              {COMP_SHORT_LABEL[comp] ?? COMP_LABEL[comp]}
            </li>
          ))}
        </ul>
        <p className="dc-legend__hint">Local a la izquierda · visitante a la derecha</p>
      </div>
      <div className="dc-legend__group">
        <p className="dc-legend__title">Sorteos</p>
        <ul>
          {uniqueDrawCompetitions.map((comp) => (
            <li key={comp} data-legend-draw={comp}>
              <span className="dc-stamp" data-comp={comp} aria-hidden="true">
                <Shuffle aria-hidden="true" />
              </span>
              {DRAW_LABEL[comp]}
            </li>
          ))}
        </ul>
        <p className="dc-legend__hint">Solo sorteos en los que participa tu club</p>
      </div>
      <div className="dc-legend__group">
        <p className="dc-legend__title">Temporada</p>
        <ul>
          <li>
            <span className="dc-legend__today">
              <svg viewBox="0 0 44 36" aria-hidden="true">
                <path d="M24 3.5c10.5.4 17.6 6.4 16.8 14.1-.9 8.4-10.4 14.6-21 14.5C9.4 32 2.6 26 3.3 18.3 4 10.2 12.2 3.9 22.7 3.4c2 0 4 .2 5.9.7" />
              </svg>
            </span>
            Hoy
          </li>
          <li>
            <span className="dc-legend__market" />
            Mercado abierto
          </li>
          <li>
            <Star className="dc-legend__star" aria-hidden="true" />
            Fecha clave
          </li>
          <li>
            <span className="dc-legend__selected" />
            Seleccionado
          </li>
        </ul>
      </div>
    </div>
  );
}

function PageContent({
  year,
  month,
  getDay,
  selectedIso,
  onSelect,
  renderCrest,
  clubCrest,
  clubName,
  seasonLabel,
  legendCompetitions,
  legendDrawCompetitions,
}: PageContentProps) {
  const days = monthGrid(year, month);
  return (
    <div className="dc-page">
      <div className="dc-page__holes" aria-hidden="true">
        {RINGS.map((left) => (
          <span key={left} style={{ left: `${left}%` }} />
        ))}
      </div>

      <header className="dc-page__head">
        <div className="dc-page__title">
          <span className="dc-page__month-no">{pad2(month + 1)}</span>
          <h2 className="dc-page__month">{MONTHS[month]}</h2>
          <span className="dc-page__year">{year}</span>
        </div>
        <div className="dc-page__club">
          {clubCrest && <span className="dc-page__crest">{clubCrest}</span>}
          <div>
            <p className="dc-page__club-name">{clubName ?? "Primer equipo"}</p>
            <p className="dc-page__season">{seasonLabel ?? "Agenda de temporada"}</p>
          </div>
        </div>
      </header>

      <div className="dc-page__weekdays" aria-hidden="true">
        {WEEKDAYS.map((w, i) => (
          <span key={w} data-weekend={i >= 5 || undefined}>
            {w}
          </span>
        ))}
      </div>

      <div className="dc-page__grid">
        {days.map((date) => {
          const inMonth = date.getMonth() === month;
          const iso = isoOf(date);
          return (
            <DayCell
              key={iso}
              date={date}
              inMonth={inMonth}
              info={inMonth ? getDay(iso, date) : null}
              selected={inMonth && selectedIso === iso}
              onSelect={onSelect}
              renderCrest={renderCrest}
            />
          );
        })}
      </div>

      <footer className="dc-page__foot">
        <DeskCalendarLegend
          competitions={legendCompetitions}
          drawCompetitions={legendDrawCompetitions}
        />
        <p className="dc-page__imprint">
          Modo Carrera <span>·</span> Agenda del entrenador
        </p>
      </footer>
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/* Motor de la hoja que se pasa                                             */
/* ------------------------------------------------------------------------ */

const STRIPS = 20;
const A_END = 262; // grados: la hoja termina casi de canto, colgando por detrás
const DURATION = 2300;
const DURATION_FAST = 1200;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number) => {
  const u = clamp01((x - a) / (b - a));
  return u * u * (3 - 2 * u);
};
const easeInOut = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
const bump = (a: number, b: number, x: number) => {
  const u = (x - a) / (b - a);
  return u <= 0 || u >= 1 ? 0 : Math.sin(Math.PI * u);
};
const DEG = Math.PI / 180;

/** Pose de la hoja para un progreso t ∈ [0, 1] (0 = apoyada, 1 = detrás). */
function pose(t: number) {
  const u = clamp01((t - 0.09) / 0.91); // instante inicial en reposo
  const lift = smooth(0, 0.24, u); // la esquina inferior empieza a levantarse
  const turn = easeInOut(clamp01((u - 0.15) / 0.85)); // giro hacia la espiral
  const hinge = 6 * lift + turn * (A_END - 6);
  // Curvatura total repartida hacia el borde inferior: crece al levantar,
  // gana volumen al subir y se relaja (y se invierte un poco) al caer.
  const curl =
    64 * lift * (1 - smooth(0.25, 0.85, turn)) +
    26 * bump(0.04, 0.6, turn) -
    16 * bump(0.6, 1, turn);
  // Ligera torsión: la esquina inferior derecha va por delante.
  const twist = -5 * lift * (1 - smooth(0.08, 0.55, turn));
  const fade = 1 - smooth(0.9, 1, turn);
  return { u, lift, turn, hinge, curl, twist, fade };
}

interface FlipState {
  id: number;
  dir: 1 | -1;
  page: { year: number; month: number };
  fast: boolean;
}

interface StripRefs {
  el: HTMLDivElement;
  front: HTMLDivElement;
  back: HTMLDivElement;
  frontShade: HTMLDivElement;
  backShade: HTMLDivElement;
}

function el(className: string) {
  const node = document.createElement("div");
  node.className = className;
  return node;
}

function PageTurn({
  flip,
  renderPage,
  castRef,
  onPhase,
  onDone,
}: {
  flip: FlipState;
  renderPage: (year: number, month: number) => ReactNode;
  castRef: React.RefObject<HTMLDivElement | null>;
  onPhase?: (phase: "landed") => void;
  onDone: () => void;
}) {
  const sourceRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef(onDone);
  const phaseRef = useRef(onPhase);
  doneRef.current = onDone;
  phaseRef.current = onPhase;

  useLayoutEffect(() => {
    const source = sourceRef.current?.firstElementChild as HTMLElement | null;
    const root = rootRef.current;
    if (!source || !root) {
      doneRef.current();
      return;
    }

    const W = source.offsetWidth;
    const H = source.offsetHeight;
    const h = H / STRIPS;
    root.style.height = `${H}px`;

    const back = el("dc-back");
    back.innerHTML =
      '<div class="dc-back__brand">Modo Carrera</div><div class="dc-back__lines"></div><div class="dc-back__foot">Notas del cuerpo técnico</div>';

    // Pesos de curvatura: el borde inferior se curva más que la zona de la espiral.
    const raw = Array.from({ length: STRIPS }, (_, i) =>
      i === 0 ? 0 : Math.pow(i / (STRIPS - 1), 1.35),
    );
    const total = raw.reduce((a, b) => a + b, 0);
    const weights = raw.map((w) => w / total);

    const strips: StripRefs[] = [];
    let parent: HTMLElement = root;
    for (let i = 0; i < STRIPS; i++) {
      const strip = el("dc-strip");
      strip.style.top = i === 0 ? "0px" : `${h}px`;
      strip.style.height = `${h}px`;

      const front = el("dc-face dc-face--front");
      front.style.height = `${h + 2}px`;
      const frontClone = source.cloneNode(true) as HTMLElement;
      frontClone.style.width = `${W}px`;
      frontClone.style.transform = `translateY(${-i * h}px)`;
      const frontShade = el("dc-shade");
      front.append(frontClone, frontShade);

      const backFace = el("dc-face dc-face--back");
      backFace.style.height = `${h + 2}px`;
      const backClone = back.cloneNode(true) as HTMLElement;
      backClone.style.width = `${W}px`;
      backClone.style.height = `${H}px`;
      backClone.style.transform = `translateY(${-(STRIPS - 1 - i) * h}px)`;
      const backShade = el("dc-shade");
      backFace.append(backClone, backShade);

      strip.append(front, backFace);
      parent.appendChild(strip);
      parent = strip;
      strips.push({ el: strip, front, back: backFace, frontShade, backShade });
    }

    const cast = castRef.current;
    let landed = false;

    const apply = (t: number) => {
      const p = pose(t);
      let phi = p.hinge;
      let sumY = 0;
      let sumZ = 0;
      for (let i = 0; i < STRIPS; i++) {
        const s = strips[i];
        const rx = i === 0 ? p.hinge : p.curl * weights[i];
        const ry = p.twist * weights[i];
        if (i > 0) phi += rx;
        s.el.style.transform =
          i === 0 ? `translateZ(1px) rotateX(${rx}deg)` : `rotateX(${rx}deg) rotateY(${ry}deg)`;

        // Iluminación cenital: la luz llega desde arriba y algo por delante.
        const diffuse = 0.62 * Math.sin(phi * DEG) + 0.78 * Math.cos(phi * DEG);
        const shadeFor = (d: number) =>
          d >= 0.78
            ? `rgba(255,255,255,${Math.min(0.28, (d - 0.78) * 1.25).toFixed(3)})`
            : `rgba(18,14,8,${Math.min(0.62, (0.78 - d) * 0.5).toFixed(3)})`;
        s.frontShade.style.background = shadeFor(diffuse);
        s.backShade.style.background = shadeFor(-diffuse - 0.06);
        s.front.style.opacity = String(p.fade);
        s.back.style.opacity = String(p.fade);

        sumY += h * Math.cos(phi * DEG);
        sumZ += h * Math.sin(phi * DEG);
      }

      if (cast) {
        // Sombra que la hoja proyecta sobre la página de debajo.
        const edge = Math.max(0, Math.min(H, sumY));
        const height = Math.max(0, sumZ);
        const strength = 0.42 * smooth(0, 0.12, p.u) * (1 - smooth(0.5, 0.8, p.turn));
        cast.style.opacity = strength.toFixed(3);
        cast.style.transform = `translateY(${edge}px)`;
        cast.style.height = `${28 + height * 0.35}px`;
      }

      if (!landed && flip.dir === 1 && p.turn > 0.78) {
        landed = true;
        phaseRef.current?.("landed");
      }
    };

    const duration = flip.fast ? DURATION_FAST : DURATION;
    apply(flip.dir === 1 ? 0 : 1);
    let start: number | null = null;
    let raf = 0;
    const tick = (now: number) => {
      if (start === null) start = now;
      const k = Math.min(1, (now - start) / duration);
      apply(flip.dir === 1 ? k : 1 - k);
      if (k < 1) raf = requestAnimationFrame(tick);
      else doneRef.current();
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      root.replaceChildren();
      if (cast) {
        cast.style.opacity = "0";
      }
    };
    // Solo se reconstruye para cada nueva hoja.
  }, [flip.id]);

  return (
    <>
      {/* Página que se pasa (o que vuelve): renderizada oculta y clonada en tiras. */}
      <div ref={sourceRef} className="dc-flip-source" aria-hidden="true" inert>
        {renderPage(flip.page.year, flip.page.month)}
      </div>
      <div ref={rootRef} className="dc-flip" aria-hidden="true" />
    </>
  );
}

/* ------------------------------------------------------------------------ */
/* Calendario completo                                                      */
/* ------------------------------------------------------------------------ */

export interface DeskCalendarProps {
  year: number;
  month: number;
  onPrev: () => void;
  onNext: () => void;
  onToday?: () => void;
  showToday?: boolean;
  getDay: (iso: string, date: Date) => DayInfo;
  selectedIso: string | null;
  onSelect: (iso: string) => void;
  renderCrest: (teamId: string, size: number) => ReactNode;
  clubCrest?: ReactNode;
  clubName?: string;
  seasonLabel?: string;
  legendCompetitions?: CompKey[];
  legendDrawCompetitions?: DrawCompKey[];
}

export function DeskCalendar({
  year,
  month,
  onPrev,
  onNext,
  onToday,
  showToday,
  getDay,
  selectedIso,
  onSelect,
  renderCrest,
  clubCrest,
  clubName,
  seasonLabel,
  legendCompetitions,
  legendDrawCompetitions,
}: DeskCalendarProps) {
  const [shown, setShown] = useState({ year, month });
  const [flip, setFlip] = useState<FlipState | null>(null);
  const flipIdRef = useRef(0);
  const chainingRef = useRef(false);
  const topSheetRef = useRef<HTMLDivElement>(null);
  const castRef = useRef<HTMLDivElement>(null);

  // Cada cambio de mes (botones, «Hoy», o el propio avance del juego) se
  // traduce en una hoja que se pasa. Si llegan cambios durante la animación,
  // al terminar se encadena otra hoja (más ágil) hasta alcanzar el destino.
  useEffect(() => {
    if (flip) return;
    const target = monthIndex(year, month);
    const current = monthIndex(shown.year, shown.month);
    if (target === current) {
      chainingRef.current = false;
      return;
    }
    const dir: 1 | -1 = target > current ? 1 : -1;
    // Pasar la hoja es la razón de ser de este calendario: con «reducir
    // movimiento» se mantiene, pero más breve.
    const fast = chainingRef.current || prefersReducedMotion();
    chainingRef.current = true;
    flipIdRef.current += 1;
    if (dir === 1) {
      setFlip({ id: flipIdRef.current, dir, page: shown, fast });
      setShown({ year, month });
    } else {
      setFlip({ id: flipIdRef.current, dir, page: { year, month }, fast });
    }
  }, [year, month, shown, flip]);

  const settle = useCallback(() => {
    topSheetRef.current?.animate(
      [
        { transform: "translateZ(0) rotateX(0deg)" },
        { transform: "translateZ(0) rotateX(-1.6deg) translateY(-1px)", offset: 0.3 },
        { transform: "translateZ(0) rotateX(0.7deg)", offset: 0.62 },
        { transform: "translateZ(0) rotateX(0deg)" },
      ],
      { duration: 560, easing: "cubic-bezier(.3,.7,.4,1)" },
    );
  }, []);

  const flipRef = useRef<FlipState | null>(null);
  flipRef.current = flip;
  const handleDone = useCallback(() => {
    const current = flipRef.current;
    if (current?.dir === -1) {
      // La hoja que vuelve ya cubre la página: se sustituye en el mismo commit.
      setShown(current.page);
      settle();
    }
    setFlip(null);
  }, [settle]);

  const renderPage = useCallback(
    (y: number, m: number, interactive = false) => (
      <PageContent
        year={y}
        month={m}
        getDay={getDay}
        selectedIso={selectedIso}
        onSelect={interactive ? onSelect : undefined}
        renderCrest={renderCrest}
        clubCrest={clubCrest}
        clubName={clubName}
        seasonLabel={seasonLabel}
        legendCompetitions={legendCompetitions}
        legendDrawCompetitions={legendDrawCompetitions}
      />
    ),
    [
      getDay,
      selectedIso,
      onSelect,
      renderCrest,
      clubCrest,
      clubName,
      seasonLabel,
      legendCompetitions,
      legendDrawCompetitions,
    ],
  );

  const shownLabel = `${MONTHS[shown.month]} ${shown.year}`;

  return (
    <section
      className="dc-scene"
      aria-label={`Calendario · ${shownLabel}`}
      data-flipping={flip ? "true" : undefined}
    >
      <div className="dc-desk" aria-hidden="true">
        <div className="dc-desk__top" />
        <div className="dc-desk__edge" />
        <svg className="dc-desk__whistle" viewBox="0 0 120 60">
          <path className="dc-desk__lanyard" d="M8 52C20 20 40 8 62 18" />
          <rect x="52" y="14" width="40" height="14" rx="4" className="dc-desk__metal" />
          <circle cx="88" cy="34" r="18" className="dc-desk__metal" />
          <circle cx="88" cy="34" r="7" className="dc-desk__hole" />
        </svg>
        <div className="dc-desk__mug">
          <span />
        </div>
      </div>
      <div className="dc-desk-shadow" aria-hidden="true" />
      <div className="dc-board">
        <div className="dc-backboard" aria-hidden="true" />
        <div className="dc-stack">
          <div className="dc-under dc-under--3" aria-hidden="true" />
          <div className="dc-under dc-under--2" aria-hidden="true" />
          <div className="dc-under dc-under--1" aria-hidden="true" />

          <div ref={topSheetRef} className="dc-sheet" aria-live="polite">
            {renderPage(shown.year, shown.month, true)}
            <div ref={castRef} className="dc-cast" aria-hidden="true" />
            <button
              type="button"
              className="dc-corner"
              onClick={onNext}
              aria-label="Pasar la hoja al mes siguiente"
              title="Pasar hoja"
            >
              <span className="dc-corner__fold" aria-hidden="true" />
            </button>
          </div>

          {flip && (
            <PageTurn
              key={flip.id}
              flip={flip}
              renderPage={(y, m) => renderPage(y, m, false)}
              castRef={castRef}
              onPhase={() => settle()}
              onDone={handleDone}
            />
          )}
        </div>

        <div className="dc-binding" aria-hidden="true">
          <span className="dc-binding__wire" />
          {RINGS.map((left) => (
            <span key={left} className="dc-ring" style={{ left: `${left}%` }} />
          ))}
          <span className="dc-binding__hanger" />
        </div>
      </div>

      <div className="dc-base">
        <div className="dc-base__top" aria-hidden="true" />
        <div className="dc-base__front">
          <button type="button" className="dc-base__btn" onClick={onPrev} aria-label="Mes anterior">
            <ChevronLeft aria-hidden="true" />
            <span>Anterior</span>
          </button>
          <div className="dc-base__plate">
            <span className="dc-base__brand">Modo Carrera</span>
            <span className="dc-base__month">{shownLabel}</span>
          </div>
          <div className="dc-base__right">
            {showToday && onToday && (
              <button type="button" className="dc-base__btn dc-base__btn--ghost" onClick={onToday}>
                <CalendarCheck aria-hidden="true" />
                <span>Hoy</span>
              </button>
            )}
            <button
              type="button"
              className="dc-base__btn"
              onClick={onNext}
              aria-label="Mes siguiente"
            >
              <span>Siguiente</span>
              <ChevronRight aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------------ */
/* Ficha del día seleccionado                                               */
/* ------------------------------------------------------------------------ */

export function DayDetailCard({
  date,
  info,
  renderCrest,
  teamName,
  onOpenDraw,
  children,
}: {
  date: Date;
  info: DayInfo;
  renderCrest: (teamId: string, size: number) => ReactNode;
  teamName: (teamId: string) => string;
  onOpenDraw?: (draw: DayDraw) => void;
  children?: ReactNode;
}) {
  const title = date.toLocaleDateString("es-ES", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const empty =
    info.matches.length === 0 &&
    info.draws.length === 0 &&
    !info.market &&
    info.specials.length === 0;
  return (
    <div className="dc-detail panel-glow">
      <div className="dc-detail__head">
        <span className="dc-detail__day">{date.getDate()}</span>
        <div>
          <p className="dc-detail__kicker">
            {info.isToday ? "Hoy" : info.isPast ? "Jornada pasada" : "Próximamente"}
          </p>
          <p className="dc-detail__title">{title}</p>
        </div>
      </div>

      {empty && (
        <p className="dc-detail__empty">
          Día sin compromisos oficiales. Entrenamiento y gestión del club.
        </p>
      )}

      {info.matches.length > 0 && (
        <ul className="dc-detail__list">
          {info.matches.map((m) => (
            <li key={m.id} className="dc-detail__match" data-comp={m.comp}>
              <p className="dc-detail__comp">
                {COMP_LABEL[m.comp]}
                {m.round ? ` · ${m.round}` : ""}
                <span>{m.isHome ? "Local" : "Visitante"}</span>
              </p>
              <div className="dc-detail__teams">
                <span className="dc-detail__team">
                  {renderCrest(m.homeId, 22)}
                  <span>{teamName(m.homeId)}</span>
                </span>
                <span className="dc-detail__score" data-played={m.score ? "true" : undefined}>
                  {m.score ?? "vs"}
                </span>
                <span className="dc-detail__team dc-detail__team--away">
                  <span>{teamName(m.awayId)}</span>
                  {renderCrest(m.awayId, 22)}
                </span>
              </div>
              {m.note && <p className="dc-detail__note">{m.note}</p>}
            </li>
          ))}
        </ul>
      )}

      {(info.draws.length > 0 || info.market || info.specials.length > 0) && (
        <ul className="dc-detail__tags">
          {info.draws.map((d, i) => (
            <li key={`${d.comp}-${d.id ?? i}`} data-comp={d.comp}>
              <span className="dc-stamp" data-comp={d.comp}>
                <Shuffle aria-hidden="true" />
              </span>
              <span>
                {d.label || DRAW_LABEL[d.comp]}
                {d.auto ? " · automático" : ""}
              </span>
              {onOpenDraw && d.id && (
                <button
                  type="button"
                  className="dc-detail__draw-open"
                  onClick={() => onOpenDraw(d)}
                >
                  Ver sorteo
                </button>
              )}
            </li>
          ))}
          {info.market && (
            <li>
              <span className="dc-legend__market" />
              {info.market === "start" || info.market === "single"
                ? "Se abre la ventana de fichajes"
                : info.market === "end"
                  ? "Último día de la ventana de fichajes"
                  : "Ventana de fichajes abierta"}
            </li>
          )}
          {info.specials.map((s) => (
            <li key={s}>
              <Star className="dc-legend__star" aria-hidden="true" />
              {s}
            </li>
          ))}
        </ul>
      )}

      {children}
    </div>
  );
}
