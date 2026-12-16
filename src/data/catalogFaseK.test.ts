import { afterEach, beforeAll, describe, expect, it } from "vitest";
import playersData from "./playersData";
import { baseClubIdForPlayer } from "./catalog";
import { getAllTeams, LEAGUES, type Team } from "./teams";
import { getClubExtra } from "./clubExtras";
import { GLOBAL_MAX_VALUE_M } from "./players";
import { buildPositions, toPosCode, type PosCode } from "@/lib/positions";
import { ALL_FORMATIONS, FORMATION_COORDINATES, slotPosCode } from "@/lib/formations";
import { getMarketIndex, type MarketIndex } from "@/lib/transfers/PlayerIndex";
import { SQUAD_LIMITS, WAGE_RULES } from "@/lib/transfers/constants";
import { hasRealFace } from "@/lib/playerFaces";

/**
 * Fase K, punto 10 — test de catálogo ampliado (datos finos, P1-7/P1-8/P1-9/P2
 * del plan de mejora 2). Guardián anti-regresión: los umbrales son el OBJETIVO
 * de la fase K, no una foto del dato de hoy; si un chequeo está en rojo es que
 * esa deuda sigue viva (los mensajes llevan el número actual y ejemplos).
 *
 * Carga eficiente: no importa los players.part*.json por su cuenta. Reutiliza
 * el array vivo que el setup de vitest ya precarga (`playersData`/`RAW_CATALOG`,
 * fase I-B), el club base precalculado del índice ligero
 * (`baseClubIdForPlayer`) y los equipos de `getAllTeams` (estáticos + dinámicos
 * del índice). Salarios/cláusulas/contratos no se replican: se leen del índice
 * de mercado real (`getMarketIndex`, que es quien los deriva en la partida),
 * así un cambio en SalaryEngine/ContractEngine/constants se refleja aquí.
 * No se usa el antiguo `generateAllSquads` (borrado en fase M; solo conocía los equipos estáticos).
 */

type Raw = any;

const norm = (s: unknown): string =>
  String(s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]/g, "");

const examples = (items: string[], n = 6): string =>
  items.length ? ` Ej.: ${items.slice(0, n).join(" · ")}` : "";

/**
 * Aserciones acumulativas: un test de catálogo debe listar TODAS las
 * violaciones de su bloque en una corrida (con números), no detenerse en la
 * primera y obligar a iterar arreglo→corrida→arreglo. `check(...)` registra
 * el fallo con su mensaje; el afterEach lo convierte en fallo del test.
 */
const softFailures: string[] = [];
function check(actual: unknown, message?: string) {
  const record = (ok: boolean, fallback: string) => {
    if (!ok) softFailures.push(message ?? fallback);
  };
  return {
    toBe(expected: unknown) {
      record(Object.is(actual, expected), `esperado ${String(expected)}, actual ${String(actual)}`);
    },
    toBeDefined() {
      record(actual !== undefined, "valor undefined");
    },
    toBeGreaterThan(expected: number) {
      record(Number(actual) > expected, `esperado > ${expected}, actual ${String(actual)}`);
    },
    toBeGreaterThanOrEqual(expected: number) {
      record(Number(actual) >= expected, `esperado ≥ ${expected}, actual ${String(actual)}`);
    },
    toBeLessThanOrEqual(expected: number) {
      record(Number(actual) <= expected, `esperado ≤ ${expected}, actual ${String(actual)}`);
    },
  };
}
afterEach(() => {
  const failures = softFailures.splice(0, softFailures.length);
  expect(failures.join("\n"), `${failures.length} violación(es) de catálogo`).toBe("");
});

/**
 * Allowlist documentada: vacía a propósito. Solo se añade una entrada con
 * justificación escrita junto a ella (homónimo real verificado, foto
 * compartida legítima…); nunca para «que pase» un duplicado sin revisar.
 */
const ALLOWLIST = {
  /** Claves `nombreNormalizado|fecha` de duplicados nombre+fecha justificados. */
  dupNameBirth: [] as string[],
  /** URLs de foto compartidas entre nombres distintos justificadas. */
  sharedPhoto: [] as string[],
};

let raw: Raw[] = [];
let teams: Team[] = [];
let squads = new Map<string, Raw[]>();
let market: MarketIndex;

