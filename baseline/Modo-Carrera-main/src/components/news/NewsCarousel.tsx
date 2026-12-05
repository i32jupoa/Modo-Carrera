import { ChevronLeft, ChevronRight, Newspaper } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NEWS_CAT_LABEL, type NewsCat, type NewsItem } from "@/lib/news/newsEngine";
import type { CentralTheme } from "@/lib/seasonExtras";
import type { Fixture } from "@/lib/season";
import { MatchStatsModal } from "@/components/MatchStatsModal";
import { VisualStrip } from "./NewsVisuals";
import { NewsMatchRow } from "./NewsMatch";
import { NewsWindow } from "./NewsWindow";
import { NEWS_THEMES } from "./newsThemes";

const AUTO_MS = 7000;

// Noticias ya vistas en esta sesión (para marcar las nuevas).
const seenIds = new Set<string>();

type Filter = "all" | NewsCat;

export function NewsCarousel({
  news,
  myId,
  editionDate,
  className = "",
  style,
}: {
  news: NewsItem[];
  /** Se mantiene por compatibilidad; el periódico no depende del tema. */
  theme?: CentralTheme;
  myId?: string;
  /** Fecha del juego que aparece en la cabecera del periódico. */
  editionDate?: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [index, setIndex] = useState(0);
  const [opened, setOpened] = useState<NewsItem | null>(null);
  const [statsFixture, setStatsFixture] = useState<Fixture | null>(null);
  const [hover, setHover] = useState(false);
  const [tick, setTick] = useState(0); // fuerza reinicio de la barra de progreso
  const touchX = useRef<number | null>(null);

  const reducedMotion = useMemo(
    () =>
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    [],
  );

  const list = useMemo(
    () => (filter === "all" ? news : news.filter((n) => n.cat === filter)),
    [news, filter],
  );
  const availableCats = useMemo(() => Array.from(new Set(news.map((n) => n.cat))), [news]);

  // Si cambia la lista (filtro/nuevas noticias) mantenemos el índice válido.
  useEffect(() => {
    if (index >= list.length) setIndex(0);
  }, [list.length, index]);

  const current = list[Math.min(index, Math.max(0, list.length - 1))];

  useEffect(() => {
    if (current) seenIds.add(current.id);
  }, [current]);

  const go = useCallback(
    (delta: number) => {
      if (list.length === 0) return;
      setIndex((i) => (i + delta + list.length) % list.length);
      setTick((t) => t + 1);
    },
    [list.length],
  );

  // La rotación se detiene mientras hay una ventana abierta o el ratón está encima.
  const autoplay = !opened && !statsFixture && !hover && !reducedMotion && list.length > 1;
  useEffect(() => {
    if (!autoplay) return;
    const id = window.setTimeout(() => go(1), AUTO_MS);
    return () => window.clearTimeout(id);
  }, [autoplay, index, tick, go]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      go(1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      go(-1);
    }
  };

  const onTouchStart = (e: React.TouchEvent) => {
    touchX.current = e.touches[0]?.clientX ?? null;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touchX.current;
    touchX.current = null;
    if (start == null) return;
    const dx = (e.changedTouches[0]?.clientX ?? start) - start;
    if (Math.abs(dx) > 45) go(dx < 0 ? 1 : -1);
  };

  const edition = new Intl.DateTimeFormat("es-ES", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const masthead = (
    <header className="ct-paper__mast">
      <span className="ct-paper__rule" aria-hidden="true" />
      <div className="ct-paper__mast-row">
        <Newspaper className="h-4 w-4" aria-hidden="true" />
        <span className="ct-paper__name">El Diario del Míster</span>
        {editionDate && (
          <span className="ct-paper__edition">
            {edition.format(Date.parse(`${editionDate}T12:00:00Z`))}
          </span>
        )}
      </div>
      <span className="ct-paper__rule" aria-hidden="true" />
    </header>
  );

  if (news.length === 0) {
    return (
      <section className={`ct-news ct-reveal ${className}`} style={style} aria-label="Noticias">
        <article className="ct-paper">
          {masthead}
          <div className="ct-paper__story">
            <p className="ct-paper__kicker">Pretemporada</p>
            <h3 className="ct-paper__headline">La redacción espera el primer partido</h3>
            <p className="ct-paper__lead">
              En cuanto se jueguen partidos y se muevan el mercado y las competiciones, aquí
              aparecerá lo más importante que ocurra en tu partida.
            </p>
          </div>
        </article>
      </section>
    );
  }

  const cur = current ? NEWS_THEMES[current.theme ?? "liga"] : null;

  return (
    <section
      className={`ct-news ct-reveal ${className}`}
      style={style}
      aria-label="Noticias"
      aria-roledescription="carrusel de noticias"
    >
      <article
        className="ct-paper outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        tabIndex={0}
        onKeyDown={onKey}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
      >
        {masthead}

        <nav className="ct-paper__sections" aria-label="Secciones">
          {(["all", ...availableCats] as Filter[]).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => {
                setFilter(f);
                setIndex(0);
                setTick((t) => t + 1);
              }}
              className="ct-paper__section"
            >
              {f === "all" ? "Portada" : NEWS_CAT_LABEL[f]}
            </button>
          ))}
          <span className="ct-paper__count">
            {list.length > 0 ? `${Math.min(index, list.length - 1) + 1} de ${list.length}` : "0"}
          </span>
        </nav>

        {current && cur && (
          <div
            onTouchStart={onTouchStart}
            onTouchEnd={onTouchEnd}
            aria-live={autoplay ? "off" : "polite"}
          >
            <div key={current.id} className="animate-in fade-in slide-in-from-right-3 duration-500">
              <div
                role="button"
                tabIndex={0}
                onClick={() => setOpened(current)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    e.stopPropagation();
                    setOpened(current);
                  }
                }}
                className="ct-paper__story ct-paper__story--link"
                data-theme={current.theme ?? "liga"}
              >
                <p className="ct-paper__kicker">
                  <span>{cur.label}</span>
                  {current.mine && <span className="ct-paper__mine">Tu club</span>}
                  <span className="ct-paper__when">{current.when}</span>
                </p>
                <div className="ct-paper__body">
                  <div className="min-w-0 flex-1">
                    <h3 className="ct-paper__headline">{current.title}</h3>
                    <p className="ct-paper__lead">{current.lead}</p>
                  </div>
                  <VisualStrip
                    visual={current.visual}
                    transfer={current.transfer}
                    hideTeams={!!current.fixture}
                    size={30}
                    className="ct-paper__visual shrink-0"
                  />
                </div>

                {current.fixture && (
                  <NewsMatchRow fixture={current.fixture} myId={myId} onOpen={setStatsFixture} />
                )}

                <span className="ct-paper__more">Leer la noticia completa →</span>
              </div>
            </div>

            <div className="ct-paper__controls">
              <button
                type="button"
                onClick={() => go(-1)}
                className="ct-paper__nav"
                aria-label="Noticia anterior"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-center gap-1">
                  {list.map((n, i) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => {
                        setIndex(i);
                        setTick((t) => t + 1);
                      }}
                      aria-label={`Ir a la noticia ${i + 1}: ${n.title}`}
                      aria-current={i === index || undefined}
                      className="ct-paper__dot"
                      data-state={i === index ? "current" : seenIds.has(n.id) ? "seen" : "new"}
                    />
                  ))}
                </div>
                {autoplay && (
                  <div className="ct-paper__progress">
                    <div
                      key={`${current.id}-${tick}`}
                      style={{ animation: `newsProgress ${AUTO_MS}ms linear forwards` }}
                    />
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => go(1)}
                className="ct-paper__nav"
                aria-label="Noticia siguiente"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </article>

      <NewsWindow
        item={opened}
        myId={myId}
        onClose={() => setOpened(null)}
        onOpenMatch={setStatsFixture}
      />
      <MatchStatsModal fixture={statsFixture} onClose={() => setStatsFixture(null)} />
      <style>{`@keyframes newsProgress{from{width:0}to{width:100%}}`}</style>
    </section>
  );
}
