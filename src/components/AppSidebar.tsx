import { Link, useRouterState } from "@tanstack/react-router";
import {
  Home,
  Trophy,
  Users,
  ClipboardList,
  Activity,
  BarChart3,
  Repeat,
  Radar,
  Calendar,
  CalendarDays,
  Globe,
  Shield,
  ChevronRight,
  Award,
  Swords,
  MessageCircle,
  Inbox,
  GraduationCap,
  History,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarHeader,
  SidebarFooter,
  useSidebar,
} from "@/components/ui/sidebar";
import { loadSave } from "@/lib/store";
import { loadAllSaves, loadSaveById } from "@/lib/savedGames";
import { teamById, LEAGUES } from "@/data/teams";
import { TeamLogo } from "@/components/TeamLogo";
import { useAcademyStore } from "@/lib/academy/academyStore";
import { useNotificationsStore } from "@/store/notificationsStore";
import { usePlayersStore } from "@/store/playersStore";
import { markScoutingNotificationsSeen, hasScoutingNotifications } from "@/lib/transfers/Scouting";
import {
  hasYouthScoutingNotifications,
  markYouthScoutingNotificationsSeen,
} from "@/lib/transfers/YouthScouting";
import { useEffect, useState } from "react";

type Item = { title: string; url: string; icon: React.ComponentType<{ className?: string }> };

// Mercado vive en Principal (acceso directo, fase J): antes estaba
// escondido al final de «Mundo» pese a ser de uso diario en ventana.
const PRINCIPAL: Item[] = [
  { title: "Central", url: "/season", icon: Calendar },
  { title: "Calendario", url: "/calendar", icon: CalendarDays },
  { title: "Mercado", url: "/transfers", icon: Repeat },
];

const MI_EQUIPO: Item[] = [
  { title: "Plantilla", url: "/squad", icon: Users },
  { title: "Cantera", url: "/cantera", icon: GraduationCap },
  { title: "Ojeador", url: "/scouting", icon: Radar },
  { title: "Dirección de equipo", url: "/lineup", icon: ClipboardList },
  { title: "Chat", url: "/chat", icon: MessageCircle },
  { title: "Buzón", url: "/mailbox", icon: Inbox },
  { title: "Lesiones", url: "/injuries", icon: Activity },
  { title: "Estadísticas de equipo", url: "/team-stats", icon: BarChart3 },
];

const COMPETICIONES: Item[] = [
  { title: "Jornadas", url: "/fixtures", icon: Swords },
  { title: "Liga", url: "/standings", icon: Trophy },
  { title: "Copa", url: "/cup", icon: Shield },
  { title: "Champions League", url: "/ucl", icon: Award },
  { title: "Europa League", url: "/europa-league", icon: Award },
  { title: "Conference League", url: "/conference-league", icon: Award },
  { title: "Copa Libertadores", url: "/libertadores", icon: Trophy },
  { title: "Copa Sudamericana", url: "/sudamericana", icon: Trophy },
  { title: "AFC Champions League", url: "/afc", icon: Trophy },
  { title: "Supercopas", url: "/supercopas", icon: Trophy },
  { title: "Concacaf Champions Cup", url: "/concacaf", icon: Trophy },
  { title: "Intercontinental", url: "/intercontinental", icon: Globe },
];

const MUNDO: Item[] = [
  { title: "Centro de Clubes", url: "/teams", icon: Globe },
  { title: "Rankings", url: "/scorers", icon: Award },
  { title: "Premios", url: "/awards", icon: Trophy },
  { title: "Historia y palmarés", url: "/history", icon: History },
];