beforeAll(() => {
  raw = playersData as Raw[];
  teams = getAllTeams({ teamLeagueOverrides: {} });
  squads = new Map(teams.map((t) => [t.id, [] as Raw[]]));
  for (const p of raw) {
    const club = p?.ID != null ? baseClubIdForPlayer(p.ID) : null;
    if (club && squads.has(club)) squads.get(club)!.push(p);
  }
  market = getMarketIndex();
}, 180_000);

const squadOf = (t: Team): Raw[] => squads.get(t.id) ?? [];
const codesOf = (p: Raw): PosCode[] => buildPositions(p?.Position, p?.["Alternative positions"]);
const photoOf = (p: Raw): string => String(p?.card || p?.url || "");

describe("catálogo fase K: identidad y duplicados", () => {
  it("IDs de jugador y de equipo únicos, y casi todo el catálogo resuelve a un club", () => {
    const seen = new Map<string, number>();
    for (const p of raw) seen.set(String(p?.ID), (seen.get(String(p?.ID)) ?? 0) + 1);
    const dupIds = [...seen.entries()].filter(([, n]) => n > 1).map(([id]) => id);
    check(dupIds.length, `IDs duplicados: ${dupIds.length}.${examples(dupIds)}`).toBe(0);

    const teamIds = teams.map((t) => t.id);
    check(new Set(teamIds).size, "IDs de equipo duplicados").toBe(teamIds.length);

    const resolved = [...squads.values()].reduce((a, s) => a + s.length, 0);
    const unresolved = raw.length - resolved;
    // Agentes libres legítimos (~215 en la auditoría); techo anti-regresión
    // para que una liga/club roto no deje cientos de jugadores huérfanos.
    check(
      unresolved,
      `sin club resuelto: ${unresolved}/${raw.length} (techo 400)`,
    ).toBeLessThanOrEqual(400);
    check(raw.length).toBeGreaterThan(20_000);
  });

  it("sin duplicados nombre+fecha de nacimiento sin justificar", () => {
    const groups = new Map<string, Raw[]>();
    for (const p of raw) {
      if (!p?.birthdate) continue;
      const key = `${norm(p.Name)}|${p.birthdate}`;
      groups.set(key, [...(groups.get(key) ?? []), p]);
    }
    const dups = [...groups.entries()].filter(
      ([key, g]) => g.length > 1 && !ALLOWLIST.dupNameBirth.includes(key),
    );
    const ex = dups.map(([, g]) =>
      g.map((p) => `${p.Name} ${p.birthdate} (${p.Team}, OVR ${p.OVR})`).join(" // "),
    );
    check(
      dups.length,
      `grupos nombre+fecha duplicados: ${dups.length} (objetivo 0; auditoría: 27).${examples(ex)}`,
    ).toBe(0);
  });

  it("ninguna foto compartida entre nombres distintos sin justificar", () => {
    const byPhoto = new Map<string, Raw[]>();
    for (const p of raw) {
      const photo = photoOf(p);
      if (photo) byPhoto.set(photo, [...(byPhoto.get(photo) ?? []), p]);
    }
    const shared = [...byPhoto.entries()].filter(
      ([url, g]) =>
        new Set(g.map((p) => norm(p.Name))).size > 1 && !ALLOWLIST.sharedPhoto.includes(url),
    );
    const ex = shared.map(([, g]) => g.map((p) => `${p.Name} (${p.Team})`).join(" // "));
    check(
      shared.length,
      `fotos compartidas entre nombres distintos: ${shared.length} (objetivo 0; auditoría: 7).${examples(ex)}`,
    ).toBe(0);
  });
});

