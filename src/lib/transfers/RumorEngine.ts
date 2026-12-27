/**
 * Motor de rumores.
 *
 * Los rumores NO se inventan: se derivan del interés real registrado en
 * `BidWar`, de las búsquedas que hacen los clubes y de las renovaciones en
 * curso. Su fiabilidad depende de lo avanzada que esté la operación, así que
 * un rumor fuerte suele acabar en fichaje y uno débil casi nunca.
 */

import { teamById } from "@/data/teams";
import { RUMOR_RULES } from "./constants";
import { bidsFor, competitionFor } from "./BidWar";
import { getPlayer } from "./PlayerIndex";
import { getUserClubId } from "./BudgetManager";
import { seededUnit } from "./random";
import { canPayReleaseClauseOn } from "../transferWindows";
import type { PositionGroup, Rumor, RumorKind, TransferType } from "./types";

/** Rumores publicados, del más antiguo al más reciente. */
const rumors: Rumor[] = [];
/** Índice de ids publicados: sin él, cada publicación escaneaba todo el
 * histórico (decenas de miles de rumores en una ventana) y el coste de
 * simular un día crecía de forma cuadrática con el tamaño del feed. */
const rumorIds = new Set<string>();

function clubName(clubId: string): string {
  return teamById(clubId)?.name ?? clubId;
}

function makeId(
  kind: RumorKind,
  clubId: string,
  playerId: string | null,
  date: string,
  stage = "base",
): string {
  return `rumor:${kind}:${stage}:${clubId}:${playerId ?? "-"}:${date}`;
}

/** ¿Ya existe este rumor? Evita repetir la misma noticia cada día. */
function alreadyPublished(id: string): boolean {
  return rumorIds.has(id);
}

/** ¿Es una noticia de oficialidad (fichaje/cesión/clausulazo cerrado)? */
function isOfficial(rumor: Rumor): boolean {
  return rumor.kind === "confirmed" || rumor.kind === "loan" || rumor.kind === "clause";
}

/**
 * Rumores no oficiales ya publicados por un club en una fecha concreta.
 * La oficialidad no cuenta para el tope: antes un gigante con muchas pujas
 * vivas llenaba el tope diario con rumores de interés y el fichaje cerrado
 * ese mismo día (Šeško al Barça por 80 M€ en la partida de Álvaro) quedaba
 * sin noticia en el feed.
 */
function publishedTodayBy(clubId: string, date: string): number {
  let count = 0;
  for (let i = rumors.length - 1; i >= 0; i -= 1) {
    const rumor = rumors[i]!;
    if (rumor.date !== date) break;
    if (rumor.clubId === clubId && !isOfficial(rumor)) count += 1;
  }
  return count;
}

export interface PublishOptions {
  /** Salta el tope diario por club (oficialidad y sagas de operaciones grandes). */
  priority?: boolean;
  /** La oficialidad de una operación ya cerrada se publica aunque involucre
   * al club del usuario (p. ej. un clausulazo contra él): es noticia, no un
   * adelanto de una decisión suya. Los rumores de interés siguen bloqueados. */
  allowUserClub?: boolean;
}

function publish(rumor: Rumor, options: PublishOptions = {}): Rumor | null {
  if (alreadyPublished(rumor.id)) return null;

  // El mercado de la IA no puede generar ni "resolver" rumores que
  // involucren al club del usuario. Esas operaciones las gestiona él y el
  // feed automático no debe adelantarse a ninguna de sus decisiones. La
  // oficialidad de algo ya cerrado sí es noticia publicable.
  const userClubId = getUserClubId();
  if (
    !options.allowUserClub &&
    userClubId &&
    (rumor.clubId === userClubId || rumor.targetClubId === userClubId)
  )
    return null;

  // Un mismo club puede protagonizar varias historias reales en un día. El
  // límite evita que un solo equipo monopolice el feed con rumores menores,
  // pero nunca bloquea la oficialidad ni la saga de una operación grande:
  // esas noticias son justo las que el usuario busca al filtrar por un club.
  if (
    !options.priority &&
    publishedTodayBy(rumor.clubId, rumor.date) >= RUMOR_RULES.maxPerClubPerDay
  )
    return null;
  rumors.push(rumor);
  rumorIds.add(rumor.id);
  // Recorte por lotes: recortar de uno en uno sobre un array de ~26.000
  // rumores convertía cada publicación en un desplazamiento completo.
  if (rumors.length > RUMOR_RULES.maxStored + 512) {
    const dropped = rumors.splice(0, rumors.length - RUMOR_RULES.maxStored);
    for (const old of dropped) rumorIds.delete(old.id);
  }
  return rumor;
}

