import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { CountryFlag } from "@/components/CountryFlag";
import { ACADEMY_FACILITIES, ACADEMY_LIMITS } from "@/lib/academy/academyConstants";
import type { AcademyPlayer } from "@/lib/academy/academyTypes";

function Effect({ label, value }: { label: string; value: string }) {
  return (
    <div className="cn-dlg__effect">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

const money = (v: number) => `${v.toLocaleString("es-ES")} €`;

export function ReleaseDialog({
  player,
  onCancel,
  onConfirm,
}: {
  player: AcademyPlayer;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="cn-dlg max-w-md">
        <DialogHeader>
          <DialogTitle className="cn-dlg__title">Liberar canterano</DialogTitle>
          <DialogDescription>
            Vas a retirar definitivamente a{" "}
            <strong className="text-foreground">{player.name}</strong> de la cantera. Esta decisión
            no se puede deshacer.
          </DialogDescription>
        </DialogHeader>
        <div className="cn-dlg__player">
          <PlayerFace
            name={player.name}
            role={roleFromPosition(player.positions[0] ?? "CM")}
            size={48}
          />
          <div className="min-w-0">
            <p className="cn-dlg__name">{player.name}</p>
            <p className="cn-dlg__sub flex items-center gap-1.5">
              <CountryFlag country={player.nation} size="sm" />
              <span>
                Media {Math.round(player.ovr)} · {player.age} años · {player.nation}
              </span>
            </p>
          </div>
        </div>
        <p className="cn-dlg__note">
          Desaparecerá de la cantera y de los registros dinámicos asociados a ella.
        </p>
        <div className="cn-dlg__actions">
          <button type="button" className="cn-btn" onClick={onCancel}>
            Cancelar
          </button>
          <button type="button" className="cn-btn cn-btn--danger" onClick={onConfirm}>
            Liberar jugador
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function UpgradeDialog({
  type,
  facilityLevel,
  coachLevel,
  coachSpecialty,
  onCancel,
  onConfirm,
}: {
  type: "facility" | "coach";
  facilityLevel: number;
  coachLevel: number;
  coachSpecialty: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const nextFacility = Math.min(ACADEMY_FACILITIES.max, facilityLevel + 1);
  const nextCoach = Math.min(5, coachLevel + 1);
  const mult = (l: number) =>
    `${Math.round((ACADEMY_FACILITIES.progressionMultiplierByLevel[l - 1] ?? 1) * 100)}%`;
  const pot = (l: number) => ACADEMY_FACILITIES.potentialBonusByLevel[l] ?? 0;
  const ovr = (l: number) => ACADEMY_FACILITIES.ovrBonusByLevel[l] ?? 0;
  const intake = (l: number) => ACADEMY_FACILITIES.annualIntakeBonusByLevel[l] ?? 0;
  const cost =
    type === "facility"
      ? (ACADEMY_LIMITS.facilityUpgradeCosts[nextFacility] ?? 0)
      : (ACADEMY_LIMITS.youthCoachUpgradeCosts[nextCoach] ?? 0);
  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="cn-dlg max-w-lg">
        <DialogHeader>
          <DialogTitle className="cn-dlg__title">
            {type === "facility" ? "Mejorar instalaciones" : "Mejorar entrenador juvenil"}
          </DialogTitle>
          <DialogDescription>Revisa qué cambia antes de gastar el presupuesto.</DialogDescription>
        </DialogHeader>
        <p className="cn-dlg__level">
          Nivel {type === "facility" ? facilityLevel : coachLevel} →{" "}
          {type === "facility" ? nextFacility : nextCoach}
        </p>
        <dl className="cn-dlg__effects">
          {type === "facility" ? (
            <>
              <Effect label="Progresión" value={`${mult(facilityLevel)} → ${mult(nextFacility)}`} />
              <Effect
                label="POT adicional"
                value={`+${pot(facilityLevel)} → +${pot(nextFacility)}`}
              />
              <Effect
                label="Media inicial"
                value={`+${ovr(facilityLevel)} → +${ovr(nextFacility)}`}
              />
              <Effect
                label="Promoción anual"
                value={`+${intake(facilityLevel)} → +${intake(nextFacility)}`}
              />
            </>
          ) : (
            <>
              <Effect
                label="Progresión base"
                value={`+${(coachLevel * 3.5).toFixed(1)}% → +${(nextCoach * 3.5).toFixed(1)}%`}
              />
              <Effect label={`Especialidad ${coachSpecialty}`} value="+6% adicional a su grupo" />
            </>
          )}
        </dl>
        <p className="cn-dlg__note">
          Coste: <strong className="text-foreground">{money(cost)}</strong>. Se descuenta de
          inmediato del presupuesto.
          {type === "coach" && " La especialidad no cambia con la mejora."}
        </p>
        <div className="cn-dlg__actions">
          <button type="button" className="cn-btn" onClick={onCancel}>
            Cancelar
          </button>
          <button type="button" className="cn-btn cn-btn--primary" onClick={onConfirm}>
            Confirmar mejora
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function IntakeDialog({
  count,
  onCancel,
  onConfirm,
}: {
  count: number;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="cn-dlg max-w-md">
        <DialogHeader>
          <DialogTitle className="cn-dlg__title">Generar nueva promoción</DialogTitle>
          <DialogDescription>
            Vas a incorporar una nueva hornada de jóvenes a la cantera.
          </DialogDescription>
        </DialogHeader>
        <p className="cn-dlg__note">
          Se crearán varios jugadores de 15–17 años según tu nivel de instalaciones, la identidad
          del club y la temporada. No se promociona a nadie al primer equipo.
        </p>
        <dl className="cn-dlg__effects">
          <Effect label="Plazas actuales" value={`${count}/${ACADEMY_LIMITS.maxPlayers}`} />
        </dl>
        <div className="cn-dlg__actions">
          <button type="button" className="cn-btn" onClick={onCancel}>
            Cancelar
          </button>
          <button type="button" className="cn-btn cn-btn--primary" onClick={onConfirm}>
            Confirmar nueva promoción
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
