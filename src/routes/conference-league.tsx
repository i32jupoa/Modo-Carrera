import { createFileRoute } from "@tanstack/react-router";
import { EuropeanCompetitionPage } from "@/components/competition/EuropeanCompetitionPage";

// Fase M: envoltorio fino; la página vive parametrizada en
// components/competition/EuropeanCompetitionPage (UCL/UEL/UECL).
export const Route = createFileRoute("/conference-league")({
  component: () => <EuropeanCompetitionPage competition="uecl" />,
});
