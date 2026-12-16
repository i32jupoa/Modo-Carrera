import React from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getAllTeams, getLeagueTier, overall, LEAGUES } from "@/data/teams";
import { getClubBrandColors } from "@/data/clubBrandColors";
import { getTeamLocationName } from "@/lib/teamGeography";
import { TeamLogo } from "@/components/TeamLogo";
import { LeagueLogo } from "@/components/LeagueLogo";
import {
  getTeamCategory,
  getTeamDifficulty,
  CATEGORY_COLORS,
  DIFFICULTY_COLORS,
} from "@/lib/utils";
import { getRivals } from "@/data/teamExtras";
import { realRecentTrophies } from "@/data/leagueWinners";
import { getClubExtra } from "@/data/clubExtras";
import { squadForTeam, marketValueEuros } from "@/store/playersStore";
import { usePlayersReady } from "@/components/PlayersLoading";
import { computeTeamRatingFromSquad, finalizeTeamRating } from "@/lib/teamRating";
import {
  bestFormationForSquad,
  estimateTactics,
  estimatedEleven,
  elevenAverage,
  getTeamStyle,
  levelLabel,
  styleLabel,
} from "@/lib/teamProfile";
import { TypicalElevenPitch } from "@/components/TypicalElevenPitch";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { CountryFlag } from "@/components/CountryFlag";
import { faceUrl } from "@/lib/playerFaces";
import { getClubProfile } from "@/lib/transfers/ClubStrategy";
import { getRealisticTeamObjectives } from "@/lib/teamObjectives";
import { initialBudget } from "@/lib/transfers/BudgetManager";
import { getClubWageBill } from "@/lib/transfers/PlayerIndex";
import { buildPositions, formatPositionLabel } from "@/lib/positions";
import {
  Activity,
  Trophy,
  Users,
  Building2,
  Target,
  Wallet,
  Swords,
  History,
  Sparkles,
} from "lucide-react";

