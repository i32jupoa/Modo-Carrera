/**
 * Textos de la presentación de fichajes y de la despedida de jugadores.
 *
 * Cada operación se clasifica en una situación (estrella, promesa, canterano,
 * cesión con opción, venta récord…) y de su bolsa se eligen titular, entradilla
 * y cierre. La elección depende del id de la operación, así que el mismo
 * fichaje muestra siempre el mismo texto, pero dos fichajes casi nunca
 * coinciden: entre todas las bolsas hay cientos de frases y miles de
 * combinaciones.
 *
 * Marcadores: {nombre} {club} {otro} {importe} {edad} {puesto} {meses}
 * {partidos} {goles} {media}
 */

export type CeremonySituation =
  // Llegadas en propiedad
  | "in_star"
  | "in_big_fee"
  | "in_starter"
  | "in_squad"
  | "in_prospect"
  | "in_veteran"
  | "in_free"
  | "in_clause"
  // Llegadas cedidas
  | "in_loan_star"
  | "in_loan_young"
  | "in_loan_option"
  | "in_loan"
  // Salidas en propiedad
  | "out_star"
  | "out_big_fee"
  | "out_academy"
  | "out_veteran"
  | "out_wanted_out"
  | "out_clause"
  | "out_fringe"
  | "out_sale"
  // Salidas cedidas
  | "out_loan_young"
  | "out_loan_option"
  | "out_loan";

export type CeremonyContext = {
  arriving: boolean;
  isLoan: boolean;
  loanType?: string;
  isFree: boolean;
  isReleaseClause: boolean;
  fee: number;
  ovr: number;
  potential: number;
  age: number;
  squadAverage: number;
  role?: string;
  academy: boolean;
  wantedOut: boolean;
  apps: number;
};

export type CeremonyText = {
  kicker: string;
  title: string;
  lead: string;
  closing: string;
  situation: CeremonySituation;
};

/** Elige la situación que mejor describe la operación. */
export function classifyCeremony(c: CeremonyContext): CeremonySituation {
  const avg = c.squadAverage > 0 ? c.squadAverage : 75;
  const gap = c.ovr - avg;
  if (c.arriving) {
    if (c.isLoan) {
      if (c.loanType === "loan-option" || c.loanType === "loan-obligation") return "in_loan_option";
      if (gap >= 4 || c.ovr >= 84) return "in_loan_star";
      if (c.age <= 21) return "in_loan_young";
      return "in_loan";
    }
    if (c.isReleaseClause) return "in_clause";
    if (c.isFree) return c.ovr >= avg + 3 ? "in_star" : c.age >= 32 ? "in_veteran" : "in_free";
    if (c.ovr >= 86 || gap >= 7) return "in_star";
    if (c.fee >= 50_000_000) return "in_big_fee";
    if (c.age <= 21 && c.potential - c.ovr >= 6) return "in_prospect";
    if (c.age >= 32) return "in_veteran";
    if (gap >= 2) return "in_starter";
    return "in_squad";
  }
  if (c.isLoan) {
    if (c.loanType === "loan-option" || c.loanType === "loan-obligation") return "out_loan_option";
    if (c.age <= 23) return "out_loan_young";
    return "out_loan";
  }
  if (c.isReleaseClause) return "out_clause";
  if (c.academy) return "out_academy";
  if (c.role === "star" || c.ovr >= 86 || gap >= 6) return "out_star";
  if (c.fee >= 40_000_000) return "out_big_fee";
  if (c.wantedOut) return "out_wanted_out";
  if (c.age >= 31) return "out_veteran";
  if (c.role === "secondary" || c.role === "prospect" || (c.apps <= 3 && gap < 0))
    return "out_fringe";
  return "out_sale";
}

type Pool = { kickers: string[]; titles: string[]; leads: string[] };

