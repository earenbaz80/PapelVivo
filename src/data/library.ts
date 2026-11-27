import type { BookItem } from '../types/reader';

export const INITIAL_LIBRARY: BookItem[] = [
  {
    id: 'faros-del-sur',
    title: 'Los Faros del Sur',
    author: 'Sofía Valdés',
    category: 'novel',
    formatLabel: 'EPUB · Novela',
    coverUrl: '/src/assets/images/cover_faros_sur_cropped.jpg',
    preferredTheme: 'eink',
    synopsis:
      'Un guardafaros en el confín austral anota durante un invierno interminable los barcos que nunca regresan y las luces que aparecen donde no existen cartas náuticas.',
    chapters: [
      {
        id: 'cap-1',
        title: 'Capítulo I · La marea de ceniza',
        blocks: [
          { type: 'heading', text: 'Capítulo I. La marea de ceniza' },
          {
            type: 'paragraph',
            text: 'Cuando el vapor correo soltó las amarras frente al espigón de piedra negra, la lluvia ya había borrado la línea exacta donde terminaba el muelle y empezaba el océano. Mateo acomodó la caja de latón con las lentes de repuesto bajo su abrigo de hule y subió los cuarenta y dos peldaños tallados en basalto húmedo.',
          },
          {
            type: 'paragraph',
            text: 'Arriba, el viento del cuadrante suroeste golpeaba los cristales de la linterna con un zumbido grave, parecido al de un órgano de madera sumergido. No había electricidad en la isla desde febrero; todo dependía de la lámpara de mecha doble, del mecanismo de relojería que hacía girar el prisma de Fresnel y de la paciencia para limpiar el hollín cada madrugada.',
          },
          {
            type: 'quote',
            text: '«Quien vigila un faro no mide el tiempo en horas, sino en intervalos de doce segundos entre destello y oscuridad.»',
          },
          {
            type: 'paragraph',
            text: 'Sobre la mesa de roble descansaba el libro de bitácora del invierno anterior. Su antecesor, un hombre llamado Aravena que había servido veintidós años en distintos cabos del estrecho, apenas escribía adjetivos. Sus páginas estaban llenas de cifras barométricas, rumbos magnéticos y anotaciones escuetas sobre el consumo de queroseno.',
          },
          {
            type: 'paragraph',
            text: 'Sin embargo, en la última hoja útil, fechada un jueves sin viento de noviembre, aparecía una frase escrita con tinta azul más clara, casi temblorosa: «A las tres y cuarto vi responder una luz verde desde los arrecifes del este. Ningún buque lleva fanal de ese color en la proa».',
          },
          {
            type: 'paragraph',
            text: 'Mateo cerró el cuaderno despacio. Afuera, la noche descendía como una lámina de plomo sobre las rompientes. Encendió el mechero de cobre, comprobó el nivel del depósito y soltó el contrapeso del engranaje. El tambor de bronce comenzó a girar con un chasquido regular, proyectando su abanico blanco sobre la espuma.',
          },
        ],
      },
      {
        id: 'cap-2',
        title: 'Capítulo II · Cartas sin contorno',
        blocks: [
          { type: 'heading', text: 'Capítulo II. Cartas sin contorno' },
          {
            type: 'paragraph',
            text: 'Durante las primeras tres semanas, la rutina impuso una calma mineral. Mateo despertaba con la primera claridad gris, descendía hasta la cisterna para revisar los filtros de agua de lluvia y luego ordenaba la pequeña biblioteca metálica que la Dirección Marítima dejaba en cada estación.',
          },
          {
            type: 'paragraph',
            text: 'Había manuales de óptica portuaria, un tratado de meteorología impreso en Valparaíso en 1928, tres novelas policiacas desencuadernadas y un atlas de corrientes oceánicas cuyas páginas habían absorbido la salitre hasta volverse ásperas como papel de lija.',
          },
          {
            type: 'paragraph',
            text: 'Cada tarde, cuando la visibilidad superaba las cuatro millas, subía con el catalejo hasta la galería exterior. Desde allí podía distinguirse la silueta dentada de los islotes menores, cubiertos de líquenes anaranjados y bandadas inmóviles de cormoranes.',
          },
          {
            type: 'paragraph',
            text: 'El vigésimo cuarto día, poco después de la caída del crepúsculo, el barómetro cayó nueve milibares en menos de dos horas. No llegó tormenta alguna, sino una niebla espesa, tibia y completamente silenciosa que envolvió la torre hasta ocultar incluso las rocas de la base.',
          },
          {
            type: 'paragraph',
            text: 'Fue entonces cuando oyó el sonido: tres golpes metálicos espaciados, idénticos a la campana de niebla de una goleta antigua, seguidos por un silencio absoluto. Mateo ajustó los prismáticos contra la bruma y aguardó junto a la barandilla hasta que la escarcha cubrió las mangas de su chaqueta.',
          },
        ],
      },
      {
        id: 'cap-3',
        title: 'Capítulo III · La óptica del cristal',
        blocks: [
          { type: 'heading', text: 'Capítulo III. La óptica del cristal' },
          {
            type: 'paragraph',
            text: 'En el cuarto de herramientas encontró una caja sellada con cera gris que no figuraba en el inventario oficial. Contenía seis placas fotográficas de vidrio, envueltas en papel secante azulado, junto a una libreta de bolsillo con esquemas de triangulación.',
          },
          {
            type: 'paragraph',
            text: 'Al colocar la primera placa frente a la claridad de la ventana, distinguió la misma torre del faro fotografiada desde el mar, probablemente hacia comienzos de siglo. Junto al embarcadero aparecía un velero de tres palos cuyo nombre en la amura era ilegible, pero cuya bandera exhibía una estrella solitaria partida por la mitad.',
          },
          {
            type: 'quote',
            text: '«Toda luz proyectada hacia el horizonte devuelve tarde o temprano la memoria de lo que iluminó.»',
          },
          {
            type: 'paragraph',
            text: 'Al amanecer del quinto día de neblina, la radio de onda corta chisporroteó por primera vez en la semana. La voz del operador del puerto sonaba lejana, filtrada por estática atmosférica, preguntando por el estado del prisma y anunciando que el buque de relevo retrasaría su salida hasta que cediera el frente polar.',
          },
          {
            type: 'paragraph',
            text: 'Mateo respondió con brevedad, sin mencionar la campana ni las placas de vidrio. Antes de apagar el transmisor, escribió en el margen de su propia bitácora la hora exacta en que el cielo volvió a abrirse hacia el sur, dejando ver la constelación entera de la Cruz reflejada en el canal calmo.',
          },
        ],
      },
    ],
  },
  {
    id: 'atlas-flora-austral',
    title: 'Atlas de Flora Austral',
    author: 'Dra. Elena Montalvo',
    category: 'illustrated',
    formatLabel: 'Libro ilustrado',
    coverUrl: '/src/assets/images/cover_atlas_flora_cropped.jpg',
    preferredTheme: 'sepia',
    synopsis:
      'Láminas científicas y notas de campo sobre especies botánicas del hemisferio sur. Cambia entre Papel Día y Modo Color para examinar las acuarelas originales.',
    chapters: [
      {
        id: 'flora-1',
        title: 'Introducción · Botánica de latitudes frías',
        blocks: [
          { type: 'heading', text: 'I. Botánica de latitudes frías' },
          {
            type: 'paragraph',
            text: 'Las expediciones naturalistas del siglo diecinueve descubrieron que, más allá del paralelo cuarenta, la flora no compite por altura sino por resistencia. Cada tallo leñoso, cada hoja cerosa y cada pigmento floral responden a veranos fugaces y vientos persistentes cargados de humedad oceánica.',
          },
          {
            type: 'paragraph',
            text: 'Durante décadas, los herbarios europeos conservaron estos ejemplares únicamente como siluetas prensadas y secas, perdiendo por completo la intensidad carmesí de sus brácteas y el verde mineral de sus frondas jóvenes.',
          },
          {
            type: 'quote',
            text: '«Dibujar una planta viva exige observar cómo respira su raíz y cómo se pliega su semilla antes de la primera helada.»',
          },
        ],
      },
      {
        id: 'flora-2',
        title: 'Lámina I · Especies del borde costero',
        blocks: [
          { type: 'heading', text: 'II. Lámina comparativa de tres géneros australes' },
          {
            type: 'image',
            src: '/src/assets/images/plate_botanica_austral_1795500481093.jpg',
            caption:
              'Lámina VII: Anigozanthos, Protea cynaroides y Strelitzia reginae con detalles radiculares y cápsulas seminales. Activa «Color» en el menú Aa para ver la acuarela completa.',
          },
          {
            type: 'paragraph',
            text: 'En la lámina superior se aprecia el contraste morfológico entre las inflorescencias aterciopeladas de la izquierda, la corola escamosa central y la estructura aviar de la derecha. En papel mate monocromo sobresale el trazo de plumilla y el sombreado anatómico; en modo color emergen las veladuras de bermellón, ocre tostado y verde esmeralda.',
          },
          {
            type: 'paragraph',
            text: 'Los bulbos y rizomas dibujados al pie de cada espécimen muestran la estrategia de reserva subterránea que permite a estas plantas sobrevivir a incendios estacionales o sequías prolongadas.',
          },
        ],
      },
    ],
  },
  {
    id: 'cronica-de-la-neblina',
    title: 'Crónica de la Neblina',
    author: 'Tomás Aguirre',
    category: 'comic',
    formatLabel: 'Cómic · A color',
    coverUrl: '/src/assets/images/comic_pagina_puerto_cropped.jpg',
    preferredTheme: 'color',
    synopsis:
      'Novela gráfica en línea clara sobre la llegada de un cartógrafo a una isla envuelta en bruma y el hallazgo de un antiguo observatorio astronómico dentro del faro.',
    comicPages: [
      {
        id: 'comic-1',
        imageUrl: '/src/assets/images/comic_pagina_puerto_1795500480832.jpg',
        title: 'Página 1 · Llegada al muelle norte',
        caption:
          'El pesquero «L’Espoir» amarra entre la bruma del amanecer. Julián desciende al muelle de madera buscando la señal del faro en lo alto del acantilado.',
      },
      {
        id: 'comic-2',
        imageUrl: '/src/assets/images/comic_pagina_observatorio_1795500480543.jpg',
        title: 'Página 2 · El observatorio de bronce',
        caption:
          'Tras ascender la escalera de hierro forjado, Julián descubre cartas celestes trazadas a mano y una aurora verde cruzando el horizonte marino.',
      },
      {
        id: 'comic-3',
        imageUrl: '/src/assets/images/cover_faros_sur_1795500479520.jpg',
        title: 'Página 3 · Vigilia bajo la cruz austral',
        caption:
          'Desde la escollera exterior, la torre ilumina por última vez las constelaciones reflejadas sobre la marejada nocturna.',
      },
      {
        id: 'comic-4',
        imageUrl: '/src/assets/images/plate_botanica_austral_1795500481093.jpg',
        title: 'Apéndice · Cuaderno de campo del viajero',
        caption:
          'Borradores en acuarela recogidos por el cartógrafo antes de embarcar de regreso hacia el continente.',
      },
    ],
  },
  {
    id: 'manual-tipografia-papel',
    title: 'Oficio de la Letra y el Margen',
    author: 'Mateo Salvatierra',
    category: 'essay',
    formatLabel: 'Ensayo',
    coverUrl: '/src/assets/images/cover_faros_sur_cropped.jpg',
    preferredTheme: 'eink',
    synopsis:
      'Breve ensayo sobre legibilidad, proporción clásica de página y descanso visual. Ideal para probar tipografías, márgenes, interlineado y modo nocturno.',
    chapters: [
      {
        id: 'typo-1',
        title: 'La página invisible',
        blocks: [
          { type: 'heading', text: 'La página invisible' },
          {
            type: 'paragraph',
            text: 'La mejor tipografía es aquella que desaparece mientras leemos. Cuando el interlineado acompaña la longitud de la línea y el margen ofrece un respiro suficiente para los pulgares o la vista periférica, el ojo recorre el texto sin fricción ni fatiga.',
          },
          {
            type: 'paragraph',
            text: 'En pantallas de bajo brillo o en dispositivos digitales calibrados con suavidad mate, el contraste excesivo —negro absoluto sobre blanco deslumbrante— resulta tan fatigoso como una letra demasiado pequeña. El papel real nunca es blanco puro; refleja una tonalidad cálida que absorbe el exceso de brillo.',
          },
          {
            type: 'quote',
            text: '«Ajustar una página no es decorar el texto: es construir un espacio silencioso para el pensamiento del lector.»',
          },
          {
            type: 'paragraph',
            text: 'Prueba alternar desde el menú de tipografía entre Lora para novela prolongada, Fraunces para títulos de carácter literario, Plus Jakarta Sans para lectura rápida y Atkinson Hyperlegible cuando necesites distinguir con absoluta claridad cada carácter semejante.',
          },
        ],
      },
    ],
  },
];
