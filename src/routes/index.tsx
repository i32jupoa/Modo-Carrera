import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { getAllTeams, teamById, LEAGUES } from "@/data/teams";
import { loadCatalog } from "@/data/catalog";
import {
  loadSave,
  newSave,
  repairLeagueAssignments,
  saveSave,
  initializeUserSquadRoles,
  grantEuropeanParticipationAtSeasonStart,
} from "@/lib/store";
import {
  loadAllSaves,
  addSaveToMultiple,
  loadSaveById,
  restorePlayersStoreState,
  setCurrentSaveId,
} from "@/lib/savedGames";
import { resetTransferSystem } from "@/lib/transfers";
import { clearInternalContractNegotiations } from "@/lib/transfers/InternalContractNegotiation";
import { useAcademyStore } from "@/lib/academy/academyStore";
import { resetMarketIndex } from "@/lib/transfers/PlayerIndex";
import { resetSquadReports } from "@/lib/transfers/SquadAnalyzer";
import { resetClubOverrides } from "@/store/playersStore";
import { usePlayersStore } from "@/store/playersStore";

import HeroAAA from "@/components/home/HeroAAA";
import StadiumRevealLoader from "@/components/home/StadiumRevealLoader";
// Carga rápida (2026-12-30): asistente de nueva carrera (con el globo/mapas)
// y modales solo se descargan al abrirlos; el menú pinta sin ellos.
const ClubPreviewModal = lazy(() => import("@/components/home/ClubPreviewModal"));
const MainMenuWizard = lazy(() => import("@/components/home/MainMenuWizard"));
const SavedGamesModal = lazy(() => import("@/components/home/SavedGamesModal"));
import SoundAmbient from "@/components/home/SoundAmbient";

