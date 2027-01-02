/** Ligas, copas e internacionales de una temporada archivada. */
import { useMemo, useState } from "react";
import { Globe, Shield } from "lucide-react";
import { leagueCountry, leagueDisplayName } from "@/data/teams";
import { CompetitionLogo } from "@/components/CompetitionLogo";
import { CountryFlag } from "@/components/CountryFlag";
import { LeagueLogo } from "@/components/LeagueLogo";
import { TeamForm } from "@/components/TeamForm";
import {
  ChampionBanner,
  CompetitionEmpty,
  CompetitionPicker,
  CompetitionSteps,
  MatchPanel,
} from "@/components/competition/CompetitionUi";
import { CompetitionBracket } from "@/components/competition/CompetitionBracket";
import { EuropeanKnockoutBracket } from "@/components/competition/EuropeanKnockoutBracket";
import { FixtureRow } from "@/components/competition/FixtureRow";
import { KnockoutTieList } from "@/components/competition/KnockoutTieList";
import { getNationalCup } from "@/lib/competitionLogos";
import { bracketTie, groupTies, isBracketShape, roundWithoutLeg } from "@/lib/knockoutTie";
import { archivedFixture } from "@/lib/season/archiveTitles";
import type { Fixture } from "@/lib/season";
import type { ArchivedMatch, SeasonArchive } from "@/lib/season/seasonHistory";
import { ClubTag, SubTabs } from "./HistoryPrimitives";

type Row = SeasonArchive["leagues"][number]["table"][number];

const byMyLeague = (archive: SeasonArchive) => (a: { leagueId: string }, b: { leagueId: string }) =>
  Number(b.leagueId === archive.myLeague) - Number(a.leagueId === archive.myLeague);

/** Clasificación final, con las zonas que dio cada puesto. */
function FinalTable({
  title,
  detail,
  rows,
  myTeamId,
  zone,
}: {
  title: string;
  detail?: string;
  rows: (Omit<Row, "position" | "form"> & Partial<Pick<Row, "position" | "form">>)[];
  myTeamId?: string;
  zone: (teamId: string, position: number) => { id: string; label: string } | null;
}) {
  const withForm = rows.some((row) => row.form?.length);
  const zones = new Map<string, string>();
  const body = rows.map((row, index) => {
    const position = row.position ?? index + 1;
    const current = zone(row.teamId, position);
    if (current) zones.set(current.id, current.label);
    return (
      <tr
        key={row.teamId}
        data-team={row.teamId}
        data-zone={current?.id}
        data-mine={row.teamId === myTeamId || undefined}
        title={current?.label}
      >
        <td className="py-2 pl-4 pr-1">
          <span className="cp-table__pos">{position}</span>
        </td>
        <td className="px-1 py-1.5">
          <span className="cp-table__team font-semibold">
            <ClubTag id={row.teamId} size={24} />
          </span>
        </td>
        <td className="text-center text-muted-foreground">{row.played}</td>
        <td className="text-center">{row.won}</td>
        <td className="text-center">{row.drawn}</td>
        <td className="text-center">{row.lost}</td>
        <td className="text-center">{row.gf}</td>
        <td className="text-center">{row.ga}</td>
        <td
          className={`text-center font-semibold ${
            row.gd > 0 ? "text-emerald-400" : row.gd < 0 ? "text-destructive" : ""
          }`}
        >
          {row.gd > 0 ? `+${row.gd}` : row.gd}
        </td>
        <td className="cp-table__pts text-center">{row.points}</td>
        {withForm && (
          <td className="pr-3 text-center">
            <TeamForm results={row.form ?? []} />
          </td>
        )}
      </tr>
    );
  });
  return (
    <section className="cp-table">
      <header className="cp-table__head">
        <h2>{title}</h2>
        {detail && <span>{detail}</span>}
      </header>
      <div className="overflow-x-auto">
        <table className="min-w-[38rem]">
          <thead>
            <tr>
              <th className="w-12 pl-4 text-left">#</th>
              <th className="px-1 text-left">Equipo</th>
              <th className="w-10">PJ</th>
              <th className="w-10">V</th>
              <th className="w-10">E</th>
              <th className="w-10">D</th>
              <th className="w-10">GF</th>
              <th className="w-10">GC</th>
              <th className="w-11">DG</th>
              <th className="w-12">PTS</th>
              {withForm && <th className="w-[7rem]">Forma</th>}
            </tr>
          </thead>
          <tbody>{body}</tbody>
        </table>
      </div>
      {zones.size > 0 && (
        <footer className="cp-table__foot">
          {[...zones].map(([id, label]) => (
            <span key={id}>
              <i aria-hidden="true" className="cp-key" data-zone={id} /> {label}
            </span>
          ))}
        </footer>
      )}
    </section>
  );
}

