import type { AppLanguage } from '../types/reader';

/**
 * Texto de la política de privacidad en los seis idiomas de la app. Es
 * contenido público (lo lee el revisor de Play en `/privacidad`), así que se
 * mantiene junto al código y sin nombrar portales de descarga.
 *
 * `**texto**` se renderiza en negrita; `{email}` se sustituye por el enlace de
 * contacto.
 */
/** Único canal de contacto del desarrollador; lo usan la app y la página estática. */
export const PRIVACY_CONTACT_EMAIL = 'edelarencibiabaez@gmail.com';

export type PrivacyBlock =
  | { kind: 'p'; text: string }
  | { kind: 'ul'; items: string[] };

export interface PrivacySection {
  title: string;
  blocks: PrivacyBlock[];
}

export interface PrivacyContent {
  back: string;
  badge: string;
  title: string;
  meta: string;
  cards: Array<{ title: string; body: string }>;
  sections: PrivacySection[];
  contactTitle: string;
  contactLead: string;
  contactTail: string;
  valid: string;
  urlLabel: string;
  languageLabel: string;
}

const ES: PrivacyContent = {
  back: 'Volver a PapelVivo',
  badge: 'Política de privacidad',
  title: 'Tus libros no salen de tu dispositivo',
  meta: 'Vigente desde el 26 de noviembre de 2026 · Última actualización: 26 de noviembre de 2026 · Aplica a la app de Android, a la de iOS y a la versión web.',
  cards: [
    {
      title: 'Todo queda en el móvil',
      body: 'Biblioteca, progreso y notas se guardan sólo en tu dispositivo.',
    },
    {
      title: 'Sin cuentas ni analytics',
      body: 'No hay registro, publicidad, rastreadores ni informes de uso.',
    },
    {
      title: 'Internet, sólo si lo pides',
      body: 'El navegador integrado es la única salida a la red, y sólo si lo abres.',
    },
  ],
  sections: [
    {
      title: '1. Quién trata los datos',
      blocks: [
        {
          kind: 'p',
          text: 'PapelVivo es un lector de libros electrónicos y cómics que funciona sin conexión. No hay servidores propios, ni cuentas de usuario, ni una base de datos central: el desarrollador no recibe, ve ni almacena el contenido que lees.',
        },
      ],
    },
    {
      title: '2. Qué datos se guardan y dónde',
      blocks: [
        {
          kind: 'p',
          text: 'Toda la información que produce la app se guarda **sólo en tu dispositivo**, en el almacenamiento local del navegador o de la app (localStorage e IndexedDB):',
        },
        {
          kind: 'ul',
          items: [
            'Los libros y cómics que importas, con sus portadas y láminas.',
            'Progreso de lectura, marcadores, subrayados, notas y colecciones.',
            'Ajustes de lectura, tema, tipografía y voz de lectura.',
            'Estadísticas de lectura (tiempo, páginas y objetivos que configures).',
            'Diccionarios descargados y el glosario personal.',
            'Accesos directos que agregues al navegador integrado.',
          ],
        },
        {
          kind: 'p',
          text: 'Estos datos no se envían a ningún servidor y no son accesibles para el desarrollador. Se borran cuando eliminas el libro o la app, o cuando limpias los datos de la aplicación desde los ajustes del sistema.',
        },
      ],
    },
    {
      title: '3. Lo que PapelVivo no hace',
      blocks: [
        {
          kind: 'ul',
          items: [
            'No crea cuentas ni pide correo, teléfono ni ningún dato personal.',
            'No usa herramientas de analítica, publicidad, atribución ni rastreo.',
            'No recopila identificadores del dispositivo, ubicación ni contactos.',
            'No envía informes de errores ni copias de seguridad a servidores externos.',
            'No comparte ni vende información a terceros, porque no la tiene.',
          ],
        },
      ],
    },
    {
      title: '4. Cuándo se conecta a internet',
      blocks: [
        {
          kind: 'p',
          text: 'La app no hace ninguna petición de red por su cuenta. Sólo hay conexión cuando inicias una acción:',
        },
        {
          kind: 'ul',
          items: [
            '**Navegador integrado.** Sólo los sitios que abras en el navegador integrado reciben tu dirección IP y pueden usar cookies según su propia política de privacidad; el pedido va directo de tu dispositivo a ese sitio, sin intermediarios, y PapelVivo no registra esas visitas. La versión publicada en las tiendas arranca sin accesos precargados.',
            '**Diccionarios.** Los diccionarios vienen incluidos en la app y se consultan sin conexión: la palabra que buscas nunca sale del dispositivo. Si importas un diccionario propio, también queda guardado localmente.',
            '**Lectura en voz alta.** Usa el motor de síntesis de voz del sistema operativo (Android o iOS). Si el idioma no está instalado, el propio sistema puede ofrecer descargar la voz; esa descarga la gestiona el sistema, no la app.',
            '**Web.** El service worker descarga los archivos de la app desde el mismo dominio para que funcione sin conexión.',
          ],
        },
        {
          kind: 'p',
          text: 'Las tipografías (Lora, Fraunces, Plus Jakarta Sans y Atkinson Hyperlegible) están incluidas en el paquete de la app: no se descargan de Google Fonts ni de ningún otro servicio.',
        },
      ],
    },
    {
      title: '5. Permisos de la app',
      blocks: [
        {
          kind: 'p',
          text: 'La versión de Android sólo declara el permiso de **Internet**, necesario para el navegador integrado y el diccionario online. No se piden ubicación, cámara, micrófono, contactos, SMS ni acceso al almacenamiento externo: los archivos que importas se leen con el selector del sistema y se copian al almacenamiento privado de la app.',
        },
      ],
    },
    {
      title: '6. Menores de edad',
      blocks: [
        {
          kind: 'p',
          text: 'PapelVivo no está dirigida específicamente a menores de 13 años y no recopila datos de ninguna persona, tampoco de menores. El contenido que se abra en el navegador integrado depende de los sitios que visite cada usuario.',
        },
      ],
    },
    {
      title: '7. Cambios en esta política',
      blocks: [
        {
          kind: 'p',
          text: 'Si una versión futura incorpora funciones que impliquen tratamiento de datos (por ejemplo, sincronización en la nube), esta página se actualizará antes de publicar esa versión y cambiará la fecha del encabezado.',
        },
      ],
    },
  ],
  contactTitle: '8. Contacto',
  contactLead:
    'Para consultas sobre esta política, para ejercer tus derechos o para reportar un problema, escribe a {email}.',
  contactTail: 'Es el único canal de contacto del desarrollador.',
  valid:
    'Esta política está vigente desde el 26 de noviembre de 2026 y reemplaza a cualquier versión anterior.',
  urlLabel: 'Dirección de esta política:',
  languageLabel: 'Idioma de la política',
};

