import type { DictionaryCode } from '../types/reader';
import type { DownloadedPackRecord } from './dictionaryCatalog';

export interface DictionaryEntry {
  word: string;
  lemma?: string;
  pos: string; // grammatical category
  phonetic?: string;
  definitions: string[];
  example?: string;
  sourceLabel: string;
}

export interface DictionaryLanguageMeta {
  code: DictionaryCode;
  name: string;
  packName: string;
}

export const DICTIONARY_LANGUAGES: DictionaryLanguageMeta[] = [
  { code: 'es', name: 'Español', packName: 'Léxico Español Offline' },
  { code: 'en', name: 'English', packName: 'English Offline Lexicon' },
  { code: 'de', name: 'Deutsch', packName: 'Deutsches Offline-Wörterbuch' },
  { code: 'fr', name: 'Français', packName: 'Lexique Français Hors-Ligne' },
  { code: 'it', name: 'Italiano', packName: 'Dizionario Italiano Offline' },
  { code: 'pt', name: 'Português', packName: 'Léxico Português Offline' },
  { code: 'ca', name: 'Català', packName: 'Català Offline' },
  { code: 'la', name: 'Latín', packName: 'Latín Clásico Offline' },
  { code: 'ja', name: 'Japonés', packName: 'Japonés / Manga Offline' },
  { code: 'ru', name: 'Ruso', packName: 'Ruso Básico Offline' },
];

type RawEntry = Omit<DictionaryEntry, 'word'>;

