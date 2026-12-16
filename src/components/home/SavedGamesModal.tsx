import React from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Trash2,
  Play,
  Calendar,
  Trophy,
  AlertTriangle,
  Download,
  Upload,
  Pencil,
  Copy,
  Check,
  X,
  FileWarning,
} from "lucide-react";
import {
  downloadRawSaveJson,
  duplicateSavedGame,
  exportSaveToFile,
  importSaveFromText,
  inspectAndQuarantineSaveSlot,
  renameSavedGame,
  savedGameDisplayName,
  type SavedGameMetaWithName,
} from "@/lib/saveTransfer";
import {
  loadAllSaves,
  deleteSave,
  loadSaveByIdAsync,
  updateSaveLastPlayed,
  type SavedGameMeta,
} from "@/lib/savedGames";
import { LEAGUES } from "@/data/teams";
import { usePlayersStore } from "@/store/playersStore";

export default function SavedGamesModal({
  open,
  onOpenChange,
  onLoadGame,
  onDeleteGame,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onLoadGame: (save: any, id?: string) => void;
  onDeleteGame?: () => void;
}) {
  const [saves, setSaves] = React.useState<SavedGameMetaWithName[]>([]);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = React.useState(false);
  const [deleteTargetId, setDeleteTargetId] = React.useState<string | null>(null);
  const [renamingId, setRenamingId] = React.useState<string | null>(null);
  const [renameDraft, setRenameDraft] = React.useState("");
  // Ranuras detectadas corruptas al intentar cargarlas: siguen en la lista
  // con aviso y descarga del crudo, no desaparecen en silencio (fase J).
  const [corruptSaves, setCorruptSaves] = React.useState<Record<string, string>>({});
  const setMyTeam = usePlayersStore((s) => s.setMyTeam);
  const initPlayers = usePlayersStore((s) => s.init);
  const importInputRef = React.useRef<HTMLInputElement>(null);
  const [transferBusy, setTransferBusy] = React.useState(false);

  async function handleExportGame(save: SavedGameMeta) {
    setTransferBusy(true);
    try {
      const filename = await exportSaveToFile(save);
      toast.success(`Partida exportada: ${filename}`);
    } catch (error) {
      console.error("No se pudo exportar la partida:", error);
      toast.error(
        error instanceof Error ? error.message : "No se ha podido exportar esta partida.",
      );
    } finally {
      setTransferBusy(false);
    }
  }

  async function handleImportFile(file: File) {
    setTransferBusy(true);
    try {
      const result = await importSaveFromText(await file.text());
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setSaves(loadAllSaves());
      toast.success(
        `Partida importada: ${result.meta.teamName} · ${result.meta.season}. Cárgala cuando quieras; tu partida actual no se ha tocado.`,
      );
      for (const warning of result.warnings) toast.warning(warning);
    } catch (error) {
      console.error("No se pudo importar la partida:", error);
      toast.error("No se ha podido leer el archivo. Tu partida actual no se ha tocado.");
    } finally {
      setTransferBusy(false);
      if (importInputRef.current) importInputRef.current.value = "";
    }
  }

  React.useEffect(() => {
    if (open) {
      try {
        setSaves(loadAllSaves());
      } catch (error) {
        console.error("No se pudieron leer las partidas guardadas:", error);
        setSaves([]);
      }
    }
  }, [open]);

  async function handleLoadGame(id: string) {
    const save = await loadSaveByIdAsync(id);
    if (save) {
      updateSaveLastPlayed(id);
      onLoadGame(save, id);
      onOpenChange(false);
      return;
    }
    // Corrupta o ilegible: cuarentena del crudo + aviso visible. La
    // ranura sigue en la lista con descarga del JSON crudo (fase J).
    const { inspection, quarantineKey } = await inspectAndQuarantineSaveSlot(id);
    const reason = inspection.ok
      ? "No se ha podido recuperar del almacenamiento."
      : inspection.error;
    setCorruptSaves((previous) => ({ ...previous, [id]: reason }));
    toast.error(
      `Esta partida está dañada: ${reason} No se ha borrado nada` +
        (quarantineKey
          ? "; el archivo crudo quedó en cuarentena y puedes descargarlo desde la lista."
          : "."),
      { duration: 12000 },
    );
  }

  function startRename(save: SavedGameMetaWithName) {
    setRenamingId(save.id);
    setRenameDraft(savedGameDisplayName(save));
  }

  function confirmRename(id: string) {
    const renamed = renameSavedGame(id, renameDraft);
    setRenamingId(null);
    if (renamed) {
      setSaves(loadAllSaves() as SavedGameMetaWithName[]);
      toast.success(`Partida renombrada: ${savedGameDisplayName(renamed)}`);
    } else {
      toast.error("No se ha podido renombrar esta partida.");
    }
  }

  async function handleDuplicateGame(save: SavedGameMetaWithName) {
    setTransferBusy(true);
    try {
      const result = await duplicateSavedGame(save.id);
      if (!result.ok) {
        toast.error(result.error, { duration: 10000 });
        return;
      }
      setSaves(loadAllSaves() as SavedGameMetaWithName[]);
      toast.success(`Partida duplicada: ${savedGameDisplayName(result.meta)}`);
      for (const warning of result.warnings) toast.warning(warning);
    } catch (error) {
      console.error("No se pudo duplicar la partida:", error);
      toast.error("No se ha podido duplicar esta partida. La original está intacta.");
    } finally {
      setTransferBusy(false);
    }
  }

  async function handleDownloadRaw(save: SavedGameMetaWithName) {
    const ok = await downloadRawSaveJson(save);
    if (ok) toast.success("JSON crudo descargado. La ranura original sigue intacta.");
    else toast.error("No se ha encontrado el archivo crudo de esta partida.");
  }

  function handleDeleteGame(id: string) {
    setDeleteTargetId(id);
    setDeleteConfirmOpen(true);
  }

  async function confirmDeleteGame() {
    if (deleteTargetId) {
      await deleteSave(deleteTargetId);
      setSaves(loadAllSaves());
      onDeleteGame?.();
    }
    setDeleteTargetId(null);
    setDeleteConfirmOpen(false);
  }

  function formatDate(dateString: string): string {
    const date = new Date(dateString);
    return date.toLocaleDateString("es-ES", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl w-full p-0 overflow-hidden border-white/10 bg-gradient-to-br from-slate-950 via-black to-slate-950">
        <div className="p-6 md:p-8">
          <DialogHeader className="mb-5 text-left">
            <div className="flex items-center gap-3">
              <Trophy className="h-6 w-6 text-amber-400" />
              <div className="text-[11px] font-bold uppercase tracking-[0.3em] text-amber-300">
                Partidas guardadas
              </div>
            </div>
            <DialogTitle className="mt-2 text-2xl font-black text-white md:text-3xl">
              Tus carreras
            </DialogTitle>
            <DialogDescription className="text-sm text-white/55">
              Selecciona una partida para continuar o elimina las que ya no necesites.
            </DialogDescription>
            <div className="mt-3">
              <input
                ref={importInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                aria-label="Archivo JSON de partida exportada"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void handleImportFile(file);
                }}
              />
              <button
                type="button"
                disabled={transferBusy}
                onClick={() => importInputRef.current?.click()}
                className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-bold text-white/85 bg-white/[0.06] border border-white/10 hover:bg-white/[0.1] disabled:opacity-50 transition"
              >
                <Upload className="h-4 w-4" />
                Importar partida (JSON)
              </button>
              <p className="mt-1.5 text-[11px] text-white/45">
                Se añade como una carrera nueva; nunca sustituye a la que estás jugando.
              </p>
            </div>
          </DialogHeader>

          {saves.length === 0 ? (
            <div className="rounded-xl p-8 border border-white/10 bg-white/[0.03] text-center">
              <Trophy className="h-12 w-12 text-white/20 mx-auto mb-4" />
              <div className="text-white/70 mb-2">No tienes partidas guardadas</div>
              <div className="text-sm text-white/50">Inicia una nueva carrera para comenzar</div>
            </div>
          ) : (
            <div className="space-y-3 max-h-[400px] overflow-y-auto">
              {saves.map((save) => (
                <div
                  key={save.id}
                  className="p-4 rounded-xl border border-white/10 bg-white/[0.04] hover:border-primary/50 transition group"
                  style={{
                    background: `linear-gradient(135deg, ${save.teamColor}15, transparent 60%)`,
                    borderColor: `${save.teamColor}30`,
                  }}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <div
                          className="w-3 h-3 rounded-full shrink-0"
                          style={{ background: save.teamColor }}
                        />
                        {renamingId === save.id ? (
                          <div className="flex items-center gap-1.5 flex-1 min-w-0">
                            <input
                              value={renameDraft}
                              onChange={(event) => setRenameDraft(event.target.value)}
                              onKeyDown={(event) => {
                                if (event.key === "Enter") confirmRename(save.id);
                                if (event.key === "Escape") setRenamingId(null);
                              }}
                              maxLength={60}
                              autoFocus
                              aria-label="Nombre de la partida"
                              className="flex-1 min-w-0 rounded-md bg-white/10 border border-white/20 px-2 py-1 text-sm font-bold text-white outline-none focus:border-amber-300"
                            />
                            <button
                              type="button"
                              onClick={() => confirmRename(save.id)}
                              className="p-1.5 rounded-md text-emerald-300 hover:bg-emerald-500/15 transition"
                              title="Guardar nombre"
                              aria-label="Guardar nombre"
                            >
                              <Check className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setRenamingId(null)}
                              className="p-1.5 rounded-md text-white/50 hover:bg-white/10 transition"
                              title="Cancelar"
                              aria-label="Cancelar renombrado"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </div>
                        ) : (
                          <div className="text-lg font-black text-white truncate">
                            {savedGameDisplayName(save)}
                          </div>
                        )}
                      </div>
                      <div className="text-xs text-white/60 mb-2">
                        {save.name?.trim() ? `${save.teamName} · ` : ""}
                        {LEAGUES[save.league]?.name ?? save.league} · {save.season}
                      </div>
                      {corruptSaves[save.id] && (
                        <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-red-400/40 bg-red-500/10 px-2.5 py-2 text-[11px] text-red-200">
                          <FileWarning className="h-4 w-4 shrink-0" />
                          <span className="flex-1 min-w-[160px]">
                            Partida dañada: {corruptSaves[save.id]} No se ha borrado; el crudo está
                            en cuarentena.
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleDownloadRaw(save)}
                            className="rounded-md border border-red-300/50 px-2 py-1 font-bold text-red-100 hover:bg-red-500/20 transition"
                          >
                            Descargar JSON crudo
                          </button>
                        </div>
                      )}
                      <div className="flex items-center gap-4 text-[11px] text-white/50">
                        <div className="flex items-center gap-1">
                          <Calendar className="h-3 w-3" />
                          Creado: {formatDate(save.createdAt)}
                        </div>
                        <div className="flex items-center gap-1">
                          <Play className="h-3 w-3" />
                          Jugado: {formatDate(save.lastPlayed)}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleLoadGame(save.id)}
                        className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-bold text-white bg-gradient-to-r from-primary to-primary/80 hover:brightness-125 transition"
                        style={{
                          background: `linear-gradient(90deg, ${save.teamColor}, ${save.teamColor}cc)`,
                        }}
                      >
                        <Play className="h-4 w-4 fill-white" />
                        Cargar
                      </button>
                      <button
                        type="button"
                        onClick={() => startRename(save)}
                        className="p-2 rounded-lg text-white/50 hover:text-white hover:bg-white/10 transition"
                        title="Renombrar partida"
                        aria-label={`Renombrar partida de ${save.teamName}`}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        disabled={transferBusy}
                        onClick={() => void handleDuplicateGame(save)}
                        className="p-2 rounded-lg text-white/50 hover:text-emerald-300 hover:bg-emerald-500/10 disabled:opacity-50 transition"
                        title="Duplicar partida"
                        aria-label={`Duplicar partida de ${save.teamName}`}
                      >
                        <Copy className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        disabled={transferBusy}
                        onClick={() => void handleExportGame(save)}
                        className="p-2 rounded-lg text-white/50 hover:text-amber-300 hover:bg-amber-500/10 disabled:opacity-50 transition"
                        title="Exportar partida (JSON)"
                        aria-label={`Exportar partida de ${save.teamName}`}
                      >
                        <Download className="h-4 w-4" />
                      </button>
                      <button
                        onClick={() => handleDeleteGame(save.id)}
                        className="p-2 rounded-lg text-white/50 hover:text-red-400 hover:bg-red-500/10 transition"
                        title="Eliminar partida"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </DialogContent>

      {/* Delete confirmation dialog */}
      <AlertDialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <AlertDialogContent className="glass-dark border-red-500/20">
          <AlertDialogHeader>
            <div className="flex items-center gap-3 mb-2">
              <div className="w-12 h-12 rounded-full bg-red-500/10 border border-red-500/30 flex items-center justify-center">
                <AlertTriangle className="h-6 w-6 text-red-400" />
              </div>
              <AlertDialogTitle className="text-2xl font-black text-white">
                Eliminar partida
              </AlertDialogTitle>
            </div>
            <AlertDialogDescription className="text-white/70 text-base">
              ¿Estás seguro de que quieres eliminar esta partida guardada? Esta acción no se puede
              deshacer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-3">
            <AlertDialogCancel className="glass border-white/10 text-white hover:bg-white/5">
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDeleteGame}
              className="bg-gradient-to-r from-red-600 to-red-500 hover:from-red-500 hover:to-red-400 text-white font-bold border border-red-400/30"
            >
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
