import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { ALL_LEAGUES, loadSave, SaveGame } from "@/lib/store";
import { LEAGUES, LeagueId } from "@/data/teams";
import { TeamBadge } from "@/components/TeamBadge";
import { PlayerClubCrest } from "@/components/PlayerClubCrest";
import { resolveCurrentPlayerClub } from "@/lib/playerClub";
import { LeagueLogo } from "@/components/LeagueLogo";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { PlayersLoading, usePlayersReady } from "@/components/PlayersLoading";
import { fcPlayerById, selectTopAssisters } from "@/store/playersStore";
import { CountryFlag } from "@/components/CountryFlag";
import { faceUrl } from "@/lib/playerFaces";

function RankFace({ id, cardImage, name }: { id: string; cardImage?: string; name: string }) {
  const src = faceUrl(id, cardImage);
  return (
    <div className="w-7 h-9 shrink-0 rounded overflow-hidden bg-secondary/60 grid place-items-center">
      {src ? (
        <img
          src={src}
          alt={name}
          className="w-full h-full object-cover object-top"
          loading="lazy"
        />
      ) : (
        <div className="w-3 h-3 rounded-full bg-white/10" aria-hidden />
      )}
    </div>
  );
}

export const Route = createFileRoute("/assists")({ component: AssistsPage });

function AssistsPage() {
  const navigate = useNavigate();
  const { loading, ready } = usePlayersReady();
  const [save, setSave] = useState<SaveGame | null>(null);
  const [league, setLeague] = useState<LeagueId | "all">("all");

  useEffect(() => {
    const s = loadSave();
    if (!s) {
      navigate({ to: "/" });
      return;
    }
    setSave(s);
  }, [navigate]);

  const assisters = useMemo(
    () => (save && ready ? selectTopAssisters(league === "all" ? undefined : league, 30) : []),
    [save, ready, league],
  );

  if (!save) return null;
  if (loading) {
    return (
      <div className="p-4 md:p-6 max-w-3xl mx-auto">
        <PlayersLoading message="Cargando datos de jugadores…" />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 max-w-3xl mx-auto">
      <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
        <h1 className="text-2xl font-black">Máximos asistentes</h1>
        <Select value={league} onValueChange={(value) => setLeague(value as LeagueId | "all")}>
          <SelectTrigger className="w-[200px]">
            <SelectValue placeholder="Todas las ligas" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas las ligas</SelectItem>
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
      </div>

      {assisters.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-12">
          Aún no hay asistencias registradas.
        </p>
      ) : (
        <div className="panel divide-y divide-border/40">
          {assisters.map((p, i) => {
            const currentClub = resolveCurrentPlayerClub(String(p.id));
            return (
              <div
                key={p.id}
                className="grid grid-cols-[28px_auto_auto_1fr_auto_auto] items-center gap-3 px-4 py-3"
              >
                <span
                  className={`text-sm font-black ${i < 3 ? "text-accent" : "text-muted-foreground"}`}
                >
                  {i + 1}
                </span>
                <RankFace id={p.id} cardImage={p.cardImage} name={p.name} />
                <PlayerClubCrest playerId={p.id} size={28} />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-bold">
                    <CountryFlag country={fcPlayerById(String(p.id))?.Nation} size="sm" />
                    <span className="truncate">{p.name}</span>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {currentClub.teamName} · {p.goals} goles
                  </div>
                </div>
                <div className="text-xs text-muted-foreground">{p.appearances} PJ</div>
                <div className="text-2xl font-black scoreline text-accent w-10 text-right">
                  {p.assists}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
