import { useEffect, useRef, useState } from "react";
import { useNotificationsStore } from "@/store/notificationsStore";
import { formatEuro, usePlayersStore } from "@/store/playersStore";
import { usePlayersReady } from "@/components/PlayersLoading";
import { getCurrentSaveId } from "@/lib/savedGames";
import { loadSave, saveSaveWithRetry } from "@/lib/store";
import {
  loadOrInitTransferSystem,
  resetTransferSystem,
  saveTransferSystem,
  setMarketSeedSalt,
  setUserClubBridge,
  syncMarketWithGameDate,
  advanceUserDeals,
  clearFinishedUserDeals,
  snapshotUserDeals,
  restoreUserDeals,
  ensurePlayersRetired,
  describeTransfer,
} from "@/lib/transfers";
import {
  attachWorldBridge,
  detachWorldBridge,
  flushWorldMoves,
  hydrateWorld,
} from "@/lib/transfers/WorldSync";
import {
  isSeasonRolloverInProgress,
  subscribeSeasonRollover,
  trackMarketBackgroundTask,
} from "@/lib/season/seasonRolloverLock";

/**
 * Refleja en el estado jugable una liquidación que el mercado ha ejecutado
 * automáticamente al avanzar el calendario.
 */
function applyAutomaticSettlement(
  events: Array<{
    settlement?: { fee: number; wage: number; type: string; wageShare?: number };
    direction: "in" | "out";
  }>,
): void {
  const settlementEvents = events.filter((event) => event.settlement);
  if (settlementEvents.length === 0) return;

  const store = usePlayersStore.getState();
  let budget = Math.max(0, store.budget);
  let wageBill = Math.max(0, store.wageBill);

  for (const event of settlementEvents) {
    const settlement = event.settlement!;
    const isLoan =
      settlement.type === "loan" ||
      settlement.type === "loan-option" ||
      settlement.type === "loan-obligation";

    if (isLoan) {
      const destinationShare = Math.max(0, Math.min(1, settlement.wageShare ?? 0));
      if (event.direction === "in") {
        // El usuario es el destino: asume la parte pactada de la ficha.
        const paidByUser = settlement.wage * destinationShare;
        budget = Math.max(0, budget - settlement.fee);
        wageBill += paidByUser;
      } else {
        // El usuario es el propietario: el destino aporta su parte y reduce
        // nuestra masa salarial en esa cuantía.
        const coveredByBorrower = settlement.wage * destinationShare;
        budget += settlement.fee;
        wageBill = Math.max(0, wageBill - coveredByBorrower);
      }
    } else if (event.direction === "out") {
      // Venta definitiva: el ingreso y el salario liberado se hacen efectivos
      // sólo cuando termina el día de cierre administrativo.
      budget += settlement.fee;
      wageBill = Math.max(0, wageBill - Math.max(0, settlement.wage));
    }
  }

  usePlayersStore.setState({ budget, wageBill });
  usePlayersStore.getState().syncWageStateFromMarket();
}

function saveMarketInBackground(context: string): void {
  void trackMarketBackgroundTask(saveTransferSystem()).catch((error) => {
    console.error(`[MarketClock] No se pudo guardar el mercado (${context}).`, error);
  });
}

/**
 * Reloj del mercado: engancha la simulación al calendario del juego.
 *
 * - inicializa o restaura el mercado la primera vez (sólo en cliente),
 * - simula los días que pasen cada vez que avanza la fecha de la partida,
 * - y guarda el estado tras cada avance.
 */
