import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { SouthAmericanPage } from "@/components/SouthAmericanPage";
import { NoSaveState } from "@/components/NoSaveState";
import { loadSave } from "@/lib/store";

// Sin partida se muestra el estado compartido en vez de montar la página
// continental vacía (fase J, parte C). Con partida, comportamiento intacto.
function SudamericanaPage() {
  const [checked, setChecked] = useState(false);
  const [hasSave, setHasSave] = useState(false);
  useEffect(() => {
    setHasSave(Boolean(loadSave()));
    setChecked(true);
  }, []);
  if (checked && !hasSave) {
    return (
      <NoSaveState
        title="Copa Sudamericana: necesitas una partida"
        description="Crea o continúa una carrera para seguir esta competición continental con sus grupos, eliminatorias y goleadores."
      />
    );
  }
  if (!checked) {
    return (
      <div className="p-6 text-sm text-muted-foreground" aria-busy="true">
        Cargando Copa Sudamericana…
      </div>
    );
  }
  return <SouthAmericanPage comp="sudamericana" />;
}

export const Route = createFileRoute("/sudamericana")({
  component: SudamericanaPage,
});
