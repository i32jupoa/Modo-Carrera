import { RoomBackdrop } from "@/components/RoomBackdrop";

/**
 * Foto de fondo de Central. Basta con dejar el archivo en public/central/.
 * Sube el número de ?v= al cambiar la foto, para que el navegador no muestre la anterior.
 */
export const CENTRAL_ROOM_IMAGE = "/central/despacho.webp?v=3";

export function CentralBackdrop() {
  return <RoomBackdrop image={CENTRAL_ROOM_IMAGE} />;
}