describe("catálogo fase K: nivel de ligas (mediana del mejor XI)", () => {
  const median = (a: number[]): number => {
    const s = [...a].sort((x, y) => x - y);
    return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  };

  it("bandas por liga y relaciones anti-inflación (Brasileirão/J1)", () => {
    const byLeague = new Map<string, number[]>();
    for (const t of teams) {
      if (!LEAGUES[t.league]) continue;
      const sq = squadOf(t);
      if (sq.length < 11) continue;
      const xi = [...sq].sort((a, b) => b.OVR - a.OVR).slice(0, 11);
      byLeague.set(t.league, [
        ...(byLeague.get(t.league) ?? []),
        xi.reduce((s, p) => s + Number(p.OVR || 0), 0) / 11,
      ]);
    }
    const med = new Map([...byLeague.entries()].map(([k, v]) => [k, median(v)]));

    // Cordura general: ninguna liga jugable fuera de [60, 82].
    for (const [league, value] of med) {
      check(
        value,
        `mediana XI ${league}: ${value.toFixed(2)} fuera de [60, 82]`,
      ).toBeGreaterThanOrEqual(60);
      check(
        value,
        `mediana XI ${league}: ${value.toFixed(2)} fuera de [60, 82]`,
      ).toBeLessThanOrEqual(82);
    }

    // Bandas documentadas (anclas de la auditoría ±~1,5; objetivo para las
    // infladas). No son valores exactos: dejan respirar al dato sin permitir
    // que una liga nueva se ponga al nivel de una top-5.
    const BANDS: Record<string, [number, number]> = {
      premier: [78, 82],
      laliga: [75.5, 79],
      seriea: [74.5, 78.5],
      bundesliga: [74.5, 78.5],
      ligue1: [73.5, 77.5],
      ligaportugal: [68.5, 72],
      eredivisie: [67, 71],
      brasileirao: [68, 74.5],
      j1league: [64, 71],
      ligabbvamx: [68, 74],
    };
    for (const [league, [lo, hi]] of Object.entries(BANDS)) {
      const value = med.get(league) ?? Number.NaN;
      check(med.has(league), `liga ${league} sin mediana XI (¿renombrada o vacía?)`).toBe(true);
      check(
        value,
        `mediana XI ${league}: ${value!.toFixed(2)} fuera de banda [${lo}, ${hi}]`,
      ).toBeGreaterThanOrEqual(lo);
      check(
        value,
        `mediana XI ${league}: ${value!.toFixed(2)} fuera de banda [${lo}, ${hi}]`,
      ).toBeLessThanOrEqual(hi);
    }

    // Relaciones: el absurdo concreto de la auditoría era Brasileirão =
    // Bundesliga (76,7 = 76,7) y J1 (73,5) por encima de Portugal (70,4) y
    // Eredivisie (69,0). Se exige un escalón real, no solo «un poco menos».
    const rel = (a: string, b: string, gap: number) => {
      const va = med.get(a)!;
      const vb = med.get(b)!;
      check(
        va,
        `mediana XI ${a} ${va.toFixed(2)} debe quedar ≥${gap} por debajo de ${b} ${vb.toFixed(2)}`,
      ).toBeLessThanOrEqual(vb - gap);
    };
    rel("brasileirao", "bundesliga", 2);
    rel("brasileirao", "ligue1", 1);
    rel("j1league", "ligaportugal", -0.5); // J1 como mucho Portugal +0,5
    rel("j1league", "eredivisie", -1.5); // J1 como mucho Eredivisie +1,5
  });
});

describe("catálogo fase K: potencial y growth", () => {
  it("potencial presente, nunca por debajo del OVR, y growth = potencial − OVR", () => {
    const nulls = raw.filter((p) => p?.potential == null || !Number.isFinite(Number(p.potential)));
    check(
      nulls.length,
      `potenciales nulos/no numéricos: ${nulls.length} (objetivo 0; auditoría: 196).${examples(nulls.map((p) => `${p.Name} (${p.Team})`))}`,
    ).toBe(0);

    const withPot = raw.filter((p) => p?.potential != null && Number.isFinite(Number(p.potential)));
    const below = withPot.filter((p) => Number(p.potential) < Number(p.OVR));
    check(below.length, `potencial < OVR: ${below.length} (objetivo 0)`).toBe(0);

    const mismatch = withPot.filter(
      (p) => Number(p.growth) !== Number(p.potential) - Number(p.OVR),
    );
    check(
      mismatch.length,
      `growth ≠ potencial − OVR: ${mismatch.length} (objetivo 0; auditoría: 875 sin contar nulos).${examples(mismatch.map((p) => `${p.Name} OVR ${p.OVR} pot ${p.potential} growth ${p.growth}`))}`,
    ).toBe(0);
  });

  it("potencial veterano acotado por edad (≥30: = OVR; 28-29: +1 como mucho)", () => {
    // Regla del arreglo P1-7/auditoría datos P1-4: a los 30+ no se «crece»
    // (Messi 39→94, Cristiano 41→94); a los 28-29, un punto de margen.
    const vet = raw.filter(
      (p) => Number(p.Age) >= 30 && p?.potential != null && Number(p.potential) > Number(p.OVR),
    );
    const ex = [...vet]
      .sort((a, b) => Number(b.potential) - b.OVR - (Number(a.potential) - a.OVR))
      .map((p) => `${p.Name} ${p.Age} años OVR ${p.OVR}→${p.potential}`);
    check(
      vet.length,
      `veteranos ≥30 con potencial > OVR: ${vet.length} (objetivo 0).${examples(ex)}`,
    ).toBe(0);

    const late = raw.filter(
      (p) =>
        Number(p.Age) >= 28 &&
        Number(p.Age) <= 29 &&
        p?.potential != null &&
        Number(p.potential) - Number(p.OVR) > 1,
    );
    check(late.length, `jugadores de 28-29 con growth > 1: ${late.length} (objetivo 0)`).toBe(0);
  });
});