export function AppSidebar() {
  const { state } = useSidebar();
  const collapsed = state === "collapsed";
  const pathname = useRouterState({ select: (r) => r.location.pathname });
  const [teamName, setTeamName] = useState<string | null>(null);
  const [teamLeagueName, setTeamLeagueName] = useState<string>("");
  const [season, setSeason] = useState<string>("");
  const [hasSave, setHasSave] = useState(false);
  const ensureAcademyClub = useAcademyStore((state) => state.ensureClub);

  useEffect(() => {
    // Verificar si estamos en la página principal
    const isHomePage = pathname === "/";

    if (isHomePage) {
      // En la página principal, bloquear todo
      setTeamName(null);
      setTeamLeagueName("");
      setSeason("");
      setHasSave(false);
    } else {
      // En otras rutas, permitir navegación
      const s = loadSave();
      if (s) {
        const activeTeam = teamById(s.myTeamId);
        setTeamName(activeTeam.name);
        setTeamLeagueName(LEAGUES[String(activeTeam.league)]?.name ?? String(activeTeam.league));
        setSeason(s.season);
        setHasSave(true);
      } else {
        setTeamName(null);
        setTeamLeagueName("");
        setSeason("");
        setHasSave(false);
      }
    }
  }, [pathname]); // Ejecutar cuando cambia el pathname

  const marketNotificationTotal = useNotificationsStore((s) => s.counts.deals + s.counts.offers);
  const markAllMarketNotificationsRead = useNotificationsStore((s) => s.markAllRead);
  const chatNotificationCount = useNotificationsStore((s) => s.counts.mailbox);
  const markChatRead = useNotificationsStore((s) => s.markMailboxRead);
  const [seasonInboxUnreadCount, setSeasonInboxUnreadCount] = useState(0);
  // Aviso de prensa pendiente; nunca despido ni ofertas de otro club.
  const [clubLifeAlert, setClubLifeAlert] = useState<string | null>(null);
  const currentDate = usePlayersStore((s) => s.currentDate);
  // Avisa tanto de los informes del ojeador estándar como de los de cantera.
  const scoutingHasNotifications =
    hasScoutingNotifications(currentDate) || hasYouthScoutingNotifications(currentDate);
  useEffect(() => {
    const save = loadSave();
    if (!save || pathname === "/") return;
    void ensureAcademyClub(
      save.myTeamId,
      Number(String(save.season).slice(0, 4)) || 2026,
      currentDate,
    );
  }, [currentDate, ensureAcademyClub, pathname]);
  // Mientras estás dentro del mercado, cualquier novedad se considera vista.
  // Así no aparece ningún punto al pasar días dentro de la propia sección.
  useEffect(() => {
    if (pathname === "/transfers" && marketNotificationTotal > 0) {
      markAllMarketNotificationsRead();
    }
  }, [pathname, marketNotificationTotal, markAllMarketNotificationsRead]);

  // Entrar o permanecer en Ojeador consume las novedades visibles hasta ese
  // momento (cambio de catálogo o informes que ya estén listos).
  useEffect(() => {
    if (pathname === "/scouting") {
      markScoutingNotificationsSeen(currentDate);
      markYouthScoutingNotificationsSeen(currentDate);
    }
    if (pathname === "/chat" && chatNotificationCount > 0) {
      markChatRead();
    }
  }, [pathname, currentDate, chatNotificationCount, markChatRead]);

  useEffect(() => {
    const refreshSeasonInboxCount = () => {
      const activeSave = loadSave();
      setSeasonInboxUnreadCount(
        (activeSave?.seasonNotifications ?? []).filter((item) => !item.read).length,
      );
      const clubLife = activeSave?.clubLife;
      setClubLifeAlert(clubLife?.pressPending ? "La prensa espera tu respuesta" : null);
    };
    refreshSeasonInboxCount();
    window.addEventListener("career-season-notifications-updated", refreshSeasonInboxCount);
    return () =>
      window.removeEventListener("career-season-notifications-updated", refreshSeasonInboxCount);
  }, [pathname, currentDate]);

  const isActive = (url: string) => pathname === url;

  return (
    <Sidebar collapsible="icon" className="border-r border-border/60">
      <SidebarHeader className="border-b border-border/60 px-4 py-4">
        <Link
          to="/"
          className="flex items-center gap-2 group rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          aria-label="Modo Carrera — ir al inicio"
        >
          <div className="w-8 h-8 rounded-md brand-mark-gold grid place-items-center shrink-0">
            <span className="font-black text-sm">MC</span>
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <div className="font-black tracking-tight leading-none">
                Modo <span className="text-gold">Carrera</span>
              </div>
              {hasSave && teamName && (
                <div className="mt-1 flex min-w-0 items-center gap-1.5 text-[0.65rem] text-muted-foreground">
                  <TeamLogo
                    teamName={teamName}
                    leagueName={teamLeagueName}
                    size={15}
                    className="shrink-0"
                  />
                  <span className="min-w-0 truncate">{teamName}</span>
                </div>
              )}
            </div>
          )}
        </Link>
      </SidebarHeader>

      <SidebarContent>
        {hasSave ? (
          <>
            <NavGroup
              label="Principal"
              items={PRINCIPAL}
              collapsed={collapsed}
              isActive={isActive}
              badges={{
                "/transfers": pathname !== "/transfers" && marketNotificationTotal > 0,
              }}
            />
            <NavGroup
              label="Mi equipo"
              items={MI_EQUIPO}
              collapsed={collapsed}
              isActive={isActive}
              badges={{
                "/scouting": pathname !== "/scouting" && scoutingHasNotifications,
                "/chat": pathname !== "/chat" && chatNotificationCount > 0,
                "/mailbox": pathname !== "/mailbox" && seasonInboxUnreadCount > 0,
                "/season": pathname !== "/season" && clubLifeAlert !== null,
              }}
              badgeCounts={{
                "/chat": chatNotificationCount,
                "/mailbox": seasonInboxUnreadCount,
              }}
            />
            <NavGroup
              label="Competiciones"
              items={COMPETICIONES}
              collapsed={collapsed}
              isActive={isActive}
            />
            <NavGroup label="Mundo" items={MUNDO} collapsed={collapsed} isActive={isActive} />
          </>
        ) : (
          <div className="px-4 py-8 text-center text-sm text-muted-foreground">
            <p>Carga o inicia una carrera para acceder a las opciones</p>
            <div className="mt-4 flex flex-col gap-2">
              <Link
                to="/"
                className="rounded-md bg-primary px-4 py-2.5 font-bold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                Crear o continuar
              </Link>
            </div>
          </div>
        )}
      </SidebarContent>

      {hasSave && (
        <SidebarFooter className="border-t border-border/60 px-4 py-3">
          {!collapsed && clubLifeAlert && pathname !== "/season" && (
            <Link
              to="/season"
              className="mb-2 block rounded-md border border-amber-400/40 bg-amber-500/10 px-2.5 py-2 text-xs font-bold text-amber-200 transition-colors hover:bg-amber-500/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {clubLifeAlert} · Central
            </Link>
          )}
          {!collapsed && season && (
            <div className="mb-2">
              <div className="text-[0.65rem] uppercase tracking-wider text-muted-foreground">
                Temporada
              </div>
              <div className="text-sm font-bold scoreline">{season}</div>
            </div>
          )}
        </SidebarFooter>
      )}
    </Sidebar>
  );
}