export function LeagueArchivePanel({ archive }: { archive: SeasonArchive }) {
  const leagues = [...(archive.leagues ?? [])]
    .filter((league) => league.table.length > 0)
    .sort(byMyLeague(archive));
  const [selected, setSelected] = useState("");
  const league = leagues.find((item) => item.leagueId === selected) ?? leagues[0];
  if (!league)
    return (
      <CompetitionEmpty>Esta temporada no guardó las clasificaciones de liga.</CompetitionEmpty>
    );

  const name = leagueDisplayName(league.leagueId);
  const table = [...league.table].sort((a, b) => a.position - b.position);
  const attack = [...table].sort((a, b) => b.gf - a.gf)[0];
  const defence = [...table].sort((a, b) => a.ga - b.ga)[0];
  const next = archive.nextSeasonEuropeanQualification;
  const moved = (list: SeasonArchive["promotions"] | undefined, teamId: string) =>
    (list ?? []).some((move) => move.teamId === teamId && move.fromLeague === league.leagueId);
  const champions = league.tournamentChampions?.filter((item) => item.championId) ?? [];

  return (
    <div className="cp-stack">
      <div className="hs-pick">
        <CompetitionPicker
          label="Elegir liga"
          value={league.leagueId}
          onChange={setSelected}
          options={leagues.map((item) => ({
            value: item.leagueId,
            label: leagueDisplayName(item.leagueId),
            icon: <LeagueLogo league={leagueDisplayName(item.leagueId)} size="sm" />,
          }))}
        />
        {attack && defence && (
          <dl className="hs-facts">
            <div>
              <dt>Mejor ataque</dt>
              <dd>
                <ClubTag id={attack.teamId} /> {attack.gf} goles
              </dd>
            </div>
            <div>
              <dt>Mejor defensa</dt>
              <dd>
                <ClubTag id={defence.teamId} /> {defence.ga} encajados
              </dd>
            </div>
          </dl>
        )}
      </div>
      {champions.length
        ? champions.map((item) => (
            <ChampionBanner
              key={item.tournamentId}
              teamId={item.championId!}
              title={`Campeón · ${item.label}`}
            />
          ))
        : league.championId && (
            <ChampionBanner teamId={league.championId} title={`Campeón · ${name}`} />
          )}
      <FinalTable
        title="Clasificación final"
        detail={`${name} · ${archive.season}`}
        rows={table}
        myTeamId={archive.myTeamId}
        zone={(teamId) =>
          next?.ucl.includes(teamId)
            ? { id: "ucl", label: "A la Champions League" }
            : next?.uel.includes(teamId)
              ? { id: "uel", label: "A la Europa League" }
              : next?.uecl.includes(teamId)
                ? { id: "uecl", label: "A la Conference League" }
                : moved(archive.promotions, teamId)
                  ? { id: "direct", label: "Ascenso" }
                  : moved(archive.relegations, teamId)
                    ? { id: "down", label: "Descenso" }
                    : null
        }
      />
    </div>
  );
}

const ROUND_LABELS: Record<string, string> = {
  Preliminar: "Fase preliminar",
  Playoff: "Play-offs",
  Octavos: "Octavos",
  QF: "Cuartos",
  SF: "Semifinales",
  Final: "Final",
};

type Stage = { id: string; label: string; fixtures: Fixture[]; league: boolean };

/** Fases de la competición en orden: la liguilla junta y luego cada ronda. */
function stagesOf(matches: ArchivedMatch[], european: boolean): Stage[] {
  const stages = new Map<string, Stage>();
  for (const match of matches) {
    const round = roundWithoutLeg(match.round ?? `Jornada ${match.matchday}`);
    const league = /^Jornada/i.test(round);
    const id = league ? "liga" : round;
    // La copa nacional llama R32 y R16 a los treintaidosavos y dieciseisavos.
    const label = league
      ? "Fase de liga"
      : round === "R16"
        ? european
          ? "Octavos"
          : "Dieciseisavos"
        : round === "R32"
          ? "Treintaidosavos"
          : (ROUND_LABELS[round] ?? round);
    const stage = stages.get(id) ?? { id, label, fixtures: [], league };
    stage.fixtures.push(archivedFixture(match));
    stages.set(id, stage);
  }
  return [...stages.values()];
}

