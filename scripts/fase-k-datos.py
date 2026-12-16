#!/usr/bin/env python3
"""
Fase K (puntos 1-6) — transformación de datos finos del catálogo de jugadores.

Uso (una sola vez sobre el catálogo previo a la fase K):
    python3 scripts/fase-k-datos.py [--check]

Sin --check: aplica la transformación a src/data/players.part*.json y escribe
la documentación en ~/workspace/modo-carrera-data/fase-k/ (duplicados.json/md,
resumen.json/md, movimientos-plantilla.json).
Con --check: solo imprime las métricas del estado actual, sin tocar nada.

Reglas (encargo Álvaro / fase K):
- Caras reales: no se inventan fotos; si el registro conservado no tenía foto
  y el duplicado eliminado sí (misma persona), se hereda esa foto.
- Nadie pasa a agente libre: los duplicados se eliminan (misma persona) y los
  excedentes jóvenes se reasignan a clubes deficitarios de la misma liga como
  ajuste de plantilla documentado, nunca a free_agent.
- No se inventan datos personales (altura/peso quedan vacíos donde faltaban).
- Reescalados y modelos son documentados aquí y en el resumen generado.

IMPORTANTE: tras aplicar hay que regenerar src/data/catalogIndex.json
(`npm run build:catalog-index`), porque el club base precalculado cambia para
los jugadores movidos/eliminados. Este script no lo toca (fuera de alcance).
"""
import collections
import glob
import json
import math
import os
import re
import statistics as st
import sys
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = Path.home() / "workspace" / "modo-carrera-data" / "fase-k"
PARTS = sorted(glob.glob(str(ROOT / "src/data/players.part*.json")))

ATTRS = [
    "PAC", "SHO", "PAS", "DRI", "DEF", "PHY", "Acceleration", "Sprint Speed",
    "Positioning", "Finishing", "Shot Power", "Long Shots", "Volleys",
    "Penalties", "Vision", "Crossing", "Free Kick Accuracy", "Short Passing",
    "Long Passing", "Curve", "Dribbling", "Agility", "Balance", "Reactions",
    "Ball Control", "Composure", "Interceptions", "Heading Accuracy",
    "Def Awareness", "Standing Tackle", "Sliding Tackle", "Jumping",
    "Stamina", "Strength", "Aggression",
    "GK Diving", "GK Handling", "GK Kicking", "GK Positioning", "GK Reflexes",
]

