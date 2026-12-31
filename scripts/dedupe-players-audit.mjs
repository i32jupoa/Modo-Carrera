/**
 * Fusión de duplicados de persona probados (auditoría sistemas/datos).
 *
 * Hallazgo: 28 URL de foto compartidas por 57 jugadores y 58 grupos
 * nombre+mes-día de nacimiento. Criterio seguro de duplicado probado:
 * mismo nombre normalizado + misma nacionalidad + misma URL de foto +
 * mismo mes-día (año desplazado) o fecha placeholder 06-15 de las
 * ligas pequeñas, o mismo club. Con ese criterio se fusionan 24
 * parejas: se conserva una copia (la del lote de liga más reciente o
 * el registro original FC cuando la otra es una copia generada) y se
 * borra la otra, heredando su demarcación natural y su mes-día cuando
 * la copia conservada traía posición de relleno o fecha placeholder.
 *
 * NO se fusionan, por ser homónimos probables con foto/DOB copiados:
 * Juninho x3 (Zorya/Internacional/Pumas), Bruno Henrique x2
 * (Flamengo/Internacional), Riquelme x2 (Fluminense/Grêmio) y
 * José Hernández x2 (Chile/Ecuador, nacionalidad distinta). A esos
 * se les retira la foto compartida salvo al dueño probable (Juninho
 * de Pumas, Bruno Henrique de Flamengo): iniciales antes que la cara
 * de otro. Sospechosos sin foto compartida, documentados sin tocar:
 * Carlos Rojas, Maiken González y José Flores (Kryvbas frente a su
 * liga de origen, mismo nombre/nacionalidad/mes-día, fotos distintas).
 *
 * Seguridad para saves: un ID borrado que siga en una partida antigua
 * se ignora al construir plantillas (`squadForTeam` salta overrides
 * sin registro) y al resolver el once (`getSimXI` filtra ids sin
 * jugador); las estadísticas huérfanas quedan inertes. Ninguna
 * plantilla de los 848 clubes baja de 23 jugadores.
 *
 * Uso: node scripts/dedupe-players-audit.mjs && npm run build:catalog-index
 * Idempotente: si los ids borrados ya no están, no cambia nada.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// [idConservado, idBorrado, camposHeredadosDeLaCopiaBorrada]
const MERGES = [
  [85152, 904964, {}], // Oscar Morrison, mismo club (copia generada fuera)
  [87785, 904966, {}], // Emile Katrib, mismo club
  [241087, 905092, {}], // Patrick Bahanack, registro original FC
  [902193, 900010, { Position: "RW", "Alternative positions": "['RM']" }], // Tetê -> Grêmio
  [903659, 900092, { Position: "LB", "Alternative positions": "['LM']" }], // Kevin Lewis
  [904250, 900119, { Position: "LM", "Alternative positions": "['LB']" }], // Brayan Palmezano
  [905069, 900265, {}], // Andre Green -> Kerala
  [902004, 900304, { Position: "RB", "Alternative positions": "['RM']" }], // Ángelo Preciado
  [904267, 900730, {}], // Bryan Castillo -> Carabobo
  [903433, 900764, { Position: "LB", "Alternative positions": "['LM']" }], // Diego Palacios
  [903817, 900772, {}], // Patricio Tanda -> Guaraní
  [902186, 901033, {}], // Filip Krovinović -> Grêmio
  [904750, 901070, {}], // Hrvoje Babec -> FC Seoul
  [905071, 901505, {}], // Momo Yansané -> Kerala
  [9000147, 900152, { Position: "LW", "Alternative positions": "['LM']", birthdate: "1993-09-22", Age: 32 }], // Verbič -> Celje
  [9000191, 900266, { birthdate: "1999-08-01", Age: 26 }], // Zidane Banjaqui -> Ararat
  [9000055, 900316, { birthdate: "2000-03-21", Age: 26 }], // Svetozar Marković -> Slovan
  [9000356, 900650, { Position: "CM", "Alternative positions": "['CDM', 'CAM']", birthdate: "2000-12-04", Age: 25 }], // Natchkebia
  [9000350, 900909, { birthdate: "1999-05-21", Age: 27 }], // Giorgi Kutsia -> Iberia
  [9000297, 901032, { birthdate: "1997-08-11", Age: 28 }], // Anthony Kalik -> Kauno
  [9000386, 901231, { birthdate: "2003-11-12", Age: 22 }], // Athanasios Papadoudis -> Riga
  [9000373, 901752, { birthdate: "1994-06-07", Age: 32 }], // Anderson Esiti -> Borac
  [9000313, 901767, { birthdate: "1996-10-22", Age: 29 }], // Eneo Bitri -> Egnatia
  [904287, 904655, {}], // Ryoya Ogawa -> Kashima (copia 8 años más joven fuera)
];

// Homónimos con foto copiada: se retira la foto, no al jugador.
const STRIP_PHOTO = [900807, 902203, 902209, 902172, 902191, 902964, 903352];

const deleteIds = new Set(MERGES.map(([, del]) => del));
const inherit = new Map(MERGES.map(([keep, , fields]) => [keep, fields]));
let removed = 0;
let stripped = 0;
let total = 0;

for (let part = 0; part < 6; part++) {
  const file = path.join(root, `src/data/players.part${part}.json`);
  const records = JSON.parse(fs.readFileSync(file, "utf8"));
  const next = [];
  for (const record of records) {
    if (deleteIds.has(record.ID)) {
      removed++;
      continue;
    }
    if (inherit.has(record.ID)) Object.assign(record, inherit.get(record.ID));
    if (STRIP_PHOTO.includes(record.ID) && (record.url || record.card)) {
      record.url = "";
      record.card = "";
      stripped++;
    }
    next.push(record);
  }
  total += next.length;
  fs.writeFileSync(file, JSON.stringify(next));
}
console.log(
  `Duplicados fusionados: ${removed} registros borrados, ${stripped} fotos copiadas retiradas, ${total} jugadores en el catálogo.`,
);
