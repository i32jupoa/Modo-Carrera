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
import {
  cleanupOrphanedSaveSlots,
  flushSaveStorage,
  initSaveStorage,
} from "@/lib/saveStorage";
import { migrateAllMarketDataFromLocalStorage } from "@/lib/transfers/Persistence";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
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
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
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
      { title: "FC SIM — Simulador de fútbol realista" },
      {
        name: "description",
        content:
          "Simula temporadas completas en las 5 grandes ligas europeas con ratings reales de equipos y plantillas.",
      },
      { name: "author", content: "FC SIM" },
      { property: "og:title", content: "FC SIM — Simulador de fútbol" },
      {
        property: "og:description",
        content: "Elige tu equipo, vive cada partido y conquista la liga.",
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
        href: "https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&display=swap",
      },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,700;12..96,800&family=Manrope:wght@400;500;600;700;800&display=swap",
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
    <html lang="en">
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
      <MarketClock />
      {!immersiveMatch && <MatchDayModal />}
    </QueryClientProvider>
  );
}

function AppShell() {
  usePlayersReady();
  const currentPath = useRouterState({ select: (router) => router.location.pathname });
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

  // Al cerrar o esconder la pestaña, asegura que la última jornada jugada
  // acabe de escribirse en disco.
  useEffect(() => {
    const flush = () => {
      void flushSaveStorage();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", flush);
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

  return (
    <SidebarProvider>
      <GameAmbient />
      <div className={`game-shell min-h-screen flex w-full ${immersiveMatch ? "match-immersive" : ""}`}>
        {!immersiveMatch && <MarketNotifier />}
        {/* Presentación de fichajes y despedida de jugadores vendidos */}
        {!immersiveMatch && <TransferCeremonyHost />}
        {!immersiveMatch && !isHomePage && <AppSidebar />}
        <div className="flex-1 flex flex-col min-w-0">
          {!immersiveMatch && !isHomePage && <header className="h-12 flex items-center gap-3 game-topbar sticky top-0 z-40 px-3">
            <SidebarTrigger />
            <GameDayBar />
          </header>}
          <main className="flex-1 min-w-0">
            <Outlet />
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}
