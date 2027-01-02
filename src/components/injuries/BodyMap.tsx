/** Figura del cuerpo con las zonas lesionadas encendidas. */
type Side = "left" | "right";
type Zone = { x: number; y: number; rx: number; ry: number; side: Side };

/** Un único muñeco: cada zona en la pierna o el brazo donde mejor se lee. */
const ZONES: Record<string, Zone> = {
  Hombro: { x: 211, y: 92, rx: 17, ry: 16, side: "right" },
  Muslo: { x: 161, y: 262, rx: 15, ry: 27, side: "left" },
  Isquiotibiales: { x: 199, y: 282, rx: 14, ry: 25, side: "right" },
  Rodilla: { x: 160, y: 322, rx: 13, ry: 13, side: "left" },
  Gemelo: { x: 200, y: 361, rx: 13, ry: 24, side: "right" },
  Pierna: { x: 159, y: 367, rx: 11, ry: 22, side: "left" },
  Tobillo: { x: 201, y: 413, rx: 11, ry: 10, side: "right" },
  Pie: { x: 155, y: 435, rx: 15, ry: 9, side: "left" },
};

const LIMBS = [
  // Cabeza y cuello
  "M180 6C195 6 203 17 202 32C201 46 192 58 180 58C168 58 159 46 158 32C157 17 165 6 180 6Z",
  "M170 48H190V66Q194 74 212 78L180 92L148 78Q166 74 170 66Z",
  // Torso
  "M148 77Q180 84 212 77Q231 82 231 102Q226 142 217 180Q216 208 221 240H139Q144 208 143 180Q134 142 129 102Q129 82 148 77Z",
  // Brazos
  "M140 79Q115 84 112 118L103 178L96 224Q93 245 102 247Q111 247 113 231L123 188L137 128Z",
  "M220 79Q245 84 248 118L257 178L264 224Q267 245 258 247Q249 247 247 231L237 188L223 128Z",
  // Piernas
  "M139 228H180L176 306L172 332Q174 364 167 400L166 422Q168 441 158 442H140Q134 437 146 425L150 400Q141 364 146 332L141 300Z",
  "M221 228H180L184 306L188 332Q186 364 193 400L194 422Q192 441 202 442H220Q226 437 214 425L210 400Q219 364 214 332L219 300Z",
];

export function BodyMap({
  zones,
  label,
}: {
  zones: { area: string; count: number; detail: string }[];
  label: string;
}) {
  const known = zones.filter((zone) => ZONES[zone.area]);
  const top = Math.max(1, ...known.map((zone) => zone.count));
  return (
    <svg className="ij-body" viewBox="0 0 360 450" role="img" aria-label={label}>
      <g className="ij-body__figure">
        {LIMBS.map((path) => (
          <path key={path} d={path} />
        ))}
      </g>
      {known.map(({ area, count, detail }) => {
        const zone = ZONES[area];
        const left = zone.side === "left";
        const edge = left ? 96 : 264;
        return (
          <g key={area}>
            <ellipse
              cx={zone.x}
              cy={zone.y}
              rx={zone.rx}
              ry={zone.ry}
              className="ij-body__zone"
              style={{ opacity: 0.45 + (count / top) * 0.55 }}
            />
            <path
              d={`M${zone.x + (left ? -zone.rx : zone.rx)} ${zone.y}H${edge}`}
              className="ij-body__line"
            />
            <text x={left ? edge - 6 : edge + 6} y={zone.y - 1} textAnchor={left ? "end" : "start"}>
              {area}
            </text>
            <text
              x={left ? edge - 6 : edge + 6}
              y={zone.y + 14}
              textAnchor={left ? "end" : "start"}
              className="ij-body__detail"
            >
              {detail}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
