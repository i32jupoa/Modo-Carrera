import { TeamLogo } from "@/components/TeamLogo";

/** Nombre corto de una formación: "Táctica 4-3-3 con…" → "4-3-3 con…". */
export function formationShort(name: string): string {
  return name.replace(/^Táctica\s+/i, "");
}

/**
 * Cabecera de Dirección de equipo: la misma pieza que Central y Plantilla,
 * con el club y el próximo rival.
 */
export function LineupHeader({
  teamName,
  leagueName,
  nextMatch,
}: {
  teamName: string;
  leagueName: string;
  nextMatch: {
    rivalName: string;
    rivalLeague: string;
    isHome: boolean;
    competition: string;
    matchday?: number;
  } | null;
}) {
  return (
    <header className="ct-club lu-head ct-reveal" style={{ ["--i" as string]: 0 }}>
      <div className="ct-club__identity">
        <div className="ct-club__crest">
          <TeamLogo teamName={teamName} leagueName={leagueName} size={60} />
        </div>
        <div className="min-w-0">
          <p className="ct-eyebrow">Dirección de equipo</p>
          <h1 className="ct-club__name">{teamName}</h1>
          <p className="ct-club__meta">
            <span>{leagueName}</span>
          </p>
        </div>
      </div>

      {nextMatch && (
        <div className="lu-next">
          <TeamLogo teamName={nextMatch.rivalName} leagueName={nextMatch.rivalLeague} size={42} />
          <div className="min-w-0">
            <p className="ct-label">Próximo partido</p>
            <p className="lu-next__rival">
              {nextMatch.isHome ? "vs" : "en casa del"} {nextMatch.rivalName}
            </p>
            <p className="lu-next__meta">
              {nextMatch.isHome ? "Local" : "Visitante"} · {nextMatch.competition}
              {nextMatch.matchday ? ` · J${nextMatch.matchday}` : ""}
            </p>
          </div>
        </div>
      )}
    </header>
  );
}