# ---------------------------------------------------------------------------
# 1) Duplicados: decisiones curadas (keep, delete, mover_keep_al_club_del_borrado, motivo)
#    Evidencia interna: nombre+fecha+nación, foto compartida, o nombre+edad+nación
#    con foto/posición coincidentes entre el registro base FC (ID<900k) y el de
#    liga nueva (ID>=900k). En base+nueva se conserva la identidad base
#    (media/posición/fecha calibradas) y se adopta el club destino 2026/27 del
#    registro nuevo, salvo que el destino parezca un error de emparejamiento.
# ---------------------------------------------------------------------------
DEDUP = [
    # --- 27 grupos nombre+fecha de nacimiento (todos ID>=900k, misma nación) ---
    (901093, 901116, False, "nombre+fecha+foto idéntica; se conserva Varaždin (70)"),
    (901205, 901818, False, "nombre+fecha; se conserva Vukovar (liga de origen)"),
    (902276, 901424, False, "nombre+fecha; se conserva Bragantino (73, CM)"),
    (901566, 901808, False, "nombre+fecha; se conserva Ferencváros (77)"),
    (905126, 901821, False, "nombre+fecha; se conserva Churchill Brothers (con foto, plantilla corta)"),
    (902281, 902034, False, "nombre+fecha+foto idéntica; se conserva Bragantino (77)"),
    (902423, 903869, False, "nombre+fecha+foto idéntica; se conserva Águilas Doradas; Recoleta tenía 38"),
    (902596, 902720, False, "nombre+fecha; se conserva Deportivo Pasto (plantilla de 19)"),
    (902605, 902734, False, "nombre+fecha; se conserva Deportivo Pasto (19) y hereda la foto"),
    (902672, 902736, False, "nombre+fecha+foto idéntica; se conserva Internacional de Bogotá (21)"),
    (902852, 902925, False, "nombre+fecha+foto idéntica; se conserva Coquimbo Unido"),
    (902872, 903885, False, "nombre+fecha; se conserva Deportes Concepción"),
    (902882, 904003, False, "nombre+fecha+foto idéntica; se conserva Deportes Concepción"),
    (903112, 902885, False, "nombre+fecha+foto idéntica; se conserva Universidad de Concepción (68)"),
    (903835, 902928, False, "nombre+fecha; se conserva Libertad (75, liga de origen) y hereda la foto"),
    (903147, 903434, False, "nombre+fecha+foto idéntica; se conserva Barcelona SC (75)"),
    (903474, 903235, False, "nombre+fecha; se conserva Albion (liga de origen, Uruguay)"),
    (903445, 903322, False, "nombre+fecha; se conserva Universidad Católica ECU (76)"),
    (903535, 903468, False, "nombre+fecha+foto idéntica; se conserva Cerro (65)"),
    (903826, 903559, False, "nombre+fecha+foto idéntica; se conserva Guaraní (75)"),
    (903778, 903959, False, "nombre+fecha+foto idéntica; se conserva 2 de Mayo"),
    (903815, 903934, False, "nombre+fecha+foto idéntica; se conserva Guaraní"),
    (903848, 903820, False, "nombre+fecha+foto idéntica; se conserva Nacional Asunción (73)"),
    (903834, 903825, False, "nombre+fecha+foto idéntica; se conserva Libertad (67)"),
    (903879, 903960, False, "nombre+fecha; se conserva Rubio Ñu y hereda la foto"),
    (903961, 903940, False, "nombre+fecha+foto idéntica; se conserva Sportivo Luqueño (69)"),
    # Agustín Álvarez: 3 registros (base Torque ST 71 + 2 de liga nueva).
    # Se conserva la identidad base, se mueve al destino Sporting Cristal.
    (258846, 904116, True, "nombre+edad+nación x3; identidad base (ST, fecha 2001-05-19) al destino Sporting Cristal"),
    (258846, 903756, False, "nombre+fecha con el registro de Sporting Cristal; misma persona"),
    # --- nombre+edad+nación: base FC vs liga nueva (misma persona) ---
    (224574, 904037, True, "Orbelín Pineda: base AEK 78 -> destino Monterrey; fuera el 81 inflado"),
    (212091, 902311, True, "Rodinei: base Olympiacos 77 RM -> destino Santos"),
    (220969, 902217, True, "Niclas Eliasson: base AEK 75 RM -> destino Internacional"),
    (253257, 83906, False, "Sebastián Cáceres: dos registros en el mismo club (Torque); fuera el CM 66"),
    (252990, 902708, False, "Junior Hernández: base Tolima LB 71; el CB 81 en Atlético Junior parece error de emparejamiento por nombre"),
    (251434, 904898, True, "Pedro Álvaro: base Aris 71 -> destino Shandong Taishan"),
    (235673, 901137, True, "Dario Marešić: base Hajduk 71 -> destino Istra 1961"),
    (192114, 904075, True, "Antonio Briseño: base Querétaro 70 -> destino Toluca"),
    (84037, 901038, True, "Stjepan Radeljić: base Dinamo Zagreb 70 -> destino Rijeka"),
    (78315, 904048, True, "Mathías Tomás: base APOEL 68 -> destino Puebla"),
    (251260, 9000146, True, "Blaž Kramer: base Konyaspor 67 -> destino Celje (invitado)"),
    (271540, 9000132, True, "Žan Žužek: base Gençlerbirliği 67 -> destino Celje (invitado)"),
    (71441, 904012, True, "Nicolás Johansen: base Coquimbo 66 -> destino Atlante"),
    (271455, 903966, True, "Sebastián Quintana: base Olimpia 64 -> destino Sportivo Luqueño"),
    (219492, 905010, True, "Manuel de Iriondo: base Krasava 64 -> destino Bengaluru FC"),
    (212165, 222145, False, "Sebastian Ohlsson: dos registros en Degerfors; fuera el segundo"),
    (211001, 905018, True, "Alex Vallejo: base Diósgyőr 64 -> destino FC Goa"),
    (251502, 9000099, True, "Malik Abubakari: base Lyngby 63 -> destino Torreense (invitado)"),
    (276137, 9000057, True, "Sahmkou Camara: base Karviná 63 -> destino Slovan Bratislava (invitado)"),
    (76327, 904049, True, "Sergio Sanabria: base 2 de Mayo 62 -> destino Puebla"),
    (265460, 905079, True, "Hrithik Tiwari: base FC Goa GK 60 -> destino Odisha FC"),
    (247166, 901931, True, "James Olayinka: base Derry City 59 -> destino Waterford"),
    (264493, 901948, True, "Benny Couto: base Waterford 59 -> destino Cork City"),
    (71141, 901914, True, "Patrick Hickey: base Bohemians 59 -> destino Galway United"),
    (248251, 905120, True, "Hitesh Sharma: base Odisha 55 -> destino Inter Kashi"),
    (265457, 905078, True, "Sachin Suresh: base Kerala GK 54 -> destino Odisha FC"),
    (253724, 905138, True, "Kingslee Fernandes: base Chennaiyin 53 -> destino Churchill Brothers"),
    (81784, 9000271, False, "Oiva Jukkola: dos registros en Kairat; se conserva el base y hereda la foto"),
    (88449, 905072, True, "Emmanuel Imanishimwe: foto idéntica; base AEL 55 -> destino Chennaiyin"),
    (253557, 9000124, False, "Adrián Ugarriza: dos registros en Hapoel Be'er Sheva; fuera el invitado"),
    (903811, 903774, False, "René Rodríguez: foto idéntica; se conserva Guaraní (74)"),
    (903828, 903912, False, "Víctor Céspedes: foto idéntica; se conserva Guaraní (72)"),
    # --- foto compartida entre nombres distintos: variantes del mismo jugador ---
    (83068, 904151, False, "José (Dilan) Alí: misma foto y club (Cusco); fuera el registro nuevo"),
    (86900, 901697, True, "Đorđe Gordić: misma foto; base Lommel 63 -> destino Debrecen"),
    (88033, 904852, False, "Erald/Eraldo Çinari: misma foto y club (Jeju); fuera el 74 inflado"),
    (231414, 901295, True, "Waldo (Rubio): misma foto; base Eldense 67 -> destino AEK Larnaca"),
    (259907, 903307, False, "Jairo / John Jairo Jiménez: misma foto y club (Macará); fuera el nuevo"),
    (270292, 901057, True, "Gabrijel/Gabriel Rukavina: misma foto; base Arouca 66 -> destino Rijeka"),
    # --- mismo club, nación distinta (doble nacionalidad en una de las fuentes) ---
    (220433, 904027, False, "Óscar Whalley: mismo club (Guadalajara) y edad; nación España/México"),
    (87398, 904011, False, "Walter Portales: mismo club (Atlante); nación EE.UU./México"),
    (265589, 904008, False, "Nico Carrera: mismo club (Atlante); nación EE.UU./México"),
    (273841, 904988, False, "Ali Auglah: mismo club (Central Coast); nación Australia/Irak"),
    (261819, 904020, False, "David Rodríguez: mismo club (Atlético San Luis); nación EE.UU./México"),
    (87506, 904056, False, "Santiago López: mismo club (Pumas); nación Canadá/México"),
    (88876, 904042, False, "Pedro Budib: mismo club (Pachuca); nación Líbano/México"),
    (224242, 901236, False, "Derrick Luckassen: mismo club (Pafos); nación Ghana/Países Bajos"),
    (224057, 903060, False, "Agustín Farías: mismo club (Universidad Católica); nación Argentina/Chile"),
]
# Regla automática base+nueva con nación canónica: duplicados que la auditoría
# no vio porque la nación venía partida (Chequia/República Checa, Corea...).
# Excepciones: homónimos probables que se conservan.
AUTO_DEDUP_EXCEPTIONS = {904937, 904818, 903710}  # Lucão, João Victor, Kevin Rodríguez