export function useMarketClock(): void {
  const ready = usePlayersReady();
  const currentDate = usePlayersStore((s) => s.currentDate);
  const myTeamId = usePlayersStore((s) => s.myTeamId);
  const bootedFor = useRef<string | null>(null);
  // `undefined` = todavía no se ha arrancado el motor en esta sesión de la
  // app. Se distingue de `null` (partida sin id, caso límite) para que la
  // primera carga siempre dispare la inicialización.
  const bootedForSave = useRef<string | null | undefined>(undefined);
  const [rolloverInProgress, setRolloverInProgress] = useState(isSeasonRolloverInProgress);

  useEffect(() => subscribeSeasonRollover(setRolloverInProgress), []);

  // Presupuesto único: el motor opera directamente sobre el de la partida.
  useEffect(() => {
    if (!myTeamId) {
      setUserClubBridge(null);
      return;
    }
    setUserClubBridge({
      clubId: myTeamId,
      getBudget: () => usePlayersStore.getState().budget,
      setBudget: (value) => usePlayersStore.setState({ budget: Math.max(0, Math.round(value)) }),
      getWageBudget: () => usePlayersStore.getState().wageBudget,
      setWageBudget: (value) =>
        usePlayersStore.setState({ wageBudget: Math.max(0, Math.round(value)) }),
    });
    return () => setUserClubBridge(null);
  }, [myTeamId]);

  useEffect(() => {
    // Guard both here and at simulateDay(): React effects are asynchronous, so
    // the module-level check is the final barrier against a date-change race.
    if (rolloverInProgress || isSeasonRolloverInProgress()) return;
    if (typeof window === "undefined" || !ready || !currentDate) return;

    const saveId = getCurrentSaveId();

    // Primera carga de esta sesión, o cambio de partida sin recargar la
    // página (por ejemplo, "Continuar" sobre otra partida desde el menú).
    // El motor guarda todo en variables de módulo (índice, finanzas,
    // historial...), así que si no se vacían explícitamente al cambiar de
    // partida, se seguiría simulando sobre el mundo de la partida anterior.
    // Cada partida tiene su propia ranura de mercado (ver Persistence.ts),
    // así que restaurar aquí siempre trae el mercado de ESTA partida y no
    // el de otra: no hace falta ningún heurístico de fechas para "corregirlo".
    if (bootedForSave.current !== saveId) {
      detachWorldBridge();
      resetTransferSystem();
      // Cada partida tiene su propia semilla: dos partidas nuevas ya no
      // reproducen exactamente el mismo mercado (mismos fichajes, mismas
      // fechas, mismos rivales) sólo por compartir fecha de inicio.
      setMarketSeedSalt(saveId);
      // Marcamos esta partida como "en curso de arranque" ya mismo (antes de
      // que termine de leer IndexedDB) para que un segundo efecto disparado
      // mientras tanto no vuelva a lanzar la carga por duplicado.
      bootedForSave.current = saveId;
      bootedFor.current = currentDate;

      void trackMarketBackgroundTask(
        (async () => {
          // La IA decide promociones de forma síncrona durante el avance del
          // mercado. Hidrata primero sus academias persistidas para que una
          // recarga directa de /season no regenere estados vacíos antes de que
          // el runner de jornadas llegue a ejecutarse.
          if (saveId && myTeamId) {
            try {
              const { hydrateAcademyAiRuntimeForSave } =
                await import("@/lib/academy/academyAiMatchdayRunner");
              await hydrateAcademyAiRuntimeForSave(saveId, currentDate, myTeamId);
            } catch (error) {
              console.warn("[MarketClock] No se pudieron restaurar las academias IA:", error);
            }
          }
          await loadOrInitTransferSystem(currentDate);
          // Una vez cargadas las negociaciones de esta partida, podemos resolver
          // correctamente a qué sección pertenece cada aviso ya guardado.
          useNotificationsStore.getState().refreshCounts();
          // El mercado arranca desde el mundo real de la partida, no desde el JSON.
          attachWorldBridge();
          hydrateWorld();
          // El ledger del SaveGame permite reconstruir retiradas incluso cuando
          // el snapshot del mercado no existe o todavía usa una versión antigua.
          const activeSave = loadSave();
          ensurePlayersRetired((activeSave?.retiredPlayers ?? []).map((player) => player.playerId));
          flushWorldMoves();
          // Tras restaurar los contratos del mercado, la masa salarial de la partida
          // debe reflejar exactamente esas fichas.
          usePlayersStore.getState().syncWageStateFromMarket();

          // El reloj oficial también resuelve las negociaciones del usuario.
          // Esto evita que una cesión/fichaje quede desconectado del calendario
          // cuando MarketNotifier aún no se ha montado o pierde un tick durante
          // la inicialización.
          try {
            const events = advanceUserDeals(myTeamId!, currentDate);
            const removedFinished = clearFinishedUserDeals(currentDate);
            applyAutomaticSettlement(events);
            const add = useNotificationsStore.getState().add;
            if (events.length > 0) {
              add(
                events.map((event) => ({
                  dealId: event.dealId,
                  direction: event.direction,
                  kind: event.kind,
                  text: event.text,
                })),
                currentDate,
              );
            }
            if (events.length > 0 || removedFinished)
              saveMarketInBackground("negociaciones iniciales");
          } catch (error) {
            console.error("[MarketClock] Error al resolver negociaciones restauradas.", error);
          }
          saveMarketInBackground("arranque del reloj");
        })(),
      ).catch((error) => {
        console.error("[MarketClock] Falló la inicialización del reloj de mercado.", error);
      });
      return;
    }

    if (bootedFor.current === currentDate) return;
    bootedFor.current = currentDate;
    try {
      const marketDay = syncMarketWithGameDate(currentDate);
      const clauseDepartures =
        marketDay?.transfers.filter(
          (record) => record.isReleaseClause && record.fromClubId === myTeamId,
        ) ?? [];
      if (clauseDepartures.length > 0) {
        useNotificationsStore.getState().add(
          clauseDepartures.map((record) => ({
            direction: "out" as const,
            kind: "good" as const,
            section: "deals" as const,
            title: "Clausulazo recibido",
            text: `${describeTransfer(record)}. Has ingresado ${formatEuro(record.fee)} por la cláusula${record.sellerWageSaved ? ` y ${formatEuro(record.sellerWageSaved)} del salario anual liberado` : ""} en tu presupuesto de fichajes.`,
          })),
          currentDate,
        );

        // El aviso también se registra en el Buzón persistente de la carrera,
        // no sólo en la bandeja de notificaciones rápidas del mercado.
        const activeSave = loadSave();
        if (activeSave && activeSave.myTeamId === myTeamId) {
          const seasonNotifications = [...(activeSave.seasonNotifications ?? [])];
          let changed = false;
          for (const record of clauseDepartures) {
            const id = `${activeSave.season}:release_clause_paid:${record.id}`;
            if (seasonNotifications.some((entry) => entry.id === id)) continue;
            seasonNotifications.push({
              id,
              type: "release_clause_paid",
              season: activeSave.season,
              date: record.date || currentDate,
              playerId: record.playerId,
              playerName: record.playerName,
              teamId: myTeamId,
              message: `${describeTransfer(record)}. Tu club ha ingresado ${formatEuro(record.fee)} por la cláusula${record.sellerWageSaved ? ` y ${formatEuro(record.sellerWageSaved)} del salario anual liberado` : ""} en el presupuesto de fichajes.`,
              read: false,
            });
            changed = true;
          }
          if (
            changed &&
            saveSaveWithRetry({
              ...activeSave,
              seasonNotifications: seasonNotifications.slice(-250),
            })
          ) {
            if (typeof window !== "undefined")
              window.dispatchEvent(new Event("career-season-notifications-updated"));
          }
        }
      }
      // Este es el reloj oficial del juego: las negociaciones del usuario deben
      // avanzar aquí, al mismo tiempo que el mercado mundial.
      const dealsBeforeAdvance = snapshotUserDeals();
      try {
        const events = advanceUserDeals(myTeamId!, currentDate);
        const removedFinished = clearFinishedUserDeals(currentDate);
        applyAutomaticSettlement(events);
        const add = useNotificationsStore.getState().add;
        if (events.length > 0) {
          add(
            events.map((event) => ({
              dealId: event.dealId,
              direction: event.direction,
              kind: event.kind,
              text: event.text,
            })),
            currentDate,
          );
        }
        if (events.length > 0 || removedFinished) saveMarketInBackground("negociaciones diarias");
      } catch (error) {
        restoreUserDeals(dealsBeforeAdvance);
        console.error(
          "[MarketClock] Error al resolver negociaciones; se conserva su estado anterior.",
          error,
        );
      }
      // Los fichajes que ha cerrado la IA pasan a las plantillas del juego.
      flushWorldMoves();
      // Una cláusula sobre un jugador propio reduce inmediatamente la masa
      // salarial real y acredita el precio más el salario liberado al total.
      // Sin esta sincronización, la UI podía seguir mostrando la nómina anterior.
      if (clauseDepartures.length > 0) {
        usePlayersStore.getState().syncWageStateFromMarket();
      }
    } catch (error) {
      // Un fallo puntual del motor mundial no debe tirar abajo la aplicación ni
      // resetear el estado de las negociaciones del usuario. Dejamos también
      // el detalle para poder detectar rápidamente una anomalía concreta de
      // una partida migrada.
      console.error("[MarketClock] Error al sincronizar el mercado con la fecha.", error);
      if (error instanceof Error && error.stack) console.error(error.stack);
    }
  }, [ready, currentDate, rolloverInProgress]);
}

/** Componente sin UI que mantiene el mercado sincronizado con el calendario. */
export function MarketClock(): null {
  useMarketClock();
  return null;
}
