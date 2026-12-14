import { createFileRoute } from "@tanstack/react-router";
import { SouthAmericanPage } from "@/components/SouthAmericanPage";

export const Route = createFileRoute("/libertadores")({
  component: () => <SouthAmericanPage comp="libertadores" />,
});
