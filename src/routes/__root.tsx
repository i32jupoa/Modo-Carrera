import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";

import appCss from "../styles.css?url";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/AppSidebar";
import { GameDayBar } from "@/components/GameDayBar";
import { GameAmbient } from "@/components/GameAmbient";
import { MatchDayModal } from "@/components/MatchDayModal";
import { usePlayersReady } from "@/components/PlayersLoading";
import { MarketClock } from "@/hooks/useMarketClock";
import { MarketNotifier } from "@/components/MarketNotifier";
import { Toaster } from "@/components/ui/sonner";
import { TransferCeremonyHost } from "@/components/market/TransferCeremony";
import { useEffect, useState } from "react";
import { cleanupOrphanedStorage } from "@/lib/safeStorage";
import { cleanupOrphanedSaveSlots, initSaveStorage } from "@/lib/saveStorage";
import { migrateAllMarketDataFromLocalStorage } from "@/lib/transfers/Persistence";
import { NoSaveState } from "@/components/NoSaveState";
import { loadSave } from "@/lib/store";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Página no encontrada</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          La página que buscas no existe o se ha movido. Vuelve a la Central y sigue tu carrera.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Volver al inicio
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  console.error("[RouteError]", {
    name: (error as any)?.name,
    message: (error as any)?.message,
    stack: (error as any)?.stack,
    cause: (error as any)?.cause,
    raw: error,
  });
  const router = useRouter();

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Esta página no ha cargado
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Algo ha fallado por nuestra parte. Prueba a reintentarlo o vuelve al inicio; tu partida
          guardada no se toca.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Reintentar
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Volver al inicio
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Modo Carrera — Simulador de fútbol" },
      {
        name: "description",
        content:
          "Dirige tu club en 47 ligas de todo el mundo: plantilla, mercado, copas continentales y temporadas completas con ratings reales.",
      },
      { name: "author", content: "Modo Carrera" },
      { property: "og:title", content: "Modo Carrera — Simulador de fútbol" },
      {
        property: "og:description",
        content:
          "Elige tu equipo entre 47 ligas, vive cada partido y conquista tu liga y tu continente.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:site", content: "@Lovable" },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,700;12..96,800&family=Manrope:wght@400;500;600;700;800&family=Space+Grotesk:wght@400;500;600;700&display=swap",
      },
      { rel: "stylesheet", href: appCss },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const currentPath = useRouterState({ select: (router) => router.location.pathname });
  const immersiveMatch = currentPath === "/match";

  return (
    <QueryClientProvider client={queryClient}>
      <AppShell />
      <Toaster position="bottom-right" richColors closeButton />
      {currentPath !== "/" && <MarketClock />}
      {!immersiveMatch && <MatchDayModal />}
    </QueryClientProvider>
  );
}

function AppShell() {
  const currentPath = useRouterState({ select: (router) => router.location.pathname });
  // Carga rápida (2026-12-30): el menú no necesita el catálogo completo
  // (28 MB); se carga al entrar a jugar o al abrir la previa de un club.
  usePlayersReady(currentPath !== "/");
  const immersiveMatch = currentPath === "/match";
  const isHomePage = currentPath === "/";

  // IndexedDB se inicializa en segundo plano. El juego NO debe bloquear el
  // render esperando a IndexedDB: loadSave() dispone de `localStorage` como
  // respaldo inmediato y el espejo de IndexedDB se sincroniza cuando termina
  // la inicialización. Esto evita quedar atrapado indefinidamente en
  // "Cargando tu partida…" por una base de datos bloqueada o corrupta.
  useEffect(() => {
    void initSaveStorage().then(async () => {
      // If a season transition was interrupted by a reload/closed tab, restore
      // the full checkpoint before orphan cleanup or market hydration runs.
      try {
        const { recoverInterruptedSeasonTransition } = await import("@/lib/season/seasonRollover");
        await recoverInterruptedSeasonTransition();
      } catch (error) {
        console.error("No se pudo recuperar la transición de temporada pendiente:", error);
      }
      cleanupOrphanedSaveSlots();
    });
  }, []);

  // Al cerrar o esconder la pestaña, flush completo del guardado: la
  // última acción puede estar aún diferida por timer/idle y no solo en la
  // cola de IndexedDB (fase H/J).
  useEffect(() => {
    let uninstall: (() => void) | undefined;
    let cancelled = false;
    void import("@/lib/store").then(({ installSaveFlushOnHide }) => {
      if (!cancelled) uninstall = installSaveFlushOnHide();
    });
    return () => {
      cancelled = true;
      uninstall?.();
    };
  }, []);

  // Libera al arrancar cualquier resto de partidas ya borradas (mercado,
  // notificaciones, ranuras de guardado huérfanas). Es basura segura de
  // quitar y hacerlo aquí, una vez por sesión, evita llegar sin margen a la
  // cuota de almacenamiento en mitad de una jornada.
  useEffect(() => {
    cleanupOrphanedStorage();
    // Traslada a IndexedDB cualquier mercado (rumores, negociaciones,
    // historial de traspasos) que todavía viviera en `localStorage` de una
    // versión anterior del juego. Es justo lo que llenaba la cuota y
    // provocaba el aviso de "almacenamiento lleno" al volver de un partido;
    // se ejecuta una única vez por partida guardada y no bloquea nada.
    void migrateAllMarketDataFromLocalStorage();
  }, []);

  // Estado sin partida consistente en todas las rutas. La comprobación va
  // en efecto (tras montar) para no romper la hidratación: hasta entonces
  // cada ruta pinta su estado de carga breve, y al montar se sustituye por
  // NoSaveState si no hay carrera activa. Solo Inicio queda fuera.
  const [noSave, setNoSave] = useState(false);

  useEffect(() => {
    document.documentElement.classList.remove("text-size-large");
    setNoSave(!loadSave() && currentPath !== "/");
  }, [currentPath]);

  return (
    <SidebarProvider>
      <a href="#contenido-principal" className="skip-link">
        Saltar al contenido principal
      </a>
      <GameAmbient />
      <div
        className={`game-shell min-h-screen flex w-full ${immersiveMatch ? "match-immersive" : ""}`}
      >
        {!immersiveMatch && !isHomePage && <MarketNotifier />}
        {/* Presentación de fichajes y despedida de jugadores vendidos */}
        {!immersiveMatch && !isHomePage && <TransferCeremonyHost />}
        {!immersiveMatch && !isHomePage && <AppSidebar />}
        <div className="flex-1 flex flex-col min-w-0">
          {!immersiveMatch && !isHomePage && (
            <header className="h-12 flex items-center gap-3 game-topbar sticky top-0 z-40 px-3">
              <SidebarTrigger />
              <GameDayBar />
            </header>
          )}
          <main id="contenido-principal" tabIndex={-1} className="flex-1 min-w-0 outline-none">
            {noSave ? <NoSaveState /> : <Outlet />}
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}
