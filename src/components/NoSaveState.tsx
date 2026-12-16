import type { ReactNode } from "react";

/**
 * Estado «sin partida» compartido por todas las rutas de Modo Carrera
 * (fase J, parte C). Antes cada pantalla reaccionaba a su manera sin
 * partida: redirección silenciosa al inicio, pantalla en blanco o un
 * «Cargando...» eterno (UEL/UECL/continentales). Ahora todas muestran
 * este mismo mensaje en español con la salida clara: crear una carrera
 * nueva o continuar una guardada desde la pantalla principal.
 *
 * Es un enlace normal (no el Link del router) para que funcione también
 * fuera del árbol de rutas y en tests de render.
 */
export function NoSaveState({
  title = "Necesitas una partida para entrar aquí",
  description = "Todavía no tienes una carrera activa. Crea una nueva o continúa una guardada y esta pantalla se llenará con tu equipo, tu liga y tu temporada.",
  children,
}: {
  title?: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <section
      aria-labelledby="no-save-title"
      className="mx-auto flex w-full max-w-xl flex-col items-center px-4 py-14 text-center md:py-20"
    >
      <div
        aria-hidden="true"
        className="brand-mark-gold grid h-14 w-14 place-items-center rounded-2xl text-lg font-black"
      >
        MC
      </div>
      <h1 id="no-save-title" className="mt-5 text-2xl font-black tracking-tight md:text-3xl">
        {title}
      </h1>
      <p className="mt-3 max-w-md text-sm leading-relaxed text-muted-foreground">{description}</p>
      <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
        <a
          href="/"
          className="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          Crear o continuar una carrera
        </a>
      </div>
      {children}
    </section>
  );
}