// ============================================================================
// GENERADORES
// ============================================================================

export type InterestRumorStage = "exploratory" | "advanced" | "agreed";

/**
 * Rumor derivado de una persecución real del motor de fichajes.
 *
 * Una misma operación puede pasar por tres noticias distintas: tanteo inicial,
 * negociación avanzada y principio de acuerdo. Los objetos anteriores se
 * conservan; la confirmación final se publica como una noticia nueva.
 */
export function rumorInterest(
  clubId: string,
  playerId: string,
  date: string,
  stage: InterestRumorStage = "advanced",
): Rumor | null {
  const player = getPlayer(playerId);
  const userClubId = getUserClubId();
  if (!player || !player.clubId || player.clubId === clubId) return null;
  if (userClubId && (player.clubId === userClubId || clubId === userClubId)) return null;

  const publishChance =
    stage === "exploratory"
      ? RUMOR_RULES.exploratoryInterestPublishChance
      : RUMOR_RULES.strongInterestPublishChance;
  if (seededUnit(clubId, playerId, date, `rumor-${stage}`) > publishChance) return null;

  const rivals = competitionFor(playerId, clubId);
  const reliability =
    stage === "exploratory"
      ? Math.min(0.84, 0.62 + rivals * 0.04)
      : stage === "agreed"
        ? Math.min(0.995, 0.94 + rivals * 0.02)
        : Math.min(0.97, 0.86 + rivals * 0.035);

  const text =
    stage === "exploratory"
      ? `El ${clubName(clubId)} ha sondeado al ${clubName(player.clubId)} por ${player.name}. Empiezan los contactos y la operación está en una fase inicial.`
      : stage === "agreed"
        ? `Las negociaciones entre el ${clubName(clubId)} y el ${clubName(player.clubId)} por ${player.name} están muy avanzadas. El acuerdo se acerca.`
        : `El ${clubName(clubId)} y el ${clubName(player.clubId)} negocian el fichaje de ${player.name}. Las conversaciones están avanzadas.`;

  return publish(
    {
      id: makeId("interest", clubId, playerId, date, stage),
      date,
      kind: "interest",
      clubId,
      playerId,
      targetClubId: player.clubId,
      text,
      reliability,
      ovr: player.ovr,
    },
    // La saga de un jugador de primer nivel no la tapa el tope diario.
    { priority: player.ovr >= RUMOR_RULES.relevantOvr },
  );
}

/** Actualización diaria de una puja que sigue viva. */
export function rumorActiveBid(clubId: string, playerId: string, date: string): Rumor | null {
  const player = getPlayer(playerId);
  const userClubId = getUserClubId();
  if (!player || !player.clubId || !playerId) return null;
  if (userClubId && (player.clubId === userClubId || clubId === userClubId)) return null;
  if (seededUnit(clubId, playerId, date, "active-rumor") > RUMOR_RULES.activeInterestPublishChance)
    return null;

  const rivals = competitionFor(playerId, clubId);
  const ownBid = bidsFor(playerId).find((bid) => bid.clubId === clubId);
  const bigSaga =
    player.ovr >= RUMOR_RULES.relevantOvr || (ownBid?.amount ?? 0) >= RUMOR_RULES.relevantFee;
  return publish(
    {
      id: makeId("interest", clubId, playerId, date, "active"),
      date,
      kind: "interest",
      clubId,
      playerId,
      targetClubId: player.clubId,
      text:
        rivals > 0
          ? `El ${clubName(clubId)} mantiene abiertas las negociaciones por ${player.name}. Otros clubes también siguen pendientes.`
          : `El ${clubName(clubId)} sigue negociando con el ${clubName(player.clubId)} por ${player.name}.`,
      reliability: Math.min(0.94, 0.78 + rivals * 0.04),
      fee: ownBid?.amount,
      ovr: player.ovr,
    },
    { priority: bigSaga },
  );
}

/** Rumor de guerra de ofertas cuando hay dos o más clubes detrás. */
export function rumorBidWar(playerId: string, date: string): Rumor | null {
  const bids = bidsFor(playerId);
  const userClubId = getUserClubId();
  // Si el usuario está en la puja, esa negociación es suya y no se convierte
  // en rumor automático del mercado de la IA.
  if (userClubId && bids.some((bid) => bid.clubId === userClubId)) return null;
  if (bids.length < 2) return null;
  if (seededUnit(playerId, date, "bid-war-rumor") > RUMOR_RULES.bidWarPublishChance) return null;
  const player = getPlayer(playerId);
  if (!player || !player.clubId) return null;

  const names = bids
    .slice(0, 3)
    .map((bid) => clubName(bid.clubId))
    .join(", ");
  return publish(
    {
      id: makeId("bid-war", bids[0]!.clubId, playerId, date),
      date,
      kind: "bid-war",
      clubId: bids[0]!.clubId,
      playerId,
      targetClubId: player.clubId,
      text: `Subasta por ${player.name}: ${names} se disputan su fichaje.`,
      reliability: Math.min(0.97, 0.84 + bids.length * 0.04),
      fee: Math.max(...bids.map((bid) => bid.amount)),
      ovr: player.ovr,
    },
    { priority: player.ovr >= RUMOR_RULES.relevantOvr },
  );
}

