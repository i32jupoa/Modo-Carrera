/**
 * Salto respeta mi once (29-12-2026): al saltar fechas, los partidos de
 * liga del usuario regeneraban su equipo como CPU (mejor once por media),
 * ignorando rotaciones, descansos, jóvenes y la formación guardada.
 * Copa/Europa ya respetaban el once vía getStartersWithFormation.
 *
 * @vitest-environment-options {"storageQuota": 2147483648}
 */
import { describe, expect, it } from "vitest";
import {
  getCalendarMatchTeamData,
  getStartersWithFormation,
  initializeUserSquadRoles,
  loadSave,
  newSave,
  saveSave,
} from "@/lib/store";
import { addSaveToMultiple, setCurrentSaveId } from "@/lib/savedGames";
import { usePlayersStore } from "@/store/playersStore";
import { FORMATION_COORDINATES, slotPosCode } from "@/lib/formations";

async function seedCareer(team: string) {
  localStorage.clear();
  setCurrentSaveId(null);
  usePlayersStore.getState().clear();
  usePlayersStore.getState().resetAllStats();
  usePlayersStore.getState().init();
  const save = initializeUserSquadRoles(newSave(team));
  try {
    const { ensurePoolSquadsForSave } = await import("@/lib/poolSquads");
    ensurePoolSquadsForSave(save);
  } catch {
    // Igual que en index.tsx.
  }
  addSaveToMultiple(save);
  saveSave(save);
  usePlayersStore.getState().init();
  return loadSave()!;
}

/** Once rotado deliberado: peor natural por hueco (jóvenes/reservas), estrella fuera. */
function rotatedSetup(save: any, teamId: string) {
  const formation = "Táctica 3-5-2";
  const slots = Object.keys(FORMATION_COORDINATES[formation]).map(slotPosCode);
  const squad = usePlayersStore.getState().getSimSquad(teamId);
  const used = new Set<string>();
  const xi: string[] = [];
  for (const required of slots) {
    const candidate = [...squad]
      .filter((p) => !used.has(p.id) && p.positions?.includes(required))
      .sort((a, b) => a.rating - b.rating)[0];
    expect(candidate, `hueco ${required}`).toBeTruthy();
    used.add(candidate.id);
    xi.push(candidate.id);
  }
  const star = [...squad].sort((a, b) => b.rating - a.rating)[0];
  expect(xi).not.toContain(star.id);
  const bench = squad
    .filter((p) => !used.has(p.id) && p.id !== star.id)
    .sort((a, b) => a.rating - b.rating)
    .slice(0, 7)
    .map((p) => p.id);
  save.formations[teamId] = formation;
  save.lineups[teamId] = xi;
  save.substitutes = { ...(save.substitutes ?? {}), [teamId]: bench };
  return { formation, xi, bench, star, slots };
}

