import React, { useEffect, useMemo, useRef, useState } from "react";
import { ComposableMap, Geographies, Geography, Marker } from "react-simple-maps";
import { MapPin, Orbit } from "lucide-react";
import type { Team } from "@/data/teams";
import { LEAGUES } from "@/data/teams";
import { getTeamGeoPoint, getTeamLocationName } from "@/lib/teamGeography";

const GEO_URL = "https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json";

type GlobeProps = { team: Team | null };

export default function ClubSelectionGlobe({ team }: GlobeProps) {
  const point = useMemo(
    () =>
      team ? getTeamGeoPoint(team) : { longitude: 0, latitude: 20, precision: "country" as const },
    [team],
  );
  const [rotation, setRotation] = useState<[number, number, number]>([
    -point.longitude,
    -point.latitude,
    0,
  ]);
  const [globeScale, setGlobeScale] = useState(205);
  const rotationRef = useRef(rotation);
  const scaleRef = useRef(205);

  useEffect(() => {
    const targetScale = team ? 255 : 205;
    const from = rotationRef.current;
    const fromScale = scaleRef.current;
    const rawDelta = -point.longitude - from[0];
    const deltaLongitude = ((rawDelta + 540) % 360) - 180;
    const to: [number, number, number] = [from[0] + deltaLongitude, -point.latitude, 0];
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (reducedMotion) {
      setRotation(to);
      setGlobeScale(targetScale);
      rotationRef.current = to;
      scaleRef.current = targetScale;
      return;
    }

    const startedAt = performance.now();
    const duration = 1350;
    let frame = 0;

    const animate = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next: [number, number, number] = [
        from[0] + (to[0] - from[0]) * eased,
        from[1] + (to[1] - from[1]) * eased,
        0,
      ];
      const nextScale = fromScale + (targetScale - fromScale) * eased;
      setRotation(next);
      setGlobeScale(nextScale);
      rotationRef.current = next;
      scaleRef.current = nextScale;
      if (progress < 1) frame = requestAnimationFrame(animate);
    };

    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [point.longitude, point.latitude, team]);

  const teamColor = team?.color || "#7dd3fc";
  const country = team ? LEAGUES[String(team.league)]?.country : "Mundo";

  return (
    <section
      className="club-globe-card"
      aria-label="Ubicación del club en el mundo"
      style={{ "--globe-accent": teamColor } as React.CSSProperties}
    >
      <div className="club-globe-card__heading">
        <div>
          <span className="club-selection-eyebrow">
            <Orbit size={12} /> UBICACIÓN DEL CLUB
          </span>
          <div className="club-globe-card__location">
            {team
              ? `${getTeamLocationName(team) ? `${getTeamLocationName(team)}, ` : ""}${country}`
              : "Explora el mundo del fútbol"}
          </div>
        </div>
        <span className="club-globe-card__live">
          <span /> {team ? "ENFOQUE ACTIVO" : "VISTA GLOBAL"}
        </span>
      </div>

      <div className="club-globe-stage">
        <div className="club-globe-stage__halo" />
        <ComposableMap
          projection="geoOrthographic"
          projectionConfig={{ rotate: rotation, scale: globeScale }}
          width={460}
          height={360}
          style={{ width: "100%", height: "100%" }}
        >
          <defs>
            <radialGradient id="club-globe-ocean" cx="35%" cy="28%" r="78%">
              <stop offset="0%" stopColor="#1e4968" />
              <stop offset="62%" stopColor="#0b1c2d" />
              <stop offset="100%" stopColor="#050b13" />
            </radialGradient>
            <radialGradient id="club-globe-highlight" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={teamColor} stopOpacity="0.34" />
              <stop offset="100%" stopColor={teamColor} stopOpacity="0" />
            </radialGradient>
            <filter id="club-globe-glow">
              <feGaussianBlur stdDeviation="5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <clipPath id="club-globe-clip">
              <circle cx="230" cy="180" r="171" />
            </clipPath>
          </defs>
          <circle
            cx="230"
            cy="180"
            r="171"
            fill="url(#club-globe-ocean)"
            stroke="rgba(180,220,255,.2)"
            strokeWidth="1"
          />
          <g clipPath="url(#club-globe-clip)">
            <path
              d="M59 180 H401 M230 9 V351"
              stroke="rgba(190,220,240,.10)"
              strokeWidth=".6"
              fill="none"
            />
            <ellipse
              cx="230"
              cy="180"
              rx="171"
              ry="54"
              fill="none"
              stroke="rgba(190,220,240,.10)"
              strokeWidth=".6"
            />
            <ellipse
              cx="230"
              cy="180"
              rx="171"
              ry="111"
              fill="none"
              stroke="rgba(190,220,240,.08)"
              strokeWidth=".6"
            />
            <ellipse
              cx="230"
              cy="180"
              rx="90"
              ry="171"
              fill="none"
              stroke="rgba(190,220,240,.08)"
              strokeWidth=".6"
            />
            <ellipse
              cx="230"
              cy="180"
              rx="37"
              ry="171"
              fill="none"
              stroke="rgba(190,220,240,.06)"
              strokeWidth=".6"
            />
            <Geographies geography={GEO_URL}>
              {({ geographies }: { geographies: any[] }) =>
                geographies.map((geo: any) => (
                  <Geography
                    key={geo.rsmKey}
                    geography={geo}
                    style={{
                      default: {
                        fill: "#34536a",
                        stroke: "#7895a9",
                        strokeWidth: 0.42,
                        outline: "none",
                      },
                      hover: {
                        fill: "#41647c",
                        stroke: "#94b2c6",
                        strokeWidth: 0.5,
                        outline: "none",
                      },
                      pressed: { outline: "none" },
                    }}
                  />
                ))
              }
            </Geographies>
            {team && (
              <Marker coordinates={[point.longitude, point.latitude]}>
                <g className="club-globe-marker" filter="url(#club-globe-glow)">
                  <ellipse cx="0" cy="0" rx="25" ry="10" fill={teamColor} opacity=".20" />
                  <path d="M0 1 L-10 -64 Q0 -79 10 -64 Z" fill={teamColor} opacity=".16" />
                  <circle r="15" fill="url(#club-globe-highlight)" />
                  <circle r="6.4" fill={teamColor} stroke="#fff" strokeWidth="1.6" />
                  <circle r="13" fill="none" stroke={teamColor} strokeWidth="1.5" opacity=".9">
                    <animate
                      attributeName="r"
                      values="8;20;8"
                      dur="2.3s"
                      repeatCount="indefinite"
                    />
                    <animate
                      attributeName="opacity"
                      values=".8;0;.8"
                      dur="2.3s"
                      repeatCount="indefinite"
                    />
                  </circle>
                </g>
              </Marker>
            )}
          </g>
        </ComposableMap>
        <div className="club-globe-stage__orbit club-globe-stage__orbit--one" />
        <div className="club-globe-stage__orbit club-globe-stage__orbit--two" />
        <div className="club-globe-stage__scanline" />
      </div>

      <div className="club-globe-card__footer">
        <div className="club-globe-card__pin">
          <MapPin size={13} style={{ color: teamColor }} />
          <span>
            {team
              ? point.precision === "city"
                ? "Ciudad del club"
                : "Zona aproximada del país"
              : "Los clubes se ubican según su ciudad"}
          </span>
        </div>
        <span className="club-globe-card__coordinates">
          {point.latitude.toFixed(2)}° · {point.longitude.toFixed(2)}°
        </span>
      </div>
    </section>
  );
}