const POOLS: Record<CeremonySituation, Pool> = {
  in_star: {
    kickers: [
      "Fichaje estrella",
      "Golpe de mercado",
      "Fichaje de primer nivel",
      "Oficial · fichaje estrella",
    ],
    titles: [
      "{nombre} ya es del {club}",
      "Bienvenido, {nombre}",
      "Llega {nombre}",
      "El {club} presenta a {nombre}",
      "{nombre}, la gran apuesta del mercado",
      "Oficial: {nombre}",
      "Un nombre propio: {nombre}",
      "{nombre} viste ya de {club}",
    ],
    leads: [
      "El {club} cierra la incorporación de {nombre}, uno de los futbolistas más determinantes del mercado. Llega desde el {otro} con {media} de media.",
      "La dirección deportiva culmina la operación más ambiciosa del curso: {nombre} se incorpora a la plantilla procedente del {otro}.",
      "{nombre} aterriza en el {club} para marcar diferencias desde el primer día. Un {puesto} de {edad} años que eleva el nivel del vestuario.",
      "Tras semanas de negociación, el {club} incorpora a {nombre}. El club no esconde su ambición: llega para ser protagonista.",
      "Pocos jugadores cambian el techo de un equipo; {nombre} es uno de ellos. El {club} lo hace oficial.",
      "El {club} da un golpe sobre la mesa con la llegada de {nombre}, que deja el {otro} para liderar un nuevo proyecto.",
      "{nombre} firma con el {club}. Con {media} de media, se convierte desde hoy en una de las referencias de la plantilla.",
      "La afición ya tiene nuevo ídolo: {nombre} llega al {club} para asumir galones.",
      "El mercado del {club} tiene ya su nombre propio. {nombre}, {puesto} de {edad} años, deja el {otro}.",
      "Calidad, experiencia y jerarquía: el {club} incorpora a {nombre} para dar un salto competitivo.",
    ],
  },
  in_big_fee: {
    kickers: ["Fichaje oficial", "Gran operación", "Inversión histórica", "Oficial"],
    titles: [
      "{nombre}, por {importe}",
      "El {club} apuesta fuerte por {nombre}",
      "Bienvenido, {nombre}",
      "{nombre} llega al {club}",
      "Una inversión de {importe}",
      "Oficial: {nombre} ficha por el {club}",
    ],
    leads: [
      "El {club} desembolsa {importe} para hacerse con {nombre}, una de las operaciones de mayor calado de la temporada.",
      "La entidad confirma el fichaje de {nombre} procedente del {otro} a cambio de {importe}.",
      "{importe} separan a {nombre} de su nueva casa. El {club} confía en que la inversión se note en el campo.",
      "El {club} cierra una apuesta de {importe} por {nombre}, {puesto} de {edad} años que llega desde el {otro}.",
      "Operación de altura: {nombre} se convierte en uno de los fichajes más caros del club tras abonar {importe} al {otro}.",
      "La dirección deportiva no ha escatimado: {importe} por {nombre}, un futbolista llamado a ser clave.",
      "El {otro} acepta {importe} y {nombre} ya es jugador del {club}.",
      "Con una inversión de {importe}, el {club} incorpora a {nombre} para reforzar la línea de {puesto}s.",
    ],
  },
  in_starter: {
    kickers: ["Fichaje oficial", "Refuerzo para el once", "Nuevo jugador", "Oficial"],
    titles: [
      "Bienvenido, {nombre}",
      "{nombre} ya es del {club}",
      "Llega {nombre}",
      "{nombre}, refuerzo para el once",
      "El {club} incorpora a {nombre}",
      "Oficial: {nombre}",
      "{nombre} firma con el {club}",
    ],
    leads: [
      "El {club} cierra la llegada de {nombre}, {puesto} de {edad} años que aterriza procedente del {otro} para pelear por un puesto en el once.",
      "{nombre} se incorpora al {club} con la idea de ser titular desde el primer día.",
      "La dirección deportiva completa un refuerzo de garantías: {nombre}, {media} de media, deja el {otro}.",
      "El cuerpo técnico pidió un {puesto} con experiencia y el club ha respondido con {nombre}.",
      "{nombre} llega desde el {otro} para subir el nivel competitivo de la plantilla.",
      "Nuevo refuerzo en el {club}: {nombre}, un {puesto} contrastado que encaja en la idea del entrenador.",
      "El {club} confirma el fichaje de {nombre}. Llega para ser importante.",
      "{nombre} firma con el {club} tras su etapa en el {otro}. El equipo gana calidad y alternativas.",
      "Con {edad} años y en plena madurez, {nombre} llega al {club} para asumir minutos de responsabilidad.",
    ],
  },
  in_squad: {
    kickers: ["Fichaje oficial", "Nuevo jugador", "Refuerzo de plantilla", "Oficial"],
    titles: [
      "Bienvenido, {nombre}",
      "{nombre} se une al {club}",
      "Llega {nombre}",
      "{nombre}, nuevo jugador del {club}",
      "El {club} suma a {nombre}",
      "{nombre} firma con el {club}",
    ],
    leads: [
      "El {club} incorpora a {nombre}, {puesto} de {edad} años procedente del {otro}, para ampliar el fondo de armario.",
      "{nombre} llega para aportar alternativas a la plantilla y competir en una temporada larga.",
      "Refuerzo para la rotación: {nombre} deja el {otro} y se pone a las órdenes del entrenador.",
      "La dirección deportiva cierra una operación pensada para el equilibrio del vestuario: {nombre} ya es del {club}.",
      "{nombre} firma con el {club} con la misión de sumar en cada oportunidad que tenga.",
      "El {club} completa la llegada de {nombre}, un {puesto} que da profundidad a la plantilla.",
      "Llega desde el {otro} un futbolista trabajador y versátil: {nombre}.",
      "{nombre} se suma al proyecto del {club} para competir por minutos en todas las competiciones.",
    ],
  },
  in_prospect: {
    kickers: ["Apuesta de futuro", "Talento joven", "Fichaje oficial", "Oficial · promesa"],
    titles: [
      "Bienvenido, {nombre}",
      "{nombre}, el futuro ya está aquí",
      "El {club} apuesta por {nombre}",
      "Llega {nombre}, {edad} años",
      "{nombre}, talento para crecer",
      "Oficial: {nombre}",
    ],
    leads: [
      "Con solo {edad} años, {nombre} llega al {club} como una de las grandes promesas del mercado.",
      "El {club} se adelanta a la competencia y cierra la llegada de {nombre}, un {puesto} con un techo enorme.",
      "{nombre} deja el {otro} para seguir creciendo en el {club}. La dirección deportiva confía en su progresión.",
      "Apuesta de futuro: {nombre}, {edad} años, firma con el {club} con la vista puesta en las próximas temporadas.",
      "El club incorpora a {nombre}, un talento joven que tendrá tiempo y confianza para desarrollarse.",
      "{nombre} llega al {club} con hambre y margen de mejora. Su progresión será uno de los proyectos del cuerpo técnico.",
      "Juventud y calidad: {nombre} se convierte en una de las inversiones de futuro del {club}.",
      "El {club} ha seguido de cerca a {nombre} durante meses. Hoy lo hace oficial.",
    ],
  },
  in_veteran: {
    kickers: ["Fichaje oficial", "Experiencia", "Veteranía para el vestuario", "Oficial"],
    titles: [
      "Bienvenido, {nombre}",
      "{nombre} trae experiencia al {club}",
      "Llega {nombre}",
      "{nombre}, veteranía al servicio del {club}",
      "El {club} incorpora a {nombre}",
      "Oficial: {nombre}",
    ],
    leads: [
      "Con {edad} años, {nombre} llega al {club} para aportar experiencia, oficio y liderazgo en el vestuario.",
      "El {club} suma la veteranía de {nombre}, un {puesto} que sabe lo que es competir al máximo nivel.",
      "{nombre} deja el {otro} para afrontar un nuevo reto. Su experiencia será clave para los más jóvenes.",
      "Un futbolista de los que ordenan un equipo: {nombre} ya es jugador del {club}.",
      "La dirección deportiva buscaba carácter y recorrido. {nombre}, {edad} años, cumple ambos requisitos.",
      "{nombre} firma con el {club} con la ilusión intacta y una carrera que avala su llegada.",
      "El {club} apuesta por la experiencia de {nombre} para afrontar los momentos decisivos de la temporada.",
    ],
  },
  in_free: {
    kickers: ["Llega libre", "Fichaje sin traspaso", "Oficial · agente libre", "Fichaje oficial"],
    titles: [
      "Bienvenido, {nombre}",
      "{nombre} llega libre al {club}",
      "{nombre} firma como agente libre",
      "Oficial: {nombre}",
      "El {club} suma a {nombre} sin coste de traspaso",
      "Llega {nombre}",
    ],
    leads: [
      "El {club} aprovecha el mercado de agentes libres para incorporar a {nombre} sin pagar traspaso.",
      "{nombre}, {puesto} de {edad} años, llega con la carta de libertad y firma con el {club}.",
      "Operación inteligente de la dirección deportiva: {nombre} se incorpora sin coste de traspaso.",
      "Sin equipo tras su última etapa, {nombre} encuentra en el {club} el proyecto que buscaba.",
      "El {club} cierra a {nombre} como agente libre. Un refuerzo que llega sin hipotecar el presupuesto.",
      "{nombre} firma con el {club} tras acordar las condiciones directamente con el jugador.",
      "La plantilla gana un efectivo más sin coste de traspaso: {nombre} ya es del {club}.",
    ],
  },
  in_clause: {
    kickers: [
      "Clausulazo",
      "Cláusula pagada",
      "Oficial · cláusula de rescisión",
      "Fichaje oficial",
    ],
    titles: [
      "Clausulazo: {nombre}",
      "{nombre}, cláusula pagada",
      "El {club} ejecuta la cláusula de {nombre}",
      "Bienvenido, {nombre}",
      "{importe} y {nombre} es del {club}",
      "Oficial: {nombre}",
    ],
    leads: [
      "El {club} deposita los {importe} de la cláusula de rescisión y {nombre} se convierte en nuevo jugador del club.",
      "Sin negociación posible con el {otro}: el {club} paga la cláusula de {nombre} y cierra la operación.",
      "Golpe de autoridad en el mercado. {nombre} deja el {otro} tras abonar el {club} su cláusula íntegra.",
      "El {otro} no ha podido hacer nada: el {club} ha pagado los {importe} que liberaban a {nombre}.",
      "Una operación tan rápida como contundente: cláusula pagada y {nombre} firma con el {club}.",
      "El jugador quería venir y el {club} no ha dudado. {importe} de cláusula y {nombre} ya es nuestro.",
    ],
  },
  in_loan_star: {
    kickers: ["Llega cedido", "Cesión de lujo", "Oficial · cesión", "Refuerzo cedido"],
    titles: [
      "{nombre} llega cedido al {club}",
      "Bienvenido, {nombre}",
      "Cesión de lujo: {nombre}",
      "{nombre}, {meses} meses en el {club}",
      "El {club} se refuerza con {nombre}",
      "Oficial: {nombre}, cedido",
    ],
    leads: [
      "El {club} cierra la cesión de {nombre}, procedente del {otro}, por {meses} meses. Un refuerzo de nivel para el once.",
      "Sin pagar traspaso, el {club} incorpora la calidad de {nombre}: llega cedido desde el {otro}.",
      "{nombre} jugará en el {club} durante {meses} meses. El cuerpo técnico gana un futbolista diferencial.",
      "El {otro} cede a {nombre} y el {club} suma un jugador de {media} de media para la temporada.",
      "Una cesión que eleva el nivel: {nombre} llega al {club} para ser importante desde el primer partido.",
      "La dirección deportiva consigue la cesión de {nombre}, uno de los nombres más cotizados del mercado.",
    ],
  },
  in_loan_young: {
    kickers: ["Llega cedido", "Cesión", "Oficial · cesión", "Talento cedido"],
    titles: [
      "{nombre} llega cedido",
      "Bienvenido, {nombre}",
      "{nombre}, a crecer en el {club}",
      "El {club} recibe a {nombre} cedido",
      "Oficial: {nombre}",
    ],
    leads: [
      "El {otro} confía en el {club} para el desarrollo de {nombre}, que llega cedido durante {meses} meses.",
      "Con {edad} años, {nombre} se incorpora cedido al {club} en busca de minutos y continuidad.",
      "{nombre} llega para crecer: el {club} y el {otro} cierran su cesión por {meses} meses.",
      "Cesión de futuro: {nombre}, joven {puesto} del {otro}, se pone a las órdenes del {club}.",
      "El {club} suma talento joven con la cesión de {nombre}. Tendrá oportunidades para demostrar su nivel.",
      "{nombre} se incorpora al {club} cedido por el {otro}. Su progresión será seguida de cerca por ambos clubes.",
    ],
  },
  in_loan_option: {
    kickers: ["Cesión con opción", "Llega cedido", "Oficial · cesión con compra", "Cesión"],
    titles: [
      "{nombre} llega cedido con opción",
      "Bienvenido, {nombre}",
      "{nombre}, cedido con vistas a quedarse",
      "El {club} incorpora a {nombre}",
      "Oficial: {nombre}",
    ],
    leads: [
      "El {club} cierra la cesión de {nombre} durante {meses} meses con una cláusula de compra que puede convertirlo en jugador del club.",
      "{nombre} llega cedido desde el {otro} con opción de quedarse en propiedad. El rendimiento decidirá su futuro.",
      "Cesión con mirada larga: {nombre} se incorpora al {club} con una compra pactada al final del préstamo.",
      "El {otro} cede a {nombre} y el {club} se guarda la posibilidad de ficharlo en propiedad.",
      "{nombre} tiene {meses} meses para ganarse un sitio definitivo en el {club}.",
      "La dirección deportiva asegura el presente y el futuro: {nombre} llega cedido con compra acordada.",
    ],
  },
  in_loan: {
    kickers: ["Llega cedido", "Cesión", "Oficial · cesión", "Refuerzo cedido"],
    titles: [
      "{nombre} llega cedido",
      "Bienvenido, {nombre}",
      "El {club} incorpora a {nombre} cedido",
      "{nombre}, {meses} meses en el {club}",
      "Oficial: {nombre}",
    ],
    leads: [
      "El {club} cierra la cesión de {nombre}, que llega desde el {otro} por {meses} meses.",
      "{nombre} se une al {club} en calidad de cedido para reforzar la línea de {puesto}s.",
      "Refuerzo sin traspaso: {nombre} jugará en el {club} durante {meses} meses.",
      "El {otro} y el {club} llegan a un acuerdo para la cesión de {nombre}.",
      "{nombre} llega cedido para aportar alternativas al cuerpo técnico durante la temporada.",
      "La dirección deportiva completa la cesión de {nombre}, un {puesto} de {edad} años.",
    ],
  },
  out_star: {
    kickers: ["Despedida", "Adiós a un referente", "Salida de un pilar", "Despedida · traspaso"],
    titles: [
      "Gracias, {nombre}",
      "Hasta siempre, {nombre}",
      "{nombre} se despide del {club}",
      "Adiós a un referente",
      "{nombre} pone rumbo al {otro}",
      "Gracias por todo, {nombre}",
      "Se va {nombre}",
    ],
    leads: [
      "El {club} despide a uno de sus grandes referentes. {nombre} pone rumbo al {otro} tras un traspaso de {importe}.",
      "Es el final de una etapa. {nombre}, pilar del equipo, deja el {club} para incorporarse al {otro}.",
      "El vestuario pierde a uno de sus líderes: {nombre} firma por el {otro}.",
      "No es un día cualquiera. {nombre} se marcha al {otro} y deja un hueco difícil de llenar.",
      "{nombre} cierra su etapa en el {club} como uno de los jugadores más determinantes de la plantilla.",
      "La afición despide a {nombre}, que abandona el {club} rumbo al {otro} por {importe}.",
      "El {club} acepta la oferta del {otro} y {nombre}, una de las piezas clave, dice adiós.",
      "Se marcha un futbolista que ha marcado una época. {nombre} jugará en el {otro}.",
    ],
  },
  out_big_fee: {
    kickers: ["Venta récord", "Despedida", "Gran venta", "Despedida · traspaso"],
    titles: [
      "{nombre} se va por {importe}",
      "Gracias, {nombre}",
      "Venta histórica: {nombre}",
      "{nombre} ficha por el {otro}",
      "Hasta siempre, {nombre}",
      "Adiós, {nombre}",
    ],
    leads: [
      "El {club} cierra una de las ventas más importantes de su historia: {nombre} se marcha al {otro} por {importe}.",
      "{importe} para las arcas del club. {nombre} deja el {club} y continúa su carrera en el {otro}.",
      "El {otro} paga {importe} por {nombre}. El {club} ingresa una cifra que permitirá reforzar la plantilla.",
      "Operación de enorme calado: {nombre} sale rumbo al {otro} y el club recibe {importe}.",
      "Se va {nombre} y llegan {importe}. El {club} despide a un futbolista que ha revalorizado su carrera aquí.",
      "Venta de las que marcan un mercado. {nombre} firma por el {otro} a cambio de {importe}.",
    ],
  },
  out_academy: {
    kickers: ["Despedida de un canterano", "Hasta siempre", "Despedida", "Se va uno de casa"],
    titles: [
      "Gracias, {nombre}",
      "Hasta siempre, {nombre}",
      "Se va uno de los nuestros",
      "{nombre}, siempre de la casa",
      "Adiós a un canterano: {nombre}",
      "Esta siempre será tu casa, {nombre}",
    ],
    leads: [
      "Formado en la cantera, {nombre} deja el {club} para continuar su carrera en el {otro}.",
      "Se marcha uno de los nuestros. {nombre}, que llegó al primer equipo desde la cantera, firma por el {otro}.",
      "El canterano {nombre} pone rumbo al {otro}. El club le desea la mejor de las suertes.",
      "{nombre} creció aquí y aquí deja su huella. El {otro} será su nuevo destino.",
      "Dice adiós un futbolista de la casa. {nombre} se marcha al {otro} con el orgullo de haber defendido este escudo desde niño.",
      "La cantera del {club} vuelve a dar frutos: {nombre} da el salto al {otro}.",
    ],
  },
  out_veteran: {
    kickers: ["Despedida", "Gracias por todo", "Despedida · traspaso", "Adiós a un veterano"],
    titles: [
      "Gracias, {nombre}",
      "Gracias por todo, {nombre}",
      "{nombre} se despide del {club}",
      "Adiós a un veterano",
      "{nombre} inicia un nuevo reto",
      "Hasta siempre, {nombre}",
    ],
    leads: [
      "Con {edad} años, {nombre} deja el {club} para afrontar un nuevo reto en el {otro}.",
      "El vestuario despide a una de sus voces más respetadas: {nombre} se marcha al {otro}.",
      "{nombre} cierra su etapa en el {club} y continúa su carrera en el {otro}. Su experiencia deja huella.",
      "Se va un profesional ejemplar. {nombre} firma por el {otro} tras su paso por el {club}.",
      "Experiencia, compromiso y oficio: así recordará el {club} a {nombre}, que pone rumbo al {otro}.",
      "{nombre} encara la recta final de su carrera en el {otro}. El club le agradece su entrega.",
    ],
  },
  out_wanted_out: {
    kickers: ["Salida", "Despedida", "Traspaso", "Despedida · traspaso"],
    titles: [
      "{nombre} sale rumbo al {otro}",
      "{nombre} cumple su deseo",
      "Adiós, {nombre}",
      "{nombre} deja el {club}",
      "Se resuelve el caso {nombre}",
    ],
    leads: [
      "{nombre} había pedido salir y el {club} ha atendido su deseo: jugará en el {otro}.",
      "Se cierra una situación que venía de lejos. {nombre} deja el {club} y firma por el {otro}.",
      "El {club} y {nombre} ponen fin a su relación. El jugador continuará su carrera en el {otro}.",
      "Tras manifestar su intención de marcharse, {nombre} encuentra acomodo en el {otro}.",
      "El club ha buscado la mejor salida para todas las partes: {nombre} se marcha al {otro} por {importe}.",
      "Final de etapa. {nombre} quería un cambio y el {otro} le ofrece un nuevo comienzo.",
    ],
  },
  out_clause: {
    kickers: ["Cláusula ejecutada", "Salida por cláusula", "Despedida", "Clausulazo"],
    titles: [
      "El {otro} paga la cláusula de {nombre}",
      "{nombre} se va por su cláusula",
      "Adiós, {nombre}",
      "Clausulazo: {nombre} al {otro}",
      "{nombre} deja el {club}",
    ],
    leads: [
      "El {otro} ha depositado los {importe} de la cláusula de rescisión y {nombre} abandona el {club}.",
      "Sin margen para negociar: la cláusula de {nombre} ha sido abonada íntegramente por el {otro}.",
      "El {club} no ha podido retenerlo. {nombre} se marcha al {otro} tras el pago de su cláusula.",
      "{importe} de cláusula y {nombre} ya no es jugador del {club}. Su próximo destino, el {otro}.",
      "Salida inesperada. El {otro} ejecuta la cláusula de {nombre} y el club ingresa {importe}.",
    ],
  },
  out_fringe: {
    kickers: ["Salida", "Despedida", "Traspaso", "Nuevo destino"],
    titles: [
      "{nombre} busca minutos en el {otro}",
      "Gracias, {nombre}",
      "{nombre} deja el {club}",
      "Nuevo destino para {nombre}",
      "Suerte, {nombre}",
      "{nombre} ficha por el {otro}",
    ],
    leads: [
      "Con pocos minutos esta temporada, {nombre} encuentra en el {otro} la continuidad que buscaba.",
      "{nombre} deja el {club} para tener protagonismo. El {otro} será su nuevo equipo.",
      "El {club} traspasa a {nombre} al {otro}. Una salida que beneficia al jugador y a la plantilla.",
      "{nombre} sale del {club} para relanzar su carrera en el {otro}.",
      "Nuevo comienzo para {nombre}: firma por el {otro} tras una etapa con pocas oportunidades.",
      "El club agradece el compromiso de {nombre}, que se marcha al {otro} en busca de minutos.",
    ],
  },
  out_sale: {
    kickers: ["Despedida", "Traspaso", "Salida", "Despedida · traspaso"],
    titles: [
      "Gracias, {nombre}",
      "{nombre} se despide del {club}",
      "{nombre} ficha por el {otro}",
      "Adiós, {nombre}",
      "Hasta pronto, {nombre}",
      "Suerte en el {otro}, {nombre}",
    ],
    leads: [
      "El {club} y el {otro} cierran el traspaso de {nombre} por {importe}.",
      "{nombre} pone fin a su etapa en el {club} y continuará su carrera en el {otro}.",
      "El {club} confirma la salida de {nombre}, que se incorpora al {otro}.",
      "Acuerdo cerrado: {nombre} deja el {club} rumbo al {otro} a cambio de {importe}.",
      "Se marcha {nombre}, un {puesto} que siempre lo dio todo con esta camiseta.",
      "{nombre} firma por el {otro}. El club le agradece su trabajo y le desea lo mejor.",
      "Nueva etapa para {nombre}, que deja el {club} tras el acuerdo con el {otro}.",
    ],
  },
  out_loan_young: {
    kickers: ["Sale cedido", "Cesión", "A sumar minutos", "Cesión · salida"],
    titles: [
      "{nombre}, cedido al {otro}",
      "{nombre} sale a crecer",
      "Hasta pronto, {nombre}",
      "{nombre}, a sumar minutos",
      "Cesión de {nombre} al {otro}",
    ],
    leads: [
      "{nombre} sale cedido al {otro} durante {meses} meses para sumar minutos y seguir creciendo.",
      "Con {edad} años, {nombre} necesita continuidad. El {otro} se la dará en una cesión de {meses} meses.",
      "El {club} cede a {nombre} al {otro}. El cuerpo técnico seguirá de cerca su evolución.",
      "Una cesión para crecer: {nombre} jugará en el {otro} y volverá con más experiencia.",
      "{nombre} hace las maletas rumbo al {otro}. Es un paso importante en su desarrollo.",
      "El club apuesta por el crecimiento de {nombre} con una cesión de {meses} meses al {otro}.",
    ],
  },
  out_loan_option: {
    kickers: ["Sale cedido", "Cesión con opción", "Cesión · posible despedida", "Cesión"],
    titles: [
      "{nombre}, cedido con opción al {otro}",
      "¿Hasta siempre, {nombre}?",
      "{nombre} sale cedido",
      "Cesión de {nombre} al {otro}",
      "Hasta pronto, {nombre}",
    ],
    leads: [
      "{nombre} sale cedido al {otro} con una compra pactada que podría convertir esta cesión en una despedida definitiva.",
      "El {otro} se queda a {nombre} durante {meses} meses y se guarda la opción de ficharlo en propiedad.",
      "Puede ser un hasta luego o un adiós: {nombre} se marcha cedido al {otro} con cláusula de compra.",
      "El {club} cede a {nombre} al {otro}. Si cumple las expectativas, su futuro estará allí.",
      "{nombre} jugará en el {otro} con opción de compra. El club le agradece su compromiso.",
    ],
  },
  out_loan: {
    kickers: ["Sale cedido", "Cesión", "Cesión · salida", "Hasta pronto"],
    titles: [
      "{nombre}, cedido al {otro}",
      "Hasta pronto, {nombre}",
      "{nombre} sale cedido",
      "Cesión de {nombre}",
      "{nombre}, {meses} meses en el {otro}",
    ],
    leads: [
      "El {club} cierra la cesión de {nombre} al {otro} por {meses} meses.",
      "{nombre} jugará cedido en el {otro} y regresará al término del préstamo.",
      "Acuerdo con el {otro}: {nombre} sale cedido para tener más protagonismo.",
      "{nombre} se marcha cedido. El club confía en que vuelva con más minutos en las piernas.",
      "Cesión cerrada: {nombre} defenderá la camiseta del {otro} durante {meses} meses.",
    ],
  },
};