describe("catálogo fase K: plantillas legales", () => {
  it("tamaño dentro de las reglas del juego y al menos 2 porteros", () => {
    const over = teams
      .map((t) => ({ t, n: squadOf(t).length }))
      .filter(({ n }) => n > SQUAD_LIMITS.maxSquadSize)
      .sort((a, b) => b.n - a.n);
    // Excepción documentada fase K: 69 plantillas reales/filiales de 35-40
    // (K League e Irlanda no caben en 34 sin mandar a agente libre a quien
    // tiene club real, prohibido por Álvaro). Lo inaceptable era >40
    // (18 equipos, máx. 57): eso sí es cero, y el techo de excepciones
    // solo puede bajar.
    check(
      over.filter(({ n }) => n > 40).length,
      `equipos con plantilla > 40: ${over.filter(({ n }) => n > 40).length} (objetivo 0; auditoría: 18, máx. 57)`,
    ).toBe(0);
    check(
      over.length,
      `equipos con plantilla > ${SQUAD_LIMITS.maxSquadSize}: ${over.length} (techo de excepciones documentadas 69; auditoría: 72 >34).${examples(over.map(({ t, n }) => `${t.name} ${n}`))}`,
    ).toBeLessThanOrEqual(69);

    const under = teams.filter((t) => squadOf(t).length < SQUAD_LIMITS.minSquadSize);
    check(
      under.length,
      `equipos con plantilla < ${SQUAD_LIMITS.minSquadSize}: ${under.length}.${examples(under.map((t) => `${t.name} ${squadOf(t).length}`))}`,
    ).toBe(0);

    const gkShort = teams.filter(
      (t) => squadOf(t).filter((p) => codesOf(p)[0] === "GK").length < 2,
    );
    check(
      gkShort.length,
      `equipos con menos de 2 porteros: ${gkShort.length} (objetivo 0; auditoría: 2).${examples(gkShort.map((t) => t.name))}`,
    ).toBe(0);
  });

  it("laterales y XI natural: excepciones contadas con techo", () => {
    // Techos (no cero): una plantilla real puede nacer sin un lateral natural
    // concreto, pero no puede ser lo normal en decenas de clubes. Auditoría:
    // 27 sin LI, 31 sin LD, 18 sin ninguno (con alternativas incluidas;
    // carrileros LWB/RWB cuentan como LI/LD vía buildPositions).
    const has = (t: Team, code: PosCode) => squadOf(t).some((p) => codesOf(p).includes(code));
    const noLI = teams.filter((t) => !has(t, "LI"));
    const noLD = teams.filter((t) => !has(t, "LD"));
    const noEither = teams.filter((t) => !has(t, "LI") && !has(t, "LD"));
    check(
      noLI.length,
      `sin lateral izquierdo natural: ${noLI.length} (techo 5).${examples(noLI.map((t) => t.name))}`,
    ).toBeLessThanOrEqual(5);
    check(
      noLD.length,
      `sin lateral derecho natural: ${noLD.length} (techo 5).${examples(noLD.map((t) => t.name))}`,
    ).toBeLessThanOrEqual(5);
    check(
      noEither.length,
      `sin ningún lateral natural: ${noEither.length} (techo 3).${examples(noEither.map((t) => t.name))}`,
    ).toBeLessThanOrEqual(3);

    // XI natural en ALGUNA formación de las que ofrece el juego (matching
    // bipartito hueco↔jugador con demarcación principal o alternativa).
    const formations = ALL_FORMATIONS.map((f) =>
      Object.keys(FORMATION_COORDINATES[f]).map(slotPosCode),
    );
    const canField = (sq: Raw[], slots: PosCode[]): boolean => {
      const codes = sq.map(codesOf);
      const matchOfPlayer = new Array(sq.length).fill(-1);
      const assign = (slot: number, seen: boolean[]): boolean => {
        for (let i = 0; i < sq.length; i++) {
          if (seen[i] || !codes[i].includes(slots[slot])) continue;
          seen[i] = true;
          if (matchOfPlayer[i] === -1 || assign(matchOfPlayer[i], seen)) {
            matchOfPlayer[i] = slot;
            return true;
          }
        }
        return false;
      };
      return slots.every((_, s) => assign(s, new Array(sq.length).fill(false)));
    };
    const noXi = teams.filter((t) => !formations.some((f) => canField(squadOf(t), f)));
    check(
      noXi.length,
      `equipos sin XI natural en ninguna formación del juego: ${noXi.length} (techo 10).${examples(
        noXi.map((t) => t.name),
        10,
      )}`,
    ).toBeLessThanOrEqual(10);
  });
});

