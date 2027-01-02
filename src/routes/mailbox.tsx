import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { loadSave, saveSaveWithRetry, type SaveGame } from "@/lib/store";
import { usePlayersStore } from "@/store/playersStore";
import { NewsCenter } from "@/components/news/NewsCenter";
import { PlayersLoading } from "@/components/PlayersLoading";

/** Buzón: club, mercado y noticias en una sola bandeja (NewsCenter). */
export const Route = createFileRoute("/mailbox")({ component: MailboxPage });

function MailboxPage() {
  const navigate = useNavigate();
  const currentDate = usePlayersStore((state) => state.currentDate);
  const [save, setSave] = useState<SaveGame | null>(null);

  useEffect(() => {
    // Sin partida, la raíz ya muestra su aviso (NoSaveState). Al avanzar el
    // día hay que releerla: llegan mensajes y la copia anterior caduca.
    const loaded = loadSave();
    if (loaded) setSave(loaded);
  }, [currentDate]);

  if (!save) return <PlayersLoading message="Abriendo el buzón…" />;
  return (
    <NewsCenter
      save={save}
      onPersistSave={(next) => {
        // Solo cambia lo leído: el resto sale de la partida más reciente.
        const latest: SaveGame = {
          ...(loadSave() ?? next),
          seasonNotifications: next.seasonNotifications,
          news: next.news,
        };
        if (saveSaveWithRetry(latest)) setSave(latest);
      }}
      onNavigate={(to, search) => {
        void navigate({ to: to as never, search: search as never });
      }}
    />
  );
}