const EN: PrivacyContent = {
  back: 'Back to PapelVivo',
  badge: 'Privacy policy',
  title: 'Your books never leave your device',
  meta: 'Effective 26 November 2026 · Last updated 26 November 2026 · Applies to the Android app, the iOS app and the web version.',
  cards: [
    {
      title: 'Everything stays on your phone',
      body: 'Library, progress and notes are stored only on your device.',
    },
    {
      title: 'No accounts, no analytics',
      body: 'No sign-up, advertising, trackers or usage reports.',
    },
    {
      title: 'Internet only when you ask for it',
      body: 'The built-in browser is the only way out to the network, and only if you open it.',
    },
  ],
  sections: [
    {
      title: '1. Who processes the data',
      blocks: [
        {
          kind: 'p',
          text: 'PapelVivo is an offline e-book and comic reader. There are no servers of our own, no user accounts and no central database: the developer never receives, sees or stores the content you read.',
        },
      ],
    },
    {
      title: '2. What data is stored and where',
      blocks: [
        {
          kind: 'p',
          text: 'Everything the app produces is stored **only on your device**, in the browser or app local storage (localStorage and IndexedDB):',
        },
        {
          kind: 'ul',
          items: [
            'The books and comics you import, with their covers and pages.',
            'Reading progress, bookmarks, highlights, notes and collections.',
            'Reading settings, theme, typography and reading voice.',
            'Reading statistics (time, pages and the goals you set).',
            'Downloaded dictionaries and your personal glossary.',
            'Shortcuts you add to the built-in browser.',
          ],
        },
        {
          kind: 'p',
          text: 'This data is never sent to a server and the developer cannot access it. It is deleted when you remove the book or the app, or when you clear the app data from the system settings.',
        },
      ],
    },
    {
      title: '3. What PapelVivo does not do',
      blocks: [
        {
          kind: 'ul',
          items: [
            'It does not create accounts or ask for email, phone number or any personal data.',
            'It does not use analytics, advertising, attribution or tracking tools.',
            'It does not collect device identifiers, location or contacts.',
            'It does not send crash reports or backups to external servers.',
            'It does not share or sell information to third parties, because it does not have any.',
          ],
        },
      ],
    },
    {
      title: '4. When it connects to the internet',
      blocks: [
        {
          kind: 'p',
          text: 'The app makes no network requests on its own. There is only a connection when you start an action:',
        },
        {
          kind: 'ul',
          items: [
            '**Built-in browser.** Only the sites you open in the built-in browser receive your IP address and may use cookies under their own privacy policy; the request goes directly from your device to that site, with no intermediaries, and PapelVivo does not log those visits. The version published in the stores starts with no preloaded shortcuts.',
            '**Dictionaries.** Dictionaries ship with the app and are looked up offline: the word you search never leaves the device. If you import your own dictionary, it is also stored locally.',
            '**Read aloud.** It uses the operating system speech engine (Android or iOS). If the language is not installed, the system itself may offer to download the voice; that download is handled by the system, not by the app.',
            '**Web.** The service worker downloads the app files from the same domain so that it works offline.',
          ],
        },
        {
          kind: 'p',
          text: 'The typefaces (Lora, Fraunces, Plus Jakarta Sans and Atkinson Hyperlegible) are bundled with the app: they are not downloaded from Google Fonts or any other service.',
        },
      ],
    },
    {
      title: '5. App permissions',
      blocks: [
        {
          kind: 'p',
          text: 'The Android version declares only the **Internet** permission, needed for the built-in browser and the online dictionary. It does not request location, camera, microphone, contacts, SMS or external storage access: files you import are read through the system picker and copied into the app private storage.',
        },
      ],
    },
    {
      title: '6. Children',
      blocks: [
        {
          kind: 'p',
          text: 'PapelVivo is not specifically directed at children under 13 and does not collect data from anyone, including children. Content opened in the built-in browser depends on the sites each user visits.',
        },
      ],
    },
    {
      title: '7. Changes to this policy',
      blocks: [
        {
          kind: 'p',
          text: 'If a future version adds features that involve data processing (for example, cloud sync), this page will be updated before that version is published and the date in the header will change.',
        },
      ],
    },
  ],
  contactTitle: '8. Contact',
  contactLead:
    'For questions about this policy, to exercise your rights or to report a problem, write to {email}.',
  contactTail: 'It is the developer’s only contact channel.',
  valid:
    'This policy is effective from 26 November 2026 and replaces any earlier version.',
  urlLabel: 'Address of this policy:',
  languageLabel: 'Policy language',
};