/** Una competición archivada: tabla, partidos por fases y cuadro. */
function ArchivedCompetition({
  name,
  matches,
  championId,
  table,
  competition,
  myTeamId,
}: {
  name: string;
  matches: ArchivedMatch[];
  championId?: string | null;
  table?: NonNullable<SeasonArchive["europeanCompetitionDetails"]>[number]["leaguePhaseTable"];
  /** Solo las tres de la UEFA, que tienen play-offs de acceso. */
  competition?: "ucl" | "uel" | "uecl";
  myTeamId?: string;
}) {
  const stages = useMemo(() => stagesOf(matches, Boolean(competition)), [matches, competition]);
  const [tab, setTab] = useState<"tabla" | "partidos" | "cuadro">("partidos");
  const [stageId, setStageId] = useState<string | null>(null);
  const [round, setRound] = useState<string | null>(null);

  const bracket = useMemo(() => {
    const rounds = stages
      .filter((stage) => !stage.league)
      .map((stage) => ({ ...stage, ties: groupTies(stage.fixtures).map(bracketTie) }));
    const start = rounds.findIndex((_, i) => {
      const sizes = rounds.slice(i).map((item) => item.ties.length);
      return sizes[0] <= 16 && isBracketShape(sizes);
    });
    return start < 0
      ? []
      : rounds.slice(start).map(({ id, label, ties }) => ({
          id,
          label,
          subtitle: ties.length === 1 ? "Por el título" : `${ties.length * 2} equipos`,
          size: ties.length,
          ties,
        }));
  }, [stages]);

  const tabs = [
    ...(table?.length ? [{ value: "tabla" as const, label: "Clasificación" }] : []),
    ...(stages.length ? [{ value: "partidos" as const, label: "Partidos" }] : []),
    ...(bracket.length ? [{ value: "cuadro" as const, label: "Cuadro" }] : []),
  ];
  const activeTab = tabs.some((item) => item.value === tab) ? tab : tabs[0]?.value;
  // Se abre por el final: lo que se busca de una temporada pasada.
  const stage = stages.find((item) => item.id === stageId) ?? stages[stages.length - 1];
  const rounds = stage?.league
    ? [...new Set(stage.fixtures.map((fixture) => fixture.round ?? ""))]
    : [];
  const activeRound = round && rounds.includes(round) ? round : rounds[rounds.length - 1];
  const isMine = (fixture: Fixture) =>
    Boolean(myTeamId) && (fixture.homeId === myTeamId || fixture.awayId === myTeamId);

  return (
    <>
      {championId && <ChampionBanner teamId={championId} title={`Campeón · ${name}`} />}
      {tabs.length > 1 && (
        <SubTabs label={`Secciones de ${name}`} tabs={tabs} value={activeTab!} onChange={setTab} />
      )}
      {tabs.length === 0 && (
        <CompetitionEmpty>
          De esta competición solo se guardó el campeón, no los partidos.
        </CompetitionEmpty>
      )}
      {activeTab === "tabla" && table && (
        <FinalTable
          title="Fase de liga"
          detail={name}
          rows={[...table].sort((a, b) => b.points - a.points || b.gd - a.gd || b.gf - a.gf)}
          myTeamId={myTeamId}
          zone={(_, position) =>
            position <= 8
              ? { id: "direct", label: "Octavos directos" }
              : position <= 24
                ? { id: "playoff", label: "Play-offs" }
                : { id: "out", label: "Eliminados" }
          }
        />
      )}
      {activeTab === "partidos" && stage && (
        <>
          {stages.length > 1 && (
            <CompetitionSteps
              label="Fases"
              value={stage.id}
              onChange={setStageId}
              steps={stages.map((item) => ({
                id: item.id,
                label: item.label,
                detail: `${item.fixtures.length} ${item.fixtures.length === 1 ? "partido" : "partidos"}`,
                done: true,
                mine: item.fixtures.some(isMine),
              }))}
            />
          )}
          {stage.league ? (
            <>
              <CompetitionSteps
                compact
                label="Jornadas"
                value={activeRound}
                onChange={setRound}
                steps={rounds.map((id) => ({ id, label: id, done: true }))}
              />
              <MatchPanel title={activeRound} detail="Fase de liga">
                {stage.fixtures
                  .filter((fixture) => fixture.round === activeRound)
                  .sort((a, b) => Number(isMine(b)) - Number(isMine(a)))
                  .map((fixture) => (
                    <FixtureRow key={fixture.id} fixture={fixture} myTeamId={myTeamId} />
                  ))}
              </MatchPanel>
            </>
          ) : (
            <KnockoutTieList
              title={stage.label}
              aside={`${stage.fixtures.length} ${stage.fixtures.length === 1 ? "partido" : "partidos"}`}
              fixtures={stage.fixtures}
              myTeamId={myTeamId}
            />
          )}
        </>
      )}
      {activeTab === "cuadro" &&
        (competition ? (
          <EuropeanKnockoutBracket
            bracket={[]}
            fixtures={stages.flatMap((item) => item.fixtures)}
            competitionName={name}
            myTeamId={myTeamId}
          />
        ) : (
          <CompetitionBracket rounds={bracket} subtitle={name} myTeamId={myTeamId} />
        ))}
    </>
  );
}

