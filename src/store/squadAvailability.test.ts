import { describe, expect, it, vi } from "vitest";

/**
 * Regresión (bug reportado por Álvaro tras la fase M): «No hay jugadores
 * en la base de datos para AD Ceuta FC»… y en realidad en ningún equipo.
 *
 * El setup de vitest precarga el catálogo ANTES de importar el store, que
 * es el orden contrario al del navegador: en la app `playersStore` se
 * importa con el catálogo perezoso (fase I) todavía vacío y el detalle
 * llega después con `loadCatalog()`. Este test reproduce ese orden real
 * con módulos frescos (`vi.resetModules`): importar el store con el
 * catálogo vacío, cargar después y exigir plantillas completas en
 * Plantilla (`squad`/`squadForTeam`), Dirección (`getSimSquad`),
 * mercado (`searchMarket`/`getRawPlayers`/índice de mercado) y
 * ojeadores (candidatos del índice), para el Ceuta y para los 848
 * equipos jugables.
 */
describe("disponibilidad de plantillas en orden navegador (catálogo perezoso)", () => {
  it("importar playersStore con el catálogo vacío y cargar después deja jugadores en todo el juego", async () => {
    vi.resetModules();

    const catalog = await import("@/data/catalog");
    // Orden navegador: el detalle aún no ha llegado al importar el store.
    expect(catalog.isCatalogLoaded()).toBe(false);
    expect(catalog.RAW_CATALOG.length).toBe(0);

    const store = await import("@/store/playersStore");
    const teams = await import("@/data/teams");
    const market = await import("@/lib/transfers/PlayerIndex");
    const baseStats = await import("@/data/players");
    const faces = await import("@/lib/playerFaces");
    // Derivados pedidos antes de cargar: quedan vacíos y deben
    // reconstruirse al llegar el detalle (onCatalogLoaded).
    expect(faces.faceUrl(1)).toBeUndefined();

    // Antes de cargar no hay jugadores (y el gate de carga lo refleja:
    // el tamaño del índice ligero NO debe hacer pasar por listo un
    // catálogo vacío).
    expect(store.squadForTeam("ceuta").length).toBe(0);

    await catalog.loadCatalog();

    expect(catalog.isCatalogLoaded()).toBe(true);
    expect(catalog.RAW_CATALOG.length).toBeGreaterThan(20_000);
    expect(catalog.RAW_CATALOG.length).toBe(catalog.CATALOG_PLAYER_COUNT);

    // Ceuta: plantilla completa (33 en el dataset) y XI posible.
    const ceuta = store.squadForTeam("ceuta");
    expect(ceuta.length).toBe(33);
    expect(teams.teamById("ceuta").name).toBe("AD Ceuta FC");

    const state = store.usePlayersStore.getState();
    state.setMyTeam("ceuta");
    const afterPick = store.usePlayersStore.getState();
    expect(afterPick.squad.length).toBe(33);
    expect(afterPick.rosterIds.length).toBe(33);
    expect(afterPick.getFcSquadByTeamId("ceuta").length).toBe(33);
    const simSquad = afterPick.getSimSquad("ceuta");
    expect(simSquad.length).toBe(33);
    expect(simSquad.filter((p: any) => p.position === "GK").length).toBeGreaterThanOrEqual(1);

    // Mercado y ojeadores con jugadores.
    expect(afterPick.getRawPlayers().length).toBeGreaterThan(20_000);
    expect(
      afterPick.searchMarket({ search: "", position: "all", limit: 50 }).length,
    ).toBeGreaterThan(0);
    expect(market.getClubPlayers("ceuta").length).toBe(33);
    expect(market.getMarketIndex().byId.size).toBeGreaterThan(20_000);
    expect(
      market.findCandidates({ group: "ST", maxValue: Number.MAX_SAFE_INTEGER }).length,
    ).toBeGreaterThan(0);

    // Stats base y caras derivados también se reconstruyen tras la carga.
    const withPhoto = ceuta.find((p: any) => p.card || p.url);
    expect(withPhoto).toBeTruthy();
    expect(baseStats.getPlayerShootingStats(withPhoto!.ID).shooting).toBeGreaterThan(0);
    expect(faces.faceUrl(withPhoto!.ID)).toBeTruthy();

    // Los 848 equipos jugables tienen plantilla (ninguno vacío ni sin XI).
    const allTeams = teams.getAllTeams({ teamLeagueOverrides: {} });
    expect(allTeams.length).toBe(848);
    const empty: string[] = [];
    const short: string[] = [];
    for (const team of allTeams) {
      const squad = store.squadForTeam(team.id);
      if (squad.length === 0) empty.push(`${team.id} (${team.name})`);
      else if (squad.length < 11) short.push(`${team.id} (${team.name}): ${squad.length}`);
    }
    expect(empty).toEqual([]);
    expect(short).toEqual([]);
  }, 120_000);

  it("recarga directa en /squad: setMyTeam antes de cargar y rehidratación al llegar el catálogo", async () => {
    vi.resetModules();
    const catalog = await import("@/data/catalog");
    const store = await import("@/store/playersStore");
    expect(catalog.RAW_CATALOG.length).toBe(0);

    // Lo que hace squad.tsx al montar sin pasar por el menú, aún sin detalle.
    store.usePlayersStore.getState().setMyTeam("ceuta");
    expect(store.usePlayersStore.getState().squad.length).toBe(0);

    store.usePlayersStore.getState().init();
    await vi.waitFor(() => expect(store.usePlayersStore.getState().squad.length).toBe(33), {
      timeout: 30_000,
    });
    expect(store.usePlayersStore.getState().loaded).toBe(true);
    expect(store.usePlayersStore.getState().getSimSquad("ceuta").length).toBe(33);
  }, 120_000);

  it("save antiguo dañado: roster truncado/no resoluble se repara sin perder fichajes ni resucitar vendidos", async () => {
    vi.resetModules();
    const catalog = await import("@/data/catalog");
    const store = await import("@/store/playersStore");
    await catalog.loadCatalog();

    const base = store.squadForTeam("ceuta");
    expect(base.length).toBe(33);
    const sold = base[0];
    const signing = store.squadForTeam("rma")[0];
    // Vendido a otro club (override) y fichaje válido desde otro club.
    store.setPlayerClub(String(sold.ID), "rma");
    store.setPlayerClub(String(signing.ID), "ceuta");

    // Roster tal como pudo quedar guardado con el catálogo roto: solo el
    // fichaje (override) y un id que ya no resuelve.
    store.usePlayersStore.setState({
      myTeamId: "ceuta",
      rosterIds: [String(signing.ID), "id-que-ya-no-existe"],
      squad: [],
      loaded: true,
    } as any);
    store.usePlayersStore.getState().hydrateMyTeam();

    const state = store.usePlayersStore.getState();
    const ids = state.squad.map((p: any) => String(p.ID));
    expect(ids).toContain(String(signing.ID));
    expect(ids).not.toContain(String(sold.ID));
    expect(ids).not.toContain("id-que-ya-no-existe");
    expect(state.squad.length).toBe(33); // 32 base restantes + fichaje
    expect(state.getSimSquad("ceuta").length).toBe(33);
  }, 120_000);

  it("restorePlayersStoreState: snapshot truncado y save sin snapshot dejan plantilla completa", async () => {
    vi.resetModules();
    const catalog = await import("@/data/catalog");
    const store = await import("@/store/playersStore");
    const saved = await import("@/lib/savedGames");
    await catalog.loadCatalog();

    saved.restorePlayersStoreState({
      myTeamId: "ceuta",
      playersStoreState: {
        myTeamId: "ceuta",
        rosterIds: ["id-que-ya-no-existe"],
        clubOverrides: {},
        loanedPlayers: {},
        dynamicPlayers: {},
        currentDate: "2026-08-01",
        fixtures: [],
        stats: {},
        budget: 10_000_000,
        wageBudget: 2_000_000,
        wageBill: 1_000_000,
      },
    } as any);
    expect(store.usePlayersStore.getState().squad.length).toBe(33);
    expect(store.usePlayersStore.getState().rosterIds.length).toBe(33);

    // Save antiguo sin snapshot: estado limpio + init rehidrata la base.
    saved.restorePlayersStoreState({ myTeamId: "ceuta" } as any);
    expect(store.usePlayersStore.getState().squad.length).toBe(0);
    store.usePlayersStore.getState().init();
    await vi.waitFor(() => expect(store.usePlayersStore.getState().squad.length).toBe(33), {
      timeout: 30_000,
    });
  }, 120_000);
});