const DE: PrivacyContent = {
  back: 'Zurück zu PapelVivo',
  badge: 'Datenschutzerklärung',
  title: 'Deine Bücher verlassen dein Gerät nicht',
  meta: 'Gültig ab 26. November 2026 · Zuletzt aktualisiert: 26. November 2026 · Gilt für die Android-App, die iOS-App und die Webversion.',
  cards: [
    {
      title: 'Alles bleibt auf dem Gerät',
      body: 'Bibliothek, Fortschritt und Notizen werden nur auf deinem Gerät gespeichert.',
    },
    {
      title: 'Keine Konten, keine Analyse',
      body: 'Keine Registrierung, Werbung, Tracker oder Nutzungsberichte.',
    },
    {
      title: 'Internet nur auf deinen Wunsch',
      body: 'Der integrierte Browser ist der einzige Weg ins Netz, und nur wenn du ihn öffnest.',
    },
  ],
  sections: [
    {
      title: '1. Wer die Daten verarbeitet',
      blocks: [
        {
          kind: 'p',
          text: 'PapelVivo ist ein Offline-Lesegerät für E-Books und Comics. Es gibt keine eigenen Server, keine Benutzerkonten und keine zentrale Datenbank: Der Entwickler erhält, sieht und speichert die von dir gelesenen Inhalte nicht.',
        },
      ],
    },
    {
      title: '2. Welche Daten gespeichert werden und wo',
      blocks: [
        {
          kind: 'p',
          text: 'Alle Daten, die die App erzeugt, werden **nur auf deinem Gerät** gespeichert, im lokalen Speicher des Browsers oder der App (localStorage und IndexedDB):',
        },
        {
          kind: 'ul',
          items: [
            'Die importierten Bücher und Comics samt Covern und Seiten.',
            'Lesefortschritt, Lesezeichen, Markierungen, Notizen und Sammlungen.',
            'Leseeinstellungen, Design, Typografie und Lesestimme.',
            'Lesestatistiken (Zeit, Seiten und deine Ziele).',
            'Heruntergeladene Wörterbücher und dein persönliches Glossar.',
            'Verknüpfungen, die du im integrierten Browser hinzufügst.',
          ],
        },
        {
          kind: 'p',
          text: 'Diese Daten werden an keinen Server gesendet und sind für den Entwickler nicht zugänglich. Sie werden gelöscht, wenn du das Buch oder die App entfernst oder die App-Daten in den Systemeinstellungen löschst.',
        },
      ],
    },
    {
      title: '3. Was PapelVivo nicht tut',
      blocks: [
        {
          kind: 'ul',
          items: [
            'Es legt keine Konten an und fragt weder E-Mail noch Telefonnummer oder andere persönliche Daten ab.',
            'Es nutzt keine Analyse-, Werbe-, Attributions- oder Tracking-Tools.',
            'Es erfasst keine Gerätekennungen, Standortdaten oder Kontakte.',
            'Es sendet keine Fehlerberichte oder Sicherungen an externe Server.',
            'Es teilt oder verkauft keine Informationen an Dritte, weil es keine hat.',
          ],
        },
      ],
    },
    {
      title: '4. Wann eine Internetverbindung besteht',
      blocks: [
        {
          kind: 'p',
          text: 'Die App stellt von sich aus keine Netzwerkanfragen. Eine Verbindung entsteht nur, wenn du eine Aktion auslöst:',
        },
        {
          kind: 'ul',
          items: [
            '**Integrierter Browser.** Nur die Seiten, die du im integrierten Browser öffnest, erhalten deine IP-Adresse und können Cookies nach ihrer eigenen Datenschutzerklärung verwenden; die Anfrage geht direkt von deinem Gerät an diese Seite, ohne Vermittler, und PapelVivo protokolliert diese Besuche nicht. Die in den Stores veröffentlichte Version startet ohne vorinstallierte Verknüpfungen.',
            '**Wörterbücher.** Die Wörterbücher sind in der App enthalten und werden offline abgefragt: Das gesuchte Wort verlässt das Gerät nie. Wenn du ein eigenes Wörterbuch importierst, wird es ebenfalls lokal gespeichert.',
            '**Vorlesen.** Es nutzt die Sprachausgabe des Betriebssystems (Android oder iOS). Ist die Sprache nicht installiert, kann das System selbst den Download der Stimme anbieten; dieser Download wird vom System verwaltet, nicht von der App.',
            '**Web.** Der Service Worker lädt die App-Dateien von derselben Domain, damit sie offline funktioniert.',
          ],
        },
        {
          kind: 'p',
          text: 'Die Schriften (Lora, Fraunces, Plus Jakarta Sans und Atkinson Hyperlegible) sind im App-Paket enthalten: Sie werden nicht von Google Fonts oder einem anderen Dienst geladen.',
        },
      ],
    },
    {
      title: '5. App-Berechtigungen',
      blocks: [
        {
          kind: 'p',
          text: 'Die Android-Version deklariert nur die Berechtigung **Internet**, die für den integrierten Browser und das Online-Wörterbuch nötig ist. Es werden weder Standort, Kamera, Mikrofon, Kontakte, SMS noch Zugriff auf den externen Speicher angefordert: Importierte Dateien werden über die Systemauswahl gelesen und in den privaten App-Speicher kopiert.',
        },
      ],
    },
    {
      title: '6. Kinder',
      blocks: [
        {
          kind: 'p',
          text: 'PapelVivo richtet sich nicht speziell an Kinder unter 13 Jahren und erfasst keine Daten von Personen, auch nicht von Kindern. Welche Inhalte im integrierten Browser geöffnet werden, hängt von den Seiten ab, die jede Person besucht.',
        },
      ],
    },
    {
      title: '7. Änderungen dieser Erklärung',
      blocks: [
        {
          kind: 'p',
          text: 'Falls eine künftige Version Funktionen mit Datenverarbeitung einführt (zum Beispiel Cloud-Synchronisierung), wird diese Seite vor der Veröffentlichung dieser Version aktualisiert und das Datum im Kopfbereich geändert.',
        },
      ],
    },
  ],
  contactTitle: '8. Kontakt',
  contactLead:
    'Für Fragen zu dieser Erklärung, zur Ausübung deiner Rechte oder zur Meldung eines Problems schreibe an {email}.',
  contactTail: 'Es ist der einzige Kontaktkanal des Entwicklers.',
  valid:
    'Diese Erklärung gilt ab dem 26. November 2026 und ersetzt alle früheren Versionen.',
  urlLabel: 'Adresse dieser Erklärung:',
  languageLabel: 'Sprache der Erklärung',
};