const ES_DICT: Record<string, RawEntry> = {
  faro: {
    pos: 'sust. m.',
    phonetic: '/ˈfa.ɾo/',
    definitions: [
      'Torre alta en las costas o islas, con luz potente en su parte superior para guiar a los navegantes durante la noche.',
    ],
    example: 'El destello del faro guiaba a los buques entre la bruma.',
    sourceLabel: 'Léxico Español Offline',
  },
  marea: {
    pos: 'sust. f.',
    phonetic: '/maˈɾe.a/',
    definitions: [
      'Movimiento periódico y alternativo de ascenso y descenso de las aguas del mar producido por la atracción del Sol y de la Luna.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  ceniza: {
    pos: 'sust. f.',
    phonetic: '/θeˈni.θa/',
    definitions: [
      'Polvo de color gris claro que queda tras la combustión completa de una materia orgánica.',
      'Color gris pálido semejante al de la ceniza.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  vapor: {
    pos: 'sust. m.',
    phonetic: '/baˈpoɾ/',
    definitions: [
      'Embarcación propulsada por máquina de vapor.',
      'Fluido aeriforme en que se transforma un líquido por acción del calor.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  espigon: {
    pos: 'sust. m.',
    phonetic: '/es.piˈɣon/',
    definitions: [
      'Macizo saliente que se construye en la orilla del mar o de un río para resguardar un puerto o modificar la corriente.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  amarras: {
    pos: 'sust. f. pl.',
    phonetic: '/aˈma.ras/',
    definitions: [
      'Cabos, cadenas o cables con que se sujeta una embarcación al muelle o a una boya.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  muelle: {
    pos: 'sust. m.',
    phonetic: '/ˈmwe.ʎe/',
    definitions: [
      'Obra de piedra, madera o metal construida a la orilla del mar o de un río para facilitar el embarque y desembarque.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  oceano: {
    pos: 'sust. m.',
    phonetic: '/oˈθe.a.no/',
    definitions: [
      'Masa continua de agua salada que cubre la mayor parte de la superficie terrestre.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  laton: {
    pos: 'sust. m.',
    phonetic: '/laˈton/',
    definitions: [
      'Aleación metálica de cobre y cinc, de color amarillo brillante y gran resistencia a la oxidación.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  lente: {
    pos: 'sust. f. / m.',
    phonetic: '/ˈlen.te/',
    definitions: [
      'Pieza transparente de vidrio o cristal con caras curvas destinada a refractar y concentrar o dispersar los rayos luminosos.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  hule: {
    pos: 'sust. m.',
    phonetic: '/ˈu.le/',
    definitions: [
      'Tela recubierta de barniz o caucho impermeable que resguarda de la lluvia y la humedad.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  peldano: {
    pos: 'sust. m.',
    phonetic: '/pelˈda.ɲo/',
    definitions: [
      'Cada una de las partes planas y horizontales que forman una escalera y sirven para apoyar los pies al subir o bajar.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  basalto: {
    pos: 'sust. m.',
    phonetic: '/baˈsal.to/',
    definitions: [
      'Roca volcánica de color oscuro, muy dura y compacta, frecuente en acantilados y costas oceánicas.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  cuadrante: {
    pos: 'sust. m.',
    phonetic: '/kwaˈðɾan.te/',
    definitions: [
      'Cuarta parte del horizonte o de la rosa de los vientos.',
      'Antiguo instrumento astronómico graduado para medir ángulos y alturas.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  zumbido: {
    pos: 'sust. m.',
    phonetic: '/θumˈbi.ðo/',
    definitions: [
      'Sonido grave, continuo y vibrante, semejante al del viento fuerte o al vuelo de ciertos insectos.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  linterna: {
    pos: 'sust. f.',
    phonetic: '/linˈteɾ.na/',
    definitions: [
      'Cámara acristalada situada en lo alto de un faro que aloja el aparato luminoso.',
      'Farol portátil alimentado por pilas o combustible.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  prisma: {
    pos: 'sust. m.',
    phonetic: '/ˈpɾiz.ma/',
    definitions: [
      'Cuerpo transparente de caras planas que desvía, refleja o descompone la luz en haces dirigidos.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  hollin: {
    pos: 'sust. m.',
    phonetic: '/oˈʎin/',
    definitions: [
      'Sustancia negra y fina compuesta principalmente de carbono que deposita el humo de una combustión.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  bitacora: {
    pos: 'sust. f.',
    phonetic: '/biˈta.ko.ɾa/',
    definitions: [
      'Libro o cuaderno en que se anotan diariamente los sucesos, rumbos, condiciones del tiempo e incidencias de una travesía o estación.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  estrecho: {
    pos: 'sust. m. / adj.',
    phonetic: '/esˈtɾe.tʃo/',
    definitions: [
      'Paso angosto comprendido entre dos tierras por el cual se comunican dos mares.',
      'Que tiene poca anchura.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  barometrico: {
    pos: 'adj.',
    phonetic: '/ba.ɾoˈme.tɾi.ko/',
    definitions: [
      'Perteneciente o relativo al barómetro o a las variaciones de la presión atmosférica.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  rumbo: {
    pos: 'sust. m.',
    phonetic: '/ˈrum.bo/',
    definitions: [
      'Dirección en que navega una embarcación o se orienta un trayecto respecto al norte.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  queroseno: {
    pos: 'sust. m.',
    phonetic: '/ke.ɾoˈse.no/',
    definitions: [
      'Hidrocarburo líquido inflamable obtenido del petróleo, utilizado tradicionalmente en lámparas y fanales.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  arrecife: {
    pos: 'sust. m.',
    phonetic: '/a.reˈθi.fe/',
    definitions: [
      'Banco o cadena de rocas o corales situado a flor de agua o a poca profundidad cerca de la costa.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  fanal: {
    pos: 'sust. m.',
    phonetic: '/faˈnal/',
    definitions: [
      'Farol grande que se coloca en las torres marítimas o en los buques para dar señal luminosa.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  proa: {
    pos: 'sust. f.',
    phonetic: '/ˈpɾo.a/',
    definitions: [
      'Parte delantera de una embarcación, diseñada en forma afilada para cortar las aguas.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  rompiente: {
    pos: 'sust. f.',
    phonetic: '/romˈpjen.te/',
    definitions: [
      'Onda del mar que se quiebra en espuma al chocar contra la costa o un bajo rocoso.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  bronce: {
    pos: 'sust. m.',
    phonetic: '/ˈbɾon.θe/',
    definitions: [
      'Aleación metálica de cobre y estaño, tenaz y sonora, empleada en mecanismos de precisión y campanas.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  catalejo: {
    pos: 'sust. m.',
    phonetic: '/ka.taˈle.xo/',
    definitions: [
      'Anteojo portátil de largo alcance compuesto por tubos extensibles para observar objetos lejanos.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  salitre: {
    pos: 'sust. m.',
    phonetic: '/saˈli.tɾe/',
    definitions: [
      'Sustancia salina que la brisa marina deposita sobre las superficies cercanas al mar.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  liquen: {
    pos: 'sust. m.',
    phonetic: '/ˈli.ken/',
    definitions: [
      'Organismo simbiótico formado por un hongo y un alga que crece formando costras sobre rocas o cortezas.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  cormoran: {
    pos: 'sust. m.',
    phonetic: '/koɾ.moˈɾan/',
    definitions: [
      'Ave marina palmípeda de plumaje oscuro que se zambulle en aguas costeras para pescar.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  crepusculo: {
    pos: 'sust. m.',
    phonetic: '/kɾeˈpus.ku.lo/',
    definitions: [
      'Claridad tenue que media entre la salida del sol y el día pleno, o entre la puesta del sol y la noche.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  neblina: {
    pos: 'sust. f.',
    phonetic: '/neˈβli.na/',
    definitions: [
      'Niebla poco espesa y baja que atenúa los contornos del paisaje y reduce la visibilidad.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  goleta: {
    pos: 'sust. f.',
    phonetic: '/ɡoˈle.ta/',
    definitions: [
      'Embarcación de vela ligera y fina, generalmente de dos o tres palos, rápida y manejable.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  triangulacion: {
    pos: 'sust. f.',
    phonetic: '/tɾjan.ɡu.laˈθjon/',
    definitions: [
      'Método geodésico y náutico para determinar distancias y posiciones midiendo ángulos entre puntos conocidos.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  velero: {
    pos: 'sust. m.',
    phonetic: '/beˈle.ɾo/',
    definitions: [
      'Embarcación impulsada principalmente por la acción del viento sobre sus velas.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  amura: {
    pos: 'sust. f.',
    phonetic: '/aˈmu.ɾa/',
    definitions: [
      'Parte del costado de un barco donde este comienza a estrecharse hacia la proa.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  constelacion: {
    pos: 'sust. f.',
    phonetic: '/kons.te.laˈθjon/',
    definitions: [
      'Conjunto de estrellas que forman una figura convencional en la esfera celeste.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  botanica: {
    pos: 'sust. f.',
    phonetic: '/boˈta.ni.ka/',
    definitions: [
      'Ciencia que estudia la estructura, fisiología, clasificación y distribución de las plantas.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  herbario: {
    pos: 'sust. m.',
    phonetic: '/eɾˈβa.ɾjo/',
    definitions: [
      'Colección sistemática de plantas secas y prensadas clasificadas para su estudio científico.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  bractea: {
    pos: 'sust. f.',
    phonetic: '/ˈbɾak.te.a/',
    definitions: [
      'Hoja modificada situada en las proximidades de la flor, a menudo coloreada para atraer polinizadores.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  fronda: {
    pos: 'sust. f.',
    phonetic: '/ˈfɾon.da/',
    definitions: [
      'Hoja grande y dividida característica de los helechos y palmeras.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  inflorescencia: {
    pos: 'sust. f.',
    phonetic: '/in.flo.ɾesˈθen.θja/',
    definitions: [
      'Disposición agrupada de las flores sobre una misma rama o eje vegetal.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  corola: {
    pos: 'sust. f.',
    phonetic: '/koˈɾo.la/',
    definitions: [
      'Conjunto de los pétalos de una flor que protege los órganos reproductores.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  rizoma: {
    pos: 'sust. m.',
    phonetic: '/riˈθo.ma/',
    definitions: [
      'Tallo subterráneo de crecimiento horizontal que almacena reservas y emite raíces y brotes.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  bulbo: {
    pos: 'sust. m.',
    phonetic: '/ˈbul.βo/',
    definitions: [
      'Órgano subterráneo de reserva formado por capas carnosas de hojas alrededor de un tallo corto.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  acuarela: {
    pos: 'sust. f.',
    phonetic: '/a.kwaˈɾe.la/',
    definitions: [
      'Técnica pictórica realizada con pigmentos diluidos en agua sobre papel absorbente, apreciada por su transparencia.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  veladura: {
    pos: 'sust. f.',
    phonetic: '/be.laˈðu.ɾa/',
    definitions: [
      'Capa fina y semitransparente de color que se aplica sobre otra para matizar el tono sin ocultar el fondo.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  tipografia: {
    pos: 'sust. f.',
    phonetic: '/ti.po.ɣɾaˈfi.a/',
    definitions: [
      'Arte y técnica de diseñar, componer y distribuir caracteres tipográficos para lograr una lectura clara y armoniosa.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  interlineado: {
    pos: 'sust. m.',
    phonetic: '/in.teɾ.li.neˈa.ðo/',
    definitions: [
      'Distancia vertical entre las líneas consecutivas de un texto impreso o digital.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  margen: {
    pos: 'sust. m. / f.',
    phonetic: '/ˈmaɾ.xen/',
    definitions: [
      'Espacio en blanco que queda alrededor del bloque de texto en una página.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  legibilidad: {
    pos: 'sust. f.',
    phonetic: '/le.xi.βi.liˈðað/',
    definitions: [
      'Cualidad de un texto o diseño tipográfico que permite leerlo con rapidez, claridad y mínimo esfuerzo visual.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  aurora: {
    pos: 'sust. f.',
    phonetic: '/auˈɾo.ɾa/',
    definitions: [
      'Fenómeno luminoso atmosférico en forma de cortinas o arcos de color visible en latitudes altas.',
      'Primera luz del día antes de la salida del sol.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  acantilado: {
    pos: 'sust. m.',
    phonetic: '/a.kan.tiˈla.ðo/',
    definitions: [
      'Despeñadero vertical o muy escarpado sobre la costa marina.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  tiempo: {
    pos: 'sust. m.',
    phonetic: '/ˈtjem.po/',
    definitions: [
      'Magnitud física que permite ordenar la secuencia de los sucesos.',
      'Estado atmosférico en un lugar y momento determinados.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  luz: {
    pos: 'sust. f.',
    phonetic: '/ˈluθ/',
    definitions: [
      'Radiación electromagnética visible que permite percibir los objetos y colores.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  libro: {
    pos: 'sust. m.',
    phonetic: '/ˈli.βɾo/',
    definitions: [
      'Conjunto de hojas impresas o digitales encuadernadas o reunidas que forman una obra escrita o ilustrada.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  pagina: {
    pos: 'sust. f.',
    phonetic: '/ˈpa.xi.na/',
    definitions: [
      'Cada una de las caras de una hoja de papel o división equivalente en un lector electrónico.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  noche: {
    pos: 'sust. f.',
    phonetic: '/ˈno.tʃe/',
    definitions: [
      'Tiempo que transcurre desde la puesta del sol hasta el amanecer.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  silencio: {
    pos: 'sust. m.',
    phonetic: '/siˈlen.θjo/',
    definitions: [
      'Ausencia completa de ruido o sonido; calma interior o ambiental propicia para la lectura.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  destello: {
    pos: 'sust. m.',
    phonetic: '/desˈte.ʎo/',
    definitions: [
      'Emisión breve e intensa de luz que resplandece de forma intermitente.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  isla: {
    pos: 'sust. f.',
    phonetic: '/ˈiz.la/',
    definitions: [
      'Porción de tierra rodeada de agua por todas partes.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  viento: {
    pos: 'sust. m.',
    phonetic: '/ˈbjen.to/',
    definitions: [
      'Corriente de aire producida en la atmósfera por diferencias de presión y temperatura.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  lluvia: {
    pos: 'sust. f.',
    phonetic: '/ˈʎu.βja/',
    definitions: [
      'Precipitación atmosférica de agua en forma de gotas.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  cartografo: {
    pos: 'sust. m.',
    phonetic: '/kaɾˈto.ɣɾa.fo/',
    definitions: [
      'Especialista dedicado al trazado e interpretación de mapas y cartas geográficas o náuticas.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  observatorio: {
    pos: 'sust. m.',
    phonetic: '/ob.seɾ.βaˈto.ɾjo/',
    definitions: [
      'Edificio o lugar equipado con instrumentos ópticos para examinar fenómenos astronómicos o meteorológicos.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  escarcha: {
    pos: 'sust. f.',
    phonetic: '/esˈkaɾ.tʃa/',
    definitions: [
      'Capa delgada de hielo cristalino que se forma sobre superficies frías durante noches despejadas.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
  vigilia: {
    pos: 'sust. f.',
    phonetic: '/biˈxi.lja/',
    definitions: [
      'Estado de permanecer despierto o en vela, especialmente durante la noche en guardia o estudio.',
    ],
    sourceLabel: 'Léxico Español Offline',
  },
};

const EN_DICT: Record<string, RawEntry> = {
  lighthouse: {
    pos: 'noun',
    phonetic: '/ˈlaɪt.haʊs/',
    definitions: [
      'A coastal tower with a bright rotating beacon that warns and guides ships at sea.',
      'Equivalente en español: faro.',
    ],
    sourceLabel: 'English Offline Lexicon',
  },
  ink: {
    pos: 'noun / verb',
    phonetic: '/ɪŋk/',
    definitions: [
      'Coloured fluid or electronic microcapsule pigment used for writing, printing, or e-paper displays.',
      'Equivalente en español: tinta.',
    ],
    sourceLabel: 'English Offline Lexicon',
  },
  paper: {
    pos: 'noun',
    phonetic: '/ˈpeɪ.pər/',
    definitions: [
      'Material manufactured in thin sheets for writing, printing, or drawing.',
      'Equivalente en español: papel.',
    ],
    sourceLabel: 'English Offline Lexicon',
  },
  book: {
    pos: 'noun',
    phonetic: '/bʊk/',
    definitions: [
      'A written or printed work consisting of pages glued or sewn together along one side.',
      'Equivalente en español: libro.',
    ],
    sourceLabel: 'English Offline Lexicon',
  },
  chapter: {
    pos: 'noun',
    phonetic: '/ˈtʃæp.tər/',
    definitions: [
      'A main division of a book, typically numbered or titled.',
      'Equivalente en español: capítulo.',
    ],
    sourceLabel: 'English Offline Lexicon',
  },
  reading: {
    pos: 'noun',
    phonetic: '/ˈriː.dɪŋ/',
    definitions: [
      'The action or skill of interpreting written or printed matter silently or aloud.',
      'Equivalente en español: lectura.',
    ],
    sourceLabel: 'English Offline Lexicon',
  },
  fog: {
    pos: 'noun',
    phonetic: '/fɒɡ/',
    definitions: [
      'A thick cloud of tiny water droplets suspended near the earth or sea surface that limits visibility.',
      'Equivalente en español: niebla / neblina.',
    ],
    sourceLabel: 'English Offline Lexicon',
  },
  ocean: {
    pos: 'noun',
    phonetic: '/ˈəʊ.ʃən/',
    definitions: [
      'A very large expanse of salt water covering most of the Earth.',
      'Equivalente en español: océano.',
    ],
    sourceLabel: 'English Offline Lexicon',
  },
  typography: {
    pos: 'noun',
    phonetic: '/taɪˈpɒɡ.rə.fi/',
    definitions: [
      'The style and appearance of printed matter; the art of arranging type for legibility.',
      'Equivalente en español: tipografía.',
    ],
    sourceLabel: 'English Offline Lexicon',
  },
  margin: {
    pos: 'noun',
    phonetic: '/ˈmɑː.dʒɪn/',
    definitions: [
      'The blank border around the printed or readable area of a page.',
      'Equivalente en español: margen.',
    ],
    sourceLabel: 'English Offline Lexicon',
  },
  night: {
    pos: 'noun',
    phonetic: '/naɪt/',
    definitions: [
      'The period of darkness between sunset and sunrise.',
      'Equivalente en español: noche.',
    ],
    sourceLabel: 'English Offline Lexicon',
  },
  star: {
    pos: 'noun',
    phonetic: '/stɑːr/',
    definitions: [
      'A luminous celestial body visible as a point of light in the night sky.',
      'Equivalente en español: estrella.',
    ],
    sourceLabel: 'English Offline Lexicon',
  },
};

const DE_DICT: Record<string, RawEntry> = {
  leuchtturm: {
    pos: 'Subst. m.',
    phonetic: '/ˈlɔʏçtˌtʊʁm/',
    definitions: [
      'Hoher Turm an der Küste mit einem Leuchtfeuer zur Orientierung von Schiffen (faro).',
    ],
    sourceLabel: 'Deutsches Offline-Wörterbuch',
  },
  buch: {
    pos: 'Subst. n.',
    phonetic: '/buːx/',
    definitions: [
      'Sammlung gebundener, bedruckter oder digital dargestellter Seiten (libro).',
    ],
    sourceLabel: 'Deutsches Offline-Wörterbuch',
  },
  seite: {
    pos: 'Subst. f.',
    phonetic: '/ˈzaɪ̯tə/',
    definitions: [
      'Vorder- oder Rückseite eines Blattes in einem Buch oder E-Reader (página).',
    ],
    sourceLabel: 'Deutsches Offline-Wörterbuch',
  },
  tinte: {
    pos: 'Subst. f.',
    phonetic: '/ˈtɪntə/',
    definitions: [
      'Gefärbte Flüssigkeit oder elektronisches Pigment zum Schreiben und Drucken (tinta).',
    ],
    sourceLabel: 'Deutsches Offline-Wörterbuch',
  },
  nebel: {
    pos: 'Subst. m.',
    phonetic: '/ˈneːbl̩/',
    definitions: [
      'Dichte Ansammlung feiner Wassertröpfchen in Bodennähe, die die Sicht einschränkt (niebla).',
    ],
    sourceLabel: 'Deutsches Offline-Wörterbuch',
  },
  nacht: {
    pos: 'Subst. f.',
    phonetic: '/naxt/',
    definitions: [
      'Zeitraum der Dunkelheit zwischen Sonnenuntergang und Sonnenaufgang (noche).',
    ],
    sourceLabel: 'Deutsches Offline-Wörterbuch',
  },
  lesen: {
    pos: 'Verb',
    phonetic: '/ˈleːzn̩/',
    definitions: [
      'Geschriebene oder gedruckte Zeichen mit den Augen erfassen und verstehen (leer).',
    ],
    sourceLabel: 'Deutsches Offline-Wörterbuch',
  },
  schrift: {
    pos: 'Subst. f.',
    phonetic: '/ʃʁɪft/',
    definitions: [
      'System grafischer Zeichen zur Darstellung von Sprache; Typografie (escritura / tipografía).',
    ],
    sourceLabel: 'Deutsches Offline-Wörterbuch',
  },
};

const FR_DICT: Record<string, RawEntry> = {
  phare: {
    pos: 'nom m.',
    phonetic: '/faʁ/',
    definitions: [
      'Tour élevée sur une côte ou une île, dotée d’un feu puissant pour guider les navires (faro).',
    ],
    sourceLabel: 'Lexique Français Hors-Ligne',
  },
  livre: {
    pos: 'nom m.',
    phonetic: '/livʁ/',
    definitions: [
      'Ouvrage imprimé ou numérique composé de pages formant une unité littéraire ou documentaire (libro).',
    ],
    sourceLabel: 'Lexique Français Hors-Ligne',
  },
  page: {
    pos: 'nom f.',
    phonetic: '/paʒ/',
    definitions: [
      'Chacune des deux faces d’un feuillet ou écran individuel de lecture (página).',
    ],
    sourceLabel: 'Lexique Français Hors-Ligne',
  },
  encre: {
    pos: 'nom f.',
    phonetic: '/ɑ̃kʁ/',
    definitions: [
      'Matière colorante liquide ou électronique destinée à tracer des caractères (tinta).',
    ],
    sourceLabel: 'Lexique Français Hors-Ligne',
  },
  brume: {
    pos: 'nom f.',
    phonetic: '/bʁym/',
    definitions: [
      'Brouillard léger, souvent marin, qui adoucit les contours du paysage (bruma / neblina).',
    ],
    sourceLabel: 'Lexique Français Hors-Ligne',
  },
  nuit: {
    pos: 'nom f.',
    phonetic: '/nɥi/',
    definitions: [
      'Espace de temps compris entre le coucher et le lever du soleil (noche).',
    ],
    sourceLabel: 'Lexique Français Hors-Ligne',
  },
  lecture: {
    pos: 'nom f.',
    phonetic: '/lɛk.tyʁ/',
    definitions: [
      'Action de déchiffrer et de comprendre un texte écrit (lectura).',
    ],
    sourceLabel: 'Lexique Français Hors-Ligne',
  },
  espoir: {
    pos: 'nom m.',
    phonetic: '/ɛs.pwaʁ/',
    definitions: [
      'Attente confiante de la réalisation d’un bien souhaité (esperanza).',
    ],
    sourceLabel: 'Lexique Français Hors-Ligne',
  },
};

const IT_DICT: Record<string, RawEntry> = {
  faro: {
    pos: 'sost. m.',
    phonetic: '/ˈfa.ro/',
    definitions: [
      'Torre costiera provvista di segnale luminoso per orientare i naviganti nelle ore notturne (faro).',
    ],
    sourceLabel: 'Dizionario Italiano Offline',
  },
  libro: {
    pos: 'sost. m.',
    phonetic: '/ˈli.bro/',
    definitions: [
      'Volume costituito da fogli stampati o digitali riuniti in un’opera organica (libro).',
    ],
    sourceLabel: 'Dizionario Italiano Offline',
  },
  pagina: {
    pos: 'sost. f.',
    phonetic: '/ˈpa.dʒi.na/',
    definitions: [
      'Ciascuna delle due facciate di un foglio o schermata di lettura (página).',
    ],
    sourceLabel: 'Dizionario Italiano Offline',
  },
  inchiostro: {
    pos: 'sost. m.',
    phonetic: '/iŋˈkjɔ.stro/',
    definitions: [
      'Sostanza liquida o pigmento elettronico impiegato per scrivere e stampare (tinta).',
    ],
    sourceLabel: 'Dizionario Italiano Offline',
  },
  nebbia: {
    pos: 'sost. f.',
    phonetic: '/ˈneb.bja/',
    definitions: [
      'Nube a contatto con il suolo o il mare che riduce la visibilità (niebla).',
    ],
    sourceLabel: 'Dizionario Italiano Offline',
  },
  notte: {
    pos: 'sost. f.',
    phonetic: '/ˈnɔt.te/',
    definitions: [
      'Intervallo di tempo compreso tra il tramonto e l’alba (noche).',
    ],
    sourceLabel: 'Dizionario Italiano Offline',
  },
  lettura: {
    pos: 'sost. f.',
    phonetic: '/letˈtu.ra/',
    definitions: [
      'Atto ed esercizio del leggere e comprendere testi scritti (lectura).',
    ],
    sourceLabel: 'Dizionario Italiano Offline',
  },
};

const PT_DICT: Record<string, RawEntry> = {
  farol: {
    pos: 'subst. m.',
    phonetic: '/fɐˈɾɔl/',
    definitions: [
      'Torre elevada junto ao litoral equipada com foco luminoso para orientar embarcações (faro).',
    ],
    sourceLabel: 'Léxico Português Offline',
  },
  livro: {
    pos: 'subst. m.',
    phonetic: '/ˈli.vɾu/',
    definitions: [
      'Obra literária ou científica composta por páginas impressas ou digitais (libro).',
    ],
    sourceLabel: 'Léxico Português Offline',
  },
  pagina: {
    pos: 'subst. f.',
    phonetic: '/ˈpa.ʒi.nɐ/',
    definitions: [
      'Cada uma das faces de uma folha ou tela de leitura (página).',
    ],
    sourceLabel: 'Léxico Português Offline',
  },
  tinta: {
    pos: 'subst. f.',
    phonetic: '/ˈtĩ.tɐ/',
    definitions: [
      'Substância pigmentada líquida ou eletrónica usada para escrever e imprimir (tinta).',
    ],
    sourceLabel: 'Léxico Português Offline',
  },
  neblina: {
    pos: 'subst. f.',
    phonetic: '/neˈbli.nɐ/',
    definitions: [
      'Nevoeiro leve e baixo junto ao mar ou à terra (neblina).',
    ],
    sourceLabel: 'Léxico Português Offline',
  },
  noite: {
    pos: 'subst. f.',
    phonetic: '/ˈnoj.tɨ/',
    definitions: [
      'Período entre o pôr do sol e o amanhecer (noche).',
    ],
    sourceLabel: 'Léxico Português Offline',
  },
};

const DICTIONARIES: Partial<Record<DictionaryCode, Record<string, RawEntry>>> = {
  es: ES_DICT,
  en: EN_DICT,
  de: DE_DICT,
  fr: FR_DICT,
  it: IT_DICT,
  pt: PT_DICT,
};

export function normalizeWordKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function generateCandidateStems(normalized: string, lang: DictionaryCode): string[] {
  const candidates = [normalized];

  if (lang === 'es' || lang === 'pt') {
    if (normalized.endsWith('es') && normalized.length > 4) {
      candidates.push(normalized.slice(0, -2));
    }
    if (normalized.endsWith('s') && normalized.length > 3) {
      candidates.push(normalized.slice(0, -1));
    }
    if (normalized.endsWith('as') || normalized.endsWith('os')) {
      candidates.push(`${normalized.slice(0, -2)}o`);
      candidates.push(`${normalized.slice(0, -2)}a`);
    }
    if (normalized.endsWith('a') && normalized.length > 3) {
      candidates.push(`${normalized.slice(0, -1)}o`);
    }
    if (normalized.endsWith('o') && normalized.length > 3) {
      candidates.push(`${normalized.slice(0, -1)}a`);
    }
  } else if (lang === 'en') {
    if (normalized.endsWith('ing') && normalized.length > 5) {
      candidates.push(normalized.slice(0, -3));
    }
    if (normalized.endsWith('s') && normalized.length > 3) {
      candidates.push(normalized.slice(0, -1));
    }
  } else if (lang === 'fr' || lang === 'it' || lang === 'de') {
    if (normalized.endsWith('s') && normalized.length > 3) {
      candidates.push(normalized.slice(0, -1));
    }
    if (normalized.endsWith('e') && normalized.length > 4) {
      candidates.push(normalized.slice(0, -1));
    }
    if (normalized.endsWith('en') && normalized.length > 4) {
      candidates.push(normalized.slice(0, -2));
    }
  }

  return Array.from(new Set(candidates));
}

export function lookupOfflineWord(
  rawWord: string,
  preferredLang: DictionaryCode | 'auto',
  customGlossary: Record<string, DictionaryEntry> = {},
  installedPacks: Record<string, DownloadedPackRecord> = {}
): { entry: DictionaryEntry | null; detectedLang: DictionaryCode } {
  const normalized = normalizeWordKey(rawWord);
  if (!normalized) {
    return {
      entry: null,
      detectedLang: preferredLang === 'auto' ? 'es' : preferredLang,
    };
  }

  const installedOrder = Array.from(
    new Set(Object.values(installedPacks).map((p) => p.lang))
  );
  const baseOrder: DictionaryCode[] = ['es', 'en', 'fr', 'de', 'it', 'pt', 'ca', 'la', 'ja', 'ru'];
  const searchOrder: DictionaryCode[] =
    preferredLang === 'auto'
      ? Array.from(new Set([...baseOrder, ...installedOrder]))
      : [preferredLang];

  // Check user's personal saved offline notes / cached lookups first across active searchOrder
  for (const lang of searchOrder) {
    const langKey = `${lang}:${normalized}`;
    if (customGlossary[langKey]) {
      return {
        entry: customGlossary[langKey],
        detectedLang: lang,
      };
    }
  }
  if (customGlossary[normalized]) {
    return {
      entry: customGlossary[normalized],
      detectedLang: preferredLang === 'auto' ? 'es' : preferredLang,
    };
  }

  for (const lang of searchOrder) {
    const stems = generateCandidateStems(normalized, lang);

    // 1. Search downloaded offline packs for this language
    for (const pack of Object.values(installedPacks)) {
      if (pack.lang !== lang) continue;
      for (const stem of stems) {
        if (pack.entries[stem]) {
          return {
            entry: {
              word: rawWord.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''),
              lemma: stem !== normalized ? stem : undefined,
              ...pack.entries[stem],
            },
            detectedLang: lang,
          };
        }
      }
    }

    // 2. Search embedded base dictionary
    const dict = DICTIONARIES[lang];
    if (!dict) continue;
    for (const stem of stems) {
      if (dict[stem]) {
        return {
          entry: {
            word: rawWord.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''),
            lemma: stem !== normalized ? stem : undefined,
            ...dict[stem],
          },
          detectedLang: lang,
        };
      }
    }
  }

  return {
    entry: null,
    detectedLang: preferredLang === 'auto' ? 'es' : preferredLang,
  };
}
