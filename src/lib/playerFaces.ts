// Mapa id → foto real del jugador (card/url de la base de datos).
// Fase 3: sin caras ilustradas («monigotes»); si un jugador no tiene foto
// real verificada, faceUrl devuelve undefined y la UI pinta sus iniciales.
// Fase 4: encuadre headshot uniforme. Las fuentes ya recortadas a la cara
// (generacion-fut, EA, fctoolshub, FotMob, ESPN) se ajustan con una regla
// por fuente; las fotos de Wikimedia/TheSportsDB (cuerpo entero, torso,
// fotos de partido) llevan metadatos de recorte a la cara en
// src/data/faceCrops.json, generados con detección de caras (YuNet) sobre
// cada imagen. Valor 0 = sin cara fiable (firma/autógrafo/placeholder):
// se pintan iniciales antes que mostrar el cuerpo entero o una firma.
import playersData from "@/data/playersData";
import { onCatalogLoaded } from "@/data/catalog";
import faceCrops from "@/data/faceCrops.json";
import { isFaceUrlFailed } from "@/lib/photoCache";

type FaceEntry = { name: string; photo?: string };
let cache: Map<string, FaceEntry> | null = null;
let nameCache: Map<string, FaceEntry> | null = null;

// Fase I-B: si se pidió una cara antes de cargar el detalle, el mapa quedó
// vacío; al llegar el catálogo se descarta para reconstruirlo con fotos.
onCatalogLoaded(() => {
  cache = null;
  nameCache = null;
});

function getMap(): Map<string, FaceEntry> {
  if (cache) return cache;
  const m = new Map<string, FaceEntry>();
  const arr = Array.isArray(playersData) ? (playersData as any[]) : [];
  for (const p of arr) {
    const id = p?.ID != null ? String(p.ID) : "";
    if (!id) continue;
    const photo = p?.card || p?.url || p?.cardImage || p?.PhotoUrl || "";
    m.set(id, { name: String(p?.Name ?? ""), photo: photo || undefined });
  }
  cache = m;
  return m;
}

/**
 * URL de visualización: los thumbs de Wikimedia en jpg se piden a 500px
 * (la base trae muchos a 250px y el recorte a la cara se vería borroso;
 * los originales de upload.wikimedia.org se piden como thumb de 500px).
 * El recorte es proporcional, así que vale para cualquier tamaño; si el
 * thumb fallara, PlayerFace reintenta con la URL original.
 */
export function normalizeFaceUrl(src: string): string {
  if (!src) return src;
  if (/thumb\.wikimedia\.org/.test(src) && /\.(jpe?g)$/i.test(src)) {
    return src.replace(/\/\d+px-/, "/500px-");
  }
  const m = src.match(
    /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/([0-9a-f]\/[0-9a-f]{2})\/(.+\.jpe?g)$/i,
  );
  if (m) {
    return `https://thumb.wikimedia.org/wikipedia/commons/thumb/${m[1]}/${m[2]}/500px-${m[2]}`;
  }
  return src;
}

/** cyrb53: clave corta y estable de la URL normalizada en faceCrops.json. */
function faceKey(src: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < src.length; i++) {
    const ch = src.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return String(4294967296 * (2097151 & h2) + (h1 >>> 0));
}

const CROPS = faceCrops as Record<string, number[] | 0>;

/**
 * Recorte a la cara [ancho, alto, izquierda, arriba] en múltiplos del
 * lado de la ventana cuadrada que se muestra, 0 si la foto no tiene cara
 * fiable (iniciales) o undefined si la fuente ya es headshot y se encuadra
 * con la regla por fuente. Una foto de Wikimedia/TheSportsDB sin metadatos
 * (añadida después de la fase 4) se bloquea: iniciales antes que un
 * cuerpo entero sin recortar.
 */
export function faceCropFor(src: string): number[] | 0 | undefined {
  // Fase 5: cualquier fuente con metadatos de recorte (fotos de acción,
  // webs oficiales, búsqueda de imágenes…) se recorta a la cara.
  const crop = CROPS[faceKey(normalizeFaceUrl(src))];
  if (crop !== undefined) return crop;
  if (!/wikimedia|wikipedia|thesportsdb/i.test(src)) return undefined;
  return 0;
}

export function isBlockedFace(src?: string): boolean {
  return !!src && faceCropFor(src) === 0;
}

/**
 * Estilo de encuadre uniforme (cara ≈ 2/3 del alto del círculo) para la
 * imagen dentro de PlayerFace, o { blocked: true } si toca iniciales.
 */
export function faceFrameStyle(src: string): {
  blocked: boolean;
  style: Record<string, string | number>;
} {
  const crop = faceCropFor(src);
  if (crop === 0) return { blocked: true, style: {} };
  if (crop) {
    const [w, h, left, top] = crop;
    return {
      blocked: false,
      style: {
        position: "absolute",
        width: `${w * 100}%`,
        height: `${h * 100}%`,
        left: `${-left * 100}%`,
        top: `${-top * 100}%`,
        maxWidth: "none",
      },
    };
  }
  if (/fotmob/i.test(src)) {
    // Headshot muy cerrado (cara ≈ 78% del alto): se aleja un poco.
    return {
      blocked: false,
      style: { objectPosition: "50% 50%", transform: "scale(0.88)", transformOrigin: "50% 54%" },
    };
  }
  if (/espncdn/i.test(src)) {
    // Busto apaisado 600x436: zoom sobre la cara.
    return {
      blocked: false,
      style: { objectPosition: "50% 50%", transform: "scale(1.4)", transformOrigin: "50% 10%" },
    };
  }
  // generacion-fut / EA pulse / fctoolshub: retrato cuadrado con aire.
  return {
    blocked: false,
    style: { objectPosition: "50% 24%", transform: "scale(1.07)", transformOrigin: "50% 55%" },
  };
}

/** ¿Tiene el jugador foto real en la base de datos? */
export function hasRealFace(id?: string | number, fallback?: string): boolean {
  if (
    fallback &&
    !fallback.startsWith("data:image/svg") &&
    !isBlockedFace(fallback) &&
    !isFaceUrlFailed(fallback)
  )
    return true;
  if (id == null) return false;
  const photo = getMap().get(String(id))?.photo;
  return Boolean(photo) && !isBlockedFace(photo) && !isFaceUrlFailed(photo);
}

/**
 * URL de la foto real del jugador, o undefined si no tiene ninguna
 * verificada (la UI cae entonces en iniciales, nunca en un monigote).
 */
export function faceUrl(id?: string | number, fallback?: string): string | undefined {
  if (
    fallback &&
    !fallback.startsWith("data:image/svg") &&
    !isBlockedFace(fallback) &&
    !isFaceUrlFailed(fallback)
  )
    return fallback;
  const entry = id != null ? getMap().get(String(id)) : undefined;
  return entry?.photo && !isBlockedFace(entry.photo) && !isFaceUrlFailed(entry.photo)
    ? entry.photo
    : undefined;
}

/** Foto real por nombre exacto (para pantallas que solo pasan card/nombre). */
export function realFaceByName(name: string): string | undefined {
  if (!nameCache) {
    nameCache = new Map();
    for (const entry of getMap().values()) {
      if (entry.photo && entry.name && !isBlockedFace(entry.photo) && !nameCache.has(entry.name)) {
        nameCache.set(entry.name, entry);
      }
    }
  }
  const photo = nameCache.get(name)?.photo;
  return photo && !isFaceUrlFailed(photo) ? photo : undefined;
}
