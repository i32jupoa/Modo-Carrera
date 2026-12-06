import { TeamLogo } from "@/components/TeamLogo";
import type { Team } from "@/data/teams";
import { CountUp } from "@/components/central/ClubHeader";
import { leagueNameOf } from "@/components/central/centralUtils";

/** Cabecera del Chat: misma pieza que la de Plantilla, con las cifras del vestuario. */
export function ChatHeader({
  team,
  season,
  stats,
}: {
  team: Team;
  season: string;
  stats: {
    conversations: number;
    unread: number;
    awaiting: number;
    minutes: number;
    promises: number;
    morale: number | null;
  };
}) {
  const items: { label: string; value: number | null; hint?: string }[] = [
    { label: "Chats", value: stats.conversations, hint: "Conversaciones abiertas" },
    { label: "Sin leer", value: stats.unread, hint: "Mensajes sin leer" },
    { label: "Responder", value: stats.awaiting, hint: "Esperan tu respuesta" },
    { label: "Minutos", value: stats.minutes, hint: "Peticiones de minutos sin contestar" },
    { label: "Promesas", value: stats.promises, hint: "Promesas activas" },
    { label: "Ánimo", value: stats.morale, hint: "Ánimo medio de la plantilla (0-100)" },
  ];

  return (
    <header className="ct-club sq-head ct-reveal" style={{ ["--i" as string]: 0 }}>
      <div className="ct-club__identity">
        <div className="ct-club__crest">
          <TeamLogo teamName={team.name} leagueName={leagueNameOf(team.league)} size={60} />
        </div>
        <div className="min-w-0">
          <p className="ct-eyebrow">Vestuario</p>
          <h1 className="ct-club__name">Chat</h1>
          <p className="ct-club__meta">
            <span>{team.name}</span>
            <span aria-hidden="true">·</span>
            <span>Temporada {season}</span>
          </p>
        </div>
      </div>

      <dl className="ct-club__stats">
        {items.map((item) => (
          <div key={item.label} className="ct-stat" title={item.hint}>
            <dt className="ct-stat__label">{item.label}</dt>
            <dd className="ct-stat__value">
              {item.value === null ? "—" : <CountUp value={item.value} />}
            </dd>
          </div>
        ))}
      </dl>
    </header>
  );
}