const FR: PrivacyContent = {
  back: 'Retour à PapelVivo',
  badge: 'Politique de confidentialité',
  title: 'Vos livres ne quittent pas votre appareil',
  meta: 'En vigueur depuis le 26 novembre 2026 · Dernière mise à jour : 26 novembre 2026 · S’applique à l’application Android, à l’application iOS et à la version web.',
  cards: [
    {
      title: 'Tout reste sur votre téléphone',
      body: 'Bibliothèque, progression et notes sont enregistrées uniquement sur votre appareil.',
    },
    {
      title: 'Pas de compte ni d’analytique',
      body: 'Aucune inscription, publicité, traqueur ni rapport d’utilisation.',
    },
    {
      title: 'Internet uniquement à votre demande',
      body: 'Le navigateur intégré est la seule sortie vers le réseau, et seulement si vous l’ouvrez.',
    },
  ],
  sections: [
    {
      title: '1. Qui traite les données',
      blocks: [
        {
          kind: 'p',
          text: 'PapelVivo est un lecteur de livres électroniques et de bandes dessinées qui fonctionne hors ligne. Il n’y a ni serveurs propres, ni comptes utilisateur, ni base de données centrale : le développeur ne reçoit, ne voit ni ne stocke le contenu que vous lisez.',
        },
      ],
    },
    {
      title: '2. Quelles données sont conservées et où',
      blocks: [
        {
          kind: 'p',
          text: 'Toutes les informations produites par l’application sont enregistrées **uniquement sur votre appareil**, dans le stockage local du navigateur ou de l’application (localStorage et IndexedDB) :',
        },
        {
          kind: 'ul',
          items: [
            'Les livres et bandes dessinées que vous importez, avec leurs couvertures et leurs pages.',
            'La progression de lecture, les signets, les surlignages, les notes et les collections.',
            'Les réglages de lecture, le thème, la typographie et la voix de lecture.',
            'Les statistiques de lecture (temps, pages et objectifs que vous définissez).',
            'Les dictionnaires téléchargés et votre glossaire personnel.',
            'Les raccourcis que vous ajoutez au navigateur intégré.',
          ],
        },
        {
          kind: 'p',
          text: 'Ces données ne sont envoyées à aucun serveur et ne sont pas accessibles au développeur. Elles sont supprimées lorsque vous retirez le livre ou l’application, ou lorsque vous effacez les données de l’application dans les réglages du système.',
        },
      ],
    },
    {
      title: '3. Ce que PapelVivo ne fait pas',
      blocks: [
        {
          kind: 'ul',
          items: [
            'Elle ne crée pas de comptes et ne demande ni e-mail, ni téléphone, ni aucune donnée personnelle.',
            'Elle n’utilise aucun outil d’analytique, de publicité, d’attribution ou de suivi.',
            'Elle ne collecte ni identifiants d’appareil, ni localisation, ni contacts.',
            'Elle n’envoie ni rapports d’erreur ni sauvegardes vers des serveurs externes.',
            'Elle ne partage ni ne vend d’informations à des tiers, car elle n’en a pas.',
          ],
        },
      ],
    },
    {
      title: '4. Quand la connexion Internet est utilisée',
      blocks: [
        {
          kind: 'p',
          text: 'L’application ne fait aucune requête réseau de sa propre initiative. Une connexion n’a lieu que lorsque vous lancez une action :',
        },
        {
          kind: 'ul',
          items: [
            '**Navigateur intégré.** Seuls les sites que vous ouvrez dans le navigateur intégré reçoivent votre adresse IP et peuvent utiliser des cookies selon leur propre politique de confidentialité ; la requête part directement de votre appareil vers ce site, sans intermédiaire, et PapelVivo n’enregistre pas ces visites. La version publiée dans les stores démarre sans raccourcis préchargés.',
            '**Dictionnaires.** Les dictionnaires sont inclus dans l’application et consultés hors ligne : le mot recherché ne quitte jamais l’appareil. Si vous importez votre propre dictionnaire, il est également stocké localement.',
            '**Lecture à voix haute.** Elle utilise le moteur vocal du système d’exploitation (Android ou iOS). Si la langue n’est pas installée, le système lui-même peut proposer de télécharger la voix ; ce téléchargement est géré par le système, pas par l’application.',
            '**Web.** Le service worker télécharge les fichiers de l’application depuis le même domaine pour qu’elle fonctionne hors ligne.',
          ],
        },
        {
          kind: 'p',
          text: 'Les polices (Lora, Fraunces, Plus Jakarta Sans et Atkinson Hyperlegible) sont incluses dans le paquet de l’application : elles ne sont pas téléchargées depuis Google Fonts ni aucun autre service.',
        },
      ],
    },
    {
      title: '5. Autorisations de l’application',
      blocks: [
        {
          kind: 'p',
          text: 'La version Android ne déclare que l’autorisation **Internet**, nécessaire au navigateur intégré et au dictionnaire en ligne. Aucune localisation, caméra, microphone, contacts, SMS ni accès au stockage externe n’est demandé : les fichiers que vous importez sont lus via le sélecteur du système et copiés dans le stockage privé de l’application.',
        },
      ],
    },
    {
      title: '6. Enfants',
      blocks: [
        {
          kind: 'p',
          text: 'PapelVivo ne s’adresse pas spécifiquement aux enfants de moins de 13 ans et ne collecte les données de personne, y compris des enfants. Le contenu ouvert dans le navigateur intégré dépend des sites que chaque personne visite.',
        },
      ],
    },
    {
      title: '7. Modifications de cette politique',
      blocks: [
        {
          kind: 'p',
          text: 'Si une version future ajoute des fonctions impliquant un traitement de données (par exemple une synchronisation dans le cloud), cette page sera mise à jour avant la publication de cette version et la date de l’en-tête changera.',
        },
      ],
    },
  ],
  contactTitle: '8. Contact',
  contactLead:
    'Pour toute question sur cette politique, pour exercer vos droits ou pour signaler un problème, écrivez à {email}.',
  contactTail: 'C’est le seul canal de contact du développeur.',
  valid:
    'Cette politique est en vigueur depuis le 26 novembre 2026 et remplace toute version antérieure.',
  urlLabel: 'Adresse de cette politique :',
  languageLabel: 'Langue de la politique',
};

