import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Bell } from "lucide-react";
import { loadSave, saveSaveWithRetry, type SaveGame } from "@/lib/store";
import { NewsCenter } from "@/components/news/NewsCenter";

/**
 * /mailbox es ahora el centro de novedades unificado (Fase J, P1-11):
 * buzón + mercado/chat + noticias en una vista (NewsCenter). La ruta se
 * conserva para no romper enlaces ni badges existentes.
 */
export const Route = createFileRoute("/mailbox")({ component: NewsCenterPage });

function NewsCenterPage() {
  const navigate = useNavigate();
  const [save, setSave] = useState<SaveGame | null>(() => loadSave());

  if (!save) {
    return (
      <div className="mx-auto max-w-3xl p-4 md:p-6">
        <section className="rounded-2xl border border-border/60 bg-card/60 p-8 text-center">
          <Bell className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden="true" />
          <h1 className="mt-3 text-xl font-black">Novedades</h1>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
            No hay una partida cargada: crea una carrera nueva o continúa la tuya para ver el buzón,
            el mercado y las noticias de tu club.
          </p>
          <a
            href="/"
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-black text-primary-foreground transition hover:brightness-110"
          >
            Crear o continuar partida
          </a>
        </section>
      </div>
    );
  }

  return (
    <NewsCenter
      save={save}
      onPersistSave={(nextSave) => {
        if (!saveSaveWithRetry(nextSave)) return;
        setSave(nextSave);
      }}
      onNavigate={(to, search) => {
        void navigate({ to: to as never, search: search as never });
      }}
    />
  );
}
