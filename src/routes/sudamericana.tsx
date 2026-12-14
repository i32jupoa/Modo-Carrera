import { createFileRoute } from "@tanstack/react-router";
import { SouthAmericanPage } from "@/components/SouthAmericanPage";

export const Route = createFileRoute("/sudamericana")({
  component: () => <SouthAmericanPage comp="sudamericana" />,
});