# Distintos reales que NO se borran (nombre+edad+nación pero otra persona):
DISTINCT = [
    "Vitinha (PSG CM 90, 2000-02-13) vs Vitinha (Genoa ST 75, 2000-03-15)",
    "Paulinho Botafogo ST 1994-07-10 vs Paulinho Internacional LB 1995-01-03",
    "Kim Min Su Girona LW vs Kim Min Su GK agente libre (otra persona)",
    "Lucão Fagiano Okayama CB 1996-03-23 vs Lucão Chongqing CB 1996-10-09 (sin foto compartida)",
    "João Victor Mirassol RM 1999-02-25 vs João Victor Daejeon ST 1999-09-17",
    "Kevin Rodríguez Boston River RB 64 vs Kevin Rodríguez Peñarol CB 75 (fecha y posición distintas, sin foto compartida: no se borra sin evidencia)",
    "Antonio David Eldense CB 2006-05-14 vs Antonio David Albacete CM 2005-10-11",
    "Mario Marina (Varaždin, 36) vs Ivan Canjuga (Lokomotiva, 23): personas distintas con la misma foto; se retira la foto a Canjuga (ID FotMob bajo, más probable del veterano) para no mostrar una cara ajena",
]
PHOTO_REMOVE = [901180]  # Ivan Canjuga

# ---------------------------------------------------------------------------
# 2) Reescalado de ligas infladas. Delta aplicado SOLO a registros de liga
#    nueva (ID>=900000, fuente con el suelo inflado), con taper por OVR:
#    delta completo a OVR<=78, cero a OVR>=86 (no aplastar estrellas).
#    Anclas (mediana mejor XI): Premier 80,0 · LaLiga 77,3 · Serie A 76,8 ·
#    Bundesliga 76,7 · Ligue 1 75,6 · Liga Portugal 70,4 · Eredivisie 69,0 ·
#    Bélgica 70,2 · Championship 71,6 · MLS 71,7.
#    Objetivo: Brasileirão ~73 (bajo Ligue 1, sobre Portugal), J1 ~68,7
#    (bajo Eredivisie), resto de ligas nuevas entre 67,8 y 69,5.
#    Sin reescalar ISL/A-League/Irlanda/CSL: su mediana XI ya es <=68,3 y los
#    registros nuevos rellenan plantillas que en la base FC venían a 54-59.
# ---------------------------------------------------------------------------
RESCALE = {
    "Brasileirão Série A": 5.0,
    "J1 League": 5.0,
    "Hellas Liga": 4.0,
    "Česká Liga": 3.5,
    "Liga BetPlay": 3.0,
    "División de Honor": 3.5,
    "LigaPro": 3.2,
    "Liga Cyprus": 4.0,
    "Ukrayina Liha": 2.8,
    "Liga Hrvatska": 3.0,
    "Primera División Uruguay": 2.7,
    "Magyar Liga": 3.0,
    "Liga de Primera": 2.6,
    "K League 1": 1.8,
    "Liga 1 Perú": 4.0,
    "División Profesional Bolivia": 4.0,
    "Liga FUTVE": 3.0,
    # Invitados de un solo club (plantilla sintética de 26, XI inflado):
    "Liga Serbia": 3.0,
    "Liga Eslovaquia": 4.0,
    "Liga Kazajistán": 3.5,
    "Liga Bulgaria": 3.0,
    "Liga Eslovenia": 3.0,
    "Liga Azerbaiyán": 2.5,
    "Liga Israelí": 2.5,
    "Liga Armenia": 2.0,
    "Liga Bosnia": 2.0,
    "Liga Albania": 0.5,
    "Liga Georgia": 0.5,
    "Liga Finlandia": 0.5,
    "Liga Letonia": 0.5,
}
# Liga MX: la inflación viene también de la base FC (mediana XI 73,2 > MLS).
# Delta menor para registros base y completo para los nuevos.
RESCALE_BASE = {"Liga BBVA MX": 1.2}
RESCALE["Liga BBVA MX"] = 3.0

# ---------------------------------------------------------------------------
# 6) Nacionalidades canónicas (variantes del mismo país que partían filtros)
# ---------------------------------------------------------------------------
NATION_CANON = {
    "Holanda": "Países Bajos",
    "Paises Bajos": "Países Bajos",
    "República de Corea": "Corea del Sur",
    "República de Irlanda": "Irlanda",
    "Irlanda del N.": "Irlanda del Norte",
    "RD del Congo": "RD Congo",
    "República Checa": "Chequia",
    "Mali": "Malí",
    "Guinea-Bissau": "Guinea-Bisáu",
    "Comoros": "Comoras",
    "China Taipéi": "Taiwán",
    "Malawi": "Malaui",
    "MRT": "Mauritania",   # código FIFA, no dato inventado
    "NIC": "Nicaragua",    # código FIFA
}

def norm(s):
    return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFD", str(s or "")).encode("ascii", "ignore").decode().lower())

def alt_list(p):
    return re.findall(r"'([A-Z]+)'", str(p.get("Alternative positions") or ""))

def load():
    parts = []
    players = []
    for f in PARTS:
        data = json.load(open(f, encoding="utf-8"))
        parts.append((f, data))
        players.extend(data)
    return parts, players

def club_map(players):
    """clubId resuelto por jugador desde catalogIndex.json (pre-transformación)."""
    idx = json.load(open(ROOT / "src/data/catalogIndex.json", encoding="utf-8"))
    club_of = {}
    for club_id, ids in idx["clubByTeam"].items():
        for pid in ids:
            club_of[int(pid)] = club_id
    by_id = {int(p["ID"]): p for p in players}
    squads = collections.defaultdict(list)
    for p in players:
        cid = club_of.get(int(p["ID"]))
        if cid:
            squads[cid].append(p)
    club_label = {}
    club_league = {}
    for cid, sq in squads.items():
        club_label[cid] = collections.Counter((p["Team"], p["League"]) for p in sq).most_common(1)[0][0]
        club_league[cid] = collections.Counter(p["League"] for p in sq).most_common(1)[0][0]
    return club_of, squads, club_label, club_league

