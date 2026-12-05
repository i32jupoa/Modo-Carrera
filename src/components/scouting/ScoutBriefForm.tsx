import { useMemo } from "react";
import { Eraser, Send, Target } from "lucide-react";
import { LEAGUES, type LeagueId } from "@/data/teams";
import { LeagueLogo } from "@/components/LeagueLogo";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { POS_NAME, POS_SHORT, type PosCode } from "@/lib/positions";
import {
  ATTRIBUTE_KEYS,
  ATTRIBUTE_LABELS,
  describeBrief,
  EMPTY_BRIEF,
  hasCriteria,
  type AttributeKey,
  type Brief,
} from "./scoutBrief";

/** Colocación de cada demarcación sobre el campo (columna, fila). */
const PITCH: Array<{ code: PosCode; col: number; row: number }> = [
  { code: "DC", col: 3, row: 1 },
  { code: "EI", col: 1, row: 2 },
  { code: "ED", col: 5, row: 2 },
  { code: "MCO", col: 3, row: 3 },
  { code: "MI", col: 1, row: 4 },
  { code: "MC", col: 3, row: 4 },
  { code: "MD", col: 5, row: 4 },
  { code: "MCD", col: 3, row: 5 },
  { code: "LI", col: 1, row: 6 },
  { code: "DFC", col: 3, row: 6 },
  { code: "LD", col: 5, row: 6 },
  { code: "GK", col: 3, row: 7 },
];

type Template = { id: string; label: string; hint: string; brief: Partial<Brief> };

const TEMPLATES: Template[] = [
  {
    id: "wonderkid",
    label: "Joven promesa",
    hint: "Menores de 21 con media 70+",
    brief: { ageMax: 21, ovrMin: 70 },
  },
  {
    id: "free",
    label: "Agentes libres",
    hint: "Sin coste de traspaso",
    brief: { freeOnly: true, ovrMin: 70 },
  },
  {
    id: "winger",
    label: "Extremo veloz",
    hint: "Banda, ritmo 85+",
    brief: { positions: ["ED", "EI", "MD", "MI"], attrs: { PAC: 85 } },
  },
  {
    id: "striker",
    label: "Goleador",
    hint: "Delantero, tiro 80+",
    brief: { positions: ["DC"], attrs: { SHO: 80 } },
  },
  {
    id: "playmaker",
    label: "Cerebro",
    hint: "Mediocentro, pase 80+",
    brief: { positions: ["MC", "MCO"], attrs: { PAS: 80 } },
  },
  {
    id: "wall",
    label: "Central dominante",
    hint: "Defensa 78+, físico 75+",
    brief: { positions: ["DFC"], attrs: { DEF: 78, PHY: 75 } },
  },
];

function NumberField({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number | "";
  min: number;
  max: number;
  onChange: (value: number | "") => void;
}) {
  return (
    <input
      type="number"
      inputMode="numeric"
      className="mk-input"
      aria-label={label}
      placeholder={label.includes("mín") ? "Mín." : "Máx."}
      value={value}
      min={min}
      max={max}
      onChange={(event) => {
        const raw = event.target.value;
        if (raw === "") return onChange("");
        const next = Number(raw);
        if (Number.isFinite(next)) onChange(Math.min(max, Math.max(min, Math.round(next))));
      }}
    />
  );
}

