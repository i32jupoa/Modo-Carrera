import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ALL_LEAGUES, loadSave, type SaveGame } from "@/lib/store";
import { LEAGUES, LEAGUES_BY_COUNTRY, LeagueId } from "@/data/teams";
import { PlayerClubCrest } from "@/components/PlayerClubCrest";
import { resolveCurrentPlayerClub } from "@/lib/playerClub";
import { LeagueLogo } from "@/components/LeagueLogo";
import { CompetitionLogo } from "@/components/CompetitionLogo";
import { CountryFlag } from "@/components/CountryFlag";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PlayersLoading, usePlayersReady } from "@/components/PlayersLoading";
import {
  ChevronLeft,
  ChevronRight,
  Footprints,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  Target,
  Trophy,
  type LucideIcon,
} from "lucide-react";
import { PlayerDetailDialog } from "@/components/PlayerDetailDialogLazy";
import { faceUrl } from "@/lib/playerFaces";
import {
  fcPlayerById,
  usePlayersStore,
  selectTopScorers,
  selectTopAssisters,
  selectTopYellowCards,
  selectTopRedCards,
  selectTopCleanSheets,
  selectTopMotm,
  rebuildEuropeanRankingStats,
  rebuildCupRankingStats,
  type FcPlayer,
  type PlayerStats,
} from "@/store/playersStore";

/** Miniatura de la carta del jugador, mismo recorte que en el Mercado
 * (parte superior de la carta) pero a tamaño reducido para encajar en las
 * filas de los rankings. */
function RankFace({ id, cardImage, name }: { id: string; cardImage?: string; name: string }) {
  const src = faceUrl(id, cardImage);
  return (
    <div className="sc-rank-face">
      {src ? (
        <img src={src} alt={name} loading="lazy" />
      ) : (
        <span aria-hidden>{name.trim().charAt(0).toUpperCase() || "?"}</span>
      )}
    </div>
  );
}

const PRIORITY_COUNTRIES = ["España", "Inglaterra", "Italia", "Alemania", "Francia"];
const RANKING_PAGE_SIZE = 25;
const RANKING_MAX_PLAYERS = 100;

type Tab = "scorers" | "assisters" | "cleansheets" | "motm" | "yellows" | "reds";

const TABS: { id: Tab; label: string; icon: LucideIcon }[] = [
  { id: "scorers", label: "Goleadores", icon: Target },
  { id: "assisters", label: "Asistentes", icon: Footprints },
  { id: "cleansheets", label: "Porterías 0", icon: ShieldCheck },
  { id: "motm", label: "MVP", icon: Trophy },
  { id: "yellows", label: "Amarillas", icon: ShieldAlert },
  { id: "reds", label: "Rojas", icon: ShieldX },
];

export const Route = createFileRoute("/scorers")({
  // ?tab=assisters llega desde la antigua /assists (redirigida aquí).
  validateSearch: (search: Record<string, unknown>): { tab?: Tab } => ({
    tab: TABS.some((tab) => tab.id === search.tab) ? (search.tab as Tab) : undefined,
  }),
  component: ScorersPage,
});