export function DomesticCupArchivePanel({ archive }: { archive: SeasonArchive }) {
  const details = archive.domesticCupDetails ?? [];
  const cups = [
    ...details,
    ...(archive.domesticCupChampions ?? [])
      .filter((winner) => !details.some((cup) => cup.leagueId === winner.leagueId))
      .map((winner) => ({ leagueId: winner.leagueId, championId: winner.teamId, fixtures: [] })),
  ].sort(byMyLeague(archive));
  const [selected, setSelected] = useState("");
  const cup = cups.find((item) => item.leagueId === selected) ?? cups[0];
  if (!cup) return <CompetitionEmpty>Esta temporada no guardó copas nacionales.</CompetitionEmpty>;
  const cupName = (leagueId: string) => {
    const country = leagueCountry(leagueId);
    return country ? getNationalCup(country).name : leagueDisplayName(leagueId);
  };
  const champion =
    cup.championId ??
    archive.domesticCupChampions.find((winner) => winner.leagueId === cup.leagueId)?.teamId;
  return (
    <div className="cp-stack">
      <div className="hs-pick">
        <CompetitionPicker
          label="Elegir copa"
          value={cup.leagueId}
          onChange={setSelected}
          options={cups.map((item) => ({
            value: item.leagueId,
            label: cupName(item.leagueId),
            icon: <CountryFlag country={leagueCountry(item.leagueId) ?? ""} size="sm" />,
          }))}
        />
      </div>
      <ArchivedCompetition
        key={cup.leagueId}
        name={cupName(cup.leagueId)}
        matches={cup.fixtures}
        championId={champion}
        myTeamId={archive.myTeamId}
      />
    </div>
  );
}

const UEFA = { ucl: "Champions League", uel: "Europa League", uecl: "Conference League" } as const;
const CONTINENTAL = {
  libertadores: "Copa Libertadores",
  sudamericana: "Copa Sudamericana",
  afc: "AFC Champions League",
} as const;

export function InternationalArchivePanel({ archive }: { archive: SeasonArchive }) {
  const options = [
    ...(Object.keys(UEFA) as (keyof typeof UEFA)[]).flatMap((key) => {
      const detail = archive.europeanCompetitionDetails?.find((item) => item.competition === key);
      const championId = detail?.championId ?? archive.europeanChampions?.[key];
      return detail || championId
        ? [
            {
              id: key as string,
              name: UEFA[key] as string,
              logo: key as string | undefined,
              uefa: key as keyof typeof UEFA | undefined,
              championId,
              matches: detail?.fixtures ?? [],
              table: detail?.leaguePhaseTable,
            },
          ]
        : [];
    }),
    ...(Object.keys(CONTINENTAL) as (keyof typeof CONTINENTAL)[]).flatMap((key) => {
      const championId = archive.europeanChampions?.[key];
      return championId
        ? [
            {
              id: key as string,
              name: CONTINENTAL[key] as string,
              logo: key as string | undefined,
              uefa: undefined,
              championId,
              matches: [] as ArchivedMatch[],
              table: undefined,
            },
          ]
        : [];
    }),
    ...(archive.faseLChampions ?? [])
      .filter((comp) => comp.championId || comp.fixtures?.length)
      .map((comp) => ({
        id: comp.competitionId,
        name: comp.name,
        logo: undefined,
        supercup: comp.kind === "supercup",
        uefa: undefined,
        championId: comp.championId,
        matches: comp.fixtures ?? [],
        table: undefined,
      })),
  ];
  const [selected, setSelected] = useState("");
  const current = options.find((option) => option.id === selected) ?? options[0];
  if (!current)
    return (
      <CompetitionEmpty>Esta temporada no guardó competiciones internacionales.</CompetitionEmpty>
    );
  return (
    <div className="cp-stack">
      <div className="hs-pick">
        <CompetitionPicker
          label="Elegir competición"
          value={current.id}
          onChange={setSelected}
          options={options.map((option) => ({
            value: option.id,
            label: option.name,
            icon: option.logo ? (
              <CompetitionLogo competition={option.logo} className="h-6 w-6" />
            ) : "supercup" in option && option.supercup ? (
              <Shield aria-hidden="true" className="h-5 w-5 text-[var(--cp-gold)]" />
            ) : (
              <Globe aria-hidden="true" className="h-5 w-5 text-[var(--cp-gold)]" />
            ),
          }))}
        />
      </div>
      <ArchivedCompetition
        key={current.id}
        name={current.name}
        matches={current.matches}
        championId={current.championId}
        table={current.table}
        competition={current.uefa}
        myTeamId={archive.myTeamId}
      />
    </div>
  );
}
