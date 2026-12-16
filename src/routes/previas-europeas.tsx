import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { FaseLPage } from "@/components/FaseLPage";
import { NoSaveState } from "@/components/NoSaveState";
import { loadSave } from "@/lib/store";

function Page() {
  const [checked, setChecked] = useState(false);
  const [hasSave, setHasSave] = useState(false);
  useEffect(() => {
    setHasSave(Boolean(loadSave()));
    setChecked(true);
  }, []);
  if (checked && !hasSave) {
    return (
      <NoSaveState
        title="Previas europeas: necesitas una partida"
        description="Crea o continúa una carrera para seguir esta competición, sus partidos y su campeón."
      />
    );
  }
  if (!checked) {
    return (
      <div className="p-6 text-sm text-muted-foreground" aria-busy="true">
        Cargando…
      </div>
    );
  }
  return <FaseLPage kind="qualifying" />;
}

export const Route = createFileRoute("/previas-europeas")({
  component: Page,
});