function ScorersPage() {
  const navigate = useNavigate();
  const { loading, ready } = usePlayersReady();
  const [save, setSave] = useState<SaveGame | null>(null);
  const { tab: tabParam } = Route.useSearch();
  const [tab, setTab] = useState<Tab>(tabParam ?? "scorers");
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const [rankingPage, setRankingPage] = useState(0);
  const selectedPlayerStats = usePlayersStore((state) =>
    selectedPlayerId ? state.stats[selectedPlayerId] : undefined,
  );
  const [competition, setCompetition] = useState<
    "all" | "league" | "cup" | "ucl" | "uel" | "uecl" | "libertadores" | "sudamericana" | "afc"
  >("all");
  const [league, setLeague] = useState<LeagueId | "all" | "big5">("big5");
  const [cupCountry, setCupCountry] = useState<string>("all");

  useEffect(() => {
    const s = loadSave();
    if (!s) {
      // Sin partida: la raíz muestra NoSaveState (fase J), sin redirección silenciosa.
      return;
    }
    rebuildEuropeanRankingStats(s);
    rebuildCupRankingStats(s);
    setSave(s);
  }, [navigate]);

  const allCountries = useMemo(() => {
    const all = Object.keys(LEAGUES_BY_COUNTRY);
    return [
      ...PRIORITY_COUNTRIES.filter((c) => all.includes(c)),
      ...all.filter((c) => !PRIORITY_COUNTRIES.includes(c)).sort(),
    ];
  }, []);

  // El ranking global evita mezclar ligas de 20 jornadas con las grandes ligas por defecto.
  // El usuario puede cambiar a «Todas las ligas» o elegir una liga concreta.
  const leagueArg =
    competition !== "cup" &&
    !["libertadores", "sudamericana", "afc"].includes(competition) &&
    league !== "all"
      ? (league as LeagueId | "big5")
      : undefined;
  const cupCountryArg = competition === "cup" && cupCountry !== "all" ? cupCountry : undefined;

  const scorers = useMemo(
    () =>
      save && ready
        ? selectTopScorers(leagueArg, RANKING_MAX_PLAYERS, competition, cupCountryArg)
        : [],
    [save, ready, competition, leagueArg, cupCountryArg],
  );
  const assisters = useMemo(
    () =>
      save && ready
        ? selectTopAssisters(leagueArg, RANKING_MAX_PLAYERS, competition, cupCountryArg)
        : [],
    [save, ready, competition, leagueArg, cupCountryArg],
  );
  const cleansheets = useMemo(
    () => (save && ready ? selectTopCleanSheets(leagueArg, RANKING_MAX_PLAYERS, competition) : []),
    [save, ready, competition, leagueArg],
  );
  const motm = useMemo(
    () => (save && ready ? selectTopMotm(leagueArg, RANKING_MAX_PLAYERS, competition) : []),
    [save, ready, competition, leagueArg],
  );
  const yellows = useMemo(
    () =>
      save && ready
        ? selectTopYellowCards(
            (competition === "all" || competition === "league" || competition === "cup") &&
              league !== "all"
              ? (league as LeagueId | "big5")
              : undefined,
            RANKING_MAX_PLAYERS,
            competition,
          )
        : [],
    [save, ready, league, competition],
  );
  const reds = useMemo(
    () =>
      save && ready
        ? selectTopRedCards(
            (competition === "all" || competition === "league" || competition === "cup") &&
              league !== "all"
              ? (league as LeagueId | "big5")
              : undefined,
            RANKING_MAX_PLAYERS,
            competition,
          )
        : [],
    [save, ready, league, competition],
  );

  const currentTab = TABS.find((t) => t.id === tab)!;
  const activeRankingPlayers =
    tab === "scorers"
      ? scorers
      : tab === "assisters"
        ? assisters
        : tab === "cleansheets"
          ? cleansheets
          : tab === "motm"
            ? motm
            : tab === "yellows"
              ? yellows
              : reds;
  const rankingConfig =
    tab === "scorers"
      ? {
          valueKey: "goals",
          valueLabel: "goles",
          secondaryKey: "assists",
          secondaryLabel: "asist.",
          emptyMsg: "Aún no hay goles registrados.",
        }
      : tab === "assisters"
        ? {
            valueKey: "assists",
            valueLabel: "asistencias",
            secondaryKey: "goals",
            secondaryLabel: "goles",
            emptyMsg: "Aún no hay asistencias registradas.",
          }
        : tab === "cleansheets"
          ? {
              valueKey: "cleanSheets",
              valueLabel: "porterías a 0",
              secondaryKey: "",
              secondaryLabel: "",
              emptyMsg: "Aún no hay porterías a 0 registradas.",
            }
          : tab === "motm"
            ? {
                valueKey: "motm",
                valueLabel: "MVP",
                secondaryKey: "",
                secondaryLabel: "",
                emptyMsg: "Aún no hay MVPs registrados.",
              }
            : tab === "yellows"
              ? {
                  valueKey: "yellowCards",
                  valueLabel: "amarillas",
                  secondaryKey: "redCards",
                  secondaryLabel: "rojas",
                  emptyMsg: "Aún no hay tarjetas amarillas registradas.",
                }
              : tab === "reds"
                ? {
                    valueKey: "redCards",
                    valueLabel: "rojas",
                    secondaryKey: "yellowCards",
                    secondaryLabel: "amarillas",
                    emptyMsg: "Aún no hay tarjetas rojas registradas.",
                  }
                : null;
  const selectedRankIndex = selectedPlayerId
    ? activeRankingPlayers.findIndex((player) => String(player.id) === selectedPlayerId)
    : -1;
  const selectedRankingPlayer =
    selectedRankIndex >= 0 ? activeRankingPlayers[selectedRankIndex] : null;
  const competitionLabel = {
    all: "Todas las competiciones",
    league: "Liga",
    cup: "Copa nacional",
    ucl: "Champions League",
    uel: "Europa League",
    uecl: "Conference League",
    libertadores: "Copa Libertadores",
    sudamericana: "Copa Sudamericana",
    afc: "AFC Champions League Elite",
  }[competition];
  const scopeLabel =
    competition === "cup"
      ? cupCountry === "all"
        ? "Todos los países"
        : cupCountry
      : league === "big5"
        ? "5 grandes ligas"
        : league === "all"
          ? "Todas las ligas"
          : (LEAGUES[league]?.name ?? "Todas las ligas");
  const selectedMetricValue = selectedRankingPlayer
    ? (selectedRankingPlayer as unknown as Record<string, unknown>)[rankingConfig?.valueKey ?? ""]
    : 0;
  const rankingContext =
    rankingConfig && selectedRankingPlayer
      ? {
          label: `${competitionLabel} · ${scopeLabel}`,
          value: `${selectedMetricValue ?? 0} ${rankingConfig.valueLabel}`,
        }
      : undefined;
  const selectedDialogPlayer = useMemo<FcPlayer | null>(() => {
    if (!selectedPlayerId) return null;
    return (
      usePlayersStore
        .getState()
        .getRawPlayers()
        .find((player) => String(player.ID) === selectedPlayerId) ?? null
    );
  }, [selectedPlayerId, selectedPlayerStats]);
  const selectedPlayerClub = selectedPlayerId ? resolveCurrentPlayerClub(selectedPlayerId) : null;
  const moveInRanking = (delta: number) => {
    const nextIndex = selectedRankIndex + delta;
    const next = activeRankingPlayers[nextIndex];
    if (next) {
      setSelectedPlayerId(String(next.id));
      setRankingPage(Math.floor(nextIndex / RANKING_PAGE_SIZE));
    }
  };

  if (!save) return null;
  if (loading) {
    return (
      <div className="p-4 md:p-6 max-w-3xl mx-auto">
        <PlayersLoading message="Cargando datos de jugadores…" />
      </div>
    );
  }

  return (
    <div className="sc-rankings-page p-4 md:p-6 max-w-3xl mx-auto space-y-5">
      {/* Header: mantiene la altura y el ancho del apartado original. */}
      <div className="flex items-center gap-3">
        {competition !== "all" && competition !== "league" && (
          <CompetitionLogo
            competition={competition}
            country={competition === "cup" && cupCountry !== "all" ? cupCountry : undefined}
            className="h-10 w-10"
          />
        )}
        <h1 className="text-2xl font-black">Rankings — {currentTab.label}</h1>
      </div>

      {/* Las pestañas se desplazan en móvil sin cambiar el tamaño del panel. */}
      <div className="sc-ranking-tabs" role="tablist" aria-label="Categorías de rankings">
        {TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => {
                setTab(t.id);
                setRankingPage(0);
                setSelectedPlayerId(null);
              }}
              className="sc-ranking-tab"
            >
              <Icon aria-hidden="true" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Filters row */}
      <div className="sc-ranking-filters flex flex-wrap gap-3">
        {/* Competition filter */}
        {
          <Select
            value={competition}
            onValueChange={(v) => {
              setCompetition(
                v as
                  | "all"
                  | "league"
                  | "cup"
                  | "ucl"
                  | "uel"
                  | "uecl"
                  | "libertadores"
                  | "sudamericana"
                  | "afc",
              );
              setCupCountry("all");
              setSelectedPlayerId(null);
              setRankingPage(0);
            }}
          >
            <SelectTrigger className="w-[200px]">
              <SelectValue placeholder="Competición" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas las competiciones</SelectItem>
              <SelectItem value="league">Liga</SelectItem>
              <SelectItem value="cup">
                <span className="flex items-center gap-2">
                  <CompetitionLogo competition="cup" className="h-5 w-5" />
                  Copa nacional
                </span>
              </SelectItem>
              <SelectItem value="ucl">
                <span className="flex items-center gap-2">
                  <CompetitionLogo competition="ucl" className="h-5 w-5" />
                  Champions League
                </span>
              </SelectItem>
              <SelectItem value="uel">
                <span className="flex items-center gap-2">
                  <CompetitionLogo competition="uel" className="h-5 w-5" />
                  Europa League
                </span>
              </SelectItem>
              <SelectItem value="uecl">
                <span className="flex items-center gap-2">
                  <CompetitionLogo competition="uecl" className="h-5 w-5" />
                  Conference League
                </span>
              </SelectItem>
              <SelectItem value="libertadores">
                <span className="flex items-center gap-2">
                  <CompetitionLogo competition="libertadores" className="h-5 w-5" />
                  Copa Libertadores
                </span>
              </SelectItem>
              <SelectItem value="sudamericana">
                <span className="flex items-center gap-2">
                  <CompetitionLogo competition="sudamericana" className="h-5 w-5" />
                  Copa Sudamericana
                </span>
              </SelectItem>
              <SelectItem value="afc">
                <span className="flex items-center gap-2">
                  <CompetitionLogo competition="afc" className="h-5 w-5" />
                  AFC Champions League Elite
                </span>
              </SelectItem>
            </SelectContent>
          </Select>
        }

        {/* League filter — available for every ranking except national-cup views, which use country */}
        {competition !== "cup" && (
          <Select
            value={league}
            onValueChange={(v) => {
              setLeague(v as LeagueId | "all" | "big5");
              setSelectedPlayerId(null);
              setRankingPage(0);
            }}
          >
            <SelectTrigger className="w-[210px]">
              <SelectValue placeholder="Todas las ligas" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas las ligas</SelectItem>
              <SelectItem value="big5">5 grandes ligas</SelectItem>
              {ALL_LEAGUES.map((lg) => (
                <SelectItem key={lg} value={lg}>
                  <div className="flex items-center gap-2">
                    <LeagueLogo league={LEAGUES[lg].name} size="sm" />
                    <span>{LEAGUES[lg].name}</span>
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        {/* Country filter — only for cup competition */}
        {competition === "cup" && (
          <Select
            value={cupCountry}
            onValueChange={(value) => {
              setCupCountry(value);
              setSelectedPlayerId(null);
              setRankingPage(0);
            }}
          >
            <SelectTrigger className="w-[210px]">
              <SelectValue placeholder="Todos los países" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos los países</SelectItem>
              {allCountries.map((country) => (
                <SelectItem key={country} value={country}>
                  <div className="flex items-center gap-2">
                    <CompetitionLogo country={country} className="h-5 w-5" />
                    <CountryFlag country={country} size="sm" />
                    <span>{country}</span>
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      {/* Una sola plantilla de fila mantiene iguales todas las categorías. */}
      {rankingConfig && (
        <RankingsList
          players={activeRankingPlayers}
          valueKey={rankingConfig.valueKey}
          secondaryKey={rankingConfig.secondaryKey}
          secondaryLabel={rankingConfig.secondaryLabel}
          emptyMsg={rankingConfig.emptyMsg}
          category={tab}
          page={rankingPage}
          onPageChange={setRankingPage}
          onSelect={(playerId) => setSelectedPlayerId(playerId)}
        />
      )}
      <PlayerDetailDialog
        open={!!selectedPlayerId && !!selectedDialogPlayer}
        onClose={() => setSelectedPlayerId(null)}
        player={selectedDialogPlayer}
        team={selectedPlayerClub?.team ?? null}
        clubLabel={selectedPlayerClub?.teamName}
        rankingContext={rankingContext}
        stats={selectedPlayerStats as PlayerStats | undefined}
        privateMode={false}
        fixtures={[]}
        myTeamId={save.myTeamId}
        showMorale={false}
        onPrev={selectedRankIndex > 0 ? () => moveInRanking(-1) : undefined}
        onNext={
          selectedRankIndex >= 0 && selectedRankIndex < activeRankingPlayers.length - 1
            ? () => moveInRanking(1)
            : undefined
        }
        navLabel={
          selectedRankIndex >= 0
            ? `${selectedRankIndex + 1} de ${activeRankingPlayers.length}`
            : undefined
        }
      />
    </div>
  );
}

type RankingsListProps = {
  players: any[];
  valueKey: string;
  secondaryKey: string;
  secondaryLabel: string;
  emptyMsg: string;
  category: Tab;
  page: number;
  onPageChange: (page: number) => void;
  onSelect: (playerId: string) => void;
};

function RankingsList({
  players,
  valueKey,
  secondaryKey,
  secondaryLabel,
  emptyMsg,
  category,
  page,
  onPageChange,
  onSelect,
}: RankingsListProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const previousPageRef = useRef<number | null>(null);
  const totalPlayers = Math.min(players.length, RANKING_MAX_PLAYERS);
  const totalPages = Math.max(1, Math.ceil(totalPlayers / RANKING_PAGE_SIZE));
  const currentPage = Math.min(Math.max(0, page), totalPages - 1);
  const startIndex = currentPage * RANKING_PAGE_SIZE;
  const visiblePlayers = players.slice(startIndex, startIndex + RANKING_PAGE_SIZE);
  const endIndex = startIndex + visiblePlayers.length;

  useEffect(() => {
    if (previousPageRef.current !== null && previousPageRef.current !== currentPage) {
      listRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    previousPageRef.current = currentPage;
  }, [currentPage]);

  if (players.length === 0) {
    return <p className="sc-ranking-empty">{emptyMsg}</p>;
  }

  return (
    <div ref={listRef} className="sc-ranking-list" data-category={category}>
      {visiblePlayers.map((player, index) => {
        const playerId = String(player.id);
        const currentClub = resolveCurrentPlayerClub(playerId);
        const absoluteIndex = startIndex + index;
        const place = absoluteIndex < 3 ? String(absoluteIndex + 1) : "other";
        const secondaryValue = secondaryKey ? player[secondaryKey] : null;

        return (
          <button
            key={playerId}
            type="button"
            className="sc-ranking-row"
            data-place={place}
            onClick={() => onSelect(playerId)}
            aria-label={`Ver ficha de ${player.name}, puesto ${absoluteIndex + 1}`}
            title={`Ver ficha de ${player.name}`}
          >
            <span className="sc-ranking-position" data-place={place}>
              {absoluteIndex + 1}
            </span>
            <RankFace id={playerId} cardImage={player.cardImage} name={player.name} />
            <PlayerClubCrest playerId={playerId} size={28} />
            <span className="sc-ranking-player">
              <span className="sc-ranking-name flex items-center gap-1.5">
                <CountryFlag country={fcPlayerById(playerId)?.Nation} size="sm" />
                <span className="truncate">{player.name}</span>
              </span>
              <span className="sc-ranking-club">
                {currentClub.teamName}
                {secondaryValue != null && (
                  <>
                    {" "}
                    · {secondaryValue} {secondaryLabel}
                  </>
                )}
              </span>
            </span>
            <span className="sc-ranking-appearances">{player.appearances} PJ</span>
            <span className="sc-ranking-value" data-place={place}>
              {player[valueKey] ?? 0}
            </span>
          </button>
        );
      })}
      <div className="sc-ranking-pagination" aria-label="Paginación del ranking">
        <button
          type="button"
          className="sc-ranking-page-arrow"
          onClick={() => onPageChange(currentPage - 1)}
          disabled={currentPage === 0}
          aria-label="Página anterior"
          title="Página anterior"
        >
          <ChevronLeft aria-hidden="true" />
        </button>
        <span className="sc-ranking-page-status" aria-live="polite">
          <strong>{`Puestos ${startIndex + 1}–${endIndex} de ${totalPlayers}`}</strong>
          <span>
            Página {currentPage + 1} de {totalPages}
          </span>
        </span>
        <button
          type="button"
          className="sc-ranking-page-arrow"
          onClick={() => onPageChange(currentPage + 1)}
          disabled={currentPage >= totalPages - 1}
          aria-label="Página siguiente"
          title="Página siguiente"
        >
          <ChevronRight aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