const IT: PrivacyContent = {
  back: 'Torna a PapelVivo',
  badge: 'Informativa sulla privacy',
  title: 'I tuoi libri non escono dal tuo dispositivo',
  meta: 'In vigore dal 26 novembre 2026 · Ultimo aggiornamento: 26 novembre 2026 · Vale per l’app Android, l’app iOS e la versione web.',
  cards: [
    {
      title: 'Tutto resta sul telefono',
      body: 'Libreria, avanzamento e note sono salvati solo sul tuo dispositivo.',
    },
    {
      title: 'Niente account né analisi',
      body: 'Nessuna registrazione, pubblicità, tracciante o report di utilizzo.',
    },
    {
      title: 'Internet solo se lo chiedi',
      body: 'Il browser integrato è l’unica uscita verso la rete, e solo se lo apri.',
    },
  ],
  sections: [
    {
      title: '1. Chi tratta i dati',
      blocks: [
        {
          kind: 'p',
          text: 'PapelVivo è un lettore di e-book e fumetti che funziona offline. Non ci sono server propri, account utente né un database centrale: lo sviluppatore non riceve, vede o memorizza i contenuti che leggi.',
        },
      ],
    },
    {
      title: '2. Quali dati vengono salvati e dove',
      blocks: [
        {
          kind: 'p',
          text: 'Tutte le informazioni prodotte dall’app sono salvate **solo sul tuo dispositivo**, nello spazio locale del browser o dell’app (localStorage e IndexedDB):',
        },
        {
          kind: 'ul',
          items: [
            'I libri e i fumetti che importi, con copertine e pagine.',
            'Avanzamento di lettura, segnalibri, evidenziazioni, note e raccolte.',
            'Impostazioni di lettura, tema, tipografia e voce di lettura.',
            'Statistiche di lettura (tempo, pagine e obiettivi che imposti).',
            'Dizionari scaricati e glossario personale.',
            'Scorciatoie che aggiungi al browser integrato.',
          ],
        },
        {
          kind: 'p',
          text: 'Questi dati non vengono inviati a nessun server e non sono accessibili allo sviluppatore. Vengono eliminati quando rimuovi il libro o l’app, oppure quando cancelli i dati dell’app dalle impostazioni di sistema.',
        },
      ],
    },
    {
      title: '3. Cosa PapelVivo non fa',
      blocks: [
        {
          kind: 'ul',
          items: [
            'Non crea account e non chiede email, telefono né altri dati personali.',
            'Non usa strumenti di analisi, pubblicità, attribuzione o tracciamento.',
            'Non raccoglie identificatori del dispositivo, posizione o contatti.',
            'Non invia segnalazioni di errori né backup a server esterni.',
            'Non condivide né vende informazioni a terzi, perché non ne ha.',
          ],
        },
      ],
    },
    {
      title: '4. Quando si connette a internet',
      blocks: [
        {
          kind: 'p',
          text: 'L’app non effettua richieste di rete di propria iniziativa. La connessione avviene solo quando avvii un’azione:',
        },
        {
          kind: 'ul',
          items: [
            '**Browser integrato.** Solo i siti che apri nel browser integrato ricevono il tuo indirizzo IP e possono usare cookie secondo la propria informativa sulla privacy; la richiesta va direttamente dal tuo dispositivo a quel sito, senza intermediari, e PapelVivo non registra queste visite. La versione pubblicata negli store parte senza scorciatoie preinstallate.',
            '**Dizionari.** I dizionari sono inclusi nell’app e si consultano offline: la parola cercata non lascia mai il dispositivo. Se importi un dizionario personale, resta anch’esso salvato localmente.',
            '**Lettura ad alta voce.** Usa il motore vocale del sistema operativo (Android o iOS). Se la lingua non è installata, il sistema stesso può proporre di scaricare la voce; quel download è gestito dal sistema, non dall’app.',
            '**Web.** Il service worker scarica i file dell’app dallo stesso dominio perché funzioni offline.',
          ],
        },
        {
          kind: 'p',
          text: 'I caratteri tipografici (Lora, Fraunces, Plus Jakarta Sans e Atkinson Hyperlegible) sono inclusi nel pacchetto dell’app: non vengono scaricati da Google Fonts né da altri servizi.',
        },
      ],
    },
    {
      title: '5. Autorizzazioni dell’app',
      blocks: [
        {
          kind: 'p',
          text: 'La versione Android dichiara solo l’autorizzazione **Internet**, necessaria per il browser integrato e il dizionario online. Non vengono richiesti posizione, fotocamera, microfono, contatti, SMS né accesso allo spazio esterno: i file che importi vengono letti con il selettore di sistema e copiati nello spazio privato dell’app.',
        },
      ],
    },
    {
      title: '6. Minori',
      blocks: [
        {
          kind: 'p',
          text: 'PapelVivo non è rivolta specificamente ai minori di 13 anni e non raccoglie dati di nessuno, nemmeno dei minori. I contenuti aperti nel browser integrato dipendono dai siti che ogni persona visita.',
        },
      ],
    },
    {
      title: '7. Modifiche a questa informativa',
      blocks: [
        {
          kind: 'p',
          text: 'Se una versione futura introduce funzioni che comportano trattamento di dati (per esempio la sincronizzazione nel cloud), questa pagina sarà aggiornata prima di pubblicare quella versione e la data nell’intestazione cambierà.',
        },
      ],
    },
  ],
  contactTitle: '8. Contatti',
  contactLead:
    'Per domande su questa informativa, per esercitare i tuoi diritti o per segnalare un problema, scrivi a {email}.',
  contactTail: 'È l’unico canale di contatto dello sviluppatore.',
  valid:
    'Questa informativa è in vigore dal 26 novembre 2026 e sostituisce ogni versione precedente.',
  urlLabel: 'Indirizzo di questa informativa:',
  languageLabel: 'Lingua dell’informativa',
};