describe("catálogo fase K: salarios, cláusulas y contratos derivados", () => {
  const clubPlayers = () => [...market.byId.values()].filter((p) => p.clubId);

  it("el suelo salarial no es masivo y las estrellas cobran como estrellas", () => {
    const club = clubPlayers();
    const atFloor = club.filter((p) => p.contract.wage <= WAGE_RULES.minimumWage);
    const pct = (100 * atFloor.length) / Math.max(1, club.length);
    // Auditoría: 51,5 % de los jugadores con club en el suelo exacto de
    // 60.000 € (la mediana salarial del mundo era el suelo). Objetivo: que
    // el suelo sea la excepción de ligas/plantillas modestas, ≤30 %.
    check(
      pct,
      `jugadores con club en el suelo salarial (${WAGE_RULES.minimumWage} €): ${atFloor.length}/${club.length} = ${pct.toFixed(1)} % (techo 30 %)`,
    ).toBeLessThanOrEqual(30);

    const cheapStars = club.filter((p) => p.ovr >= 84 && p.contract.wage < 1_000_000);
    check(
      cheapStars.length,
      `estrellas OVR ≥84 cobrando <1 M€: ${cheapStars.length} (objetivo 0).${examples(cheapStars.map((p) => `${p.name} OVR ${p.ovr} ${(p.contract.wage / 1e6).toFixed(2)} M€`))}`,
    ).toBe(0);
  });

  it("ninguna cláusula supera el techo absoluto del juego", () => {
    const club = clubPlayers();
    const cap = GLOBAL_MAX_VALUE_M * 1_000_000;
    const over = club
      .filter((p) => p.contract.releaseClause > cap)
      .sort((a, b) => b.contract.releaseClause - a.contract.releaseClause);
    const max = club.reduce((m, p) => Math.max(m, p.contract.releaseClause), 0);
    check(
      over.length,
      `cláusulas > ${GLOBAL_MAX_VALUE_M} M€ (GLOBAL_MAX_VALUE_M): ${over.length}, máxima ${(max / 1e6).toFixed(1)} M€ (objetivo 0; auditoría: 46, máx. 575,5 M€).${examples(over.map((p) => `${p.name} ${(p.contract.releaseClause / 1e6).toFixed(1)} M€`))}`,
    ).toBe(0);
  });

  it("contratos a 1 año: ni masivos ni con estrellas", () => {
    const club = clubPlayers();
    const expiring = club.filter((p) => p.contract.yearsLeft <= 1);
    const pct = (100 * expiring.length) / Math.max(1, club.length);
    check(
      pct,
      `contratos a 1 año: ${expiring.length}/${club.length} = ${pct.toFixed(1)} % (techo 12 %; auditoría: 15,5 %)`,
    ).toBeLessThanOrEqual(12);

    const stars = expiring.filter((p) => p.ovr >= 80);
    check(
      stars.length,
      `OVR ≥80 a 1 año de quedar libres: ${stars.length} (techo 25, veteranos; auditoría: 31; OVR ≥84 es cero abajo).${examples(stars.map((p) => `${p.name} OVR ${p.ovr}`))}`,
    ).toBeLessThanOrEqual(25);
    check(
      expiring.filter((p) => p.ovr >= 84).length,
      "OVR ≥84 a 1 año de quedar libres (objetivo 0)",
    ).toBe(0);
  });
});

