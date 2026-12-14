// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import { Trophy } from "lucide-react";
import { loadSave, saveSave, simulateSouthAmericanThroughDate, initializeSouthAmericanCompetitions, simulateAfcThroughDate, initializeAfcCompetition } from "@/lib/store";
import { teamById, LEAGUES } from "@/data/teams";
import { TeamLogo } from "@/components/TeamLogo";
import { CompetitionLogo } from "@/components/CompetitionLogo";
import { computeGroupTables, southAmericanLeagueName, type SouthAmericanKey } from "@/lib/southAmerica";
import { computeAfcGroupTables } from "@/lib/afc";

export type ContinentalKey = SouthAmericanKey | "afc";
function continentalName(comp: ContinentalKey) {
  return comp === "afc" ? "AFC Champions League Elite" : southAmericanLeagueName(comp);
}
import { usePlayersStore } from "@/store/playersStore";

function teamName(id: string) {
  try { return teamById(id).name; } catch { return id; }
}
function leagueNameOf(id: string) {
  try {
    const t = teamById(id);
    return LEAGUES[String(t.league)]?.name ?? String(t.league);
  } catch { return ""; }
}

export function SouthAmericanPage({ comp }: { comp: ContinentalKey }) {
  const [save, setSave] = useState<any>(null);
  const currentDate = usePlayersStore((s: any) => s.currentDate);

  const refresh = () => {
    const s = loadSave();
    if (s) {
      if (!s[comp]) {
        if (comp === "afc") initializeAfcCompetition(s);
        else initializeSouthAmericanCompetitions(s);
        saveSave(s);
      }
      setSave({ ...s });
    }
  };
  useEffect(refresh, [comp]);

  const state = save?.[comp];
  const fixtures = save?.[comp === "libertadores" ? "libertadoresFixtures" : comp === "sudamericana" ? "sudamericanaFixtures" : "afcFixtures"] ?? [];
  const tables = useMemo(
    () => (state ? (comp === "afc" ? computeAfcGroupTables(state, fixtures) : computeGroupTables(state, fixtures)) : []),
    [state, fixtures],
  );
  const knockout = fixtures.filter((f: any) => !f.round?.startsWith("Grupo"));
  const myNext = fixtures.find(
    (f: any) => !f.result && (f.homeId === save?.myTeamId || f.awayId === save?.myTeamId),
  );

  const playMyMatch = () => {
    const s = loadSave();
    if (!s || !myNext) return;
    const updated = comp === "afc" ? simulateAfcThroughDate(s, myNext.date) : simulateSouthAmericanThroughDate(s, myNext.date);
    saveSave(updated);
    setSave({ ...updated });
  };

  if (!save) {
    return <div className="p-6 text-muted-foreground">Crea o carga una partida para ver la {continentalName(comp)}.</div>;
  }
  if (!state) {
    return <div className="p-6 text-muted-foreground">La {continentalName(comp)} aún no ha comenzado esta temporada.</div>;
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
      <header className="flex items-center gap-4">
        <CompetitionLogo competition={comp} className="h-16 w-16" />
        <div>
          <h1 className="text-2xl font-black">{continentalName(comp)}</h1>
          <p className="text-sm text-muted-foreground">
            {comp === "afc" ? "24 clubes · 6 grupos · octavos a doble partido, cuartos/semis/final a partido único" : "32 clubes · 8 grupos · eliminatorias a doble partido y final única"}
            {state.champion ? ` · Campeón: ${teamName(state.champion)}` : ""}
          </p>
        </div>
        {myNext && (
          <button
            onClick={playMyMatch}
            className="ml-auto rounded-lg bg-primary px-4 py-2 text-sm font-bold text-primary-foreground"
          >
            Jugar mi partido ({myNext.round} · {myNext.date})
          </button>
        )}
      </header>

      {state.champion && (
        <div className="flex items-center gap-3 rounded-xl border p-4" style={{ borderColor: "var(--comp-accent)", background: "color-mix(in srgb, var(--comp-accent) 12%, transparent)" }}>
          <Trophy className="h-6 w-6" style={{ color: "var(--comp-accent)" }} />
          <TeamLogo teamName={teamName(state.champion)} leagueName={leagueNameOf(state.champion)} size={40} />
          <span className="font-bold">{teamName(state.champion)} — campeón de la {continentalName(comp)}</span>
        </div>
      )}

      <section className="grid gap-4 md:grid-cols-2">
        {tables.map((table: any[], gi: number) => (
          <div key={gi} className="rounded-xl border bg-card/60 p-3">
            <h2 className="mb-2 font-bold">Grupo {String.fromCharCode(65 + gi)}</h2>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="py-1">#</th><th>Equipo</th><th>PJ</th><th>DG</th><th>Pts</th>
                </tr>
              </thead>
              <tbody>
                {table.map((row: any, i: number) => (
                  <tr key={row.teamId} className={row.teamId === save.myTeamId ? "font-bold text-primary" : ""}>
                    <td className="py-1">{i + 1}</td>
                    <td>
                      <span className="flex items-center gap-2">
                        <TeamLogo teamName={teamName(row.teamId)} leagueName={leagueNameOf(row.teamId)} size={22} />
                        {teamName(row.teamId)}
                      </span>
                    </td>
                    <td>{row.played}</td><td>{row.gd}</td><td className="font-bold">{row.points}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </section>

      <section className="rounded-xl border bg-card/60 p-4">
        <h2 className="mb-3 font-bold">Partidos</h2>
        <div className="space-y-1 text-sm">
          {fixtures.map((f: any) => (
            <div key={f.id} className={`flex items-center gap-2 rounded px-2 py-1 ${f.homeId === save.myTeamId || f.awayId === save.myTeamId ? "bg-primary/10 font-semibold" : ""}`}>
              <span className="w-36 shrink-0 text-xs text-muted-foreground">{f.round} · {f.date}</span>
              <TeamLogo teamName={teamName(f.homeId)} leagueName={leagueNameOf(f.homeId)} size={20} />
              <span className="flex-1 text-right">{teamName(f.homeId)}</span>
              <span className="w-16 text-center font-bold">
                {f.result ? `${f.result.homeGoals} - ${f.result.awayGoals}` : "vs"}
                {f.result?.penalties ? ` (${f.result.penalties.homeGoals}-${f.result.penalties.awayGoals} pen.)` : ""}
              </span>
              <span className="flex-1">{teamName(f.awayId)}</span>
              <TeamLogo teamName={teamName(f.awayId)} leagueName={leagueNameOf(f.awayId)} size={20} />
            </div>
          ))}
        </div>
        {knockout.length === 0 && (
          <p className="mt-2 text-xs text-muted-foreground">Las eliminatorias se generan al terminar la fase de grupos. Fecha actual: {currentDate}</p>
        )}
      </section>
    </div>
  );
}
