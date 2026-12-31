/**
 * Dirección de equipo como al principio y sin Vida del club (31-12-2026):
 * Álvaro pidió que los suplentes se muestren exactamente igual que los
 * reservas (sin número de puesto ni flechas de orden añadidos el
 * 29-12) y quitar de Central el bloque «Vida del club» con sus
 * funcionalidades (prensa, entrenamiento, afición, directiva).
 *
 * @vitest-environment-options {"storageQuota": 2147483648}
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  applyDailyMailboxMessages,
  initializeUserSquadRoles,
  loadSave,
  newSave,
  saveSave,
} from "@/lib/store";
import { addSaveToMultiple, setCurrentSaveId } from "@/lib/savedGames";
import { usePlayersStore } from "@/store/playersStore";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("suplentes como reservas y sin Vida del club", () => {
  it("la fila de suplente no lleva número de puesto ni flechas, como la de reserva", () => {
    const lineup = read("../routes/lineup.tsx");
    expect(lineup).not.toContain("moveBenchPlayer");
    expect(lineup).not.toContain("Orden del banquillo");
    expect(lineup).not.toContain("en el orden del banquillo");
    expect(lineup).not.toContain("del banquillo: los 12 cuentan");
    // Lo aprobado después sigue: presión/ritmo y formación con su texto.
    expect(lineup).toContain("A favor");
  });

  it("Central no pinta Vida del club ni prensa/entrenamiento/afición", () => {
    const season = read("../routes/season.tsx");
    for (const text of [
      "Vida del club",
      "Rueda de prensa",
      "Entrenamiento semanal",
      "Confianza de la directiva",
      "ClubLifePanel",
    ]) {
      expect(season).not.toContain(text);
    }
    const sidebar = read("../components/AppSidebar.tsx");
    expect(sidebar).not.toContain("La prensa espera tu respuesta");
  });

  it("save antiguo con clubLife carga, se descarta y avanzar no lo recrea ni toca la moral", async () => {
    localStorage.clear();
    setCurrentSaveId(null);
    usePlayersStore.getState().clear();
    usePlayersStore.getState().resetAllStats();
    usePlayersStore.getState().init();
    const save: any = initializeUserSquadRoles(newSave("ceuta"));
    save.clubLife = {
      boardConfidence: 60,
      fanMood: 55,
      reputation: 50,
      pressPending: { question: "¿?", options: [], context: "victoria" },
      training: { focus: "fisico" },
    };
    addSaveToMultiple(save);
    saveSave(save);
    usePlayersStore.getState().init();

    const loaded: any = loadSave();
    expect(loaded).toBeTruthy();
    expect(loaded.clubLife).toBeUndefined();

    const moraleBefore = new Map(
      Object.entries(usePlayersStore.getState().stats ?? {}).map(([id, s]: any) => [
        id,
        s?.morale,
      ]),
    );
    const advanced: any = applyDailyMailboxMessages(loaded, "2026-07-08");
    expect(advanced.clubLife).toBeUndefined();
    // Sin prensa ni entrenamiento, el avance diario no mueve la moral.
    for (const [id, s] of Object.entries(usePlayersStore.getState().stats ?? {}) as any) {
      if (moraleBefore.has(id)) expect(s?.morale).toBe(moraleBefore.get(id));
    }
  });
});
