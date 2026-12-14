# Logos de competiciones — fuentes

Descargados el 2026-12-14 de Wikipedia/Wikimedia (API `imageinfo`).
SVG original cuando pesa ≤200 KB; en caso contrario miniatura PNG de Wikimedia
redimensionada a ≤320 px y cuantizada. Los 6 continentales van envueltos en un
SVG transparente (sin fondo) con el texto/icono oscuro recoloreado a blanco
para la UI oscura del juego (fase 4; antes llevaban fondo claro redondeado).
Se conserva el nombre `.svg` porque `SouthAmericanPage` carga
`/logos/competitions/${comp}.svg` directamente.
`national-cup.svg` es el genérico anterior, solo como fallback sin país.
Mapa competición/copa → logo: `src/lib/competitionLogos.ts`.

| Fichero | Fuente (Wikipedia) | Notas |
|---|---|---|
| `champions-league.svg` | [UEFA Champions League.svg](https://en.wikipedia.org/wiki/File:UEFA_Champions_League.svg) (en.wikipedia) | Sin fondo; starball y texto azul oscuro → blanco. |
| `europa-league.svg` | [UEFA Europa League logo (2024 version).svg](https://commons.wikimedia.org/wiki/File:UEFA_Europa_League_logo_(2024_version).svg) (en.wikipedia) | Sin fondo; partes negras → blanco (naranja/verde se conserva). |
| `conference-league.svg` | [UEFA Conference League full logo (2024 version).svg](https://commons.wikimedia.org/wiki/File:UEFA_Conference_League_full_logo_(2024_version).svg) (en.wikipedia) | Sin fondo; partes negras → blanco (naranja/verde se conserva). |
| `libertadores.svg` | [Copa Libertadores logo.svg](https://en.wikipedia.org/wiki/File:Copa_Libertadores_logo.svg) (en.wikipedia) | SVG original >200 KB: miniatura PNG transparente envuelta en SVG sin fondo; texto negro → blanco. |
| `sudamericana.svg` | [CONMEBOL Sudamericana logo (2017).svg](https://en.wikipedia.org/wiki/File:CONMEBOL_Sudamericana_logo_(2017).svg) (en.wikipedia) | Sin fondo; partes negras → blanco (naranja/verde se conserva). |
| `afc.svg` | [AFC Champions League Elite logo.svg](https://en.wikipedia.org/wiki/File:AFC_Champions_League_Elite_logo.svg) (en.wikipedia) | SVG original 151 KB: miniatura PNG transparente envuelta en SVG sin fondo; texto negro → blanco (ELITE dorado se conserva). |
| `cup-espana.svg` | [Copa del Rey logo (2021).svg](https://commons.wikimedia.org/wiki/File:Copa_del_Rey_logo_(2021).svg) (en.wikipedia) |  |
| `cup-inglaterra.svg` | [FA Cup logo (2020).svg](https://en.wikipedia.org/wiki/File:FA_Cup_logo_(2020).svg) (en.wikipedia) |  |
| `cup-italia.svg` | [Logo of Coppa Italia Frecciarossa (2024-2025).svg](https://commons.wikimedia.org/wiki/File:Logo_of_Coppa_Italia_Frecciarossa_(2024-2025).svg) (en.wikipedia) |  |
| `cup-alemania.svg` | [DFB-Pokal Logo 2026.svg](https://en.wikipedia.org/wiki/File:DFB-Pokal_Logo_2026.svg) (en.wikipedia) |  |
| `cup-francia.svg` | [Coupe de France logo (2022).svg](https://en.wikipedia.org/wiki/File:Coupe_de_France_logo_(2022).svg) (en.wikipedia) |  |
| `cup-portugal.png` | [Taça de Portugal Trophy.svg](https://commons.wikimedia.org/wiki/File:Ta%C3%A7a_de_Portugal_Trophy.svg) (en.wikipedia) | Sin logo en Wikipedia: ilustración del trofeo (SVG original >200 KB, miniatura PNG). |
| `cup-paises-bajos.png` | [KNVB Cup logo.png](https://en.wikipedia.org/wiki/File:KNVB_Cup_logo.png) (en.wikipedia) |  |
| `cup-turquia.png` | [Ziraat Turkish Cup Vertical Logo.png](https://en.wikipedia.org/wiki/File:Ziraat_Turkish_Cup_Vertical_Logo.png) (en.wikipedia) |  |
| `cup-eeuu.svg` | [U.S. Open Cup logo.svg](https://en.wikipedia.org/wiki/File:U.S._Open_Cup_logo.svg) (en.wikipedia) |  |
| `cup-argentina.png` | [Copa argentina logo22.png](https://en.wikipedia.org/wiki/File:Copa_argentina_logo22.png) (en.wikipedia) |  |
| `cup-rumania.svg` | [Cupa and Supercupa Romaniei 2016 logo.svg](https://en.wikipedia.org/wiki/File:Cupa_and_Supercupa_Romaniei_2016_logo.svg) (en.wikipedia) |  |
| `cup-escocia.png` | [William-hill-scottish-cup-(2011).png](https://en.wikipedia.org/wiki/File:William-hill-scottish-cup-(2011).png) (en.wikipedia) | Logo con patrocinador de 2011 (único logo en Wikipedia). |
| `cup-belgica.png` | [Belgian Cup, Croky Cup, sponsored logo since 2022-23.png](https://en.wikipedia.org/wiki/File:Belgian_Cup,_Croky_Cup,_sponsored_logo_since_2022-23.png) (en.wikipedia) |  |
| `cup-polonia.png` | [Polish Cup logo.png](https://en.wikipedia.org/wiki/File:Polish_Cup_logo.png) (en.wikipedia) |  |
| `cup-suiza.png` | [SchweizerCup.jpg](https://en.wikipedia.org/wiki/File:SchweizerCup.jpg) (en.wikipedia) | Logo Schweizer Cup (JPG de Wikipedia). |
| `cup-dinamarca.svg` | [DBU Pokalen logo.svg](https://en.wikipedia.org/wiki/File:DBU_Pokalen_logo.svg) (en.wikipedia) |  |
| `cup-suecia.png` | [Svenska Cupen logo.png](https://en.wikipedia.org/wiki/File:Svenska_Cupen_logo.png) (en.wikipedia) |  |
| `cup-noruega.png` | [Kongepokal Harald V.svg](https://commons.wikimedia.org/wiki/File:Kongepokal_Harald_V.svg) (no.wikipedia) | Sin logo en Wikipedia: emblema del trofeo Kongepokal (miniatura PNG del SVG). |
| `cup-arabia-saudi.png` | [King's Cup (Saudi Arabia), 2023.jpg](https://commons.wikimedia.org/wiki/File:King%27s_Cup_(Saudi_Arabia),_2023.jpg) (en.wikipedia) | Sin logo en Wikipedia: recorte del trofeo en foto de 2023. |
| `cup-austria.png` | [ÖFB-Cup Spielball und Logo 2017 (1).jpg](https://commons.wikimedia.org/wiki/File:%C3%96FB-Cup_Spielball_und_Logo_2017_(1).jpg) (en.wikipedia) | Sin logo suelto en Wikipedia: recorte del logo ÖFB Cup en foto. |
| `cup-grecia.png` | [Greek Football Cup logo.png](https://en.wikipedia.org/wiki/File:Greek_Football_Cup_logo.png) (en.wikipedia) |  |
| `cup-brasil.svg` | [Copa do Brasil logo (2018).svg](https://commons.wikimedia.org/wiki/File:Copa_do_Brasil_logo_(2018).svg) (en.wikipedia) |  |
| `cup-mexico.svg` | [Copa MX.svg](https://en.wikipedia.org/wiki/File:Copa_MX.svg) (en.wikipedia) |  |
| `cup-colombia.png` | [CopaColombia1.png](https://en.wikipedia.org/wiki/File:CopaColombia1.png) (en.wikipedia) |  |
| `cup-chile.png` | [Copa Chile.png](https://commons.wikimedia.org/wiki/File:Copa_Chile.png) (en.wikipedia) | Sin logo en Wikipedia: imagen del trofeo. |
| `cup-ecuador.png` | [CopaEcuador transp.png](https://commons.wikimedia.org/wiki/File:CopaEcuador_transp.png) (en.wikipedia) | Logo transparente de Wikipedia. |
| `cup-uruguay.png` | [Copa Uruguay.png](https://en.wikipedia.org/wiki/File:Copa_Uruguay.png) (en.wikipedia) |  |
| `cup-paraguay.png` | [CopaParaguayAPF.png](https://commons.wikimedia.org/wiki/File:CopaParaguayAPF.png) (es.wikipedia) | Logo APF de la Wikipedia en español. |
| `cup-chequia.png` | [Mol Cup logo, Czech Cup.png](https://en.wikipedia.org/wiki/File:Mol_Cup_logo,_Czech_Cup.png) (en.wikipedia) |  |
| `cup-ucrania.svg` | [Ukrainian Cup.svg](https://en.wikipedia.org/wiki/File:Ukrainian_Cup.svg) (en.wikipedia) |  |
| `cup-croacia.png` | [Kup HNS.jpg](https://hr.wikipedia.org/wiki/Datoteka:Kup_HNS.jpg) (hr.wikipedia) | Sin logo en Wikipedia: imagen del trofeo (Kup HNS). |
| `cup-chipre.png` | [Cypriot Cup.png](https://en.wikipedia.org/wiki/File:Cypriot_Cup.png) (en.wikipedia) |  |
| `cup-hungria.png` | [MAGYAR KUPA LOGO.png](https://commons.wikimedia.org/wiki/File:MAGYAR_KUPA_LOGO.png) (en.wikipedia) |  |
| `cup-irlanda.png` | [Logo for sports direct fai cup.jpg](https://en.wikipedia.org/wiki/File:Logo_for_sports_direct_fai_cup.jpg) (en.wikipedia) | Logo Sports Direct FAI Cup (JPG de Wikipedia). |
| `cup-corea-del-sur.svg` | [Korea Cup (domestic).svg](https://en.wikipedia.org/wiki/File:Korea_Cup_(domestic).svg) (en.wikipedia) |  |
| `cup-china.svg` | [Chinese FA Cup.svg](https://en.wikipedia.org/wiki/File:Chinese_FA_Cup.svg) (en.wikipedia) |  |
| `cup-australia.png` | [AUS Cup Logo.png](https://en.wikipedia.org/wiki/File:AUS_Cup_Logo.png) (en.wikipedia) |  |
| `cup-india.png` | [Super cup india.jpg](https://commons.wikimedia.org/wiki/File:Super_cup_india.jpg) (en.wikipedia) | Logo Hero Super Cup (JPG de Wikipedia). |
| `cup-japon.svg` | [Emperor's Cup logo since 2018.svg](https://en.wikipedia.org/wiki/File:Emperor%27s_Cup_logo_since_2018.svg) (en.wikipedia) |  |

## Fase 4 (2026-12-14): sin fondo blanco, legibles sobre oscuro

Script reproducible: `~/workspace/modo-carrera-data/fase4/fix-logos.py`
(backup de originales en `~/workspace/modo-carrera-data/fase4/logos-backup-original/`).
Verificación visual: `logos-contact-dark.png` / `logos-contact-checker.png` en esa carpeta.

- **Caja blanca exterior eliminada (9)**: los 6 continentales (rect blanco de
  envoltura fuera + texto/icono oscuro → blanco dentro del SVG/PNG embebido) y
  los PNG con fondo blanco opaco `cup-croacia.png`, `cup-india.png`,
  `cup-suiza.png` (flood-fill desde los bordes, alfa suave; los blancos
  internos del logo se conservan).
- **Oscuros sobre transparente recoloreados a claro (14)**, porque sin fondo
  eran ilegibles sobre el fondo oscuro: `cup-alemania` (texto), `cup-brasil`
  (azul oscuro → azul claro), `cup-dinamarca`, `cup-eeuu` (texto),
  `cup-espana` (contorno), `cup-francia` (texto), `cup-corea-del-sur`
  (texto + gradiente aclarado), `cup-mexico` (COPA vertical),
  `cup-argentina`, `cup-australia`, `cup-hungria`, `cup-suecia` (texto),
  `cup-turquia` (subtítulo), `cup-uruguay` (texto azul oscuro → celeste).
  Estos logos blancos/claros se ven bien sobre oscuro y mal sobre claro: es
  intencionado, la UI del juego es oscura.
- **Excepciones documentadas (campo del diseño, no caja exterior)**:
  escudos con campo blanco propio `cup-italia`, `cup-colombia`,
  `cup-alemania` (círculo), `cup-ucrania` (círculo) y panel blanco/azul de
  `cup-japon`; paneles de color del lockup `cup-belgica` (morado),
  `cup-grecia`/`cup-escocia` (azul), `cup-irlanda` (verde), `cup-austria`
  (azul/rojo); y `cup-arabia-saudi`, recorte fotográfico del trofeo sin logo
  suelto en Wikipedia (no se puede transparentar sin recortar la foto).
  Ningún nombre ni extensión cambió: `src/lib/competitionLogos.ts` no se tocó.