const PT: PrivacyContent = {
  back: 'Voltar ao PapelVivo',
  badge: 'Política de privacidade',
  title: 'Os teus livros não saem do teu dispositivo',
  meta: 'Em vigor desde 26 de novembro de 2026 · Última atualização: 26 de novembro de 2026 · Aplica-se à app Android, à app iOS e à versão web.',
  cards: [
    {
      title: 'Tudo fica no telemóvel',
      body: 'Biblioteca, progresso e notas são guardados apenas no teu dispositivo.',
    },
    {
      title: 'Sem contas nem análises',
      body: 'Sem registo, publicidade, rastreadores ou relatórios de utilização.',
    },
    {
      title: 'Internet só se o pedires',
      body: 'O navegador integrado é a única saída para a rede, e só se o abrires.',
    },
  ],
  sections: [
    {
      title: '1. Quem trata os dados',
      blocks: [
        {
          kind: 'p',
          text: 'O PapelVivo é um leitor de livros eletrónicos e banda desenhada que funciona sem ligação. Não há servidores próprios, nem contas de utilizador, nem base de dados central: o programador não recebe, vê nem armazena o conteúdo que lês.',
        },
      ],
    },
    {
      title: '2. Que dados são guardados e onde',
      blocks: [
        {
          kind: 'p',
          text: 'Toda a informação produzida pela app é guardada **apenas no teu dispositivo**, no armazenamento local do navegador ou da app (localStorage e IndexedDB):',
        },
        {
          kind: 'ul',
          items: [
            'Os livros e banda desenhada que importas, com capas e páginas.',
            'Progresso de leitura, marcadores, sublinhados, notas e coleções.',
            'Definições de leitura, tema, tipografia e voz de leitura.',
            'Estatísticas de leitura (tempo, páginas e objetivos que definires).',
            'Dicionários descarregados e o glossário pessoal.',
            'Atalhos que acrescentas ao navegador integrado.',
          ],
        },
        {
          kind: 'p',
          text: 'Estes dados não são enviados para nenhum servidor e não são acessíveis ao programador. São eliminados quando removes o livro ou a app, ou quando limpas os dados da aplicação nas definições do sistema.',
        },
      ],
    },
    {
      title: '3. O que o PapelVivo não faz',
      blocks: [
        {
          kind: 'ul',
          items: [
            'Não cria contas nem pede email, telefone ou qualquer dado pessoal.',
            'Não usa ferramentas de análise, publicidade, atribuição ou rastreamento.',
            'Não recolhe identificadores do dispositivo, localização nem contactos.',
            'Não envia relatórios de erros nem cópias de segurança para servidores externos.',
            'Não partilha nem vende informação a terceiros, porque não a tem.',
          ],
        },
      ],
    },
    {
      title: '4. Quando se liga à internet',
      blocks: [
        {
          kind: 'p',
          text: 'A app não faz nenhum pedido de rede por iniciativa própria. Só há ligação quando inicias uma ação:',
        },
        {
          kind: 'ul',
          items: [
            '**Navegador integrado.** Só os sites que abres no navegador integrado recebem o teu endereço IP e podem usar cookies segundo a sua própria política de privacidade; o pedido vai diretamente do teu dispositivo para esse site, sem intermediários, e o PapelVivo não registra essas visitas. A versão publicada nas lojas começa sem atalhos pré-carregados.',
            '**Dicionários.** Os dicionários vêm incluídos na app e são consultados sem ligação: a palavra que procuras nunca sai do dispositivo. Se importares um dicionário próprio, também fica guardado localmente.',
            '**Leitura em voz alta.** Usa o motor de síntese de voz do sistema operativo (Android ou iOS). Se o idioma não estiver instalado, o próprio sistema pode oferecer a transferência da voz; essa transferência é gerida pelo sistema, não pela app.',
            '**Web.** O service worker transfere os ficheiros da app do mesmo domínio para que funcione sem ligação.',
          ],
        },
        {
          kind: 'p',
          text: 'Os tipos de letra (Lora, Fraunces, Plus Jakarta Sans e Atkinson Hyperlegible) estão incluídos no pacote da app: não são transferidos do Google Fonts nem de qualquer outro serviço.',
        },
      ],
    },
    {
      title: '5. Permissões da app',
      blocks: [
        {
          kind: 'p',
          text: 'A versão Android declara apenas a permissão de **Internet**, necessária para o navegador integrado e o dicionário online. Não são pedidos localização, câmara, microfone, contactos, SMS nem acesso ao armazenamento externo: os ficheiros que importas são lidos com o seletor do sistema e copiados para o armazenamento privado da app.',
        },
      ],
    },
    {
      title: '6. Menores',
      blocks: [
        {
          kind: 'p',
          text: 'O PapelVivo não se dirige especificamente a menores de 13 anos e não recolhe dados de ninguém, incluindo menores. O conteúdo aberto no navegador integrado depende dos sites que cada pessoa visita.',
        },
      ],
    },
    {
      title: '7. Alterações a esta política',
      blocks: [
        {
          kind: 'p',
          text: 'Se uma versão futura incluir funcionalidades que impliquem tratamento de dados (por exemplo, sincronização na nuvem), esta página será atualizada antes de publicar essa versão e a data do cabeçalho mudará.',
        },
      ],
    },
  ],
  contactTitle: '8. Contacto',
  contactLead:
    'Para questões sobre esta política, para exercer os teus direitos ou para reportar um problema, escreve para {email}.',
  contactTail: 'É o único canal de contacto do programador.',
  valid:
    'Esta política está em vigor desde 26 de novembro de 2026 e substitui qualquer versão anterior.',
  urlLabel: 'Endereço desta política:',
  languageLabel: 'Idioma da política',
};

export const PRIVACY_CONTENT: Record<AppLanguage, PrivacyContent> = {
  es: ES,
  en: EN,
  de: DE,
  fr: FR,
  it: IT,
  pt: PT,
};
