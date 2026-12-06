import type { ReactNode } from "react";
import type { FcPlayer } from "@/store/playersStore";
import type { ClubAcademyState } from "@/lib/academy/academyTypes";
import type { SquadReport } from "@/lib/transfers/types";
import type { AcademyRow } from "./academyUtils";
import {
  IdealXICard,
  IntakeCard,
  LegacyCard,
  LoanReportsCard,
  MentorsCard,
  NeedsCard,
  StaffCard,
} from "./AcademySidebar";

export type AcademyTab = "roster" | "staff" | "needs" | "mentors" | "xi" | "intake" | "loans";

/**
 * Cantera en una sola zona con pestañas arriba: la primera es la lista de
 * canteranos (con su barra de filtros) y el resto son las herramientas de la
 * academia. Nada queda en una columna aparte.
 */
export function AcademyTabs({
  tab,
  onTab,
  roster,
  rows,
  academy,
  squad,
  report,
  facilityLevel,
  coachLevel,
  coachSpecialty,
  onOpen,
  onUpgrade,
  onAssignMentor,
}: {
  tab: AcademyTab;
  onTab: (tab: AcademyTab) => void;
  /** Contenido de la pestaña "Canteranos": barra de filtros y lista. */
  roster: ReactNode;
  rows: AcademyRow[];
  academy: ClubAcademyState | undefined;
  squad: FcPlayer[];
  report: SquadReport | null;
  facilityLevel: number;
  coachLevel: number;
  coachSpecialty: string;
  onOpen: (id: number) => void;
  onUpgrade: (type: "facility" | "coach") => void;
  onAssignMentor: (playerId: number, mentorId: number | null) => Promise<void>;
}) {
  const loans = rows.filter(
    (r) => r.status === "loaned" && (r.p.loanReports?.length ?? 0) > 0,
  ).length;
  const mentored = rows.filter((r) => r.mentorId).length;

  const tabs: { key: AcademyTab; label: string; count?: number }[] = [
    { key: "roster", label: "Canteranos", count: rows.length },
    { key: "staff", label: "Academia" },
    { key: "needs", label: "Necesidades" },
    { key: "mentors", label: "Mentores", count: mentored },
    { key: "xi", label: "Once ideal" },
    { key: "intake", label: "Hornada" },
    ...(loans > 0 ? [{ key: "loans" as const, label: "Cesiones", count: loans }] : []),
  ];

  // Si desaparece la pestaña activa (p. ej. se acaban las cesiones) se vuelve a la lista.
  const active: AcademyTab = tabs.some((t) => t.key === tab) ? tab : "roster";

  let panel: ReactNode;
  switch (active) {
    case "roster":
      panel = roster;
      break;
    case "staff":
      panel = (
        <StaffCard
          facilityLevel={facilityLevel}
          coachLevel={coachLevel}
          coachSpecialty={coachSpecialty}
          onUpgrade={onUpgrade}
        />
      );
      break;
    case "needs":
      panel = <NeedsCard report={report} rows={rows} onOpen={onOpen} />;
      break;
    case "mentors":
      panel = <MentorsCard rows={rows} squad={squad} onAssign={onAssignMentor} />;
      break;
    case "xi":
      panel = <IdealXICard rows={rows} onOpen={onOpen} />;
      break;
    case "intake":
      panel = (
        <div className="cn-tabs__pair">
          <IntakeCard rows={rows} academy={academy} onOpen={onOpen} />
          <LegacyCard academy={academy} />
        </div>
      );
      break;
    case "loans":
      panel = <LoanReportsCard rows={rows} onOpen={onOpen} />;
      break;
  }

  return (
    <div className="cn-tabs">
      <div className="sq-seg cn-tabs__bar" role="tablist" aria-label="Secciones de la cantera">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            id={`cn-tab-${t.key}`}
            aria-selected={active === t.key}
            aria-pressed={active === t.key}
            aria-controls="cn-tabpanel"
            onClick={() => onTab(t.key)}
          >
            {t.label}
            {t.count ? <b>{t.count}</b> : null}
          </button>
        ))}
      </div>
      <div
        id="cn-tabpanel"
        key={active}
        role="tabpanel"
        aria-labelledby={`cn-tab-${active}`}
        className="cn-tabs__panel"
      >
        {panel}
      </div>
    </div>
  );
}
