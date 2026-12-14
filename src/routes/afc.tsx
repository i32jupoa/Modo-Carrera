import { createFileRoute } from "@tanstack/react-router";
import { SouthAmericanPage } from "@/components/SouthAmericanPage";

export const Route = createFileRoute("/afc")({
  component: () => <SouthAmericanPage comp="afc" />,
});