/** Frase final según el sentido de la operación. */
const CLOSINGS = {
  in: [
    "Bienvenido a casa.",
    "Empieza una nueva etapa.",
    "El vestuario ya le espera.",
    "La afición tiene ganas de verle sobre el césped.",
    "Su presentación ante los medios será esta misma semana.",
    "Mañana se ejercitará por primera vez con sus nuevos compañeros.",
    "Pasará el reconocimiento médico en las próximas horas.",
    "El cuerpo técnico ya cuenta con él.",
    "Llega con ganas de demostrar su valía.",
    "Un refuerzo pensado para competir.",
    "El escudo ya es suyo.",
    "Ahora toca demostrarlo en el campo.",
    "La temporada ya tiene un argumento más.",
    "Un paso más en la construcción del proyecto.",
    "El club confía plenamente en su rendimiento.",
    "Se pone desde hoy a las órdenes del entrenador.",
  ],
  inLoan: [
    "Durante la cesión será uno más.",
    "Llega con ganas de aprovechar cada minuto.",
    "El cuerpo técnico ya cuenta con él.",
    "Mañana se ejercitará con el grupo.",
    "Una cesión con objetivos claros.",
    "Ahora toca rendir en el campo.",
    "Bienvenido al vestuario.",
    "Se pone desde hoy a las órdenes del entrenador.",
  ],
  out: [
    "Siempre será parte de esta historia.",
    "El club le desea la mejor de las suertes.",
    "Gracias por cada partido.",
    "Esta siempre será su casa.",
    "Le despiden compañeros, cuerpo técnico y afición.",
    "Su compromiso no se olvida.",
    "Mucha suerte en esta nueva etapa.",
    "Deja un recuerdo imborrable en el vestuario.",
    "El club le agradece su profesionalidad.",
    "Hasta siempre.",
    "Se marcha por la puerta grande.",
    "La afición le recordará.",
    "Que le vaya bonito.",
    "Gracias por defender este escudo.",
  ],
  outLoan: [
    "Le esperamos de vuelta.",
    "Hasta pronto.",
    "Que vuelva con más experiencia.",
    "El club seguirá de cerca cada uno de sus partidos.",
    "Mucha suerte en la cesión.",
    "La puerta queda abierta.",
    "A seguir creciendo.",
    "Este escudo le espera.",
  ],
};

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pick<T>(list: T[], seed: number, salt: number): T {
  return list[((seed + Math.imul(salt, 2654435761)) >>> 0) % list.length] ?? list[0];
}

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? "");
}

/** Texto final de la presentación o despedida. */
export function buildCeremonyText(
  seedKey: string,
  context: CeremonyContext,
  values: Record<string, string>,
): CeremonyText {
  const situation = classifyCeremony(context);
  const pool = POOLS[situation];
  const seed = hash(seedKey);
  // Si no hay importe que mostrar, evita las frases que lo citan.
  const usable = (list: string[]) => {
    const noFee = !values.importe || values.importe === "—";
    const filtered = noFee ? list.filter((t) => !t.includes("{importe}")) : list;
    const noOther = !values.otro;
    const filtered2 = noOther ? filtered.filter((t) => !t.includes("{otro}")) : filtered;
    return filtered2.length ? filtered2 : list;
  };
  const closings = context.arriving
    ? context.isLoan
      ? CLOSINGS.inLoan
      : CLOSINGS.in
    : context.isLoan
      ? CLOSINGS.outLoan
      : CLOSINGS.out;
  return {
    situation,
    kicker: fill(pick(pool.kickers, seed, 1), values),
    title: fill(pick(usable(pool.titles), seed, 2), values),
    lead: fill(pick(usable(pool.leads), seed, 3), values),
    closing: fill(pick(closings, seed, 4), values),
  };
}
