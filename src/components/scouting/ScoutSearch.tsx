import { useDeferredValue, useEffect, useMemo, useState } from "react";
import {
  ArrowDownUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  Rows3,
  Search,
  SearchX,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type { Position } from "@/data/players";
import { LEAGUES, leagueIdFromName, type LeagueId } from "@/data/teams";
import { LeagueLogo } from "@/components/LeagueLogo";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { mapEaPosition, type FcPlayer } from "@/store/playersStore";
import { resolveCurrentPlayerClub } from "@/lib/playerClub";
import { ALL_POS_CODES, buildPositions, POS_SHORT, type PosCode } from "@/lib/positions";
import { LINE_META, LINE_ORDER } from "@/components/squad/squadUtils";
import { MarketPlayerCards, MarketPlayerTable } from "@/components/market/MarketPlayerList";
import type { MarketRow } from "@/components/market/marketUtils";
import { plural } from "./scoutingUtils";

export type ListView = "table" | "cards";

type NumberValue = number | "";
type SortKey = "ovr-desc" | "ovr-asc" | "age-asc" | "age-desc" | "name-asc";

type Filters = {
  query: string;
  line: Position | "all";
  positions: PosCode[];
  ageMin: NumberValue;
  ageMax: NumberValue;
  ratingMin: NumberValue;
  ratingMax: NumberValue;
  clubStatus: "all" | "free";
  league: LeagueId | "all";
  nation: string;
  sort: SortKey;
};

const EMPTY: Filters = {
  query: "",
  line: "all",
  positions: [],
  ageMin: "",
  ageMax: "",
  ratingMin: "",
  ratingMax: "",
  clubStatus: "all",
  league: "all",
  nation: "",
  sort: "ovr-desc",
};

const SORTS: Array<{ value: SortKey; label: string }> = [
  { value: "ovr-desc", label: "Media: de mayor a menor" },
  { value: "ovr-asc", label: "Media: de menor a mayor" },
  { value: "age-asc", label: "Edad: más jóvenes primero" },
  { value: "age-desc", label: "Edad: más veteranos primero" },
  { value: "name-asc", label: "Nombre: de la A a la Z" },
];

const PAGE_SIZE = 25;
const FILTERS_KEY = "scouting.filters.v1";

function normalize(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase("es").trim();
}

function asNumber(value: unknown): NumberValue {
  return typeof value === "number" && Number.isFinite(value) ? value : "";
}

/** Recupera los últimos filtros usados (si son válidos). */
function readFilters(): Filters {
  if (typeof window === "undefined") return EMPTY;
  try {
    const raw = JSON.parse(
      window.localStorage.getItem(FILTERS_KEY) || "null",
    ) as Partial<Filters> | null;
    if (!raw || typeof raw !== "object") return EMPTY;
    return {
      query: typeof raw.query === "string" ? raw.query : "",
      line:
        raw.line && (["GK", "DEF", "MID", "FWD"] as const).includes(raw.line as Position)
          ? (raw.line as Position)
          : "all",
      positions: Array.isArray(raw.positions)
        ? raw.positions.filter((p): p is PosCode => ALL_POS_CODES.includes(p as PosCode))
        : [],
      ageMin: asNumber(raw.ageMin),
      ageMax: asNumber(raw.ageMax),
      ratingMin: asNumber(raw.ratingMin),
      ratingMax: asNumber(raw.ratingMax),
      clubStatus: raw.clubStatus === "free" ? "free" : "all",
      league:
        typeof raw.league === "string" && raw.league in LEAGUES ? (raw.league as LeagueId) : "all",
      nation: typeof raw.nation === "string" ? raw.nation : "",
      sort: SORTS.some((s) => s.value === raw.sort) ? (raw.sort as SortKey) : "ovr-desc",
    };
  } catch {
    return EMPTY;
  }
}

type Indexed = {
  p: FcPlayer;
  id: string;
  key: string;
  positions: PosCode[];
  line: Position;
  ovr: number;
  age: number;
};

type Handlers = {
  onScout: (row: MarketRow) => void;
  onRemove: (row: MarketRow) => void;
  onNegotiate: (row: MarketRow) => void;
};

/**
 * Búsqueda de jugadores para el ojeador: la misma barra, filtros y tabla que
 * el Mercado. Los filtros se recuerdan entre visitas.
 */
export function ScoutSearch({
  players,
  rosterIds,
  myLeagueId,
  buildRow,
  today,
  view,
  onView,
  notice,
  ...handlers
}: {
  players: FcPlayer[];
  rosterIds: string[];
  myLeagueId: LeagueId | null;
  buildRow: (p: FcPlayer) => MarketRow;
  today: string;
  view: ListView;
  onView: (view: ListView) => void;
  notice?: React.ReactNode;
} & Handlers) {
  const [filters, setFilters] = useState<Filters>(readFilters);
  const [showFilters, setShowFilters] = useState(false);
  const [positionsOpen, setPositionsOpen] = useState(false);
  const [page, setPage] = useState(1);
  const deferred = useDeferredValue(filters);

  useEffect(() => {
    try {
      window.localStorage.setItem(FILTERS_KEY, JSON.stringify(filters));
    } catch {
      /* nada */
    }
  }, [filters]);

  // Al cambiar cualquier filtro se vuelve a la primera página.
  useEffect(() => setPage(1), [deferred]);

  const update = (patch: Partial<Filters>) => setFilters((prev) => ({ ...prev, ...patch }));

  /** Índice calculado una sola vez: nombre normalizado, posiciones y línea. */
  const index = useMemo<Indexed[]>(() => {
    const roster = new Set(rosterIds);
    const out: Indexed[] = [];
    for (const p of players) {
      const id = String(p.ID);
      if (roster.has(id)) continue;
      out.push({
        p,
        id,
        key: normalize(p.Name ?? ""),
        positions: buildPositions(p.Position, p["Alternative positions"]),
        line: mapEaPosition(p.Position),
        ovr: Number(p.OVR) || 0,
        age: Number(p.Age) || 0,
      });
    }
    return out;
  }, [players, rosterIds]);

  const nations = useMemo(
    () =>
      Array.from(new Set(players.map((p) => p.Nation).filter(Boolean) as string[])).sort((a, b) =>
        a.localeCompare(b, "es"),
      ),
    [players],
  );

  const leagues = useMemo(
    () => Object.values(LEAGUES).sort((a, b) => a.name.localeCompare(b.name, "es")),
    [],
  );

  /** Aplica todos los filtros salvo la línea (que se usa para los contadores). */
  const base = useMemo(() => {
    const f = deferred;
    const q = normalize(f.query);
    const needsClub = f.clubStatus === "free" || f.league !== "all";
    return index.filter((item) => {
      if (q && !item.key.includes(q)) return false;
      if (f.positions.length && !item.positions.some((pos) => f.positions.includes(pos)))
        return false;
      if (f.ageMin !== "" && item.age < f.ageMin) return false;
      if (f.ageMax !== "" && item.age > f.ageMax) return false;
      if (f.ratingMin !== "" && item.ovr < f.ratingMin) return false;
      if (f.ratingMax !== "" && item.ovr > f.ratingMax) return false;
      if (f.nation && (item.p.Nation ?? "") !== f.nation) return false;
      if (needsClub) {
        // El club se resuelve solo cuando hace falta: es la parte más cara.
        const club = resolveCurrentPlayerClub(item.id, item.p);
        if (f.clubStatus === "free" && !club.isFreeAgent) return false;
        if (f.league !== "all") {
          const leagueId =
            club.team?.league ?? (club.leagueName ? leagueIdFromName(club.leagueName) : "");
          if (leagueId !== f.league) return false;
        }
      }
      return true;
    });
  }, [index, deferred]);

  const lineCounts = useMemo(() => {
    const counts: Record<Position, number> = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
    for (const item of base) counts[item.line] += 1;
    return counts;
  }, [base]);

  const results = useMemo(() => {
    const list =
      deferred.line === "all" ? base.slice() : base.filter((item) => item.line === deferred.line);
    const [field, order] = deferred.sort.split("-") as ["ovr" | "age" | "name", "asc" | "desc"];
    const dir = order === "asc" ? 1 : -1;
    list.sort((a, b) => {
      const diff =
        field === "name"
          ? a.p.Name.localeCompare(b.p.Name, "es")
          : field === "ovr"
            ? a.ovr - b.ovr
            : a.age - b.age;
      return diff !== 0 ? diff * dir : a.p.Name.localeCompare(b.p.Name, "es");
    });
    return list;
  }, [base, deferred.line, deferred.sort]);

  const pages = Math.max(1, Math.ceil(results.length / PAGE_SIZE));
  const safePage = Math.min(page, pages);
  const pageItems = useMemo(
    () => results.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [results, safePage],
  );
  // Solo se construyen (y se resuelve el club de) las filas visibles.
  const rows = useMemo(() => pageItems.map((item) => buildRow(item.p)), [pageItems, buildRow]);

  const myLeagueName = myLeagueId ? LEAGUES[myLeagueId]?.name : null;
  const presets: Array<{ key: string; label: string; active: boolean; toggle: () => void }> = [
    {
      key: "free",
      label: "Agentes libres",
      active: filters.clubStatus === "free",
      toggle: () =>
        update(
          filters.clubStatus === "free"
            ? { clubStatus: "all" }
            : { clubStatus: "free", league: "all" },
        ),
    },
    {
      key: "u21",
      label: "Sub-21",
      active: filters.ageMin === "" && filters.ageMax === 21,
      toggle: () =>
        update({ ageMin: "", ageMax: filters.ageMin === "" && filters.ageMax === 21 ? "" : 21 }),
    },
    ...(myLeagueId
      ? [
          {
            key: "mine",
            label: "Mi liga",
            active: filters.league === myLeagueId,
            toggle: () =>
              update(
                filters.league === myLeagueId
                  ? { league: "all" }
                  : { league: myLeagueId, clubStatus: "all" },
              ),
          },
        ]
      : []),
    {
      key: "80",
      label: "Media 80+",
      active: filters.ratingMin === 80 && filters.ratingMax === "",
      toggle: () =>
        update({
          ratingMin: filters.ratingMin === 80 && filters.ratingMax === "" ? "" : 80,
          ratingMax: "",
        }),
    },
  ];

  const range = (label: string, min: NumberValue, max: NumberValue) =>
    min !== "" && max !== ""
      ? `${label} ${min}–${max}`
      : min !== ""
        ? `${label} ≥ ${min}`
        : `${label} ≤ ${max}`;

  const chips: Array<{ key: string; label: string; clear: () => void }> = [];
  if (filters.positions.length)
    chips.push({
      key: "pos",
      label: filters.positions.map((p) => POS_SHORT[p] ?? p).join(", "),
      clear: () => update({ positions: [] }),
    });
  if (filters.ageMin !== "" || filters.ageMax !== "")
    chips.push({
      key: "age",
      label: range("Edad", filters.ageMin, filters.ageMax),
      clear: () => update({ ageMin: "", ageMax: "" }),
    });
  if (filters.ratingMin !== "" || filters.ratingMax !== "")
    chips.push({
      key: "ovr",
      label: range("Media", filters.ratingMin, filters.ratingMax),
      clear: () => update({ ratingMin: "", ratingMax: "" }),
    });
  if (filters.clubStatus === "free")
    chips.push({
      key: "free",
      label: "Agentes libres",
      clear: () => update({ clubStatus: "all" }),
    });
  if (filters.league !== "all")
    chips.push({
      key: "league",
      label: LEAGUES[filters.league]?.name ?? filters.league,
      clear: () => update({ league: "all" }),
    });
  if (filters.nation)
    chips.push({ key: "nation", label: filters.nation, clear: () => update({ nation: "" }) });
  const panelCount = chips.length;

  const togglePosition = (pos: PosCode) =>
    update({
      positions: filters.positions.includes(pos)
        ? filters.positions.filter((p) => p !== pos)
        : [...filters.positions, pos],
    });

  const numberInput = (
    label: string,
    placeholder: string,
    value: NumberValue,
    min: number,
    max: number,
    key: keyof Filters,
  ) => (
    <input
      type="number"
      inputMode="numeric"
      className="mk-input"
      aria-label={label}
      placeholder={placeholder}
      value={value}
      min={min}
      max={max}
      onChange={(event) => {
        const raw = event.target.value;
        if (raw === "") return update({ [key]: "" } as Partial<Filters>);
        const next = Number(raw);
        if (Number.isFinite(next))
          update({ [key]: Math.min(max, Math.max(min, next)) } as Partial<Filters>);
      }}
    />
  );

  return (
    <section className="mk-section" aria-label="Buscar jugadores">
      <div className="sq-toolbar">
        <div className="sq-toolbar__row">
          <label className="sq-search">
            <Search aria-hidden="true" />
            <input
              type="search"
              value={filters.query}
              onChange={(event) => update({ query: event.target.value })}
              placeholder="Buscar por nombre (sin distinguir tildes)…"
              aria-label="Buscar jugador por nombre"
            />
            {filters.query && (
              <button
                type="button"
                onClick={() => update({ query: "" })}
                aria-label="Borrar búsqueda"
              >
                <X />
              </button>
            )}
          </label>
          <button
            type="button"
            className="mk-filter-btn"
            aria-expanded={showFilters}
            aria-controls="sc-filters"
            onClick={() => setShowFilters((value) => !value)}
          >
            <SlidersHorizontal aria-hidden="true" />
            Filtros
            {panelCount > 0 && (
              <span className="mk-count" data-tone="action">
                {panelCount}
              </span>
            )}
          </button>
          <label className="sq-sort">
            <ArrowDownUp aria-hidden="true" />
            <select
              value={filters.sort}
              onChange={(event) => update({ sort: event.target.value as SortKey })}
              aria-label="Ordenar resultados"
            >
              {SORTS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <div className="sq-seg" role="group" aria-label="Vista">
            <button
              type="button"
              aria-pressed={view === "table"}
              onClick={() => onView("table")}
              title="Tabla"
            >
              <Rows3 aria-hidden="true" />
              <span>Tabla</span>
            </button>
            <button
              type="button"
              aria-pressed={view === "cards"}
              onClick={() => onView("cards")}
              title="Tarjetas"
            >
              <LayoutGrid aria-hidden="true" />
              <span>Tarjetas</span>
            </button>
          </div>
        </div>

        <div className="sq-toolbar__row">
          <div className="sq-seg sq-seg--lines" role="group" aria-label="Línea">
            <button
              type="button"
              aria-pressed={filters.line === "all"}
              onClick={() => update({ line: "all" })}
            >
              Todas
            </button>
            {LINE_ORDER.map((line) => (
              <button
                key={line}
                type="button"
                data-line={line}
                aria-pressed={filters.line === line}
                onClick={() => update({ line: filters.line === line ? "all" : line })}
                title={LINE_META[line].label}
              >
                {LINE_META[line].short} <b>{lineCounts[line].toLocaleString("es-ES")}</b>
              </button>
            ))}
          </div>
          <div className="mk-presets" role="group" aria-label="Atajos">
            {presets.map((preset) => (
              <button
                key={preset.key}
                type="button"
                className="mk-preset"
                aria-pressed={preset.active}
                onClick={preset.toggle}
                title={preset.key === "mine" && myLeagueName ? myLeagueName : undefined}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="sq-toolbar__row">
          {(chips.length > 0 || filters.query) && (
            <div className="mk-chips">
              {chips.map((chip) => (
                <span key={chip.key} className="sq-chip">
                  {chip.label}
                  <button
                    type="button"
                    onClick={chip.clear}
                    aria-label={`Quitar filtro ${chip.label}`}
                  >
                    <X />
                  </button>
                </span>
              ))}
              <button
                type="button"
                className="mk-clear"
                onClick={() => setFilters({ ...EMPTY, sort: filters.sort })}
              >
                Limpiar todo
              </button>
            </div>
          )}
          <span className="sq-toolbar__count" aria-live="polite">
            {plural(results.length, "jugador", "jugadores")}
          </span>
        </div>
      </div>

      {showFilters && (
        <div id="sc-filters" className="ct-card ct-card__body">
          <div className="mk-filters">
            <div className="mk-field">
              <span className="mk-field__label">Posición</span>
              <div className="mk-pos-picker">
                <button
                  type="button"
                  className="mk-select mk-pos-picker__trigger"
                  style={{ backgroundImage: "none" }}
                  aria-expanded={positionsOpen}
                  aria-haspopup="listbox"
                  onClick={() => setPositionsOpen((value) => !value)}
                >
                  <span className="truncate">
                    {filters.positions.length === 0
                      ? "Todas"
                      : filters.positions.length <= 3
                        ? filters.positions.map((p) => POS_SHORT[p] ?? p).join(", ")
                        : `${filters.positions.length} posiciones`}
                  </span>
                  <ChevronDown aria-hidden="true" />
                </button>
                {positionsOpen && (
                  <div className="mk-pos-picker__menu">
                    <button
                      type="button"
                      className="mk-pos-picker__all"
                      aria-selected={filters.positions.length === 0}
                      onClick={() => update({ positions: [] })}
                    >
                      Todas las posiciones
                    </button>
                    <div
                      className="mk-pos-picker__grid"
                      role="listbox"
                      aria-label="Posiciones"
                      aria-multiselectable="true"
                    >
                      {ALL_POS_CODES.map((pos) => (
                        <button
                          key={pos}
                          type="button"
                          role="option"
                          aria-selected={filters.positions.includes(pos)}
                          onClick={() => togglePosition(pos)}
                        >
                          {POS_SHORT[pos] ?? pos}
                        </button>
                      ))}
                    </div>
                    <div className="mk-pos-picker__foot">
                      <span>
                        {filters.positions.length
                          ? `${filters.positions.length} seleccionadas`
                          : "Ninguna seleccionada"}
                      </span>
                      <button type="button" onClick={() => setPositionsOpen(false)}>
                        Hecho
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="mk-field">
              <span className="mk-field__label">Edad</span>
              <div className="mk-field__pair">
                {numberInput("Edad mínima", "Mín.", filters.ageMin, 15, 45, "ageMin")}
                {numberInput("Edad máxima", "Máx.", filters.ageMax, 15, 45, "ageMax")}
              </div>
            </div>

            <div className="mk-field">
              <span className="mk-field__label">Media</span>
              <div className="mk-field__pair">
                {numberInput("Media mínima", "Mín.", filters.ratingMin, 1, 99, "ratingMin")}
                {numberInput("Media máxima", "Máx.", filters.ratingMax, 1, 99, "ratingMax")}
              </div>
            </div>

            <label className="mk-field">
              <span className="mk-field__label">Situación</span>
              <select
                className="mk-select"
                value={filters.clubStatus}
                onChange={(event) => {
                  const value = event.target.value === "free" ? "free" : "all";
                  update(
                    value === "free"
                      ? { clubStatus: "free", league: "all" }
                      : { clubStatus: "all" },
                  );
                }}
              >
                <option value="all">Todos los jugadores</option>
                <option value="free">Solo agentes libres</option>
              </select>
            </label>

            <div className="mk-field">
              <span className="mk-field__label">Liga</span>
              <Select
                value={filters.league}
                disabled={filters.clubStatus === "free"}
                onValueChange={(value) => update({ league: value as LeagueId | "all" })}
              >
                <SelectTrigger className="w-full" aria-label="Liga">
                  <SelectValue placeholder="Todas las ligas" />
                </SelectTrigger>
                <SelectContent className="max-h-80">
                  <SelectItem value="all">Todas las ligas</SelectItem>
                  {leagues.map((league) => (
                    <SelectItem key={league.id} value={league.id}>
                      <span className="flex items-center gap-2">
                        <LeagueLogo league={league.name} size="sm" />
                        <span className="truncate">{league.name}</span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <label className="mk-field">
              <span className="mk-field__label">Nacionalidad</span>
              <select
                className="mk-select"
                value={filters.nation}
                onChange={(event) => update({ nation: event.target.value })}
              >
                <option value="">Cualquier nacionalidad</option>
                {nations.map((nation) => (
                  <option key={nation} value={nation}>
                    {nation}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      )}

      {notice}

      {results.length === 0 ? (
        <div className="ct-card ct-card__body ct-empty">
          <span className="ct-empty__icon" aria-hidden="true">
            <SearchX className="h-5 w-5" />
          </span>
          <div>
            <p className="ct-empty__title">Ningún jugador coincide</p>
            <p className="ct-empty__text">Prueba con otro nombre o quita algún filtro.</p>
          </div>
        </div>
      ) : view === "table" ? (
        <MarketPlayerTable rows={rows} mode="search" today={today} {...handlers} />
      ) : (
        <MarketPlayerCards rows={rows} mode="search" today={today} {...handlers} />
      )}

      {pages > 1 && (
        <nav className="sc-pager" aria-label="Páginas de resultados">
          <button
            type="button"
            className="mk-btn"
            onClick={() => setPage(safePage - 1)}
            disabled={safePage <= 1}
          >
            <ChevronLeft aria-hidden="true" />
            Anterior
          </button>
          <span>
            {((safePage - 1) * PAGE_SIZE + 1).toLocaleString("es-ES")}–
            {Math.min(results.length, safePage * PAGE_SIZE).toLocaleString("es-ES")} de{" "}
            {results.length.toLocaleString("es-ES")}
          </span>
          <button
            type="button"
            className="mk-btn"
            onClick={() => setPage(safePage + 1)}
            disabled={safePage >= pages}
          >
            Siguiente
            <ChevronRight aria-hidden="true" />
          </button>
        </nav>
      )}
    </section>
  );
}