export function ScoutBriefForm({
  brief,
  onChange,
  onSubmit,
  nations,
  styles,
  hasScout,
  scoutName,
  freeSlots,
}: {
  brief: Brief;
  onChange: (brief: Brief) => void;
  onSubmit: () => void;
  nations: string[];
  styles: string[];
  hasScout: boolean;
  scoutName: string | null;
  freeSlots: number;
}) {
  const update = (patch: Partial<Brief>) => onChange({ ...brief, ...patch });
  const leagues = useMemo(
    () => Object.values(LEAGUES).sort((a, b) => a.name.localeCompare(b.name, "es")),
    [],
  );
  const ready = hasCriteria(brief);
  const summary = describeBrief(brief);

  const togglePosition = (code: PosCode) =>
    update({
      positions: brief.positions.includes(code)
        ? brief.positions.filter((p) => p !== code)
        : [...brief.positions, code],
    });

  const setAttr = (key: AttributeKey, value: number) => {
    const attrs = { ...brief.attrs };
    if (value > 0) attrs[key] = value;
    else delete attrs[key];
    update({ attrs });
  };

  return (
    <section className="mk-section sc-brief" aria-label="Nueva búsqueda">
      <div className="ct-card sc-brief__intro ct-reveal" style={{ ["--i" as string]: 2 }}>
        <span className="sc-brief__icon" aria-hidden="true">
          <Target />
        </span>
        <div>
          <h2>Encargo de búsqueda</h2>
          <p>
            Describe el jugador que necesitas.{" "}
            {scoutName
              ? `${scoutName} solo te presentará a los que encajen en el perfil; después podrás encargarle un informe completo de cada uno.`
              : "Necesitas un ojeador contratado para enviar el encargo."}
          </p>
        </div>
      </div>

      <div className="sc-templates" role="group" aria-label="Plantillas de encargo">
        <span className="ct-label">Plantillas</span>
        {TEMPLATES.map((template) => (
          <button
            key={template.id}
            type="button"
            className="sc-template"
            onClick={() => onChange({ ...EMPTY_BRIEF, ...template.brief })}
          >
            <b>{template.label}</b>
            <small>{template.hint}</small>
          </button>
        ))}
      </div>

      <div className="sc-brief__grid">
        <fieldset className="ct-card sc-brief__block sc-brief__pitch-block">
          <legend className="sc-brief__legend">
            <span>1</span> Demarcación
          </legend>
          <div className="sc-pitch" role="group" aria-label="Posiciones">
            <span className="sc-pitch__lines" aria-hidden="true" />
            {PITCH.map(({ code, col, row }) => (
              <button
                key={code}
                type="button"
                aria-pressed={brief.positions.includes(code)}
                title={POS_NAME[code]}
                style={{ gridColumn: col, gridRow: row }}
                onClick={() => togglePosition(code)}
              >
                {POS_SHORT[code] ?? code}
              </button>
            ))}
          </div>
          <p className="sc-brief__hint">
            {brief.positions.length
              ? brief.positions.map((p) => POS_NAME[p]).join(", ")
              : "Cualquier posición"}
          </p>
        </fieldset>

        <div className="sc-brief__stack">
          <fieldset className="ct-card sc-brief__block">
            <legend className="sc-brief__legend">
              <span>2</span> Perfil
            </legend>
            <div className="sc-brief__fields">
              <div className="mk-field">
                <span className="mk-field__label">Edad</span>
                <div className="mk-field__pair">
                  <NumberField
                    label="Edad mínima"
                    value={brief.ageMin}
                    min={15}
                    max={45}
                    onChange={(ageMin) => update({ ageMin })}
                  />
                  <NumberField
                    label="Edad máxima"
                    value={brief.ageMax}
                    min={15}
                    max={45}
                    onChange={(ageMax) => update({ ageMax })}
                  />
                </div>
              </div>
              <div className="mk-field">
                <span className="mk-field__label">Media</span>
                <div className="mk-field__pair">
                  <NumberField
                    label="Media mínima"
                    value={brief.ovrMin}
                    min={1}
                    max={99}
                    onChange={(ovrMin) => update({ ovrMin })}
                  />
                  <NumberField
                    label="Media máxima"
                    value={brief.ovrMax}
                    min={1}
                    max={99}
                    onChange={(ovrMax) => update({ ovrMax })}
                  />
                </div>
              </div>
              <div className="mk-field">
                <span className="mk-field__label">Pie dominante</span>
                <div className="sq-seg sc-brief__seg" role="group" aria-label="Pie dominante">
                  {(
                    [
                      ["any", "Indiferente"],
                      ["Right", "Diestro"],
                      ["Left", "Zurdo"],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={brief.foot === value}
                      onClick={() => update({ foot: value })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <label className="mk-field">
                <span className="mk-field__label">Estilo de juego</span>
                <select
                  className="mk-select"
                  value={brief.style}
                  onChange={(event) => update({ style: event.target.value })}
                >
                  <option value="">Cualquiera</option>
                  {styles.map((style) => (
                    <option key={style} value={style}>
                      {style}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </fieldset>

          <fieldset className="ct-card sc-brief__block">
            <legend className="sc-brief__legend">
              <span>3</span> Procedencia
            </legend>
            <div className="sc-brief__fields">
              <div className="mk-field">
                <span className="mk-field__label">Liga</span>
                <Select
                  value={brief.league}
                  disabled={brief.freeOnly}
                  onValueChange={(value) => update({ league: value as LeagueId | "all" })}
                >
                  <SelectTrigger className="w-full" aria-label="Liga">
                    <SelectValue placeholder="Cualquier liga" />
                  </SelectTrigger>
                  <SelectContent className="max-h-80">
                    <SelectItem value="all">Cualquier liga</SelectItem>
                    {leagues.map((league) => (
                      <SelectItem key={league.id} value={league.id}>
                        <span className="flex items-center gap-2">
                          <LeagueLogo league={league.name} size="sm" />
                          <span className="truncate">{league.name}</span>
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <label className="mk-field">
                <span className="mk-field__label">Nacionalidad</span>
                <select
                  className="mk-select"
                  value={brief.nation}
                  onChange={(event) => update({ nation: event.target.value })}
                >
                  <option value="">Cualquiera</option>
                  {nations.map((nation) => (
                    <option key={nation} value={nation}>
                      {nation}
                    </option>
                  ))}
                </select>
              </label>
              <label className="sc-switch">
                <input
                  type="checkbox"
                  checked={brief.freeOnly}
                  onChange={(event) =>
                    update(
                      event.target.checked
                        ? { freeOnly: true, league: "all" }
                        : { freeOnly: false },
                    )
                  }
                />
                <span aria-hidden="true" />
                Solo agentes libres
              </label>
              <label className="mk-field">
                <span className="mk-field__label">Nombre (opcional)</span>
                <input
                  type="search"
                  className="mk-input"
                  value={brief.name}
                  placeholder="Si ya tienes a alguien en mente"
                  onChange={(event) => update({ name: event.target.value })}
                />
              </label>
            </div>
          </fieldset>
        </div>

        <fieldset className="ct-card sc-brief__block">
          <legend className="sc-brief__legend">
            <span>4</span> Atributos mínimos
          </legend>
          <ul className="sc-sliders">
            {ATTRIBUTE_KEYS.map((key) => {
              const value = brief.attrs[key] ?? 0;
              return (
                <li key={key}>
                  <label htmlFor={`sc-attr-${key}`}>{ATTRIBUTE_LABELS[key]}</label>
                  <input
                    id={`sc-attr-${key}`}
                    type="range"
                    min={0}
                    max={95}
                    step={5}
                    value={value}
                    style={{ ["--v" as string]: `${(value / 95) * 100}%` }}
                    onChange={(event) => setAttr(key, Number(event.target.value))}
                  />
                  <b data-off={!value || undefined}>{value ? `${value}+` : "—"}</b>
                </li>
              );
            })}
          </ul>
          <p className="sc-brief__hint">
            En los porteros estos valores corresponden a estirada, manejo, saque, reflejos,
            velocidad y colocación.
          </p>
        </fieldset>
      </div>

      <div className="ct-card sc-brief__bar">
        <div className="sc-brief__summary">
          <span className="ct-label">Perfil buscado</span>
          {summary.length ? (
            <ul>
              {summary.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          ) : (
            <p>Elige al menos un criterio para poder enviar el encargo.</p>
          )}
        </div>
        <div className="sc-brief__actions">
          <button
            type="button"
            className="ct-btn ct-btn--ghost"
            disabled={!ready}
            onClick={() => onChange({ ...EMPTY_BRIEF })}
          >
            <Eraser className="h-4 w-4" aria-hidden="true" />
            Limpiar
          </button>
          <button
            type="button"
            className="mk-btn mk-btn--primary sc-brief__send"
            disabled={!ready || !hasScout}
            title={
              !hasScout
                ? "Contrata un ojeador en Mi ojeador"
                : !ready
                  ? "Elige al menos un criterio"
                  : undefined
            }
            onClick={onSubmit}
          >
            <Send aria-hidden="true" />
            Enviar al ojeador
          </button>
        </div>
        {hasScout && (
          <p className="sc-brief__slots">
            {freeSlots > 0
              ? `Tu ojeador tiene ${freeSlots} ${freeSlots === 1 ? "hueco libre" : "huecos libres"} para informes.`
              : "Tu ojeador tiene todos los huecos ocupados: podrás ver los resultados, pero no encargar informes hasta que entregue alguno."}
          </p>
        )}
      </div>
    </section>
  );
}