/** Punto amarillo de novedades. No muestra cantidades. */
function NotificationDots({
  hasNotification,
  compact = false,
  label = "Nueva notificación",
  count,
}: {
  hasNotification: boolean;
  compact?: boolean;
  label?: string;
  count?: number;
}) {
  if (!hasNotification) return null;
  return (
    <span
      title={label}
      aria-label={count ? `${label}: ${count}` : label}
      className={
        count
          ? "inline-flex min-w-5 items-center justify-center rounded-full bg-yellow-400 px-1.5 py-0.5 text-[0.55rem] font-black text-black"
          : compact
            ? "inline-block h-2 w-2 rounded-full bg-yellow-400 ring-2 ring-yellow-400/20"
            : "inline-block h-2.5 w-2.5 rounded-full bg-yellow-400 ring-2 ring-yellow-400/20"
      }
    >
      {count ? count : null}
    </span>
  );
}

function NavGroup({
  label,
  items,
  collapsed,
  isActive,
  badges,
  badgeCounts,
}: {
  label: string;
  items: Item[];
  collapsed: boolean;
  isActive: (url: string) => boolean;
  badges?: Record<string, boolean>;
  badgeCounts?: Record<string, number>;
}) {
  return (
    <SidebarGroup>
      {!collapsed && <SidebarGroupLabel>{label}</SidebarGroupLabel>}
      <SidebarGroupContent>
        <SidebarMenu>
          {items.map((item) => (
            <SidebarMenuItem key={item.url}>
              <SidebarMenuButton asChild isActive={isActive(item.url)}>
                <Link
                  to={item.url}
                  aria-current={isActive(item.url) ? "page" : undefined}
                  aria-label={collapsed ? item.title : undefined}
                  className="flex items-center gap-2 group relative rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <item.icon className="h-4 w-4 shrink-0" />
                  {collapsed ? (
                    badges?.[item.url] && (
                      <span className="absolute -top-1 right-0">
                        <NotificationDots
                          hasNotification
                          compact
                          label={`Novedades en ${item.title}`}
                          count={badgeCounts?.[item.url]}
                        />
                      </span>
                    )
                  ) : (
                    <>
                      <span className="flex-1">{item.title}</span>
                      {badges?.[item.url] && (
                        <NotificationDots
                          hasNotification
                          label={`Novedades en ${item.title}`}
                          count={badgeCounts?.[item.url]}
                        />
                      )}
                      <ChevronRight className="h-3 w-3 opacity-0 group-hover:opacity-50 transition" />
                    </>
                  )}
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}