describe("catálogo fase K: posiciones y nacionalidades", () => {
  it("posiciones válidas y ningún portero entra al mercado como mediocentro", () => {
    const invalidMain = raw.filter((p) => !toPosCode(String(p?.Position ?? "")));
    check(
      invalidMain.length,
      `posiciones principales no reconocidas: ${invalidMain.length}.${examples(invalidMain.map((p) => `${p.Name}: ${p.Position}`))}`,
    ).toBe(0);

    const invalidAlt: string[] = [];
    for (const p of raw) {
      for (const tok of String(p?.["Alternative positions"] ?? "").match(/[A-Za-z]+/g) ?? []) {
        if (!toPosCode(tok)) invalidAlt.push(`${p.Name}: ${tok}`);
      }
    }
    check(
      invalidAlt.length,
      `alternativas no reconocidas: ${invalidAlt.length}.${examples(invalidAlt)}`,
    ).toBe(0);

    // El bug P2: 156 «POR» que positions.ts mapea a GK pero
    // PlayerIndex.positionGroupOf no reconocía → grupo CM en el mercado.
    // Vale arreglarlo en el dato (POR→GK) o en positionGroupOf; lo que se
    // exige es el resultado: portero principal ⇒ grupo GK en el mercado.
    const porAsCm = raw.filter(
      (p) => codesOf(p)[0] === "GK" && market.byId.get(String(p?.ID))?.group !== "GK",
    );
    check(
      porAsCm.length,
      `porteros cuyo grupo de mercado no es GK: ${porAsCm.length} (objetivo 0; auditoría: 156 POR como CM).${examples(porAsCm.map((p) => `${p.Name} (${p.Position}, ${p.Team})`))}`,
    ).toBe(0);
  });

  it("nacionalidades normalizadas: sin pares partidos conocidos ni vacías", () => {
    const nations = new Map<string, number>();
    for (const p of raw)
      nations.set(String(p?.Nation ?? ""), (nations.get(String(p?.Nation ?? "")) ?? 0) + 1);
    check(nations.get("") ?? 0, "jugadores sin nacionalidad (objetivo 0)").toBe(0);

    // Mismo país con dos etiquetas = filtros y banderas partidos (P2-6).
    const SPLIT_PAIRS: Array<[string, string]> = [
      ["Holanda", "Países Bajos"],
      ["República de Corea", "Corea del Sur"],
      ["República de Irlanda", "Irlanda"],
      ["Irlanda del N.", "Irlanda del Norte"],
      ["RD Congo", "RD del Congo"],
    ];
    const split = SPLIT_PAIRS.filter(
      ([a, b]) => (nations.get(a) ?? 0) > 0 && (nations.get(b) ?? 0) > 0,
    ).map(([a, b]) => `${a} (${nations.get(a)}) / ${b} (${nations.get(b)})`);
    check(
      split.length,
      `pares de nacionalidad partidos: ${split.length} (objetivo 0).${examples(split, 10)}`,
    ).toBe(0);
  });
});

