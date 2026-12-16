import ucl from "@/assets/bg-ucl.svg";
import uel from "@/assets/bg-uel.jpg";
import uecl from "@/assets/bg-uecl.jpg";
import cup from "@/assets/bg-cup.jpg";
import laliga from "@/assets/bg-laliga.jpg";
import premier from "@/assets/bg-premier.jpg";
import seriea from "@/assets/bg-seriea.jpg";
import bundesliga from "@/assets/bg-bundesliga.jpg";
import ligue1 from "@/assets/bg-ligue1.jpg";
import nordic from "@/assets/bg-nordic.jpg";
import league from "@/assets/bg-league.jpg";
import rankings from "@/assets/bg-rankings.jpg";
import libertadores from "@/assets/bg-libertadores.svg";
import sudamericana from "@/assets/bg-sudamericana.svg";
import afc from "@/assets/bg-afc.svg";

export type AmbientKey =
  | "ucl"
  | "uel"
  | "uecl"
  | "cup"
  | "laliga"
  | "premier"
  | "seriea"
  | "bundesliga"
  | "ligue1"
  | "nordic"
  | "league"
  | "rankings"
  | "libertadores"
  | "sudamericana"
  | "afc";

/** family = valor de data-comp en <html>, que fija --comp-accent en styles.css */
export const COMPETITION_AMBIENT: Record<AmbientKey, { image: string; family: string }> = {
  ucl: { image: ucl, family: "ucl" },
  uel: { image: uel, family: "uel" },
  uecl: { image: uecl, family: "uecl" },
  cup: { image: cup, family: "cup" },
  laliga: { image: laliga, family: "laliga" },
  premier: { image: premier, family: "premier" },
  seriea: { image: seriea, family: "seriea" },
  bundesliga: { image: bundesliga, family: "bundesliga" },
  ligue1: { image: ligue1, family: "ligue1" },
  nordic: { image: nordic, family: "nordic" },
  league: { image: league, family: "league" },
  rankings: { image: rankings, family: "rankings" },
  libertadores: { image: libertadores, family: "libertadores" },
  sudamericana: { image: sudamericana, family: "sudamericana" },
  afc: { image: afc, family: "afc" },
};

export function themeForLeagueCountry(country: string): AmbientKey {
  switch (country) {
    case "España":
      return "laliga";
    case "Inglaterra":
    case "Escocia":
      return "premier";
    case "Italia":
      return "seriea";
    case "Alemania":
    case "Austria":
    case "Suiza":
      return "bundesliga";
    case "Francia":
    case "Bélgica":
      return "ligue1";
    case "Noruega":
    case "Suecia":
    case "Dinamarca":
    case "Polonia":
    case "Irlanda":
      return "nordic";
    case "Grecia":
    case "Chipre":
    case "Croacia":
      return "seriea";
    case "Chequia":
    case "Ucrania":
    case "Hungría":
      return "bundesliga";
    case "Brasil":
    case "Colombia":
    case "Chile":
    case "Ecuador":
    case "Uruguay":
    case "Paraguay":
    case "Argentina":
      return "libertadores";
    case "México":
      return "laliga";
    case "Japón":
    case "Corea del Sur":
    case "China":
    case "Australia":
    case "India":
    case "Arabia Saudí":
      return "afc";
    default:
      return "league";
  }
}

type FixtureLike =
  | {
      competition?: string;
      europeanCompetition?: string;
      league?: string;
      id?: string;
      faseLKind?: string;
    }
  | null
  | undefined;

export function resolveCompetitionKey(f: FixtureLike): AmbientKey {
  if (!f) return "league";
  if (f.league === "libertadores" || String(f.id ?? "").startsWith("libertadores-"))
    return "libertadores";
  if (f.league === "sudamericana" || String(f.id ?? "").startsWith("sudamericana-"))
    return "sudamericana";
  if (f.league === "afc" || String(f.id ?? "").startsWith("afc-")) return "afc";
  if (f.europeanCompetition === "uel") return "uel";
  if (f.europeanCompetition === "uecl") return "uecl";
  if (f.europeanCompetition === "ucl" || f.competition === "ucl") return "ucl";
  if (f.competition === "cup") return "cup";
  return "league";
}

/** Qué ambiente corresponde a cada sección. "next" = el del próximo partido. */
export function routeCompetition(pathname: string): AmbientKey | "next" {
  if (pathname.startsWith("/ucl")) return "ucl";
  if (pathname.startsWith("/europa-league")) return "uel";
  if (pathname.startsWith("/conference-league")) return "uecl";
  if (pathname.startsWith("/libertadores")) return "libertadores";
  if (pathname.startsWith("/sudamericana")) return "sudamericana";
  if (pathname.startsWith("/afc")) return "afc";
  if (pathname.startsWith("/cup")) return "cup";
  if (
    pathname.startsWith("/supercopas") ||
    pathname.startsWith("/concacaf") ||
    pathname.startsWith("/intercontinental")
  )
    return "cup";
  if (pathname.startsWith("/scorers") || pathname.startsWith("/assists")) return "rankings";
  if (
    pathname.startsWith("/season") ||
    pathname.startsWith("/match") ||
    pathname.startsWith("/calendar")
  )
    return "next";
  return "league";
}