describe("salto respeta mi once y mi formación", () => {
  it("liga al saltar: juega el once rotado guardado, no el mejor once CPU", async () => {
    const save: any = await seedCareer("ceuta");
    const { formation, xi, star } = rotatedSetup(save, "ceuta");
    saveSave(save);
    const fixture = {
      id: "jump-xi-league-1",
      homeTeam: "ceuta",
      awayTeam: "rma",
      matchday: 1,
      date: "2026-08-15",
    };
    const data = getCalendarMatchTeamData(save, "ceuta", fixture);
    expect(data.formation).toBe(formation);
    expect(data.players.map((p) => p.id)).toEqual(xi);
    expect(data.players.map((p) => p.id)).not.toContain(star.id);
    // Banquillo guardado primero.
    expect(data.bench.map((p) => p.id).slice(0, 3)).toEqual(
      (save.substitutes.ceuta as string[]).slice(0, 3),
    );
  }, 180_000);

  it("copa/Europa: mismo once rotado que en liga", async () => {
    const save: any = await seedCareer("ceuta");
    const { formation, xi } = rotatedSetup(save, "ceuta");
    for (const competition of ["cup", "ucl"]) {
      const data = getStartersWithFormation(save, "ceuta", {
        fixture: {
          fixtureId: `jump-xi-${competition}`,
          opponentId: "rma",
          isHome: true,
          competition,
          matchday: 1,
          date: "2026-08-15",
        } as never,
      });
      expect(data.formation, competition).toBe(formation);
      expect(data.players.map((p) => p.id), competition).toEqual(xi);
    }
  }, 180_000);

  it("titular lesionado/sancionado: entra el suplente guardado de su demarcación, sin reordenar", async () => {
    const save: any = await seedCareer("ceuta");
    const { formation, xi, slots } = rotatedSetup(save, "ceuta");
    const squad = usePlayersStore.getState().getSimSquad("ceuta");
    // Hueco 5 (centrocampista): suplente guardado natural colocado el primero
    // del banquillo aunque haya otro natural mejor fuera de la convocatoria.
    const slotIndex = 5;
    const required = slots[slotIndex];
    const benchNatural = squad
      .filter((p) => !xi.includes(p.id) && p.positions?.includes(required))
      .sort((a, b) => a.rating - b.rating)[0];
    expect(benchNatural).toBeTruthy();
    save.substitutes.ceuta = [
      benchNatural.id,
      ...save.substitutes.ceuta.filter((id: string) => id !== benchNatural.id),
    ].slice(0, 7);
    save.suspensions = {
      ceuta: [{ playerId: xi[slotIndex], matchdaysRemaining: 1, competition: "league" }],
    };
    const data = getCalendarMatchTeamData(save, "ceuta", {
      id: "jump-xi-suspended",
      homeTeam: "ceuta",
      awayTeam: "rma",
      matchday: 2,
      date: "2026-08-22",
    });
    expect(data.formation).toBe(formation);
    expect(data.players).toHaveLength(11);
    expect(data.players[slotIndex].id).toBe(benchNatural.id);
    data.players.forEach((player, index) => {
      if (index !== slotIndex) expect(player.id).toBe(xi[index]);
    });
  }, 180_000);

  it("camino exacto de salto: el partido de liga registrado usa el once rotado", async () => {
    const save: any = await seedCareer("ceuta");
    const { xi, star } = rotatedSetup(save, "ceuta");
    saveSave(save);
    usePlayersStore.getState().init();
    const fixture = usePlayersStore
      .getState()
      .fixtures.find(
        (f: any) => !f.isPlayed && (f.homeTeam === "ceuta" || f.awayTeam === "ceuta"),
      ) as any;
    expect(fixture).toBeTruthy();
    const ok = usePlayersStore.getState().simulateMatchForCalendarJump(fixture.id);
    expect(ok).toBe(true);
    const official = loadSave() as any;
    const played = (official.fixtures[official.myLeague] as any[]).find(
      (f) => f.id === fixture.id,
    );
    expect(played?.result).toBeTruthy();
    const starters =
      fixture.homeTeam === "ceuta"
        ? played.result.homeStartingLineup
        : played.result.awayStartingLineup;
    const starterIds = (starters ?? []).map((p: any) => p.id ?? p);
    expect(starterIds).toEqual(xi);
    expect(starterIds).not.toContain(star.id);
  }, 180_000);

  it("once guardado imposible sin natural en un hueco: completa sin cambiar formación", async () => {
    const save: any = await seedCareer("ceuta");
    const { formation, xi, slots } = rotatedSetup(save, "ceuta");
    const squad = usePlayersStore.getState().getSimSquad("ceuta");
    // Sanciona a todos los naturales del hueco del portero menos... en
    // realidad sanciona a todos los porteros: debe entrar alguien de campo
    // en ese hueco sin que la formación cambie ni el salto se bloquee.
    const gkIndex = slots.indexOf("GK" as never);
    const keepers = squad.filter((p) => p.positions?.includes("GK" as never));
    save.suspensions = {
      ceuta: keepers.map((p) => ({
        playerId: p.id,
        matchdaysRemaining: 1,
        competition: "league",
      })),
    };
    const data = getCalendarMatchTeamData(save, "ceuta", {
      id: "jump-xi-no-gk",
      homeTeam: "ceuta",
      awayTeam: "rma",
      matchday: 3,
      date: "2026-08-29",
    });
    expect(data.formation).toBe(formation);
    expect(data.players).toHaveLength(11);
    expect(new Set(data.players.map((p) => p.id)).size).toBe(11);
    expect(data.players[gkIndex].positions).not.toContain("GK");
    data.players.forEach((player, index) => {
      if (index !== gkIndex) expect(player.id).toBe(xi[index]);
    });
    // Aviso en el buzón de temporada, una sola vez por partido.
    const notices = (save.seasonNotifications ?? []).filter((n: any) =>
      String(n.id).includes("jump-xi-no-gk"),
    );
    expect(notices).toHaveLength(1);
  }, 180_000);
});
