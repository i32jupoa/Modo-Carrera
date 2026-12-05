import { useEffect, useMemo, useState } from "react";
import {
  ArrowDownUp,
  CalendarClock,
  CheckCircle2,
  Eye,
  FileText,
  GraduationCap,
  Search,
  Trash2,
  UserRoundX,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { CountryFlag } from "@/components/CountryFlag";
import { TeamLogo } from "@/components/TeamLogo";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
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
import { ContractNegotiationModal } from "@/components/contracts/ContractNegotiationModal";
import { OvrBadge } from "@/components/squad/SquadList";
import { formatEuro, usePlayersStore, type FcPlayer } from "@/store/playersStore";
import { useAcademyStore } from "@/lib/academy/academyStore";
import { COUNTRY_NAMES, academyCountryLabel } from "@/lib/academy/academyNames";
import { POS_NAME, POS_SHORT, type PosCode } from "@/lib/positions";
import {
  deleteYouthScoutReport,
  dismissYouthScout,
  getYouthScoutSearch,
  hireYouthScout,
  isYouthProspectSigned,
  markYouthProspectSigned,
  pendingYouthReportFor,
  releaseYouthScout,
  saveYouthScoutingSearch,
  type YouthProspect,
  type YouthScoutCandidate,
  type YouthScoutReport,
  type YouthScoutingState,
} from "@/lib/transfers/YouthScouting";
import {
  positionGroupOf,
  registerDynamicMarketPlayer,
  unregisterDynamicMarketPlayer,
} from "@/lib/transfers/PlayerIndex";
import type { MarketPlayer } from "@/lib/transfers/types";
import type { InternalContractOffer } from "@/lib/transfers/InternalContractNegotiation";
import { ScoutCandidateCard, type CandidateState } from "./ScoutCatalog";
import { ScoutPhoto, ScoutStars } from "./ScoutIdentity";
import {
  daysBetween,
  formatMoney,
  longDate,
  monthLabel,
  plural,
  youthCandidateCount,
  youthReportKey,
  youthScoutSummary,
} from "./scoutingUtils";

const COUNTRY_OPTIONS = Object.keys(COUNTRY_NAMES)
  .map((country) => ({ value: country, label: academyCountryLabel(country) }))
  .sort((a, b) => a.label.localeCompare(b.label, "es"));

const POSITION_GROUPS: { label: string; positions: PosCode[] }[] = [
  { label: "Portería", positions: ["GK"] },
  { label: "Defensa", positions: ["DFC", "LD", "LI"] },
  { label: "Centro del campo", positions: ["MCD", "MC", "MCO", "MD", "MI"] },
  { label: "Ataque", positions: ["ED", "EI", "DC"] },
];

const MAX_YOUTH_SCOUTS = 3;
const REPORT_DAYS = 30;

function daysLeft(currentDate: string, readyAt: string): number {
  return Math.max(0, daysBetween(currentDate, readyAt));
}

function positionsText(positions: PosCode[]): string {
  return positions.map((position) => POS_NAME[position]).join(", ");
}

/* =====================================================================
 * Ojeadores de cantera: contratados, búsqueda de cada uno y catálogo
 * ===================================================================== */

export function YouthNetwork({
  state,
  currentDate,
  budget,
  onChange,
  onOpenReports,
}: {
  state: YouthScoutingState;
  currentDate: string;
  budget: number;
  onChange: () => void;
  onOpenReports: () => void;
}) {
  const spendBudget = usePlayersStore((s) => s.spendBudget);
  const hired = state.hiredScouts;
  const [selectedId, setSelectedId] = useState<string | null>(hired[0]?.id ?? null);
  const scout = hired.find((item) => item.id === selectedId) ?? hired[0] ?? null;
  const [country, setCountry] = useState("");
  const [positions, setPositions] = useState<PosCode[]>([]);
  const [dismissOpen, setDismissOpen] = useState(false);

  // Cada ojeador recuerda su propia búsqueda.
  const savedSearch = getYouthScoutSearch(state, scout?.id);
  const savedKey = `${scout?.id ?? ""}|${savedSearch.country}|${savedSearch.positions.join(",")}`;
  useEffect(() => {
    setCountry(savedSearch.country);
    setPositions(savedSearch.positions);
  }, [savedKey]);

  const pending = scout ? pendingYouthReportFor(state, scout.id) : null;

  function hire(candidate: YouthScoutCandidate) {
    if (hired.length >= MAX_YOUTH_SCOUTS) {
      toast.error("Ya tienes los 3 ojeadores de cantera permitidos.");
      return;
    }
    if (budget < candidate.cost) {
      toast.error("No tienes presupuesto suficiente para contratar a este ojeador.", {
        description: `Necesitas ${formatEuro(candidate.cost)} y dispones de ${formatEuro(budget)}.`,
      });
      return;
    }
    const result = hireYouthScout(candidate.id, currentDate);
    if (!result.ok) {
      toast.error(result.reason);
      return;
    }
    if (!spendBudget(candidate.cost)) {
      releaseYouthScout(candidate.id);
      toast.error("No se pudo descontar el coste de contratación.");
      onChange();
      return;
    }
    setSelectedId(candidate.id);
    toast.success(`${candidate.name} se incorpora como ojeador de cantera`, {
      description: `Configura su primera búsqueda: país y hasta tres posiciones.`,
    });
    onChange();
  }

  function startSearch() {
    if (!scout) return;
    const result = saveYouthScoutingSearch(currentDate, country, positions, scout.id);
    if (!result.ok) {
      toast.error(result.reason);
      return;
    }
    toast.success(`${scout.name} empieza a buscar`, {
      description: `Entregará su informe dentro de ${REPORT_DAYS} días. Cada nueva búsqueda se inicia a mano.`,
    });
    onChange();
  }

  function dismiss() {
    const dismissed = dismissYouthScout(scout?.id);
    setDismissOpen(false);
    if (!dismissed) return;
    toast.success(`${dismissed.name} deja el club`, {
      description: "Sus informes anteriores se conservan.",
    });
    setSelectedId(null);
    onChange();
  }

  function togglePosition(position: PosCode) {
    setPositions((current) => {
      if (current.includes(position)) return current.filter((value) => value !== position);
      if (current.length >= 3) return current;
      return [...current, position];
    });
  }

  function candidateState(candidate: YouthScoutCandidate): CandidateState {
    if (hired.some((item) => item.id === candidate.id)) return "hired";
    if (state.dismissedScoutIds.includes(candidate.id)) return "dismissed";
    if (hired.length >= MAX_YOUTH_SCOUTS) return "blocked";
    if (budget < candidate.cost) return "unaffordable";
    return "available";
  }

  return (
    <div className="mk-section">
      {hired.length === 0 ? (
        <div className="ct-card ct-card__body ct-empty">
          <span className="ct-empty__icon" aria-hidden="true">
            <GraduationCap className="h-5 w-5" />
          </span>
          <div className="flex-1">
            <p className="ct-empty__title">No tienes ojeadores de cantera</p>
            <p className="ct-empty__text">
              Recorren las academias de clubes reales del país que elijas y, tras {REPORT_DAYS}{" "}
              días, te entregan un informe con las promesas que encajan en las posiciones pedidas.
              Puedes tener hasta tres a la vez.
            </p>
          </div>
        </div>
      ) : (
        <section className="ct-card" aria-labelledby="sc-youth-team">
          <div className="ct-card__head">
            <div className="ct-card__title-wrap">
              <span className="ct-card__icon" aria-hidden="true">
                <GraduationCap className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <h2 id="sc-youth-team" className="ct-card__title">
                  Tus ojeadores de cantera
                </h2>
                <p className="ct-card__subtitle">
                  {hired.length} de {MAX_YOUTH_SCOUTS} contratados · cada uno puede llevar una
                  búsqueda a la vez
                </p>
              </div>
            </div>
          </div>

          <div className="ct-card__body">
            <div className="sc-yteam" role="tablist" aria-label="Ojeadores de cantera">
              {hired.map((item) => {
                const busy = pendingYouthReportFor(state, item.id);
                const left = busy ? daysLeft(currentDate, busy.readyAt) : 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={scout?.id === item.id}
                    className="sc-yscout"
                    onClick={() => setSelectedId(item.id)}
                  >
                    <ScoutPhoto name={item.name} kind="youth" size={40} />
                    <span className="min-w-0">
                      <span className="sc-yscout__name">{item.name}</span>
                      <span className="sc-yscout__row">
                        <ScoutStars rating={item.rating} />
                        <span className="mk-tag" data-tone={busy ? "accent" : undefined}>
                          {busy
                            ? left > 0
                              ? `Buscando · ${left} d`
                              : "Entrega hoy"
                            : "Disponible"}
                        </span>
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            {scout && (
              <div className="sc-ysearch">
                <div className="sc-ysearch__head">
                  <div className="min-w-0">
                    <p className="ct-label">Búsqueda de {scout.name}</p>
                    <p className="sc-ysearch__meta">
                      <CountryFlag country={scout.country} size="sm" />
                      {scout.country} ·{" "}
                      {plural(youthCandidateCount(scout.rating), "promesa", "promesas")} por informe
                    </p>
                  </div>
                  <button
                    type="button"
                    className="ct-btn ct-btn--danger ct-btn--sm"
                    onClick={() => setDismissOpen(true)}
                  >
                    <UserRoundX className="h-3.5 w-3.5" aria-hidden="true" />
                    Despedir
                  </button>
                </div>

                {pending ? (
                  <div className="mk-note" data-tone="ok">
                    <CalendarClock aria-hidden="true" />
                    <span>
                      Está buscando en <b>{academyCountryLabel(pending.country)}</b> (
                      {positionsText(pending.positions)}). Entrega el informe el{" "}
                      <b>{longDate(pending.readyAt)}</b>
                      {daysLeft(currentDate, pending.readyAt) > 0
                        ? `, dentro de ${plural(daysLeft(currentDate, pending.readyAt), "día", "días")}.`
                        : ", hoy."}{" "}
                      Cuando termine podrás encargarle otra búsqueda.
                    </span>
                    <button
                      type="button"
                      className="ct-btn ct-btn--ghost ct-btn--sm sc-ysearch__reports"
                      onClick={onOpenReports}
                    >
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      Ver informes
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="sc-ysearch__grid">
                      <label className="mk-field">
                        <span className="mk-field__label">País</span>
                        <select
                          className="mk-select"
                          value={country}
                          onChange={(event) => setCountry(event.target.value)}
                        >
                          <option value="">Elige un país</option>
                          {COUNTRY_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="mk-field">
                        <span className="mk-field__label">
                          Posiciones <span className="sc-ysearch__count">{positions.length}/3</span>
                        </span>
                        <div className="sc-posgroups">
                          {POSITION_GROUPS.map((group) => (
                            <div key={group.label} className="sc-posgroup">
                              <span>{group.label}</span>
                              <div className="sq-seg" role="group" aria-label={group.label}>
                                {group.positions.map((position) => {
                                  const on = positions.includes(position);
                                  return (
                                    <button
                                      key={position}
                                      type="button"
                                      aria-pressed={on}
                                      disabled={!on && positions.length >= 3}
                                      onClick={() => togglePosition(position)}
                                      title={POS_NAME[position]}
                                    >
                                      {POS_SHORT[position] ?? position}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="sc-ysearch__foot">
                      <p>
                        {country ? academyCountryLabel(country) : "Sin país"} ·{" "}
                        {positions.length ? positionsText(positions) : "sin posiciones"}
                      </p>
                      <button
                        type="button"
                        className="ct-btn ct-btn--primary ct-btn--sm"
                        disabled={!country || positions.length === 0}
                        onClick={startSearch}
                      >
                        <Search className="h-3.5 w-3.5" aria-hidden="true" />
                        Iniciar búsqueda · {REPORT_DAYS} días
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      <div className="mk-section__head">
        <div className="mk-section__title">
          <span className="ct-card__icon" aria-hidden="true">
            <GraduationCap className="h-4 w-4" />
          </span>
          <div>
            <h2>Catálogo de {monthLabel(currentDate)}</h2>
            <p>
              Tres ojeadores de cantera nuevos cada mes, a mitad de precio que un ojeador estándar
              del mismo nivel.
            </p>
          </div>
        </div>
      </div>
      <div className="sc-catalog">
        {state.catalog.map((candidate) => (
          <ScoutCandidateCard
            key={candidate.id}
            scout={candidate}
            kind="youth"
            state={candidateState(candidate)}
            blockedLabel="Ya tienes 3"
            summary={youthScoutSummary(candidate.rating)}
            terms={[
              { label: "Promesas", value: `${youthCandidateCount(candidate.rating)} por informe` },
              { label: "Plazo", value: `${REPORT_DAYS} días` },
              { label: "Búsquedas", value: "1 a la vez" },
              {
                label: "Precio estándar",
                value: formatMoney(candidate.cost * 2),
                hint: "Lo que costaría un ojeador estándar equivalente: el de cantera cuesta la mitad",
              },
            ]}
            onHire={() => hire(candidate)}
          />
        ))}
      </div>

      <AlertDialog open={dismissOpen} onOpenChange={setDismissOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Despedir a {scout?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Dejará el club y no podrás volver a contratarlo.{" "}
              {pending ? "Su búsqueda en curso se entregará igualmente. " : ""}
              Sus informes anteriores y las promesas que contienen se conservan.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={dismiss}>Despedir</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/* =====================================================================
 * Informes de cantera: lista, informe completo y fichaje de promesas
 * ===================================================================== */

function prospectNumericId(prospectId: string): number {
  let hash = 2166136261;
  for (let index = 0; index < prospectId.length; index += 1) {
    hash ^= prospectId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  let id = 2_000_000_000 + ((hash >>> 0) % 140_000_000);
  // No pisa a jugadores del catálogo ni a jugadores dinámicos de otras pantallas.
  while (usePlayersStore.getState().dynamicPlayers?.[String(id)])
    id = 2_000_000_000 + ((id - 1_999_999_999) % 140_000_000);
  return id;
}

function fcPosition(position: PosCode): string {
  const positions: Record<PosCode, string> = {
    GK: "GK",
    DFC: "CB",
    LD: "RB",
    LI: "LB",
    MCD: "CDM",
    MC: "CM",
    MCO: "CAM",
    MD: "RM",
    MI: "LM",
    ED: "RW",
    EI: "LW",
    DC: "ST",
  };
  return positions[position] ?? "CM";
}

type ProspectSort = "potential" | "ovr" | "age" | "price";

const PROSPECT_SORTS: Array<{ value: ProspectSort; label: string }> = [
  { value: "potential", label: "Potencial estimado" },
  { value: "ovr", label: "Media" },
  { value: "age", label: "Más jóvenes primero" },
  { value: "price", label: "Más baratos primero" },
];

function sortProspects(list: YouthProspect[], sort: ProspectSort): YouthProspect[] {
  return [...list].sort((a, b) => {
    if (sort === "ovr") return b.ovr - a.ovr || b.potentialEstimate.max - a.potentialEstimate.max;
    if (sort === "age") return a.age - b.age || b.potentialEstimate.max - a.potentialEstimate.max;
    if (sort === "price") return a.price - b.price;
    return (
      b.potentialEstimate.min +
        b.potentialEstimate.max -
        (a.potentialEstimate.min + a.potentialEstimate.max) || b.ovr - a.ovr
    );
  });
}

function ReportCard({
  report,
  currentDate,
  isNew,
  onOpen,
  onDelete,
}: {
  report: YouthScoutReport;
  currentDate: string;
  isNew: boolean;
  onOpen: () => void;
  onDelete: () => void;
}) {
  const pending = report.status === "pending";
  const left = daysLeft(currentDate, report.readyAt);
  const ratio = Math.max(0, Math.min(1, (REPORT_DAYS - left) / REPORT_DAYS));
  const signed = report.candidates.filter(isYouthProspectSigned).length;
  return (
    <article
      className="sc-report"
      data-state={pending ? "pending" : "done"}
      data-new={isNew || undefined}
    >
      <span className="sc-report__icon" aria-hidden="true">
        {pending ? <CalendarClock /> : <CheckCircle2 />}
      </span>
      <div className="sc-report__main">
        <div className="sc-report__title">
          <h3>Informe de {monthLabel(report.readyAt)}</h3>
          {pending ? (
            <span className="mk-tag">En curso</span>
          ) : isNew ? (
            <span className="mk-tag" data-tone="action">
              Nuevo
            </span>
          ) : (
            <span className="mk-tag" data-tone="ok">
              Entregado
            </span>
          )}
        </div>
        <p className="sc-report__meta">
          {report.scoutName} · {academyCountryLabel(report.country)} ·{" "}
          {positionsText(report.positions)}
        </p>
        <p className="sc-report__dates">
          Encargado el {longDate(report.startedAt)} ·{" "}
          {pending
            ? `entrega el ${longDate(report.readyAt)}`
            : `entregado el ${longDate(report.readyAt)}`}
        </p>
      </div>
      <div className="sc-report__side">
        {pending ? (
          <span className="mk-progress" title={`Entrega el ${longDate(report.readyAt)}`}>
            <span className="mk-progress__bar">
              <span style={{ width: `${Math.round(ratio * 100)}%` }} />
            </span>
            <small>{left > 0 ? `Faltan ${plural(left, "día", "días")}` : "Se entrega hoy"}</small>
          </span>
        ) : (
          <span className="sc-report__count">
            <b>{report.candidates.length}</b> promesas
            {signed > 0 && (
              <small>
                {" "}
                · {signed} fichada{signed === 1 ? "" : "s"}
              </small>
            )}
          </span>
        )}
        <span className="mk-actions">
          <button
            type="button"
            className="mk-btn mk-btn--icon"
            onClick={onDelete}
            aria-label="Eliminar informe"
            title="Eliminar informe"
          >
            <Trash2 aria-hidden="true" />
          </button>
          <button
            type="button"
            className="mk-btn mk-btn--primary"
            onClick={onOpen}
            disabled={pending}
          >
            <Eye aria-hidden="true" />
            {pending ? "Sin terminar" : "Ver informe"}
          </button>
        </span>
      </div>
    </article>
  );
}

export function YouthReports({
  state,
  currentDate,
  teamId,
  budget,
  academyFull,
  viewed,
  onViewed,
  onChange,
  onOpenNetwork,
}: {
  state: YouthScoutingState;
  currentDate: string;
  teamId: string;
  budget: number;
  academyFull: boolean;
  viewed: Set<string>;
  onViewed: (key: string) => void;
  onChange: () => void;
  onOpenNetwork: () => void;
}) {
  const recruitScoutedProspect = useAcademyStore((s) => s.recruitScoutedProspect);
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [sort, setSort] = useState<ProspectSort>("potential");
  const [negotiationProspect, setNegotiationProspect] = useState<YouthProspect | null>(null);
  const [negotiationPlayer, setNegotiationPlayer] = useState<FcPlayer | null>(null);
  const [negotiationMarketId, setNegotiationMarketId] = useState<string | null>(null);

  const reports = useMemo(
    () =>
      [...state.reports].sort((a, b) => {
        if (a.status !== b.status) return a.status === "pending" ? -1 : 1;
        return b.startedAt.localeCompare(a.startedAt);
      }),
    [state.reports],
  );
  const viewing = viewingId
    ? (reports.find((report) => report.id === viewingId && report.status === "completed") ?? null)
    : null;
  const toDelete = deleteId ? (reports.find((report) => report.id === deleteId) ?? null) : null;

  useEffect(() => {
    const marketId = negotiationMarketId;
    return () => {
      if (marketId) unregisterDynamicMarketPlayer(marketId);
    };
  }, [negotiationMarketId]);

  function open(report: YouthScoutReport) {
    setViewingId(report.id);
    onViewed(youthReportKey(report.id));
  }

  function confirmDelete() {
    if (!deleteId) return;
    const removed = deleteYouthScoutReport(deleteId);
    if (viewingId === deleteId) setViewingId(null);
    setDeleteId(null);
    if (removed) {
      toast.success("Informe eliminado.");
      onChange();
    }
  }

  function closeNegotiation() {
    if (negotiationMarketId) unregisterDynamicMarketPlayer(negotiationMarketId);
    setNegotiationProspect(null);
    setNegotiationPlayer(null);
    setNegotiationMarketId(null);
  }

  function sign(prospect: YouthProspect) {
    if (isYouthProspectSigned(prospect) || negotiationProspect) return;
    if (budget < prospect.price) {
      toast.error("No tienes presupuesto suficiente para negociar su incorporación.", {
        description: `Su club de formación pide ${formatEuro(prospect.price)} y dispones de ${formatEuro(budget)}.`,
      });
      return;
    }

    const numericId = prospectNumericId(prospect.id);
    const marketId = String(numericId);
    const primary = prospect.positions[0] ?? "MC";
    const baseWage = Math.max(
      35_000,
      Math.round(
        (prospect.ovr * 1_800 + Math.max(0, prospect.potential - prospect.ovr) * 700) / 1_000,
      ) * 1_000,
    );
    const marketPlayer: MarketPlayer = {
      id: marketId,
      name: prospect.name,
      age: prospect.age,
      ovr: prospect.ovr,
      potential: prospect.potential,
      position: fcPosition(primary),
      group: positionGroupOf(fcPosition(primary)),
      nation: prospect.nation,
      clubId: prospect.sourceClubId ?? null,
      leagueId: prospect.sourceLeagueId ?? "",
      value: prospect.price,
      contract: {
        yearsLeft: 2,
        wage: baseWage,
        releaseClause: Math.round(prospect.price * 2),
        signingBonus: Math.round(baseWage * 0.15),
      },
      personality: {
        ambition: Math.min(0.95, 0.48 + prospect.potential / 220),
        loyalty: 0.56,
        greed: Math.min(0.72, 0.22 + prospect.ovr / 180),
        playingTimeDesire: 0.94,
        adventure: 0.58,
      },
      transferListed: false,
      listReason: null,
      loanListed: false,
      loanClubId: null,
      loanOwnerClubId: null,
      loanEndDate: null,
      minutesShare: 0,
      attributes: {
        pace: prospect.attributes.PAC,
        passing: prospect.attributes.PAS,
        physical: prospect.attributes.PHY,
        defending: prospect.attributes.DEF,
      },
    };
    const player: FcPlayer = {
      ID: numericId,
      Name: prospect.name,
      OVR: prospect.ovr,
      potential: prospect.potential,
      PAC: prospect.attributes.PAC,
      SHO: prospect.attributes.SHO,
      PAS: prospect.attributes.PAS,
      DRI: prospect.attributes.DRI,
      DEF: prospect.attributes.DEF,
      PHY: prospect.attributes.PHY,
      Position: fcPosition(primary),
      "Alternative positions": prospect.positions.slice(1).map(fcPosition).join(","),
      Nation: prospect.nation,
      Age: prospect.age,
      birthdate: prospect.birthdate,
      Team: prospect.sourceClubName ?? "Agente libre",
      League: prospect.sourceLeagueName ?? "",
    };
    registerDynamicMarketPlayer(marketPlayer);
    setNegotiationMarketId(marketId);
    setNegotiationProspect(prospect);
    setNegotiationPlayer(player);
  }

  async function acceptContract(
    offer: InternalContractOffer,
  ): Promise<{ ok: true } | { ok: false; reason: string }> {
    if (!negotiationProspect)
      return { ok: false, reason: "No se ha encontrado la promesa que estás negociando." };
    const result = await recruitScoutedProspect(teamId, negotiationProspect, currentDate, {
      years: offer.years,
      wage: offer.wage,
      releaseClause: offer.releaseClause,
      signingBonus: offer.signingBonus,
    });
    if (!result.ok) return { ok: false, reason: result.reason };
    markYouthProspectSigned(negotiationProspect.id, currentDate, result.playerId);
    onChange();
    return { ok: true };
  }

  return (
    <div className="mk-section">
      {academyFull && (
        <p className="mk-note" data-tone="action">
          <span className="mk-note__label">Academia llena</span>
          <span>
            No puedes incorporar más promesas hasta que liberes alguna plaza en tu cantera.
          </span>
        </p>
      )}

      {reports.length === 0 ? (
        <div className="ct-card ct-card__body ct-empty">
          <span className="ct-empty__icon" aria-hidden="true">
            <FileText className="h-5 w-5" />
          </span>
          <div className="flex-1">
            <p className="ct-empty__title">Todavía no hay informes de cantera</p>
            <p className="ct-empty__text">
              Encarga una búsqueda a uno de tus ojeadores de cantera. El informe llega {REPORT_DAYS}{" "}
              días después.
            </p>
          </div>
          <button type="button" className="ct-btn ct-btn--ghost ct-btn--sm" onClick={onOpenNetwork}>
            <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
            Ojeadores de cantera
          </button>
        </div>
      ) : (
        <div className="sc-reports">
          {reports.map((report) => (
            <ReportCard
              key={report.id}
              report={report}
              currentDate={currentDate}
              isNew={report.status === "completed" && !viewed.has(youthReportKey(report.id))}
              onOpen={() => open(report)}
              onDelete={() => setDeleteId(report.id)}
            />
          ))}
        </div>
      )}

      {viewing && (
        <Dialog open onOpenChange={(value) => !value && setViewingId(null)}>
          <DialogContent className="rn-dialog mk-dialog sc-dialog max-w-[64rem] gap-0 overflow-hidden p-0 [&>button:last-child]:hidden">
            <DialogHeader className="rn-hero space-y-0 text-left">
              <button
                type="button"
                onClick={() => setViewingId(null)}
                className="rn-close"
                aria-label="Cerrar"
              >
                <X aria-hidden="true" />
              </button>
              <div className="rn-hero__body">
                <div className="rn-hero__photo">
                  <ScoutPhoto name={viewing.scoutName} kind="youth" size={64} />
                </div>
                <div className="min-w-0">
                  <p className="rn-eyebrow">
                    <FileText aria-hidden="true" />
                    Informe de cantera
                  </p>
                  <DialogTitle className="rn-hero__name">{monthLabel(viewing.readyAt)}</DialogTitle>
                  <DialogDescription className="rn-hero__meta">
                    {viewing.scoutName} ·{" "}
                    {plural(viewing.candidates.length, "promesa detectada", "promesas detectadas")}
                  </DialogDescription>
                </div>
              </div>
              <dl className="rn-current">
                <div>
                  <dt>País</dt>
                  <dd>{academyCountryLabel(viewing.country)}</dd>
                </div>
                <div>
                  <dt>Posiciones</dt>
                  <dd title={positionsText(viewing.positions)}>
                    {viewing.positions.map((p) => POS_SHORT[p] ?? p).join(", ")}
                  </dd>
                </div>
                <div>
                  <dt>Nivel del ojeador</dt>
                  <dd>
                    <ScoutStars rating={viewing.scoutRating} />
                  </dd>
                </div>
                <div>
                  <dt>Entregado</dt>
                  <dd>{longDate(viewing.readyAt)}</dd>
                </div>
              </dl>
            </DialogHeader>

            <div className="sc-dialog__body">
              <div className="sc-dialog__bar">
                <p>
                  El potencial es una estimación del ojeador: cuanto más nivel tiene, más estrecha
                  es la horquilla.
                </p>
                <label className="sq-sort">
                  <ArrowDownUp aria-hidden="true" />
                  <select
                    value={sort}
                    onChange={(event) => setSort(event.target.value as ProspectSort)}
                    aria-label="Ordenar promesas"
                  >
                    {PROSPECT_SORTS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="sq-table-wrap">
                <table className="sq-table mk-table sc-table">
                  <thead>
                    <tr>
                      <th scope="col" className="sq-table__player">
                        Promesa
                      </th>
                      <th scope="col">Edad</th>
                      <th scope="col">Media</th>
                      <th scope="col">Potencial</th>
                      <th scope="col" className="sq-table__left">
                        Club de formación
                      </th>
                      <th scope="col">Coste</th>
                      <th scope="col" className="mk-table__actions">
                        <span className="sr-only">Acciones</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortProspects(viewing.candidates, sort).map((prospect) => {
                      const signed = isYouthProspectSigned(prospect);
                      const high = prospect.potentialEstimate.min >= 80;
                      return (
                        <tr key={prospect.id} data-signed={signed || undefined}>
                          <td className="sq-table__player">
                            <span className="sq-table__name">
                              <span className="sc-flag">
                                <CountryFlag country={prospect.nation} size="sm" />
                              </span>
                              <span className="mk-table__who">
                                <span className="truncate">{prospect.name}</span>
                                <small>
                                  {prospect.positions.map((p) => POS_SHORT[p] ?? p).join(" · ")} ·{" "}
                                  {prospect.nation}
                                </small>
                              </span>
                            </span>
                          </td>
                          <td>{prospect.age}</td>
                          <td>
                            <OvrBadge value={prospect.ovr} size="sm" />
                          </td>
                          <td>
                            <span
                              className="sc-pot"
                              data-high={high || undefined}
                              title={high ? "Alto potencial" : undefined}
                            >
                              {prospect.potentialEstimate.min}–{prospect.potentialEstimate.max}
                            </span>
                          </td>
                          <td className="sq-table__left">
                            <span className="mk-club">
                              <TeamLogo
                                teamName={prospect.sourceClubName || "Cantera de origen"}
                                leagueName={prospect.sourceLeagueName || ""}
                                size={20}
                              />
                              <span>{prospect.sourceClubName || "Club de formación"}</span>
                            </span>
                          </td>
                          <td className="sc-num">{formatMoney(prospect.price)}</td>
                          <td className="mk-table__actions">
                            {signed ? (
                              <span className="mk-tag" data-tone="ok">
                                En tu cantera
                              </span>
                            ) : (
                              <button
                                type="button"
                                className="mk-btn mk-btn--primary"
                                disabled={academyFull || budget < prospect.price}
                                title={
                                  academyFull
                                    ? "Tu academia está llena"
                                    : budget < prospect.price
                                      ? `Necesitas ${formatEuro(prospect.price)}`
                                      : "Negociar su contrato de cantera"
                                }
                                onClick={() => sign(prospect)}
                              >
                                {academyFull ? "Academia llena" : "Negociar"}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

      <AlertDialog open={!!toDelete} onOpenChange={(value) => !value && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar este informe?</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete?.status === "pending"
                ? "La búsqueda todavía está en curso: si la eliminas, el ojeador la abandona y perderás el informe. Podrás encargarle otra búsqueda enseguida."
                : "Desaparecerá de la lista junto con las promesas que no hayas fichado. Las que ya están en tu cantera no se ven afectadas."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete}>Eliminar informe</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {negotiationProspect && negotiationPlayer && (
        <ContractNegotiationModal
          key={`youth-prospect-contract-${negotiationPlayer.ID}`}
          player={negotiationPlayer}
          clubId={teamId}
          kind="promotion"
          currentDate={currentDate}
          currentContract={{ yearsLeft: 0, wage: 0, releaseClause: 0, signingBonus: 0 }}
          title="Negociar contrato de cantera"
          description={`Acuerda el salario, la duración, la cláusula y la prima con ${negotiationProspect.name} antes de incorporarlo a tu academia. Precio de incorporación: ${formatEuro(negotiationProspect.price)}.`}
          successTitle="Promesa fichada"
          successDescription={`${negotiationProspect.name} se incorpora a tu cantera por ${formatEuro(negotiationProspect.price)}, con el contrato acordado.`}
          context={{
            morale: 72,
            satisfaction: 72,
            currentRole: "prospect",
            expectedRole: "prospect",
            yearsAtClub: 0,
            homegrown: false,
            cacheKey: `youth-scout:${currentDate}:${negotiationProspect.id}`,
          }}
          onClose={closeNegotiation}
          onAccepted={acceptContract}
        />
      )}
    </div>
  );
}