export default function ClubPreviewModal({
  teamId,
  open,
  onOpenChange,
  onStart,
}: {
  teamId: string | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onStart: (id: string) => void;
}) {
  const team = teamId
    ? getAllTeams({ teamLeagueOverrides: {} }).find((t) => t.id === teamId) || null
    : null;

  // Fase I-B: la plantilla sale del detalle perezoso; si aún no llegó, se
  // dispara la carga y la plantilla se recalcula al estar lista.
  const { ready: catalogReady } = usePlayersReady();

  // Plantilla completa desde el dataset de jugadores y el registro de traspasos.
  const squad = React.useMemo(() => {
    if (!teamId) return [];
    return squadForTeam(teamId)
      .slice()
      .sort((a, b) => (b.OVR || 0) - (a.OVR || 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamId, catalogReady]);

  const calculatedRatings = React.useMemo(() => {
    if (!team || squad.length === 0)
      return team ? { att: team.att, mid: team.mid, def: team.def } : null;
    const rated = squad.map((player) => {
      const line = posLine(player.Position);
      return {
        rating: Number(player.OVR) || 0,
        position: line === "—" ? "MID" : line,
        age: Number(player.Age) || undefined,
      };
    });
    return finalizeTeamRating(
      computeTeamRatingFromSquad(rated, { att: team.att, mid: team.mid, def: team.def }),
      getLeagueTier(team.league),
    );
  }, [team, squad]);

  if (!team) return null;

  const profileTeam = { ...team, ...(calculatedRatings ?? {}) };
  const ov = overall(profileTeam);
  const category = getTeamCategory(profileTeam);
  const difficulty = getTeamDifficulty(ov);
  const objectives = getRealisticTeamObjectives(team, { teamLeagueOverrides: {} });
  const clubProfile = getClubProfile(team.id);
  const startBudget = initialBudget(clubProfile);
  const wageBill = getClubWageBill(team.id);
  const initialWageBudget = Math.round(startBudget * 0.2);
  const squadAverage =
    squad.length > 0
      ? squad.reduce((sum, player) => sum + (player.OVR || 0), 0) / squad.length
      : overall(team);
  const squadValue = Math.round(
    squad.reduce(
      (sum, player) => sum + marketValueEuros(player, team.id, team.league, squadAverage),
      0,
    ) / 1_000_000,
  );
  const rivals = getRivals(team, { teamLeagueOverrides: {} });
  const recentTrophies = realRecentTrophies(team.name, team.league);
  const topPlayers = squad.slice(0, 5);
  const leagueTier = getLeagueTier(team.league);
  const ageValues = squad
    .map((player) => Number(player.Age))
    .filter((age) => Number.isFinite(age) && age > 14);
  const averageAge =
    ageValues.length > 0 ? ageValues.reduce((sum, age) => sum + age, 0) / ageValues.length : null;
  const lineMetrics = (
    [
      { key: "GK", label: "Porteros" },
      { key: "DEF", label: "Defensas" },
      { key: "MID", label: "Centrocampistas" },
      { key: "FWD", label: "Delanteros" },
    ] as const
  ).map((line) => {
    const players = squad.filter((player) => posLine(player.Position) === line.key);
    const average =
      players.length > 0
        ? players.reduce((sum, player) => sum + (Number(player.OVR) || 0), 0) / players.length
        : 0;
    return { ...line, count: players.length, average };
  });
  const attributeProfile = [
    { label: "Ataque", value: profileTeam.att },
    { label: "Medio", value: profileTeam.mid },
    { label: "Defensa", value: profileTeam.def },
  ].sort((a, b) => b.value - a.value);
  const brand = getClubBrandColors(
    team.name,
    team.color || "#64748b",
    team.secondaryColor || "#e2e8f0",
  );
  const teamColor = brand.primary;
  const teamSecondaryColor = brand.secondary;
  const tacticalStyle = getTeamStyle(profileTeam);
  const starFormation = squad.length
    ? bestFormationForSquad(squad, profileTeam)
    : estimateTactics(profileTeam).formation;
  const starEleven = squad.length ? estimatedEleven(starFormation, squad) : [];
  const starElevenAverage = elevenAverage(starEleven);
  const extra = getClubExtra(team.name);
  const catCol = CATEGORY_COLORS[category];
  const difCol = DIFFICULTY_COLORS[difficulty];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="club-preview-modal max-w-6xl w-full"
        style={
          {
            "--club-accent": teamColor,
            "--club-secondary": teamSecondaryColor,
          } as React.CSSProperties
        }
      >
        <div className="club-preview-modal__inner animate-fade-in">
          {/* CABECERA DEL CLUB */}
          <header className="club-preview-hero">
            <div className="club-preview-hero__crest">
              <TeamLogo
                teamName={team.name}
                leagueName={LEAGUES[team.league]?.name ?? team.league}
                size={94}
              />
            </div>
            <div className="club-preview-hero__copy">
              <div className="club-preview-hero__eyebrow">INFORME DE CLUB · NUEVA CARRERA</div>
              <h2>{team.name}</h2>
              <div className="club-preview-hero__city">
                {getTeamLocationName(team) ?? "Ubicación no registrada"} ·{" "}
                {LEAGUES[team.league]?.country ?? extra?.country ?? "—"}
              </div>
              <div className="club-preview-hero__tags">
                <span className="club-preview-hero__tag">
                  <LeagueLogo league={LEAGUES[team.league]?.name ?? team.league} size="sm" />
                  {LEAGUES[team.league]?.name ?? team.league}
                </span>
                <span className={`club-preview-hero__tag ${catCol.bg} ${catCol.text}`}>
                  {category}
                </span>
                <span className={`club-preview-hero__tag ${difCol.bg} ${difCol.text}`}>
                  Reto {difficulty}
                </span>
              </div>
            </div>
            <div className="club-preview-hero__rating">
              <strong>{ov}</strong>
              <span>VALORACIÓN</span>
            </div>
          </header>

          {/* MÉTRICAS DE ARRANQUE — las mismas cifras utilizadas al crear la partida */}
          <div className="club-preview-launch-metrics">
            <div className="club-preview-launch-metric">
              <span>Presupuesto inicial</span>
              <strong>{formatCompactMoney(startBudget)}</strong>
            </div>
            <div className="club-preview-launch-metric">
              <span>Bolsa salarial prevista</span>
              <strong>{formatCompactMoney(initialWageBudget)}</strong>
            </div>
            <div className="club-preview-launch-metric">
              <span>Masa salarial</span>
              <strong>{formatCompactMoney(wageBill)}</strong>
            </div>
            <div className="club-preview-launch-metric">
              <span>Valor de mercado estimado</span>
              <strong>{formatCompactMoney(squadValue * 1_000_000)}</strong>
            </div>
          </div>

          {/* TABS */}
          <Tabs defaultValue="resumen" className="club-preview-tabs">
            <TabsList className="club-preview-tabs-list">
              <TabsTrigger value="resumen" className="club-preview-tab">
                <Sparkles className="h-3.5 w-3.5" />
                Resumen
              </TabsTrigger>
              <TabsTrigger value="plantilla" className="club-preview-tab">
                <Users className="h-3.5 w-3.5" />
                Plantilla
              </TabsTrigger>
              <TabsTrigger value="identidad" className="club-preview-tab">
                <Activity className="h-3.5 w-3.5" />
                Estilo y XI
              </TabsTrigger>
              <TabsTrigger value="estadio" className="club-preview-tab">
                <Building2 className="h-3.5 w-3.5" />
                Estadio
              </TabsTrigger>
              <TabsTrigger value="objetivos" className="club-preview-tab">
                <Target className="h-3.5 w-3.5" />
                Objetivos
              </TabsTrigger>
              <TabsTrigger value="economia" className="club-preview-tab">
                <Wallet className="h-3.5 w-3.5" />
                Economía
              </TabsTrigger>
              <TabsTrigger value="rivales" className="club-preview-tab">
                <Swords className="h-3.5 w-3.5" />
                Rivales
              </TabsTrigger>
              <TabsTrigger value="historial" className="club-preview-tab">
                <History className="h-3.5 w-3.5" />
                Palmarés
              </TabsTrigger>
            </TabsList>

            {/* RESUMEN */}
            <TabsContent value="resumen" className="club-preview-modal__content mt-4 space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <StatBlock label="Ataque" value={profileTeam.att} color={teamColor} />
                <StatBlock label="Medio" value={profileTeam.mid} color={teamSecondaryColor} />
                <StatBlock label="Defensa" value={profileTeam.def} color={teamColor} />
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <Mini
                  label="Nivel de liga"
                  value={leagueTier === 1 ? "1ª división" : `${leagueTier}º nivel`}
                />
                <Mini label="Plantilla" value={`${squad.length} jugadores`} />
                <Mini label="Media plantilla" value={`${Math.round(squadAverage)} OVR`} />
                <Mini
                  label="Edad media"
                  value={
                    averageAge === null
                      ? "Sin datos"
                      : `${averageAge.toFixed(1).replace(".", ",")} años`
                  }
                />
              </div>
              <div className="club-preview-analysis">
                <div className="club-preview-analysis__heading">
                  <span>LECTURA DE PLANTILLA</span>
                  <span>
                    Potencia financiera estimada{" "}
                    <b>{Math.round(clubProfile.financialPower * 100)}/100</b>
                  </span>
                </div>
                <div className="club-preview-analysis__attributes">
                  <div>
                    <small>PUNTO FUERTE</small>
                    <strong>{attributeProfile[0].label}</strong>
                    <b>{attributeProfile[0].value}</b>
                  </div>
                  <div>
                    <small>MAYOR MARGEN DE MEJORA</small>
                    <strong>{attributeProfile[2].label}</strong>
                    <b>{attributeProfile[2].value}</b>
                  </div>
                </div>
                <div className="club-preview-analysis__lines">
                  {lineMetrics.map((line) => (
                    <div className="club-preview-analysis__line" key={line.key}>
                      <div>
                        <span>{line.label}</span>
                        <b>
                          {line.count} · {line.count > 0 ? `${Math.round(line.average)} OVR` : "—"}
                        </b>
                      </div>
                      <div className="club-preview-analysis__track">
                        <i
                          style={{
                            width: `${Math.min(100, (line.count / Math.max(1, ...lineMetrics.map((item) => item.count))) * 100)}%`,
                            background: teamColor,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="rounded-xl p-4 border border-white/10 bg-white/[0.03]">
                <div className="text-xs uppercase tracking-wider text-white/50 mb-2">
                  Resumen del proyecto
                </div>
                <p className="text-sm text-white/85 leading-relaxed">
                  {category === "Elite Mundial" || category === "Gigante"
                    ? `${team.name} parte con una plantilla de primer nivel. El reto está en mantener el nivel competitivo, gestionar el vestuario y convertir la superioridad deportiva en títulos.`
                    : category === "Aspirante"
                      ? `${team.name} tiene una base competitiva para pelear por objetivos ambiciosos. El proyecto pasa por reforzar las posiciones clave y mantener una progresión sostenible.`
                      : category === "Media tabla"
                        ? `${team.name} cuenta con margen para crecer. La prioridad es consolidar el rendimiento, mejorar la plantilla y convertir el proyecto en una presencia habitual en la zona alta.`
                        : `${team.name} parte con un reto de reconstrucción. El objetivo es hacer crecer el club paso a paso, proteger la economía y elevar el nivel de la plantilla.`}
                </p>
              </div>
              <div className="rounded-xl p-4 border border-white/10 bg-white/[0.03]">
                <div className="flex items-center justify-between mb-3">
                  <div className="text-xs uppercase tracking-wider text-white/50">
                    Jugadores clave
                  </div>
                  <div className="text-[10px] text-white/40">
                    Media y retratos de la base de jugadores
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {topPlayers.slice(0, 4).map((player, i) => (
                    <div
                      key={String(player.ID ?? i)}
                      className="flex items-center gap-3 rounded-lg bg-white/[0.035] border border-white/8 p-2.5"
                    >
                      <PlayerFace
                        name={player.Name}
                        image={player.card}
                        role={roleFromPosition(player.Position)}
                        size={38}
                      />
                      <div
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-xs font-black text-white"
                        style={{ background: teamColor }}
                      >
                        {player.OVR}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-bold text-white truncate">{player.Name}</div>
                        <div className="text-[11px] text-white/45">
                          {formatPositionLabel(player.Position)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </TabsContent>

            {/* PLANTILLA */}
            <TabsContent value="plantilla" className="club-preview-modal__content mt-4">
              <SquadView squad={squad} teamColor={teamColor} />
            </TabsContent>

            {/* IDENTIDAD DEPORTIVA Y ONCE IDEAL */}
            <TabsContent value="identidad" className="club-preview-modal__content mt-4 space-y-4">
              <div className="club-preview-style-grid">
                <div className="club-preview-style-card club-preview-style-card--featured">
                  <span>ESTILO DE JUEGO</span>
                  <strong>{styleLabel(tacticalStyle.style)}</strong>
                  <small>Perfil táctico del equipo</small>
                </div>
                <div className="club-preview-style-card">
                  <span>PRESIÓN</span>
                  <strong>{levelLabel(tacticalStyle.pressure)}</strong>
                  <small>Intensidad sin balón</small>
                </div>
                <div className="club-preview-style-card">
                  <span>LÍNEA DEFENSIVA</span>
                  <strong>{levelLabel(tacticalStyle.defenseLine)}</strong>
                  <small>Altura del bloque</small>
                </div>
                <div className="club-preview-style-card">
                  <span>FORMACIÓN</span>
                  <strong>{starFormation.replace("Táctica ", "")}</strong>
                  <small>Mejor encaje por posiciones</small>
                </div>
              </div>
              <div className="club-preview-xi-panel">
                <div className="club-preview-xi-panel__heading">
                  <div>
                    <span>ONCE ESTRELLA</span>
                    <h3>El mejor once de {team.name}</h3>
                    <p>
                      Seleccionado según la media y la compatibilidad posicional de cada futbolista.
                    </p>
                  </div>
                  <div className="club-preview-xi-panel__rating">
                    <strong>{starEleven.length ? starElevenAverage : "—"}</strong>
                    <small>MEDIA XI</small>
                  </div>
                </div>
                {starEleven.length ? (
                  <div className="club-preview-xi-layout">
                    <TypicalElevenPitch
                      eleven={starEleven}
                      formation={starFormation}
                      className="mx-auto w-full max-w-[350px]"
                      showClubCrests={false}
                    />
                    <div className="club-preview-xi-list">
                      {starEleven.map((slot, index) => (
                        <div className="club-preview-xi-player" key={`${slot.label}-${index}`}>
                          <PlayerFace
                            name={slot.player?.Name ?? "Vacante"}
                            image={slot.player?.card}
                            role={roleFromPosition(slot.label)}
                            size={34}
                          />
                          <span className="club-preview-xi-player__position">{slot.label}</span>
                          <span className="club-preview-xi-player__name">
                            {slot.player?.Name ?? "Sin jugador"}
                          </span>
                          <strong>{slot.player?.OVR ?? "—"}</strong>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="club-preview-xi-empty">
                    No hay suficientes registros de jugadores para calcular un once ideal.
                  </div>
                )}
              </div>
              <p className="club-preview-data-note">
                Las medias, posiciones, edades y retratos proceden de la base de jugadores del
                juego. El estilo y el once se calculan con el modelo táctico interno; no se
                presentan como estadísticas de partidos reales.
              </p>
            </TabsContent>

            {/* ESTADIO */}
            <TabsContent value="estadio" className="club-preview-modal__content mt-4">
              <div
                className="rounded-xl p-6 border border-white/10 text-center"
                style={{
                  background: `radial-gradient(circle at 50% 0%, ${teamColor}25, transparent 62%), linear-gradient(145deg, #101923, #070b11)`,
                }}
              >
                <Building2 className="h-12 w-12 mx-auto mb-3 text-white/60" />
                <div className="text-lg font-black text-white">
                  {extra?.stadium ?? "Datos no disponibles"}
                </div>
                <div className="text-xs text-white/60 mt-1 mb-4">
                  Casa de {team.name} ·{" "}
                  {extra?.country ?? LEAGUES[team.league]?.country ?? "País no registrado"}
                </div>
                <div className="grid grid-cols-3 gap-3 mt-4">
                  <Mini
                    label="Aforo"
                    value={extra?.capacity ? `${extra.capacity.toLocaleString("es-ES")} pl.` : "—"}
                  />
                  <Mini label="Año constr." value={extra?.year ? `${extra.year}` : "—"} />
                  <Mini
                    label="Competición"
                    value={extra?.league ?? LEAGUES[team.league]?.name ?? "—"}
                  />
                </div>
              </div>
            </TabsContent>

            {/* OBJETIVOS */}
            <TabsContent value="objetivos" className="club-preview-modal__content mt-4">
              <div className="text-xs uppercase tracking-wider text-white/50 mb-3">
                Objetivos de temporada
              </div>
              <div className="space-y-2">
                {objectives.map((o, i) => (
                  <div
                    key={i}
                    className="flex items-center gap-3 p-3 rounded-lg bg-white/[0.04] border border-white/8 animate-slide-in"
                    style={{ animationDelay: `${i * 0.05}s` }}
                  >
                    <Trophy className="h-4 w-4 flex-shrink-0" style={{ color: teamColor }} />
                    <span className="text-sm text-white/90">{o}</span>
                  </div>
                ))}
              </div>

              <div className="mt-6 text-xs uppercase tracking-wider text-white/50 mb-3">
                Perfil de reto estimado
              </div>
              <div className="space-y-2.5">
                {[
                  { label: "Éxito nacional", value: Math.min(100, ov + 10) },
                  { label: "Éxito continental", value: Math.max(0, ov - 5) },
                  { label: "Economía sana", value: Math.min(100, 50 + (ov - 70)) },
                  { label: "Desarrollo juvenil", value: Math.min(100, 40 + (ov - 70)) },
                  { label: "Prestigio", value: Math.min(100, ov) },
                ].map((e) => (
                  <div key={e.label}>
                    <div className="flex items-center justify-between text-xs text-white/60 mb-1">
                      <div>{e.label}</div>
                      <div className="font-bold">{e.value}%</div>
                    </div>
                    <div className="w-full h-2 rounded-full bg-white/[0.08] overflow-hidden">
                      <div
                        className="h-2 rounded-full transition-all duration-800"
                        style={{
                          background: `linear-gradient(90deg, ${teamColor}, #ffffff66)`,
                          width: `${e.value}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </TabsContent>

            {/* FINANZAS */}
            <TabsContent value="economia" className="club-preview-modal__content mt-4 space-y-4">
              <div className="rounded-2xl border border-primary/20 bg-primary/[0.06] p-4">
                <div className="flex items-start gap-3">
                  <Wallet className="h-5 w-5 text-primary mt-0.5" />
                  <div>
                    <div className="text-sm font-black text-white">
                      Economía inicial de la partida
                    </div>
                    <div className="text-xs text-white/55 mt-1">
                      El presupuesto mostrado aquí es el que recibe el club al crear la carrera. La
                      bolsa salarial inicial es el 20% de ese presupuesto, exactamente igual que en
                      el estado inicial del juego.
                    </div>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <FinBlock
                  label="Presupuesto inicial"
                  value={formatCompactMoney(startBudget)}
                  color={teamColor}
                />
                <FinBlock
                  label="Bolsa salarial inicial"
                  value={formatCompactMoney(initialWageBudget)}
                  color={teamSecondaryColor}
                />
                <FinBlock
                  label="Masa salarial actual"
                  value={formatCompactMoney(wageBill)}
                  color={teamColor}
                />
                <FinBlock
                  label="Valor estimado de plantilla"
                  value={formatCompactMoney(squadValue * 1_000_000)}
                  color={teamSecondaryColor}
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <Mini
                  label="Poder financiero del club"
                  value={`${Math.round(clubProfile.financialPower * 100)}/100`}
                />
                <Mini
                  label="Reputación del club"
                  value={`${Math.round(clubProfile.reputation * 100)}/100`}
                />
              </div>
            </TabsContent>

            {/* RIVALES */}
            <TabsContent value="rivales" className="club-preview-modal__content mt-4">
              <div className="text-xs uppercase tracking-wider text-white/50 mb-3">
                Rivales clásicos
              </div>
              {rivals.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {rivals.map((r) => (
                    <div
                      key={r.id}
                      className="flex items-center gap-3 p-3 rounded-xl border border-white/10 bg-white/[0.04]"
                      style={{ borderLeft: `4px solid ${r.color || "#ef4444"}` }}
                    >
                      <div className="w-12 h-12 rounded-lg bg-black/40 flex items-center justify-center p-1.5 flex-shrink-0">
                        <TeamLogo
                          teamName={r.name}
                          leagueName={LEAGUES[r.league]?.name ?? r.league}
                          size={40}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-white truncate">{r.name}</div>
                        <div className="text-xs text-white/50">
                          OVR {overall(r)} · {r.city}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-white/50">Sin rivalidades históricas registradas.</div>
              )}
            </TabsContent>

            {/* PALMARÉS */}
            <TabsContent value="historial" className="club-preview-modal__content mt-4">
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 mb-4">
                <div className="text-sm font-black text-white">Palmarés reciente registrado</div>
                <div className="text-xs text-white/50 mt-1">
                  Solo se muestran títulos que están documentados en la base histórica del juego; no
                  se generan posiciones ni goleadores ficticios.
                </div>
              </div>
              <div className="space-y-2">
                {Object.entries(recentTrophies).map(([season, trophies]) => (
                  <div
                    key={season}
                    className="flex items-center gap-4 p-3 rounded-lg bg-white/[0.04] border border-white/8"
                  >
                    <div className="text-xs font-mono text-white/50 w-12">{season}</div>
                    <div className="flex-1 flex flex-wrap gap-1.5">
                      {trophies.length > 0 ? (
                        trophies.map((trophy, i) => (
                          <span
                            key={`${season}-${i}`}
                            className="text-[10px] px-2 py-1 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 font-bold uppercase"
                          >
                            🏆 {trophy}
                          </span>
                        ))
                      ) : (
                        <span className="text-xs text-white/30">Sin títulos registrados</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </TabsContent>
          </Tabs>

          {/* ACCIONES */}
          <footer className="club-preview-cta">
            <span className="club-preview-cta__hint">
              Podrás ajustar tu plantilla y estrategia al comenzar la carrera.
            </span>
            <div className="club-preview-cta__buttons">
              <button onClick={() => onOpenChange(false)} className="club-preview-cta__back">
                Volver al selector
              </button>
              <button
                onClick={() => {
                  onOpenChange(false);
                  onStart(team.id);
                }}
                className="club-preview-cta__start"
              >
                Comenzar carrera <Sparkles className="h-3.5 w-3.5" />
              </button>
            </div>
          </footer>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function StatBlock({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="club-preview-stat rounded-xl p-4 border border-white/10 bg-white/[0.03] text-center">
      <div className="text-[10px] uppercase tracking-wider text-white/50 mb-2">{label}</div>
      <div className="club-preview-stat__number text-3xl font-black" style={{ color }}>
        {value}
      </div>
      <div className="mt-2 w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
        <div className="h-full rounded-full" style={{ width: `${value}%`, background: color }} />
      </div>
    </div>
  );
}
function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="club-preview-modal__panel rounded-lg p-3 bg-white/[0.05] border border-white/8">
      <div className="text-[10px] uppercase tracking-wider text-white/50">{label}</div>
      <div className="text-sm font-bold text-white mt-1">{value}</div>
    </div>
  );
}
function formatCompactMoney(value: number): string {
  const amount = Math.max(0, Math.round(value));
  const millions = amount / 1_000_000;
  if (millions >= 1) return `€${millions.toLocaleString("es-ES", { maximumFractionDigits: 1 })} M`;
  const thousands = amount / 1_000;
  return `€${thousands.toLocaleString("es-ES", { maximumFractionDigits: 0 })} K`;
}

function FinBlock({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div className="rounded-xl p-4 border bg-white/[0.03]" style={{ borderColor: `${color}33` }}>
      <div className="text-xs text-white/50 mb-1">{label}</div>
      <div className="text-2xl font-black" style={{ color }}>
        {value}
      </div>
    </div>
  );
}

// Group player positions into lines (GK / DEF / MID / FWD)
function posLine(pos: string | undefined): "GK" | "DEF" | "MID" | "FWD" | "—" {
  if (!pos) return "—";
  const primary = buildPositions(pos, undefined)[0];
  if (!primary) return "—";
  if (primary === "GK") return "GK";
  if (["DFC", "LD", "LI"].includes(primary)) return "DEF";
  if (["MCD", "MC", "MCO", "MD", "MI"].includes(primary)) return "MID";
  if (["ED", "EI", "DC"].includes(primary)) return "FWD";
  return "—";
}

function SquadView({ squad, teamColor }: { squad: any[]; teamColor: string }) {
  const positionOrder = ["GK", "DFC", "LI", "LD", "MCD", "MC", "MCO", "MI", "MD", "EI", "ED", "DC"];
  const sections: { key: "GK" | "DEF" | "MID" | "FWD"; label: string }[] = [
    { key: "GK", label: "PORTEROS" },
    { key: "DEF", label: "DEFENSAS" },
    { key: "MID", label: "CENTROCAMPISTAS" },
    { key: "FWD", label: "DELANTEROS" },
  ];
  const sortedPlayers = (squad ?? []).slice().sort((a, b) => {
    const aPositions = buildPositions(a.Position, a["Alternative positions"]);
    const bPositions = buildPositions(b.Position, b["Alternative positions"]);
    const aPrimary = aPositions[0] ?? String(a.Position ?? "").toUpperCase();
    const bPrimary = bPositions[0] ?? String(b.Position ?? "").toUpperCase();
    const aIndex = positionOrder.indexOf(aPrimary);
    const bIndex = positionOrder.indexOf(bPrimary);
    return (
      (aIndex < 0 ? 99 : aIndex) - (bIndex < 0 ? 99 : bIndex) ||
      String(a.Name ?? "").localeCompare(String(b.Name ?? ""), "es", { sensitivity: "base" })
    );
  });

  if (!sortedPlayers.length) {
    return (
      <div className="club-preview-squad-empty">
        <strong>Plantilla no disponible</strong>
        <span>No hay jugadores registrados para este club en la base de datos local.</span>
      </div>
    );
  }

  return (
    <div
      className="club-preview-squad club-preview-squad--table"
      style={{ "--club-accent": teamColor } as React.CSSProperties}
    >
      <div className="club-preview-squad__table-wrap">
        <table className="club-preview-squad__table">
          <thead>
            <tr>
              <th scope="col">JUGADOR</th>
              <th scope="col">MEDIA</th>
              <th scope="col">NACIONALIDAD</th>
              <th scope="col">EDAD</th>
            </tr>
          </thead>
          {sections.map((section) => {
            const players = sortedPlayers.filter(
              (player) => posLine(player.Position) === section.key,
            );
            if (!players.length) return null;
            return (
              <tbody key={section.key}>
                <tr className="club-preview-squad__group-row">
                  <th colSpan={4} scope="colgroup">
                    {section.label}
                  </th>
                </tr>
                {players.map((player, index) => {
                  const positions = buildPositions(
                    player.Position,
                    player["Alternative positions"],
                  );
                  const age = Number(player.Age);
                  const playerKey = player.ID ?? `${player.Name}-${section.key}-${index}`;
                  return (
                    <tr key={playerKey}>
                      <td>
                        <div className="club-preview-squad__player-cell">
                          <PlayerFace
                            name={player.Name ?? "Jugador sin nombre"}
                            image={faceUrl(player.ID, player.card)}
                            role={roleFromPosition(player.Position)}
                            size={38}
                          />
                          <div className="club-preview-squad__player-copy">
                            {/* Nombre en columna fija + bandera justo después,
                                alineada en la misma x en todas las filas. */}
                            <span
                              className="club-preview-squad__player-name"
                              style={{
                                display: "grid",
                                gridTemplateColumns: "minmax(0, 11rem) 1.25rem",
                                alignItems: "center",
                                columnGap: "0.375rem",
                              }}
                            >
                              <span className="truncate">
                                {player.Name ?? "Jugador sin nombre"}
                              </span>
                              <CountryFlag country={player.Nation} size="sm" />
                            </span>
                            <span className="club-preview-squad__positions">
                              {positions.length
                                ? positions.join(" · ")
                                : formatPositionLabel(player.Position)}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="club-preview-squad__ovr">
                        {Number.isFinite(Number(player.OVR)) && Number(player.OVR) > 0
                          ? Math.round(Number(player.OVR))
                          : "—"}
                      </td>
                      {/* La bandera va tras el nombre; aquí queda el texto. */}
                      <td className="club-preview-squad__nation">{player.Nation || "—"}</td>
                      <td className="club-preview-squad__age">
                        {Number.isFinite(age) && age > 0 ? `${age} años` : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            );
          })}
        </table>
      </div>
    </div>
  );
}