/** Rumor de jugador que quiere salir de su club. */
export function rumorWantsOut(playerId: string, date: string): Rumor | null {
  const player = getPlayer(playerId);
  if (!player || !player.clubId) return null;
  return publish(
    {
      id: makeId("wants-out", player.clubId, playerId, date),
      date,
      kind: "wants-out",
      clubId: player.clubId,
      playerId,
      text: `${player.name} pide salir del ${clubName(player.clubId)} y busca un nuevo destino.`,
      reliability: 0.7,
      ovr: player.ovr,
    },
    { priority: player.ovr >= RUMOR_RULES.relevantOvr },
  );
}

/** Rumor de club buscando refuerzos en una demarcación concreta. */
export function rumorSearching(clubId: string, group: PositionGroup, date: string): Rumor | null {
  if (seededUnit(clubId, group, date, "search-rumor") > RUMOR_RULES.publishChance) return null;
  return publish({
    id: makeId("searching", clubId, group, date),
    date,
    kind: "searching",
    clubId,
    playerId: null,
    targetClubId: null,
    text: `El ${clubName(clubId)} busca refuerzos para la demarcación de ${GROUP_LABEL[group]}.`,
    reliability: 0.55,
  });
}

/** Rumor de renovación en marcha o cerrada. */
export function rumorRenewal(
  clubId: string,
  playerId: string,
  agreed: boolean,
  date: string,
  reason?: string,
): Rumor | null {
  const player = getPlayer(playerId);
  if (!player) return null;
  return publish({
    id: makeId("renewal", clubId, playerId, date),
    date,
    kind: "renewal",
    clubId,
    playerId,
    targetClubId: clubId,
    text: agreed
      ? `${player.name} renueva con el ${clubName(clubId)}.`
      : reason?.trim() ||
        `El ${clubName(clubId)} negocia la renovación de ${player.name}, sin acuerdo por ahora.`,
    reliability: agreed ? 1 : 0.6,
  });
}

const GROUP_LABEL: Record<PositionGroup, string> = {
  GK: "portería",
  CB: "central",
  FB: "lateral",
  CM: "centro del campo",
  WING: "extremo",
  ST: "delantero centro",
};

/** Datos de una operación cerrada para redactar su noticia. */
export interface ConfirmedTransferRumorOptions {
  fee?: number;
  type?: TransferType;
  isReleaseClause?: boolean;
  /** Nombre del registro, por si el jugador ya no está en el índice. */
  playerName?: string;
  ovr?: number;
  age?: number;
  potential?: number;
}

function formatFee(fee: number): string {
  if (fee >= 1_000_000) {
    const millions = fee / 1_000_000;
    return `${millions.toLocaleString("es-ES", { maximumFractionDigits: 2 })} M€`;
  }
  return `${Math.round(fee).toLocaleString("es-ES")} €`;
}

/**
 * ¿Es una operación que debe verse sí o sí en rumores (saga + oficialidad)?
 * Fichaje/cláusula grande, jugador de primer nivel, agente libre importante
 * o cesión de una promesa. El resto también genera oficialidad, pero sin
 * forzar una saga previa: el feed no se inunda de tanteos menores.
 */
export function isRelevantTransfer(options: ConfirmedTransferRumorOptions): boolean {
  const fee = options.fee ?? 0;
  const ovr = options.ovr ?? 0;
  const isLoan = options.type?.startsWith("loan") ?? false;
  if (isLoan) {
    return (
      ovr >= RUMOR_RULES.relevantOvr ||
      ((options.age ?? 99) <= RUMOR_RULES.loanProspectMaxAge &&
        (ovr >= RUMOR_RULES.loanProspectOvr ||
          (options.potential ?? 0) >= RUMOR_RULES.loanProspectPotential))
    );
  }
  if (options.isReleaseClause && fee >= RUMOR_RULES.relevantClauseFee) return true;
  return fee >= RUMOR_RULES.relevantFee || ovr >= RUMOR_RULES.relevantOvr;
}

