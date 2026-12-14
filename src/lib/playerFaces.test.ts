import { describe, expect, it } from "vitest";
import {
  faceCropFor,
  faceFrameStyle,
  faceUrl,
  normalizeFaceUrl,
} from "./playerFaces";
import playersData from "@/data/playersData";

describe("encuadre uniforme de caras (fase 4)", () => {
  it("normaliza thumbs de Wikimedia a 500px", () => {
    expect(
      normalizeFaceUrl(
        "https://thumb.wikimedia.org/wikipedia/commons/thumb/2/20/Alan.jpg/250px-Alan.jpg",
      ),
    ).toBe(
      "https://thumb.wikimedia.org/wikipedia/commons/thumb/2/20/Alan.jpg/500px-Alan.jpg",
    );
    expect(
      normalizeFaceUrl("https://upload.wikimedia.org/wikipedia/commons/d/d6/Koum.jpg"),
    ).toBe(
      "https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d6/Koum.jpg/500px-Koum.jpg",
    );
    const fotmob = "https://images.fotmob.com/image_resources/playerimages/1.png";
    expect(normalizeFaceUrl(fotmob)).toBe(fotmob);
  });

  it("toda foto Wikimedia/TheSportsDB de la base tiene recorte a la cara", () => {
    const arr = playersData as any[];
    let checked = 0;
    for (const p of arr) {
      const photo = p?.card || p?.url || "";
      if (/wikimedia|thesportsdb/i.test(photo)) {
        const crop = faceCropFor(photo);
        expect(Array.isArray(crop), `${p.Name}: ${photo}`).toBe(true);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(1500);
  });

  it("bloquea fotos sin cara fiable y URLs Wikimedia sin metadatos", () => {
    expect(
      faceFrameStyle(
        "https://thumb.wikimedia.org/wikipedia/commons/thumb/7/70/Kentaro_Kakoi_Autograph.jpg/250px-Kentaro_Kakoi_Autograph.jpg",
      ).blocked,
    ).toBe(true);
    expect(
      faceFrameStyle("https://upload.wikimedia.org/wikipedia/commons/a/ab/Nueva.jpg")
        .blocked,
    ).toBe(true);
  });

  it("reglas por fuente headshot", () => {
    expect(
      faceFrameStyle("https://images.fotmob.com/image_resources/playerimages/1.png")
        .style.transform,
    ).toBe("scale(0.88)");
    expect(
      faceFrameStyle("https://a.espncdn.com/i/headshots/soccer/players/full/1.png")
        .style.transform,
    ).toBe("scale(1.4)");
    expect(
      faceFrameStyle(
        "https://generacion-fut.ams3.cdn.digitaloceanspaces.com/game_assets/fc26/players/1.png",
      ).style.transform,
    ).toBe("scale(1.07)");
  });

  it("faceUrl no devuelve la foto bloqueada de un save antiguo", () => {
    expect(
      faceUrl(
        undefined,
        "https://thumb.wikimedia.org/wikipedia/commons/thumb/7/70/Kentaro_Kakoi_Autograph.jpg/250px-Kentaro_Kakoi_Autograph.jpg",
      ),
    ).toBeUndefined();
  });
});
