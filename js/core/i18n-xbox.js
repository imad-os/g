/* Strings of My PC on an Xbox (js/core/xbox.js): full screen, Edge's pointer / "Use game controls", View held = Home.
 * The buttons are named as they are printed on an Xbox controller. Same 4 languages as i18n.js. */
(function () {
    'use strict';
    I18n.add({
        en: {
            xbAskTitle: 'Is this an Xbox?', xbAskYes: 'Yes, an Xbox', xbAskNo: 'No, a computer',
            xbAskText: 'Edge does not say which device it runs on. On an Xbox, My PC starts again with its Xbox controls; then press Full screen once more.',
            xbDevice: 'This device is an Xbox', xbDeviceDesc: 'Changes the controls, the full screen button and the games\' graphics settings. My PC starts again.',
            xbFull: 'Full screen', xbFullExit: 'Exit full screen',
            xbFullTitle: 'Edge wants a click for full screen',
            xbFullHow: 'Hold the Menu button (☰) to get Edge\'s pointer back, then press A anywhere on My PC: it goes full screen.',
            xbPadTitle: 'Play with your controller',
            xbPadHow: 'Hold the Menu button (☰) and choose Use game controls, then press any button.',
            xbHoldView: 'Hold the View button to open My PC\'s menu',
            xbViewHeld: 'View held',
            xbHelp: 'On this Xbox, Edge first moves a pointer with the controller: hold the Menu button (☰) and choose Use game controls to give the controller to My PC and its games. Hold the View button for My PC\'s menu over a game, or for Start on the desktop (the Xbox button stays with the console).',
            xbExitTitle: 'To close My PC', xbExitHow: 'Press the Xbox button and leave Edge, or press B now to go back in Edge.'
        },
        fr: {
            xbAskTitle: 'Est-ce une Xbox ?', xbAskYes: 'Oui, une Xbox', xbAskNo: 'Non, un ordinateur',
            xbAskText: 'Edge n’indique pas sur quel appareil il tourne. Sur une Xbox, My PC redémarre avec ses commandes Xbox ; appuyez ensuite encore une fois sur Plein écran.',
            xbDevice: 'Cet appareil est une Xbox', xbDeviceDesc: 'Change les commandes, le bouton plein écran et les réglages graphiques des jeux. My PC redémarre.',
            xbFull: 'Plein écran', xbFullExit: 'Quitter le plein écran',
            xbFullTitle: 'Edge attend un clic pour le plein écran',
            xbFullHow: 'Maintenez le bouton Menu (☰) pour retrouver le pointeur d’Edge, puis appuyez sur A n’importe où dans My PC : il passe en plein écran.',
            xbPadTitle: 'Jouez avec votre manette',
            xbPadHow: 'Maintenez le bouton Menu (☰) et choisissez Utiliser les commandes de jeu, puis appuyez sur un bouton.',
            xbHoldView: 'Maintenez le bouton Affichage pour ouvrir le menu de My PC',
            xbViewHeld: 'Affichage maintenu',
            xbHelp: 'Sur cette Xbox, la manette déplace d’abord le pointeur d’Edge : maintenez le bouton Menu (☰) et choisissez Utiliser les commandes de jeu pour donner la manette à My PC et à ses jeux. Maintenez le bouton Affichage pour le menu de My PC dans un jeu, ou pour Démarrer sur le bureau (le bouton Xbox reste à la console).',
            xbExitTitle: 'Pour fermer My PC', xbExitHow: 'Appuyez sur le bouton Xbox et quittez Edge, ou appuyez sur B maintenant pour revenir en arrière dans Edge.'
        },
        es: {
            xbAskTitle: '¿Es una Xbox?', xbAskYes: 'Sí, una Xbox', xbAskNo: 'No, un ordenador',
            xbAskText: 'Edge no dice en qué dispositivo funciona. En una Xbox, My PC se reinicia con sus controles de Xbox; después pulsa otra vez Pantalla completa.',
            xbDevice: 'Este dispositivo es una Xbox', xbDeviceDesc: 'Cambia los controles, el botón de pantalla completa y los ajustes gráficos de los juegos. My PC se reinicia.',
            xbFull: 'Pantalla completa', xbFullExit: 'Salir de pantalla completa',
            xbFullTitle: 'Edge pide un clic para la pantalla completa',
            xbFullHow: 'Mantén pulsado el botón Menú (☰) para recuperar el puntero de Edge y pulsa A en cualquier parte de My PC: pasa a pantalla completa.',
            xbPadTitle: 'Juega con tu mando',
            xbPadHow: 'Mantén pulsado el botón Menú (☰) y elige Usar controles de juego; después pulsa cualquier botón.',
            xbHoldView: 'Mantén pulsado el botón Vista para abrir el menú de My PC',
            xbViewHeld: 'Vista mantenido',
            xbHelp: 'En esta Xbox, el mando mueve primero el puntero de Edge: mantén pulsado el botón Menú (☰) y elige Usar controles de juego para dar el mando a My PC y a sus juegos. Mantén pulsado el botón Vista para el menú de My PC en un juego, o para Inicio en el escritorio (el botón Xbox es de la consola).',
            xbExitTitle: 'Para cerrar My PC', xbExitHow: 'Pulsa el botón Xbox y sal de Edge, o pulsa B ahora para volver atrás en Edge.'
        },
        ar: {
            xbAskTitle: 'هل هذا جهاز Xbox؟', xbAskYes: 'نعم، Xbox', xbAskNo: 'لا، حاسوب',
            xbAskText: 'لا يذكر Edge الجهاز الذي يعمل عليه. على جهاز Xbox يبدأ My PC من جديد بعناصر تحكم Xbox، ثم اضغط «ملء الشاشة» مرة أخرى.',
            xbDevice: 'هذا الجهاز Xbox', xbDeviceDesc: 'يغيّر عناصر التحكم وزر ملء الشاشة وإعدادات رسومات الألعاب. يبدأ My PC من جديد.',
            xbFull: 'ملء الشاشة', xbFullExit: 'الخروج من ملء الشاشة',
            xbFullTitle: 'يطلب Edge نقرة لعرض ملء الشاشة',
            xbFullHow: 'اضغط مطولًا على زر القائمة (☰) لاستعادة مؤشر Edge، ثم اضغط A في أي مكان في My PC ليملأ الشاشة.',
            xbPadTitle: 'العب بوحدة التحكم',
            xbPadHow: 'اضغط مطولًا على زر القائمة (☰) واختر استخدام عناصر التحكم في اللعبة، ثم اضغط أي زر.',
            xbHoldView: 'اضغط مطولًا على زر العرض لفتح قائمة My PC',
            xbViewHeld: 'زر العرض مطولًا',
            xbHelp: 'على جهاز Xbox هذا تحرّك وحدة التحكم مؤشر Edge أولًا: اضغط مطولًا على زر القائمة (☰) واختر استخدام عناصر التحكم في اللعبة لتستعملها My PC وألعابه. اضغط مطولًا على زر العرض لفتح قائمة My PC فوق اللعبة، أو قائمة ابدأ على سطح المكتب (زر Xbox يبقى للجهاز).',
            xbExitTitle: 'لإغلاق My PC', xbExitHow: 'اضغط زر Xbox واخرج من Edge، أو اضغط B الآن للرجوع في Edge.'
        }
    });
})();