/** ¿Ya hubo saga (interés/puja) de este comprador por este jugador hace poco? */
function hasPriorSaga(clubId: string, playerId: string, date: string): boolean {
  const cutoff = Date.parse(date) - 75 * 86_400_000;
  for (let i = rumors.length - 1; i >= 0; i -= 1) {
    const rumor = rumors[i]!;
    if (Date.parse(rumor.date) < cutoff) break;
    if (
      rumor.playerId === playerId &&
      rumor.clubId === clubId &&
      (rumor.kind === "interest" || rumor.kind === "bid-war")
    )
      return true;
  }
  return false;
}

/**
 * Saga garantizada de una operación relevante: si el mercado no había
 * publicado interés de este comprador por el jugador, se publica ahora la
 * noticia de negociación avanzada (con el vendedor explícito, porque al
 * cerrarse el jugador ya figura en el club comprador y el rumor de interés
 * normal se descartaba por eso). Así toda operación grande tiene su
 * secuencia saga → oficialidad en el feed, también en cesiones y cláusulas.
 */
export function rumorTransferSaga(
  clubId: string,
  playerId: string,
  sellerClubId: string | null,
  date: string,
  options: ConfirmedTransferRumorOptions = {},
): Rumor | null {
  // Rumores de clausulazo solo en verano (2026-12-27).
  if (options.isReleaseClause && !canPayReleaseClauseOn(date)) return null;
  const player = getPlayer(playerId);
  const name = options.playerName ?? player?.name;
  if (!name) return null;
  const userClubId = getUserClubId();
  // La negociación del usuario es privada; su oficialidad sí se publica. Un
  // clausulazo contra él también genera saga: no es una negociación suya y
  // la noticia bomba debe tener su secuencia en el feed.
  const clauseAgainstUser =
    options.isReleaseClause && sellerClubId === userClubId && clubId !== userClubId;
  if (userClubId && !clauseAgainstUser && (clubId === userClubId || sellerClubId === userClubId))
    return null;
  if (hasPriorSaga(clubId, playerId, date)) return null;

  const fee = options.fee ?? 0;
  const isLoan = options.type?.startsWith("loan") ?? false;
  const text = options.isReleaseClause
    ? `Bombazo en ciernes: el ${clubName(clubId)} prepara el pago de la cláusula de ${name}${fee > 0 ? ` (${formatFee(fee)})` : ""}${sellerClubId ? ` al ${clubName(sellerClubId)}` : ""}.`
    : isLoan
      ? `El ${clubName(clubId)} negocia la cesión de ${name}${sellerClubId ? ` con el ${clubName(sellerClubId)}` : ""}. La operación está avanzada.`
      : sellerClubId
        ? `Las negociaciones entre el ${clubName(clubId)} y el ${clubName(sellerClubId)} por ${name} están muy avanzadas${fee > 0 ? ` en torno a ${formatFee(fee)}` : ""}. El acuerdo se acerca.`
        : `El ${clubName(clubId)} negocia la llegada de ${name} como agente libre. El acuerdo se acerca.`;

  return publish(
    {
      id: makeId("interest", clubId, playerId, date, "saga"),
      date,
      kind: "interest",
      clubId,
      playerId,
      targetClubId: sellerClubId,
      text,
      reliability: 0.95,
      fee: fee > 0 ? fee : undefined,
      ovr: options.ovr ?? player?.ovr,
    },
    { priority: true },
  );
}

/**
 * Publica la oficialidad de una operación cerrada (fichaje, cesión, agente
 * libre o clausulazo) de cualquier club, incluidos los gigantes. Nunca la
 * bloquea el tope diario por club ni el filtro del club del usuario: es la
 * noticia que el usuario espera encontrar al filtrar el feed por ese equipo.
 */
