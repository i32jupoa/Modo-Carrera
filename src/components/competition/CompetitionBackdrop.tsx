import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { CompetitionMotif, CompetitionSkin } from "@/lib/competitionSkin";

/** Sube el número al cambiar una foto, para que el navegador no muestre la anterior. */
const PHOTO_VERSION = 1;
const PHOTO_FORMATS = ["webp", "png", "jpg"];

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
/** Ruido determinista: el dibujo es siempre el mismo. */
const noise = (i: number) => {
  const x = Math.sin(i * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
};
const hexagon = (cx: number, cy: number, r: number) =>
  range(6)
    .map((i) => {
      const a = (Math.PI / 3) * i + Math.PI / 6;
      return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
    })
    .join(" ");

/** Motivo geométrico de cada competición, en un lienzo de 1600×900. */
const MOTIFS: Record<CompetitionMotif, () => ReactNode> = {
  pitch: () => (
    <>
      {range(9).map((i) => (
        <polygon
          key={i}
          points={`${620 + i * 40},330 ${640 + i * 40},330 ${-900 + i * 400},900 ${-1100 + i * 400},900`}
          fill="var(--cp)"
          opacity="0.07"
        />
      ))}
      <ellipse cx="800" cy="620" rx="330" ry="92" fill="none" className="cp-ink" />
      <path d="M0 620H1600M0 330H1600" className="cp-ink" />
    </>
  ),
  ribbons: () =>
    range(7).map((i) => (
      <path
        key={i}
        d={`M${1000 + i * 70} -20 C ${1240 + i * 60} 260, ${820 + i * 80} 520, ${1180 + i * 90} 920`}
        fill="none"
        stroke={i % 2 ? "var(--cp-2)" : "var(--cp)"}
        strokeWidth={i % 2 ? 6 : 30}
        opacity={i % 2 ? 0.3 : 0.13}
      />
    )),
  stars: () => (
    <>
      {range(150).map((i) => (
        <circle
          key={i}
          cx={noise(i) * 1600}
          cy={noise(i + 500) * 720}
          r={0.6 + noise(i + 900) * 1.9}
          fill="var(--cp-2)"
          opacity={0.2 + noise(i + 1300) * 0.65}
        />
      ))}
      {range(4).map((i) => (
        <circle key={i} cx="1250" cy="330" r={150 + i * 85} fill="none" className="cp-ink" />
      ))}
    </>
  ),
  energy: () =>
    range(16).map((i) => (
      <path
        key={i}
        d={`M${520 + i * 85} 920 L${760 + i * 85} ${430 - noise(i) * 160} L${700 + i * 85} ${400 - noise(i) * 160} L${1010 + i * 85} -20`}
        fill="none"
        stroke={i % 4 ? "var(--cp)" : "var(--cp-2)"}
        strokeWidth={1.5 + noise(i + 40) * 9}
        opacity={0.1 + noise(i + 70) * 0.22}
      />
    )),
  hex: () =>
    range(66).map((i) => {
      const col = i % 11;
      const row = Math.floor(i / 11);
      const cx = 640 + col * 104 + (row % 2) * 52;
      return (
        <polygon
          key={i}
          points={hexagon(cx, 40 + row * 90, 56)}
          fill="var(--cp)"
          fillOpacity={noise(i) > 0.76 ? 0.14 : 0.015}
          className="cp-ink"
        />
      );
    }),
  sun: () => (
    <>
      {range(30).map((i) => (
        <path
          key={i}
          d="M1180 330 L2300 292 L2300 368 Z"
          transform={`rotate(${i * 12} 1180 330)`}
          fill={i % 3 ? "var(--cp)" : "var(--cp-2)"}
          opacity={i % 3 ? 0.08 : 0.13}
        />
      ))}
      <circle cx="1180" cy="330" r="120" fill="var(--cp)" opacity="0.1" />
      <circle cx="1180" cy="330" r="160" fill="none" className="cp-ink" />
    </>
  ),
  waves: () =>
    range(15).map((i) => (
      <path
        key={i}
        d={`M-40 ${170 + i * 46} C 340 ${40 + i * 50}, 620 ${330 + i * 34}, 960 ${190 + i * 42} S 1420 ${40 + i * 52}, 1660 ${230 + i * 36}`}
        fill="none"
        stroke={i % 3 ? "var(--cp)" : "var(--cp-2)"}
        strokeWidth={i % 3 ? 2 : 10}
        opacity={i % 3 ? 0.3 : 0.17}
      />
    )),
  arcs: () =>
    range(12).map((i) => (
      <path
        key={i}
        d={`M${1660 - i * 96} 920 A ${260 + i * 78} ${260 + i * 78} 0 0 1 1660 ${620 - i * 62}`}
        fill="none"
        stroke={i % 2 ? "var(--cp-2)" : "var(--cp)"}
        strokeWidth={i % 2 ? 3 : 18}
        opacity={i % 2 ? 0.36 : 0.13}
      />
    )),
  diamonds: () =>
    range(48).map((i) => {
      const cx = 660 + (i % 8) * 130 + (Math.floor(i / 8) % 2) * 65;
      const cy = 30 + Math.floor(i / 8) * 130;
      return (
        <polygon
          key={i}
          points={`${cx},${cy - 62} ${cx + 62},${cy} ${cx},${cy + 62} ${cx - 62},${cy}`}
          fill={noise(i) > 0.55 ? "var(--cp)" : "var(--cp-2)"}
          fillOpacity={noise(i + 9) * 0.13}
          className="cp-ink"
        />
      );
    }),
  chevrons: () =>
    range(11).map((i) => (
      <path
        key={i}
        d={`M${560 + i * 115} -20 L${800 + i * 115} 440 L${560 + i * 115} 920`}
        fill="none"
        stroke={i % 3 ? "var(--cp)" : "var(--cp-2)"}
        strokeWidth={i % 3 ? 26 : 5}
        opacity={i % 3 ? 0.09 : 0.4}
      />
    )),
  globe: () => (
    <g transform="translate(1180 380)">
      <circle r="340" fill="var(--cp)" fillOpacity="0.07" className="cp-ink" />
      {range(5).map((i) => (
        <ellipse key={i} rx={60 + i * 62} ry="340" fill="none" className="cp-ink" />
      ))}
      {[-240, -120, 0, 120, 240].map((y) => (
        <ellipse
          key={y}
          cy={y}
          rx={Math.sqrt(340 * 340 - y * y)}
          ry={Math.sqrt(340 * 340 - y * y) * 0.13}
          fill="none"
          className="cp-ink"
        />
      ))}
      {range(5).map((i) => (
        <path
          key={i}
          d={`M${-270 + i * 40} ${150 - i * 70} Q ${-20 + i * 20} ${-330 + i * 40} ${240 - i * 20} ${-60 + i * 50}`}
          fill="none"
          stroke="var(--cp-2)"
          strokeWidth="2.5"
          opacity="0.55"
        />
      ))}
    </g>
  ),
  pulse: () =>
    range(3).map((i) => (
      <path
        key={i}
        d={`M-20 ${250 + i * 210}H${360 + i * 260}l26 -18 22 18h34l18 34 30 -170 34 236 24 -100h40l26 -26 30 26H1640`}
        fill="none"
        stroke={i === 1 ? "var(--cp-2)" : "var(--cp)"}
        strokeWidth={i === 1 ? 4 : 9}
        strokeLinejoin="round"
        opacity={i === 1 ? 0.45 : 0.16}
      />
    )),
  spotlights: () => (
    <>
      {range(7).map((i) => (
        <polygon
          key={i}
          points={`${330 + i * 190},-20 ${350 + i * 190},-20 ${470 + i * 190},900 ${210 + i * 190},900`}
          fill={i % 2 ? "var(--cp)" : "var(--cp-2)"}
          opacity={i % 2 ? 0.1 : 0.06}
        />
      ))}
    </>
  ),
};

/**
 * Fondo de una competición: la foto de public/competiciones si existe y, si
 * no, un dibujo con sus colores. Sustituye al estadio general mientras se ve.
 */
export function CompetitionBackdrop({ skin }: { skin: CompetitionSkin }) {
  const [photo, setPhoto] = useState<{ name: string; url: string } | null>(null);

  useEffect(() => {
    let alive = true;
    const tryFormat = (index: number) => {
      if (!alive || index >= PHOTO_FORMATS.length) return;
      const url = `/competiciones/${skin.photo}.${PHOTO_FORMATS[index]}?v=${PHOTO_VERSION}`;
      const img = new Image();
      img.onload = () => alive && setPhoto({ name: skin.photo, url });
      img.onerror = () => tryFormat(index + 1);
      img.src = url;
    };
    tryFormat(0);
    return () => {
      alive = false;
    };
  }, [skin.photo]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.roomBackdrop = "ready";
    return () => {
      delete root.dataset.roomBackdrop;
    };
  }, []);

  const drawing = useMemo(() => MOTIFS[skin.motif](), [skin.motif]);
  const ready = photo?.name === skin.photo ? photo : null;

  return (
    <div className="ct-room cp-room" aria-hidden="true">
      <div
        className="ct-room__view cp-room__view"
        data-photo={ready ? "" : undefined}
        style={ready ? { backgroundImage: `url("${ready.url}")` } : undefined}
      >
        {!ready && (
          <svg className="cp-room__art" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice">
            {drawing}
          </svg>
        )}
        <div className="cp-room__shade" />
      </div>
    </div>
  );
}