describe("catálogo fase K: metadatos de club", () => {
  it("sin estadios falsos conocidos y con cobertura razonable", () => {
    // Estadios con dueño inequívoco: si otro club lo «hereda» por el
    // soft-match de getClubExtra, es el falso conocido de la auditoría
    // (Groupama en Oldham/Ascoli/Voluntari/Fortuna Colonia/Çorum/Erzurumspor,
    // Rajko Mitić en el Red Star parisino, Citi Field en York City…).
    const OWNERS: Array<{ stadium: string; owner: (t: Team) => boolean }> = [
      { stadium: "Groupama Stadium", owner: (t) => /^(OL|Olympique Lyon)/.test(t.name) },
      { stadium: "Stade Vélodrome", owner: (t) => /^(OM|Olympique de Marseille)/.test(t.name) },
      { stadium: "Rajko Mitić", owner: (t) => /Red Star Belgrade|Estrella Roja/.test(t.name) },
      {
        stadium: "Gran Parque Central",
        owner: (t) => t.league === "uruguayprimera" && /Nacional/.test(t.name),
      },
      { stadium: "Citi Field", owner: (t) => /New York City/.test(t.name) },
      { stadium: "Spotify Camp Nou", owner: (t) => t.name === "FC Barcelona" },
      { stadium: "Santiago Bernabéu", owner: (t) => /Real Madrid/.test(t.name) },
      { stadium: "Old Trafford", owner: (t) => /Man Utd|Manchester United/.test(t.name) },
      { stadium: "Anfield", owner: (t) => /Liverpool/.test(t.name) },
      { stadium: "Signal Iduna Park", owner: (t) => /Dortmund/.test(t.name) },
      { stadium: "Allianz Arena", owner: (t) => /Bayern/.test(t.name) },
      {
        stadium: "Parc des Princes",
        owner: (t) => /Paris SG|Paris Saint-Germain|^PSG$/.test(t.name),
      },
    ];
    const falseStadiums: string[] = [];
    for (const t of teams) {
      const stadium = getClubExtra(t.name)?.stadium;
      if (!stadium) continue;
      for (const { stadium: known, owner } of OWNERS) {
        if (stadium === known && !owner(t)) falseStadiums.push(`${t.name} → ${stadium}`);
      }
    }
    check(
      falseStadiums.length,
      `estadios falsos conocidos: ${falseStadiums.length} (objetivo 0).${examples(falseStadiums, 10)}`,
    ).toBe(0);

    // Mejor sin estadio que con el de otro, pero la cobertura no puede
    // desplomarse al quitar el soft-match: auditoría 65 sin estadio.
    const noStadium = teams.filter((t) => !getClubExtra(t.name)?.stadium);
    check(
      noStadium.length,
      `equipos sin estadio: ${noStadium.length}/${teams.length} (techo 30; auditoría: 65).${examples(noStadium.map((t) => t.name))}`,
    ).toBeLessThanOrEqual(30);
  });

  it("siglas y ciudad razonables, y estrellas que siguen en la plantilla", () => {
    const short1 = teams.filter((t) => String(t.short ?? "").trim().length < 2);
    check(
      short1.length,
      `siglas de menos de 2 letras: ${short1.length} (techo 5; auditoría: 111 de 1 letra).${examples(short1.map((t) => `${t.name} «${t.short}»`))}`,
    ).toBeLessThanOrEqual(5);
    const shortLong = teams.filter((t) => String(t.short ?? "").trim().length > 4);
    check(shortLong.length, `siglas de más de 4 letras: ${shortLong.length} (objetivo 0)`).toBe(0);

    const cityEqName = teams.filter((t) => norm(t.city) === norm(t.name));
    check(
      cityEqName.length,
      `ciudad = nombre del club: ${cityEqName.length}/${teams.length} (techo 150; auditoría: 475).${examples(cityEqName.map((t) => t.name))}`,
    ).toBeLessThanOrEqual(150);
    check(
      teams.filter((t) => !String(t.city ?? "").trim()).length,
      "equipos sin ciudad (objetivo 0)",
    ).toBe(0);

    // Estrellas estáticas que ya no están en el club (Lewandowski en el
    // Barça…): se acepta nombre completo o apellido presente en plantilla.
    const missingStars: string[] = [];
    for (const t of teams) {
      const sq = squadOf(t);
      const names = new Set(sq.map((p) => norm(p.Name)));
      const surnames = new Set(sq.map((p) => norm(String(p.Name).split(/\s+/).pop())));
      for (const star of t.stars ?? []) {
        if (!names.has(norm(star)) && !surnames.has(norm(String(star).split(/\s+/).pop()))) {
          missingStars.push(`${t.name}: ${star}`);
        }
      }
    }
    check(
      missingStars.length,
      `estrellas que no están en la plantilla de su club: ${missingStars.length} (techo 10; auditoría: ~82-90).${examples(missingStars, 10)}`,
    ).toBeLessThanOrEqual(10);
  });
});

