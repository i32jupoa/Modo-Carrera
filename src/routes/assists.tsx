import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * Ruta huérfana duplicada (fase J, parte C): /assists repetía la pestaña
 * «Asistentes» de Rankings (/scorers) sin enlace desde el menú. Se resuelve
 * redirigiendo a Rankings con esa pestaña abierta, para que cualquier
 * enlace antiguo siga llegando a la pantalla correcta y única.
 */
export const Route = createFileRoute("/assists")({
  beforeLoad: () => {
    throw redirect({ to: "/scorers", search: { tab: "assisters" } });
  },
});