export function rumorConfirmedTransfer(
  clubId: string,
  playerId: string,
  sellerClubId: string | null,
  date: string,
  options: ConfirmedTransferRumorOptions = {},
): Rumor | null {
  // Noticias de clausulazo solo en verano (2026-12-27).
  if (options.isReleaseClause && !canPayReleaseClauseOn(date)) return null;
  const player = getPlayer(playerId);
  const name = options.playerName ?? player?.name;
  if (!name) return null;

  const fee = options.fee ?? 0;
  const type = options.type ?? (sellerClubId ? "permanent" : "free");
  const isLoan = type.startsWith("loan");
  const kind: RumorKind = options.isReleaseClause ? "clause" : isLoan ? "loan" : "confirmed";
  const feeText = fee > 0 ? ` por ${formatFee(fee)}` : "";
  const text = options.isReleaseClause
    ? `¡Clausulazo! El ${clubName(clubId)} paga la cláusula de ${name}${feeText}${sellerClubId ? ` y se lo lleva del ${clubName(sellerClubId)}` : ""}.`
    : isLoan
      ? `Cesión oficial: ${name} jugará cedido en el ${clubName(clubId)}${sellerClubId ? ` procedente del ${clubName(sellerClubId)}` : ""}${type === "loan-obligation" ? ", con obligación de compra" : type === "loan-option" ? ", con opción de compra" : ""}.`
      : type === "free" || !sellerClubId
        ? `Oficial: ${name} firma como agente libre por el ${clubName(clubId)}.`
        : `Oficial: el ${clubName(clubId)} ficha a ${name} procedente del ${clubName(sellerClubId)}${feeText}.`;

  return publish(
    {
      id: makeId("interest", clubId, playerId, date, "confirmed"),
      date,
      kind,
      clubId,
      playerId,
      targetClubId: sellerClubId,
      text,
      reliability: 1,
      fee: fee > 0 ? fee : undefined,
      ovr: options.ovr ?? player?.ovr,
    },
    { priority: true, allowUserClub: true },
  );
}

/**
 * Crea una confirmación nueva sin borrar el rumor anterior.
 * Así el historial conserva la secuencia "tanteo → negociación → fichaje".
 */
export function confirmRumorForTransfer(
  clubId: string,
  playerId: string,
  sellerClubId: string | null,
  date: string,
  options: ConfirmedTransferRumorOptions = {},
): Rumor | null {
  return rumorConfirmedTransfer(clubId, playerId, sellerClubId, date, options);
}

// ============================================================================
// CONSULTA
// ============================================================================

/** Rumores más recientes primero. */
export function listRumors(limit = 30): Rumor[] {
  return [...rumors].reverse().slice(0, limit);
}

/** Rumores de un club, como comprador o como vendedor (targetClubId). */
export function rumorsForClub(clubId: string, limit = 20): Rumor[] {
  return [...rumors]
    .reverse()
    .filter((rumor) => rumor.clubId === clubId || rumor.targetClubId === clubId)
    .slice(0, limit);
}

/** Rumores sobre un jugador. */
export function rumorsForPlayer(playerId: string, limit = 10): Rumor[] {
  return [...rumors]
    .reverse()
    .filter((rumor) => rumor.playerId === playerId)
    .slice(0, limit);
}

/**
 * Rumores publicados en los últimos días definidos en `RUMOR_RULES`.
 * Además de los más recientes, rescata las oficialidades relevantes de la
 * ventana de frescura: con ~200 rumores/día, un bombazo de hace tres días
 * quedaba fuera del feed sin filtrar aunque siguiera siendo la noticia.
 */
export function freshRumors(date: string, limit = 20): Rumor[] {
  const now = Date.parse(date);
  const window = RUMOR_RULES.freshnessDays * 86_400_000;
  const fresh = [...rumors]
    .reverse()
    .filter((rumor) => Number.isNaN(now) || now - Date.parse(rumor.date) <= window);
  const recent = fresh.slice(0, limit);
  const seen = new Set(recent.map((rumor) => rumor.id));
  const relevantOfficial = fresh
    .filter(
      (rumor) =>
        !seen.has(rumor.id) &&
        isOfficial(rumor) &&
        ((rumor.fee ?? 0) >= RUMOR_RULES.relevantFee ||
          (rumor.ovr ?? 0) >= RUMOR_RULES.relevantOvr),
    )
    .slice(0, 50);
  return [...recent, ...relevantOfficial].sort((a, b) =>
    a.date === b.date ? 0 : a.date < b.date ? 1 : -1,
  );
}

/**
 * Rumores publicados desde una fecha (incluida), de más reciente a más
 * antiguo. Se usa para ver la ventana de mercado completa de un club.
 */
export function rumorsSince(since: string, limit = 1000): Rumor[] {
  return [...rumors]
    .reverse()
    .filter((rumor) => rumor.date >= since)
    .slice(0, limit);
}

/** Vacía los rumores (al cargar otra partida). */
export function resetRumors(): void {
  rumors.length = 0;
  rumorIds.clear();
}

/** Rumores serializables para guardar con la partida. */
export function snapshotRumors(): Rumor[] {
  return [...rumors];
}

/** Restaura los rumores desde una partida guardada. */
export function restoreRumors(saved: readonly Rumor[]): void {
  rumors.length = 0;
  rumorIds.clear();
  rumors.push(...saved.slice(-RUMOR_RULES.maxStored));
  for (const rumor of rumors) rumorIds.add(rumor.id);
}
