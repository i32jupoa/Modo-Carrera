import { loadCatalog } from "@/data/catalog";

// Fase I-B: en la app el detalle del catálogo se carga bajo demanda al
// entrar a jugar; los tests que importan mercado/plantillas/caras esperan
// el catálogo completo, así que se precarga una vez por fichero de test
// (mismo coste que el import estático histórico de los 28 MB).
await loadCatalog();

export {};
