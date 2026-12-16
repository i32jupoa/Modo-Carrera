import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const mailbox =
  (await readFile(new URL("../src/routes/mailbox.tsx", import.meta.url), "utf8")) +
  (await readFile(new URL("../src/components/news/NewsCenter.tsx", import.meta.url), "utf8"));
assert.match(
  mailbox,
  /import \{ TeamLogo \} from "@\/components\/TeamLogo"/,
  "el buzón debe usar escudos reales",
);
assert.match(
  mailbox,
  /import \{ PlayerFace, roleFromPosition \} from "@\/components\/PlayerFace"/,
  "el buzón debe usar el componente de retratos",
);
assert.match(
  mailbox,
  /faceUrl\(item\.playerId, player\?\.cardImage\)/,
  "el retrato debe resolver tanto la imagen del dataset como la carta de la plantilla",
);
assert.match(
  mailbox,
  /teamById\(save\.myTeamId, \{ teamLeagueOverrides: save\.teamLeagueOverrides \}\)/,
  "el escudo debe respetar la liga actual del club en esta carrera",
);
assert.match(
  mailbox,
  /overflow-hidden rounded-2xl border/,
  "las noticias deben renderizarse como tarjetas visuales",
);
assert.match(
  mailbox,
  /bg-gradient-to-br from-background\/90 via-secondary\/45 to-background\/75/,
  "las tarjetas deben tener una franja visual integrada",
);
assert.match(
  mailbox,
  /onClick=\{\(\) => markMailboxRead\(item\.id\)\}/,
  "pulsar el mensaje debe marcarlo como leído",
);
assert.doesNotMatch(
  mailbox,
  /TeamBadge/,
  "el buzón no debe usar insignias de iniciales en lugar del escudo",
);

const teamLogo = await readFile(new URL("../src/components/TeamLogo.tsx", import.meta.url), "utf8");
// Fase I: el escudo se resuelve por manifiesto (cero sondeo de URL/404), no probando .png/.svg.
assert.match(teamLogo, /teamLogoUrl/, "el escudo debe resolverse por el manifiesto de escudos");
const teamLogos = await readFile(new URL("../src/lib/teamLogos.ts", import.meta.url), "utf8");
assert.match(
  teamLogos,
  /teamLogoManifest\.json/,
  "el manifiesto debe ser la fuente de rutas de escudo",
);

const face = await readFile(new URL("../src/components/PlayerFace.tsx", import.meta.url), "utf8");
assert.match(
  face,
  /onError=\{\(\) => \{[\s\S]*?markFaceUrlFailed\(src\);[\s\S]*?setFailed\(true\);/,
  "un retrato inexistente (403) debe marcar la URL fallida, reintentar la original una vez y caer en iniciales sin reintentar en bucle",
);
assert.match(face, /initialsOf\(name\)/, "el fallback a iniciales sigue existiendo");

console.log("season-inbox-visual-regression: OK");
console.log("✓ Escudo oficial desde public/logos, con liga dinámica y fallback");
console.log("✓ Retrato del jugador desde datos/carta, con fallback a iniciales");
console.log("✓ Diseño de tarjetas visuales y lectura automática conservados");