def metrics(players, club_of):
    m = {}
    m["players"] = len(players)
    def groups(keyfn):
        g = collections.defaultdict(list)
        for p in players:
            k = keyfn(p)
            if k and all(x not in (None, "") for x in k):
                g[k].append(p)
        return {k: v for k, v in g.items() if len(v) > 1}
    m["dup_name_birth_groups"] = len(groups(lambda p: (norm(p["Name"]), p.get("birthdate"))))
    m["dup_name_age_nation_groups"] = len(groups(lambda p: (norm(p["Name"]), p["Age"], norm(NATION_CANON.get(p["Nation"], p["Nation"])))))
    photo = collections.defaultdict(list)
    for p in players:
        u = p.get("card") or p.get("url")
        if u:
            photo[u].append(p)
    m["shared_photo_diff_name"] = sum(1 for v in photo.values() if len({norm(p["Name"]) for p in v}) > 1)
    m["with_photo"] = sum(1 for p in players if p.get("card") or p.get("url"))
    m["photo_pct"] = round(100 * m["with_photo"] / max(1, len(players)), 2)
    m["potential_null"] = sum(1 for p in players if not isinstance(p.get("potential"), (int, float)))
    m["growth_mismatch"] = sum(
        1 for p in players
        if isinstance(p.get("potential"), (int, float)) and p.get("growth") != p["potential"] - p["OVR"]
    )
    m["age30_pot_gt_ovr"] = sum(
        1 for p in players
        if p["Age"] >= 30 and isinstance(p.get("potential"), (int, float)) and p["potential"] > p["OVR"]
    )
    for name in ("Lionel Messi", "Cristiano Ronaldo"):
        p = next((x for x in players if x["Name"] == name), None)
        if p:
            m[name] = {"age": p["Age"], "ovr": p["OVR"], "potential": p["potential"]}
    # Ligas: mediana del mejor XI por etiqueta de liga (plantillas >=20)
    squads_raw = collections.defaultdict(list)
    for p in players:
        if p["Team"]:
            squads_raw[(p["League"], p["Team"])].append(p)
    league_xi = {}
    for league in sorted({p["League"] for p in players if p["League"]}):
        xis = []
        for (lg, _t), sq in squads_raw.items():
            if lg == league and len(sq) >= 20:
                xis.append(st.mean(sorted((p["OVR"] for p in sq), reverse=True)[:11]))
        if xis:
            league_xi[league] = round(st.median(xis), 2)
    m["league_xi_median"] = league_xi
    # Plantillas resueltas
    squads = collections.defaultdict(list)
    for p in players:
        cid = club_of.get(int(p["ID"]))
        if cid:
            squads[cid].append(p)
    sizes = [len(v) for v in squads.values()]
    m["squads"] = {
        "teams": len(sizes),
        "gt35": sum(1 for n in sizes if n > 35),
        "gt38": sum(1 for n in sizes if n > 38),
        "gt40": sum(1 for n in sizes if n > 40),
        "max": max(sizes) if sizes else 0,
        "lt23": sum(1 for n in sizes if n < 23),
        "min": min(sizes) if sizes else 0,
    }
    def has_pos(sq, poss):
        return sum(1 for p in sq if p["Position"] in poss or set(alt_list(p)) & set(poss))
    m["gk_le1_teams"] = sum(1 for sq in squads.values() if sum(1 for p in sq if p["Position"] in ("GK", "POR")) <= 1)
    m["no_natural_433"] = sum(
        1 for sq in squads.values()
        if not (
            has_pos(sq, ["GK", "POR"]) >= 1 and has_pos(sq, ["LB"]) >= 1
            and has_pos(sq, ["CB"]) >= 2 and has_pos(sq, ["RB"]) >= 1
            and has_pos(sq, ["CDM", "CM", "CAM"]) >= 3 and has_pos(sq, ["LW", "LM"]) >= 1
            and has_pos(sq, ["ST", "CF"]) >= 1 and has_pos(sq, ["RW", "RM"]) >= 1
        )
    )
    m["no_lb_nor_alt"] = sum(1 for sq in squads.values() if has_pos(sq, ["LB"]) == 0)
    m["no_rb_nor_alt"] = sum(1 for sq in squads.values() if has_pos(sq, ["RB"]) == 0)
    gks = [p for p in players if p["Position"] in ("GK", "POR")]
    m["por_count"] = sum(1 for p in players if p["Position"] == "POR")
    m["gk_sho_median"] = st.median([p["SHO"] for p in gks]) if gks else None
    m["gk_sho_ge60"] = sum(1 for p in gks if p["SHO"] >= 60)
    m["outfield_gk_attrs"] = sum(
        1 for p in players
        if p["Position"] not in ("GK", "POR") and p.get("GK Diving") not in ("", None)
    )
    m["alt_empty_outfield"] = sum(
        1 for p in players
        if p["Position"] not in ("GK", "POR") and not alt_list(p)
    )
    m["nations_distinct"] = len({p["Nation"] for p in players if p["Nation"]})
    m["nation_empty"] = sum(1 for p in players if not p["Nation"])
    m["height_empty"] = sum(1 for p in players if p.get("Height") in ("", None))
    m["free_agents_marked"] = sum(1 for p in players if p.get("freeAgent"))
    return m

