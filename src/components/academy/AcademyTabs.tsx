import { useEffect, useState, type ReactNode } from "react";
import type { FcPlayer } from "@/store/playersStore";
import type { ClubAcademyState } from "@/lib/academy/academyTypes";
import type { SquadReport } from "@/lib/transfers/types";
import type { AcademyRow } from "./academyUtils";
import {
  CandidatesCard,
  CompareCard,
  IdealXICard,
  IntakeCard,
  LegacyCard,
  LoanReportsCard,
  MentorsCard,
  NeedsCard,
  StaffCard,
} from "./AcademySidebar";

type TabKey = "candidates" | "staff" | "needs" | "compare" | "mentors" | "xi" | "intake" | "loans";

const STORAGE_KEY = "cantera.tab";
const ALL_TABS: TabKey[] = [
  "candidates",
  "staff",
  "needs",
  "compare",
  "mentors",
  "xi",
  "intake",
  "loans",
];

function readTab(): TabKey {
  if (typeof window === "undefined") return "candidates";
  const value = window.localStorage.getItem(STORAGE_KEY) as TabKey | null;
  return value && ALL_TABS.includes(value) ? value : "candidates";
}

/**
 * Herramientas de la cantera en pestañas: se ve una sola tarjeta cada vez,
 * así la pantalla no se alarga con nueve bloques apilados.
 */
export function AcademyTabs({
  rows,
  academy,
  squad,
  report,
  isMarketOpen,
  facilityLevel,
  coachLevel,
  coachSpecialty,
  onOpen,
  onUpgrade,
  onAssignMentor,
}: {
  rows: AcademyRow[];
  academy: ClubAcademyState | undefined;
  squad: FcPlayer[];
  report: SquadReport | null;
  isMarketOpen: boolean;
  facilityLevel: number;
  coachLevel: number;
  coachSpecialty: string;
  onOpen: (id: number) => void;
  onUpgrade: (type: "facility" | "coach") => void;
  onAssignMentor: (playerId: number, mentorId: number | null) => Promise<void>;
}) {
  const [tab, setTab] = useState<TabKey>(readTab);
  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEY, tab);
  }, [tab]);

  const candidates = rows.filter(
    (r) => r.ready && (r.status === "academy" || r.status === "called-up"),
  ).length;
  const loans = rows.filter(
    (r) => r.status === "loaned" && (r.p.loanReports?.length ?? 0) > 0,
  ).length;
  const mentored = rows.filter((r) => r.mentorId).length;

  const tabs: { key: TabKey; label: string; count?: number }[] = [
    { key: "candidates", label: "Candidatos", count: candidates },
    { key: "staff", label: "Academia" },
    { key: "needs", label: "Necesidades" },
    { key: "compare", label: "Comparador" },
    { key: "mentors", label: "Mentores", count: mentored },
    { key: "xi", label: "Once ideal" },
    { key: "intake", label: "Hornada" },
    ...(loans > 0 ? [{ key: "loans" as const, label: "Cesiones", count: loans }] : []),
  ];

  // Si desaparece la pestaña activa (p. ej. se acaban las cesiones), se vuelve a la primera.
  const active: TabKey = tabs.some((t) => t.key === tab) ? tab : "candidates";

  let panel: ReactNode;
  switch (active) {
    case "candidates":
      panel = <CandidatesCard rows={rows} isMarketOpen={isMarketOpen} onOpen={onOpen} />;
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
    case "compare":
      panel = <CompareCard rows={rows} onOpen={onOpen} />;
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
  return renderShell(panel);

  function renderShell(content: ReactNode) {
    return (
      <div className="cn-tabs">
        <div className="sq-seg cn-tabs__bar" role="tablist" aria-label="Herramientas de la cantera">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              id={`cn-tab-${t.key}`}
              aria-selected={active === t.key}
              aria-pressed={active === t.key}
              aria-controls="cn-tabpanel"
              onClick={() => setTab(t.key)}
            >
              {t.label}
              {t.count ? <b>{t.count}</b> : null}
            </button>
          ))}
        </div>
        <div
          id="cn-tabpanel"
          role="tabpanel"
          aria-labelledby={`cn-tab-${active}`}
          className="cn-tabs__panel"
        >
          {content}
        </div>
      </div>
    );
  }
}