function Index() {
  const navigate = useNavigate();
  const [hasSave, setHasSave] = useState(false);
  const [loading, setLoading] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedClub, setSelectedClub] = useState<string | null>(null);
  const [loaderTeamId, setLoaderTeamId] = useState<string | null>(null);
  const [showContinue, setShowContinue] = useState(true);
  const [showWizard, setShowWizard] = useState(false);
  const [selectedTeamColor, setSelectedTeamColor] = useState<string | null>(null);
  const [savedGamesOpen, setSavedGamesOpen] = useState(false);
  // Nombre de mánager de la nueva carrera: opcional y fijo para esta
  // partida; se guarda como campo propio, sin pestaña de ajustes.
  const [managerName, setManagerName] = useState("");

  const setMyTeam = usePlayersStore((s) => s.setMyTeam);
  const initPlayers = usePlayersStore((s) => s.init);

  const savedGames = useMemo(() => loadAllSaves(), [hasSave]);

  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    const saves = loadAllSaves();
    setHasSave(saves.length > 0);
    // Limpiar el ID de partida activa al cargar la página principal para evitar contaminación
    setCurrentSaveId(null);
  }, []);

  useEffect(() => {
    const saves = loadAllSaves();
    // Limpiar el estado persistente del playersStore solo si hay partidas guardadas
    // para evitar estado compartido entre partidas
    if (saves.length > 0) {
      localStorage.removeItem("fcsim:players:v1");
    } else {
      // Si no hay partidas guardadas, limpiar también el sistema antiguo
      localStorage.removeItem("fcsim:save:v2");
    }
  }, []);

  async function pickTeam(id: string) {
    setLoaderTeamId(id);
    setLoading(true);
    try {
      // Fase I-B: crear la partida necesita el detalle del catálogo
      // (plantillas, medias, mercado). Se carga bajo demanda aquí, con la
      // pantalla de carga ya visible; el menú previo solo usó el índice.
      await loadCatalog();
      // IMPORTANTE: crear una partida nueva NO debe borrar ni tocar los datos
      // de las demás carreras. Cada sistema persistente está ligado al id de
      // esta carrera y el mercado se reseteará en memoria al cambiar de id.

      // Limpiar el estado persistente del playersStore para evitar estado compartido
      localStorage.removeItem("fcsim:players:v1");
      // Limpiar la partida activa previa y resetear el playersStore en memoria
      setCurrentSaveId(null);
      usePlayersStore.getState().clear();
      usePlayersStore.getState().resetAllStats();

      // Resetear completamente el sistema de transferencias y plantillas para nueva partida
      resetTransferSystem();
      resetMarketIndex();
      resetSquadReports();
      // Una nueva carrera debe empezar con el contexto de cantera y las
      // negociaciones internas vacío, sin borrar los saves anteriores.
      useAcademyStore.setState({ loaded: false, saveId: null, clubs: {} });
      clearInternalContractNegotiations();

      // Resetear los overrides de club para que los fichajes no persistan entre partidas
      resetClubOverrides();

      initPlayers();
      const s = initializeUserSquadRoles(newSave(id));
      s.managerName = managerName.trim().slice(0, 40);
      setMyTeam(id);
      // Invitados pool del primer año (Torreense en Supertaça, Mamelodi en
      // Intercontinental) con plantilla creíble antes del primer partido.
      try {
        const { ensurePoolSquadsForSave } = await import("@/lib/poolSquads");
        ensurePoolSquadsForSave(s);
      } catch (error) {
        console.warn("No se pudieron materializar los clubes pool al crear la carrera:", error);
      }
      // addSaveToMultiple captura el estado del playersStore para independencia
      addSaveToMultiple(s);
      // Guardar en el sistema antiguo para compatibilidad con SeasonPage
      saveSave(s);
      // Verificar que el save se guardó correctamente
      const saved = loadSave();
      if (!saved || saved.myTeamId !== id) {
        throw new Error("Save no se guardó correctamente");
      }
      console.log("Save verificado correctamente:", saved.myTeamId);
      // Esperar para mostrar la animación de stadium reveal
      setTimeout(() => {
        console.log("Navigating to season with save:", s.myTeamId);
        navigate({ to: "/season" });
      }, 2400);
    } catch (err) {
      console.error("Failed to start career:", err);
      setLoading(false);
      setLoaderTeamId(null);
      toast.error(
        "Error al crear la partida: " + (err instanceof Error ? err.message : String(err)),
      );
    }
  }

  async function continueGame(save: any, id?: string) {
    // Fase I-B: continuar necesita el detalle del catálogo antes de
    // restaurar la partida (plantillas y mercado se resuelven contra él).
    await loadCatalog();
    // Vaciar los contextos en memoria antes de restaurar el nuevo save.
    // Los datos persistidos de cada partida permanecen intactos y se cargan
    // a continuación desde su propio id.
    useAcademyStore.setState({ loaded: false, saveId: null, clubs: {} });
    clearInternalContractNegotiations();

    // Activar la partida cargada como la actual (para que saveSave la mantenga)
    if (id) {
      setCurrentSaveId(id);
    } else {
      const saves = loadAllSaves();
      const meta = saves.find((m) => m.teamId === save.myTeamId && m.season === save.season);
      if (meta) setCurrentSaveId(meta.id);
    }

    // Limpiar el playersStore en memoria y el estado persistido antes de restaurar
    usePlayersStore.getState().clear();
    usePlayersStore.getState().resetAllStats();
    localStorage.removeItem("fcsim:players:v1");

    // Restaurar el snapshot completo (NO llamar a setMyTeam ni init después:
    // ambas reescribirían rosterIds/squad y perderías los fichajes).
    // Antes que nada, la liga real de cada club: la usan plantillas y mercado.
    repairLeagueAssignments(save);
    restorePlayersStoreState(save);
    // Fase H: reparar clubes pool ascendidos sin plantilla (partidas
    // anteriores jugaban con juveniles de emergencia de media 48-52) y
    // garantizar rivales creíbles si el usuario está en la segunda pool.
    try {
      const { ensurePoolSquadsForSave } = await import("@/lib/poolSquads");
      ensurePoolSquadsForSave(save);
    } catch (error) {
      console.warn("No se pudieron materializar los clubes pool al cargar:", error);
    }
    save = initializeUserSquadRoles(save);
    // Para partidas heredadas que todavía no han cobrado este hito, abónalo al
    // cargar el guardado. Si ya se cobró tras el primer partido, solo se corrige
    // la fecha del comunicado a 1 de julio, sin duplicar el ingreso.
    save = grantEuropeanParticipationAtSeasonStart(save);

    // Antes de que el motor de mercado tome decisiones síncronas, hidrata las
    // academias IA guardadas para esta carrera. Así no se regenera una cantera
    // antigua ni se pierden partidos/minutos al continuar una partida.
    const activeSaveId = id ?? window.localStorage.getItem("fcsim:save:current");
    if (activeSaveId) {
      try {
        const { hydrateAcademyAiRuntimeForSave } =
          await import("@/lib/academy/academyAiMatchdayRunner");
        await hydrateAcademyAiRuntimeForSave(
          activeSaveId,
          save.playersStoreState?.currentDate ?? "2026-08-01",
          save.myTeamId,
        );
      } catch (error) {
        console.warn("No se pudieron restaurar las academias de la IA al continuar:", error);
      }
    }

    // Sincronizar el sistema antiguo (clave única) con la partida cargada
    saveSave(save);

    navigate({ to: "/season" });
  }

  function handleDeleteGame() {
    setHasSave(loadAllSaves().length > 0);
  }

  const loaderTeam = loaderTeamId ? teamById(loaderTeamId) : null;

  return (
    <div className="min-h-screen overflow-hidden relative">
      <div
        className="global-bg-aaa"
        style={{
          background: selectedTeamColor
            ? `radial-gradient(circle at 50% 50%, ${selectedTeamColor}22 0%, #050505 70%)`
            : undefined,
        }}
      />

      {/* Sonido ambiente */}
      <SoundAmbient />

      {/* Transición entre Hero y Wizard */}
      {!showWizard ? (
        <div className="animate-fade-in">
          <HeroAAA
            savedGamesCount={mounted ? savedGames.length : 0}
            loading={loading}
            onLoadGame={() => {
              try {
                setSavedGamesOpen(true);
              } catch (error) {
                console.error("No se pudo abrir el gestor de partidas:", error);
              }
            }}
            onNewGame={() => {
              try {
                // Una nueva carrera siempre empieza desde cero: no heredamos
                // el paso del asistente de una carrera anterior.
                localStorage.removeItem("dynasty:wizard");
              } catch (error) {
                console.warn("No se pudo limpiar el estado del asistente:", error);
              }
              setShowWizard(true);
            }}
          />
        </div>
      ) : (
        <div className="animate-slide-in">
          <div className="mx-auto w-full max-w-xl px-4 pt-6">
            <label htmlFor="manager-name-new" className="text-sm font-black tracking-tight">
              Tu nombre de mánager{" "}
              <span className="font-semibold text-muted-foreground">(opcional)</span>
            </label>
            <input
              id="manager-name-new"
              type="text"
              value={managerName}
              maxLength={40}
              autoComplete="name"
              placeholder="Ej.: Álvaro"
              onChange={(event) => setManagerName(event.target.value)}
              className="mt-2 min-h-11 w-full rounded-md border border-input bg-background/70 px-3 py-2.5 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            />
            <p className="mt-1.5 text-xs text-muted-foreground">
              Se guarda en tu nueva partida y te acompañará durante toda la carrera.
            </p>
          </div>
          <Suspense fallback={null}>
            <MainMenuWizard
              onPickTeam={(id) => {
              const team = teamById(id, { teamLeagueOverrides: {} });
              setSelectedTeamColor(team?.color || null);
              setSelectedClub(id);
              setModalOpen(true);
            }}
              loading={loading}
            />
          </Suspense>
        </div>
      )}

      {modalOpen && (
        <Suspense fallback={null}>
          <ClubPreviewModal
            teamId={selectedClub}
            open={modalOpen}
            onOpenChange={setModalOpen}
            onStart={(id) => pickTeam(id)}
          />
        </Suspense>
      )}

      {/* Modal de partidas guardadas */}
      {savedGamesOpen && (
        <Suspense fallback={null}>
          <SavedGamesModal
            open={savedGamesOpen}
            onOpenChange={setSavedGamesOpen}
            onLoadGame={continueGame}
            onDeleteGame={handleDeleteGame}
          />
        </Suspense>
      )}

      {/* Loader temático */}
      {loading && <StadiumRevealLoader teamName={loaderTeam?.name} teamColor={loaderTeam?.color} />}
    </div>
  );
}

export const Route = createFileRoute("/")({
  component: Index,
});