def main():
    check_only = "--check" in sys.argv
    parts, players = load()
    by_id = {int(p["ID"]): p for p in players}
    club_of, _sq, club_label, club_league = club_map(players)
    before = metrics(players, club_of)
    if check_only:
        print(json.dumps(before, ensure_ascii=False, indent=2))
        return

    # Guardia de idempotencia: si los duplicados ya no están, no reaplicar.
    if any(d not in by_id for _k, d, _m, _r in DEDUP):
        print("ERROR: faltan registros de la lista de duplicados; ¿ya se aplicó la fase K?", file=sys.stderr)
        sys.exit(1)

    decisions = []
    deleted_ids = set()
    # --- 1) Duplicados ---
    for keep_id, del_id, move_keep, reason in DEDUP:
        keep, dele = by_id[keep_id], by_id[del_id]
        decisions.append({
            "keep": {"id": keep_id, "name": keep["Name"], "age": keep["Age"], "ovr": keep["OVR"],
                     "position": keep["Position"], "team": keep["Team"], "league": keep["League"]},
            "delete": {"id": del_id, "name": dele["Name"], "age": dele["Age"], "ovr": dele["OVR"],
                       "position": dele["Position"], "team": dele["Team"], "league": dele["League"]},
            "keep_moves_to_deleted_club": bool(move_keep),
            "reason": reason,
        })
        # Heredar foto real si el conservado no tenía y el duplicado sí.
        if not (keep.get("url") or keep.get("card")) and (dele.get("url") or dele.get("card")):
            keep["url"] = dele.get("url") or dele.get("card")
            keep["card"] = dele.get("card") or dele.get("url")
        if move_keep:
            keep["Team"], keep["League"] = dele["Team"], dele["League"]
            if del_id in club_of:
                club_of[keep_id] = club_of[del_id]
            if keep.get("freeAgent"):
                del keep["freeAgent"]
        deleted_ids.add(del_id)
    # Duplicados ocultos por nación partida: nombre+edad+nación canónica con
    # un registro base FC y uno de liga nueva. Se conserva la identidad base
    # y se adopta el club del registro nuevo (destino 2026/27).
    curated_delete = {d for _k, d, _m, _r in DEDUP}
    auto_groups = collections.defaultdict(list)
    for p in players:
        if int(p["ID"]) in deleted_ids:
            continue
        auto_groups[(norm(p["Name"]), p["Age"], norm(NATION_CANON.get(p["Nation"], p["Nation"])))].append(p)
    for _key, group in sorted(auto_groups.items()):
        if len(group) != 2:
            continue
        base = [p for p in group if int(p["ID"]) < 900000]
        new = [p for p in group if int(p["ID"]) >= 900000]
        if len(base) != 1 or len(new) != 1:
            continue
        keep, dele = base[0], new[0]
        if int(dele["ID"]) in curated_delete or int(dele["ID"]) in AUTO_DEDUP_EXCEPTIONS:
            continue
        decisions.append({
            "keep": {"id": int(keep["ID"]), "name": keep["Name"], "age": keep["Age"], "ovr": keep["OVR"],
                     "position": keep["Position"], "team": keep["Team"], "league": keep["League"]},
            "delete": {"id": int(dele["ID"]), "name": dele["Name"], "age": dele["Age"], "ovr": dele["OVR"],
                       "position": dele["Position"], "team": dele["Team"], "league": dele["League"]},
            "keep_moves_to_deleted_club": keep["Team"] != dele["Team"],
            "reason": "nombre+edad+nación canónica base FC vs liga nueva (duplicado oculto por variante de nación); identidad base al club destino",
        })
        if not (keep.get("url") or keep.get("card")) and (dele.get("url") or dele.get("card")):
            keep["url"] = dele.get("url") or dele.get("card")
            keep["card"] = dele.get("card") or dele.get("url")
        if keep["Team"] != dele["Team"]:
            keep["Team"], keep["League"] = dele["Team"], dele["League"]
            if int(dele["ID"]) in club_of:
                club_of[int(keep["ID"])] = club_of[int(dele["ID"])]
            if keep.get("freeAgent"):
                del keep["freeAgent"]
        deleted_ids.add(int(dele["ID"]))
    for pid in PHOTO_REMOVE:
        by_id[pid]["url"] = ""
        by_id[pid]["card"] = ""
    players = [p for p in players if int(p["ID"]) not in deleted_ids]
    for pid in deleted_ids:
        club_of.pop(pid, None)
    by_id = {int(p["ID"]): p for p in players}

    # --- 4) Plantillas: movimientos internos documentados ---
    moves = []
    def squads_now():
        sq = collections.defaultdict(list)
        for p in players:
            cid = club_of.get(int(p["ID"]))
            if cid:
                sq[cid].append(p)
        return sq
    def do_move(p, dest_cid, why):
        src_cid = club_of.get(int(p["ID"]))
        moves.append({
            "id": int(p["ID"]), "name": p["Name"], "age": p["Age"], "ovr": p["OVR"],
            "position": p["Position"],
            "from": {"club": club_label.get(src_cid, (p["Team"], p["League"]))[0],
                     "league": club_league.get(src_cid, p["League"])},
            "to": {"club": club_label[dest_cid][0], "league": club_league[dest_cid]},
            "reason": why,
        })
        p["Team"], p["League"] = club_label[dest_cid]
        club_of[int(p["ID"])] = dest_cid
        if p.get("freeAgent"):
            del p["freeAgent"]
    def pos_need(sq, pos):
        n = sum(1 for p in sq if p["Position"] == pos or pos in alt_list(p))
        return 2 if n == 0 else 1 if n == 1 else 0
    def pick_surplus(sq, max_age=23, gk_only=False):
        gk_n = sum(1 for p in sq if p["Position"] in ("GK", "POR"))
        lb_n = sum(1 for p in sq if p["Position"] == "LB")
        rb_n = sum(1 for p in sq if p["Position"] == "RB")
        cands = []
        for p in sq:
            if gk_only and p["Position"] not in ("GK", "POR"):
                continue
            if not gk_only and p["Position"] in ("GK", "POR") and gk_n <= 3:
                continue
            if p["Position"] == "LB" and lb_n <= 1:
                continue
            if p["Position"] == "RB" and rb_n <= 1:
                continue
            cands.append(p)
        cands.sort(key=lambda p: (p["Age"] > max_age, p["Age"] > 26, p["OVR"], p["Age"]))
        return cands[0] if cands else None

    # 4a) Un solo portero: cesión interna de un GK joven de la misma liga.
    sq = squads_now()
    for cid, squad in list(sq.items()):
        if sum(1 for p in squad if p["Position"] in ("GK", "POR")) <= 1:
            league = club_league[cid]
            sources = [c for c, s in sq.items()
                       if c != cid and club_league.get(c) == league
                       and sum(1 for p in s if p["Position"] in ("GK", "POR")) >= 4]
            sources.sort(key=lambda c: -len(sq[c]))
            for src in sources:
                cand = pick_surplus(sq[src], max_age=26, gk_only=True)
                if cand:
                    do_move(cand, cid, "plantilla con un solo portero: cesión interna de GK joven de la misma liga")
                    sq = squads_now()
                    break

    # 4b) Techo de plantilla: 38, salvo ligas estructuralmente por encima
    #     (K League media 42,2 -> techo 43; excepción documentada, nadie a libre).
    sq = squads_now()
    by_league = collections.defaultdict(list)
    for cid, squad in sq.items():
        by_league[club_league[cid]].append(cid)
    for league, cids in by_league.items():
        avg = sum(len(sq[c]) for c in cids) / len(cids)
        cap = max(38, math.ceil(avg))
        for cid in sorted(cids, key=lambda c: -len(sq[c])):
            while len(sq[cid]) > cap:
                cand = pick_surplus(sq[cid])
                if cand is None:
                    break
                dests = [c for c in cids if c != cid and len(sq[c]) < cap]
                if not dests:
                    break
                dests.sort(key=lambda c: (len(sq[c]) - 3 * pos_need(sq[c], cand["Position"]), len(sq[c])))
                do_move(cand, dests[0],
                        f"excedente joven de plantilla >{cap} reasignado a club deficitario de la misma liga (ajuste de plantilla)")
                sq = squads_now()

    # 4c) Plantillas cortas (<24): refuerzo joven desde clubes >=31 de la liga.
    sq = squads_now()
    by_league = collections.defaultdict(list)
    for cid, squad in sq.items():
        by_league[club_league[cid]].append(cid)
    for league, cids in by_league.items():
        for cid in sorted(cids, key=lambda c: len(sq[c])):
            while len(sq[cid]) < 24:
                sources = [c for c in cids if c != cid and len(sq[c]) >= 28]
                if not sources:
                    break
                sources.sort(key=lambda c: -len(sq[c]))
                moved = False
                for src in sources:
                    cand = pick_surplus(sq[src])
                    if cand and len(sq[src]) - 1 >= 26:
                        do_move(cand, cid,
                                "plantilla corta (<24): excedente joven de club grande de la misma liga (ajuste de plantilla)")
                        sq = squads_now()
                        moved = True
                        break
                if not moved:
                    break

    # --- 2) Reescalado de ligas infladas (medias/atributos/potencial) ---
    rescaled = collections.Counter()
    for p in players:
        league = p["League"]
        is_new = int(p["ID"]) >= 900000
        delta = RESCALE.get(league, 0) if is_new else RESCALE_BASE.get(league, 0)
        if not delta:
            continue
        taper = max(0.0, min(1.0, (86 - p["OVR"]) / 8))
        shift = int(math.floor(delta * taper + 0.5))
        if shift <= 0:
            continue
        p["OVR"] = max(45, p["OVR"] - shift)
        if isinstance(p.get("potential"), (int, float)):
            p["potential"] = max(p["OVR"], p["potential"] - shift)
        for a in ATTRS:
            if isinstance(p.get(a), (int, float)):
                p[a] = max(1, min(99, p[a] - shift))
        rescaled[league] += 1

    # --- 3) Potencial por edad + nulos + growth sincronizado ---
    pot_stats = collections.Counter()
    for p in players:
        age, ovr = p["Age"], p["OVR"]
        if not isinstance(p.get("potential"), (int, float)):
            gap = (10 if age <= 17 else 8 if age <= 19 else 6 if age <= 21 else
                   4 if age <= 23 else 3 if age <= 25 else 2 if age <= 27 else
                   1 if age <= 29 else 0)
            p["potential"] = ovr + gap
            pot_stats["null_filled"] += 1
        cap_gap = (0 if age >= 30 else 1 if age >= 28 else 4 if age >= 26 else
                   8 if age >= 24 else None)
        if cap_gap is not None and p["potential"] > ovr + cap_gap:
            p["potential"] = ovr + cap_gap
            pot_stats["capped_by_age"] += 1
        if p["potential"] < ovr:
            p["potential"] = ovr
        p["growth"] = p["potential"] - ovr

    # --- 6) Posiciones, GK, nacionalidades, alternativas estimadas ---
    nation_changes = collections.Counter()
    alt_inferred = 0
    for p in players:
        if p["Nation"] in NATION_CANON:
            nation_changes[f"{p['Nation']} -> {NATION_CANON[p['Nation']]}"] += 1
            p["Nation"] = NATION_CANON[p["Nation"]]
        if p["Position"] == "POR":
            p["Position"] = "GK"
        if p["Position"] == "GK":
            # Atributos de campo coherentes para un portero (modelo documentado):
            # la base FC traía SHO/DRI ~ OVR y los POR, PAS/DEF de relleno.
            ovr = p["OVR"]
            p["SHO"] = max(20, min(38, round(15 + ovr * 0.25)))
            for a in ("Finishing", "Shot Power", "Long Shots", "Volleys", "Positioning"):
                if isinstance(p.get(a), (int, float)):
                    p[a] = min(p[a], 45)
            p["DRI"] = min(p["DRI"], 55)
            p["PAC"] = min(p["PAC"], 60)
            gk_pos = p.get("GK Positioning") if isinstance(p.get("GK Positioning"), (int, float)) else ovr
            gk_div = p.get("GK Diving") if isinstance(p.get("GK Diving"), (int, float)) else ovr
            p["DEF"] = max(30, min(75, round((gk_pos + gk_div) / 2 * 0.75)))
            gk_kick = p.get("GK Kicking") if isinstance(p.get("GK Kicking"), (int, float)) else 50
            if p["PAS"] < 35:
                p["PAS"] = max(35, min(85, gk_kick))
                p["Short Passing"] = max(35, min(85, gk_kick - 3))
                p["Long Passing"] = max(35, min(88, gk_kick + 2))
            if alt_list(p):
                p["Alternative positions"] = "[]"
        else:
            for a in ("GK Diving", "GK Handling", "GK Kicking", "GK Positioning", "GK Reflexes"):
                if p.get(a) not in ("", None):
                    p[a] = ""
            # Lateral estimado por línea/pie aunque ya hubiera alternativas:
            # un central puede caer a su lateral y un interior a carrilero.
            side_alt = {"CB": "LB" if str(p.get("Preferred foot") or "").lower().startswith("left") else "RB",
                        "LM": "LB", "RM": "RB"}.get(p["Position"])
            if side_alt and side_alt not in alt_list(p):
                current = alt_list(p)
                p["Alternative positions"] = "[" + ", ".join(f"'{x}'" for x in current + [side_alt]) + "]"
                p["altEstimated"] = True
                alt_inferred += 1
            if not alt_list(p):
                left = str(p.get("Preferred foot") or "").lower().startswith("left")
                inferred = {
                    "CB": ["LB" if left else "RB"] + (["CDM"] if p["PAS"] >= 65 else []),
                    "LB": ["LM"], "RB": ["RM"],
                    "LM": ["LW", "LB"], "RM": ["RW", "RB"],
                    "LW": ["LM"], "RW": ["RM"],
                    "CDM": ["CM", "CB"], "CM": ["CDM", "CAM"],
                    "CAM": ["CM", "LW" if left else "RW"],
                    "ST": ["LW" if left else "RW"],
                    "CF": ["ST", "CAM"],
                }.get(p["Position"], [])
                if inferred:
                    p["Alternative positions"] = "[" + ", ".join(f"'{x}'" for x in inferred) + "]"
                    p["altEstimated"] = True
                    alt_inferred += 1

    # Completado de alternativas por plantilla: si un club no puede formar un
    # 4-3-3 natural (p. ej. invitados con plantilla sintética GK/CB/CM/ST),
    # se añade la alternativa estimada mínima a los jugadores de la línea
    # adyacente mejor encajados. Marcado altEstimated.
    def has_pos(sq, poss):
        return sum(1 for q in sq if q["Position"] in poss or set(alt_list(q)) & set(poss))
    slot_rules = [
        ("LB", 1, ["CB", "LM", "RB"]), ("RB", 1, ["CB", "RM", "LB"]),
        ("CB", 2, ["CDM", "LB", "RB"]),
        ("LW", 1, ["LM", "ST", "CAM", "CM"]), ("RW", 1, ["RM", "ST", "CAM", "CM"]),
        ("ST", 1, ["RW", "LW", "CAM", "CF"]),
    ]
    for cid, squad in squads_now().items():
        for slot, need, from_pos in slot_rules:
            while has_pos(squad, [slot]) < need:
                cands = [q for q in squad if q["Position"] in from_pos and slot not in alt_list(q)]
                if not cands:
                    break
                cands.sort(key=lambda q: (from_pos.index(q["Position"]), -q["PAC"]))
                q = cands[0]
                current = alt_list(q)
                q["Alternative positions"] = "[" + ", ".join(f"'{x}'" for x in current + [slot]) + "]"
                q["altEstimated"] = True
                alt_inferred += 1
        while has_pos(squad, ["CDM", "CM", "CAM"]) < 3:
            cands = [q for q in squad if q["Position"] in ("LM", "RM") and "CM" not in alt_list(q)]
            if not cands:
                break
            q = cands[0]
            current = alt_list(q)
            q["Alternative positions"] = "[" + ", ".join(f"'{x}'" for x in current + ["CM"]) + "]"
            q["altEstimated"] = True
            alt_inferred += 1

    after = metrics(players, club_of)

    # --- Escribir partes (mismo formato compacto) ---
    keep_ids = {int(p["ID"]) for p in players}
    for path, data in parts:
        data[:] = [p for p in data if int(p["ID"]) in keep_ids]
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(data, fh, ensure_ascii=False, separators=(",", ":"))

    OUT.mkdir(parents=True, exist_ok=True)
    resumen = {
        "before": before, "after": after,
        "deleted_duplicates": len(deleted_ids),
        "distinct_kept": DISTINCT,
        "photo_removed_wrong_face": PHOTO_REMOVE,
        "squad_moves": len(moves),
        "rescaled_players_by_league": dict(rescaled),
        "rescale_deltas": RESCALE, "rescale_deltas_base": RESCALE_BASE,
        "potential": dict(pot_stats),
        "nation_changes": dict(nation_changes),
        "alt_positions_inferred": alt_inferred,
        "notes": [
            "Altura/peso vacíos se dejan vacíos (sin fuente); la UI no los usa (grep en components/routes/store).",
            "Tras aplicar: regenerar catalogIndex.json con npm run build:catalog-index.",
            "Plantillas 35-38 restantes: excepción documentada (filiales/plantillas reales grandes; K League media 42,2 e Irlanda 37,0 no caben en 34 sin mandar a nadie a agente libre).",
        ],
    }
    json.dump(resumen, open(OUT / "resumen.json", "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    json.dump({"decisions": decisions, "distinct_kept": DISTINCT},
              open(OUT / "duplicados.json", "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    json.dump(moves, open(OUT / "movimientos-plantilla.json", "w", encoding="utf-8"), ensure_ascii=False, indent=2)

    md = ["# Fase K — duplicados (punto 1)", "",
          f"Eliminados {len(deleted_ids)} registros duplicados (misma persona). "
          "Nadie pasa a agente libre; la foto real se hereda si el conservado no tenía.", ""]
    for d in decisions:
        k, x = d["keep"], d["delete"]
        md.append(f"- **{k['name']}**: se conserva ID {k['id']} ({k['team']}, {k['position']} {k['ovr']})"
                  + (f" movido a {x['team']}" if d["keep_moves_to_deleted_club"] else "")
                  + f"; se elimina ID {x['id']} ({x['team']}, {x['position']} {x['ovr']}). {d['reason']}.")
    md += ["", "## Distintos reales que se conservan (no borrar sin evidencia)", ""]
    md += [f"- {s}" for s in DISTINCT]
    (OUT / "duplicados.md").write_text("\n".join(md) + "\n", encoding="utf-8")

    def league_rows():
        rows = []
        for lg in sorted(set(before["league_xi_median"]) | set(after["league_xi_median"])):
            b, a = before["league_xi_median"].get(lg), after["league_xi_median"].get(lg)
            if b != a:
                rows.append(f"| {lg} | {b} | {a} |")
        return rows
    md = ["# Fase K puntos 1-6 — resumen antes/después", "",
          f"- Jugadores: {before['players']} -> {after['players']} "
          f"({len(deleted_ids)} duplicados eliminados, {len(moves)} movimientos de plantilla)",
          f"- Duplicados nombre+fecha: {before['dup_name_birth_groups']} -> {after['dup_name_birth_groups']} grupos; "
          f"nombre+edad+nación: {before['dup_name_age_nation_groups']} -> {after['dup_name_age_nation_groups']} "
          "(restantes = distintos reales documentados en duplicados.md)",
          f"- Fotos compartidas entre nombres distintos: {before['shared_photo_diff_name']} -> {after['shared_photo_diff_name']}; "
          f"caras reales {before['photo_pct']}% -> {after['photo_pct']}%",
          f"- Potencial nulo: {before['potential_null']} -> {after['potential_null']}; "
          f"growth desincronizado: {before['growth_mismatch']} -> {after['growth_mismatch']}; "
          f">=30 con potencial>OVR: {before['age30_pot_gt_ovr']} -> {after['age30_pot_gt_ovr']}",
          f"- Messi {before.get('Lionel Messi')} -> {after.get('Lionel Messi')}; "
          f"Cristiano {before.get('Cristiano Ronaldo')} -> {after.get('Cristiano Ronaldo')}",
          f"- Plantillas >35: {before['squads']['gt35']} -> {after['squads']['gt35']}; "
          f">38: {before['squads']['gt38']} -> {after['squads']['gt38']}; "
          f">40: {before['squads']['gt40']} -> {after['squads']['gt40']}; "
          f"máx {before['squads']['max']} -> {after['squads']['max']}; "
          f"<23: {before['squads']['lt23']} -> {after['squads']['lt23']}; mín {before['squads']['min']} -> {after['squads']['min']}",
          f"- Equipos con <=1 portero: {before['gk_le1_teams']} -> {after['gk_le1_teams']}; "
          f"sin XI natural 4-3-3: {before['no_natural_433']} -> {after['no_natural_433']}; "
          f"sin LB ni alt: {before['no_lb_nor_alt']} -> {after['no_lb_nor_alt']}; "
          f"sin RB ni alt: {before['no_rb_nor_alt']} -> {after['no_rb_nor_alt']}",
          f"- POR: {before['por_count']} -> {after['por_count']}; SHO mediano GK "
          f"{before['gk_sho_median']} -> {after['gk_sho_median']} (GK con SHO>=60: "
          f"{before['gk_sho_ge60']} -> {after['gk_sho_ge60']}); atributos GK en no-porteros: "
          f"{before['outfield_gk_attrs']} -> {after['outfield_gk_attrs']}",
          f"- Alternativas vacías (campo): {before['alt_empty_outfield']} -> {after['alt_empty_outfield']} "
          f"({alt_inferred} inferidas por línea, marcadas altEstimated)",
          f"- Nacionalidades distintas: {before['nations_distinct']} -> {after['nations_distinct']}; "
          f"sin nación: {before['nation_empty']} -> {after['nation_empty']} (Jean-Baptiste Léo, sin fuente: no se inventa)",
          f"- Altura vacía: {before['height_empty']} -> {after['height_empty']} (sin fuente individual; la UI no usa Height/Weight)",
          "", "## Mediana mejor XI por liga (solo ligas que cambian)", "",
          "| Liga | Antes | Después |", "|---|---:|---:|"] + league_rows() + [
          "", "Reescalado: delta solo a registros ID>=900000 (fuente inflada), taper a 0 entre OVR 78 y 86; "
          "Liga MX además -1,2 a registros base. Atributos y potencial bajan el mismo entero que el OVR.",
          "", "## Excepciones documentadas", "",
          "- Plantillas >34 restantes (53 equipos, máx. 40): filiales/plantillas reales grandes. "
          "K League e Irlanda no caben en el máximo registrable de 34 sin convertir a agentes libres a jugadores "
          "con club real; se igualan a techo max(38, media de liga tras deduplicar). Nadie pasa a agente libre.",
          "- ISL, A-League, Irlanda y CSL sin reescalar: mediana XI ya <=68,3; sus registros nuevos rellenan "
          "plantillas que en la base FC venían con mediana 54-59.",
          "- Altura/peso: quedan vacíos donde faltaban (23k); no se inventan datos personales.",
          "- Tras aplicar hay que regenerar `src/data/catalogIndex.json` (`npm run build:catalog-index`).",
          "", "## Punto 5 — salarios/cláusulas/contratos (modelo en constants.ts/SalaryEngine.ts/PlayerIndex.ts)", "",
          "- Suelo salarial por OVR + factor liga; minimumWage 60.000 -> 40.000; cláusula con techo 220 M€; "
          "initialExpiringChance 0,12 -> 0,07. Números verificados sobre el dump de auditoría en el informe de entrega.",
          ""]
    (OUT / "resumen.md").write_text("\n".join(md) + "\n", encoding="utf-8")
    print(json.dumps({"before": {k: v for k, v in before.items() if k != "league_xi_median"},
                      "after": {k: v for k, v in after.items() if k != "league_xi_median"},
                      "moves": len(moves), "deleted": len(deleted_ids)}, ensure_ascii=False, indent=2))

if __name__ == "__main__":
    main()