describe("catálogo fase K: caras reales", () => {
  const hasFace = (p: Raw): boolean => hasRealFace(p?.ID, photoOf(p) || undefined);
  const coverage = (players: Raw[]): { pct: number; missing: Raw[] } => {
    const missing = players.filter((p) => !hasFace(p));
    return {
      pct: (100 * (players.length - missing.length)) / Math.max(1, players.length),
      missing,
    };
  };

  it("cobertura total y de OVR ≥75 con suelo", () => {
    const total = coverage(raw);
    check(
      total.pct,
      `cobertura de caras total: ${total.pct.toFixed(2)} % (${total.missing.length} sin foto; suelo 96 %; auditoría: 95,8 %)`,
    ).toBeGreaterThanOrEqual(96);

    const hi = raw.filter((p) => Number(p.OVR) >= 75);
    const hiCov = coverage(hi);
    const ex = [...hiCov.missing]
      .sort((a, b) => b.OVR - a.OVR)
      .map((p) => `${p.Name} OVR ${p.OVR} (${p.Team})`);
    check(
      hiCov.missing.length,
      `OVR ≥75 sin foto: ${hiCov.missing.length}/${hi.length} (techo 10; auditoría: 49).${examples(ex)}`,
    ).toBeLessThanOrEqual(10);
  });

  it("Ecuador, Colombia y Uruguay con suelo propio", () => {
    // Las tres ligas señaladas en P1-8 (Ecuador 76,3 %, Colombia 85,2 %,
    // Uruguay 81,3 % en la auditoría). Suelos exigentes pero no 100 %:
    // la cacería de caras es progresiva y Álvaro pidió caras reales.
    const FLOORS: Record<string, number> = {
      // Suelos tras la cacería fase K (67 caras verificadas aplicadas):
      // Ecuador 80,0 %, Colombia 88,2 %, Uruguay 83,4 %. La cola restante
      // es OVR<72 sin candidato verificable; el suelo impide regresión y
      // solo debe subir en cacerías futuras, nunca bajar.
      ligaproecuador: 79,
      ligabetplay: 87,
      uruguayprimera: 82,
    };
    for (const [league, floor] of Object.entries(FLOORS)) {
      const players = teams.filter((t) => t.league === league).flatMap(squadOf);
      check(players.length, `liga ${league} sin jugadores resueltos`).toBeGreaterThan(100);
      const cov = coverage(players);
      check(
        cov.pct,
        `caras en ${league}: ${cov.pct.toFixed(1)} % (${cov.missing.length}/${players.length} sin foto; suelo ${floor} %)`,
      ).toBeGreaterThanOrEqual(floor);
    }
  });
});

describe("catálogo fase K: clubes invitados", () => {
  it("invitados acotados y viables (sin fosilizar más)", () => {
    // Estructura actual: no hay marca `guest` en Team; un invitado es un
    // equipo cuya liga no está en LEAGUES (47 jugables). La fosilización
    // propiamente dicha (qué pasa en la temporada 2 continental) es runtime
    // y no se puede probar desde el catálogo: este chequeo es el guardián
    // de catálogo — el conjunto no crece, no aparecen ligas fantasma nuevas
    // y cada invitado sigue siendo un club viable (plantilla y porteros),
    // en vez de un resto recortado a mano que envejece sin que nadie lo vea.
    const guests = teams.filter((t) => !LEAGUES[t.league]);
    const guestLeagues = new Set(guests.map((t) => t.league));
    check(
      guests.length,
      `clubes invitados: ${guests.length} en ${guestLeagues.size} ligas no jugables (techo 35/22, el tamaño auditado; integrarlos o retirarlos solo puede bajarlo).${examples(
        guests.map((t) => `${t.name} (${t.league})`),
        10,
      )}`,
    ).toBeLessThanOrEqual(35);
    check(
      guestLeagues.size,
      `ligas de invitados: ${guestLeagues.size} (techo 22)`,
    ).toBeLessThanOrEqual(22);

    const unviable = guests.filter((t) => {
      const sq = squadOf(t);
      const gks = sq.filter((p) => codesOf(p)[0] === "GK").length;
      return sq.length < 20 || sq.length > 40 || gks < 2;
    });
    check(
      unviable.length,
      `invitados no viables (plantilla fuera de 20-40 o <2 porteros): ${unviable.length} (objetivo 0).${examples(unviable.map((t) => `${t.name} ${squadOf(t).length} jug.`))}`,
    ).toBe(0);
  });
});
