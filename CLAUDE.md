# BLONDA SOUNDS

Victorys eget ljudbibliotek och ljudeditor ("som en egen Splice"), för Mac, iPad och iPhone. Han skriver svenska; appens text är på engelska.

- `Web/` är hela gränssnittet och all ljudbehandling. Samma filer kan köras i en vanlig webbläsare (då ligger ljuden i IndexedDB) och i apparna (då går allt via bryggan `webkit.messageHandlers.sounds`, `H` i `app.js`).
- `Sources/Shared/Library.swift` äger biblioteksmappen. **Formatet är gemensamt med andra BLONDA-appar: ändra det inte utan att tänka på SEQ.3**, som läser samma mapp som sin "core"-mapp: `<Typ>/<namn>.wav` + `_Library/sounds/<id>.json` ("Folders" i appen är `_Library/collections/`; på disken ligger ljuden kvar efter typ) (en fil per ljud, så att iCloud aldrig får två maskiner i samma fil).
- `Sources/Mac` drar ut riktiga filer (NSDraggingSession). `Sources/iOS` använder UIDragInteraction. Att dra ut ljud är en av de viktigaste funktionerna för Victory.
- Ljudkärnan (`Core/sounds_fx.cpp`) bygger på BLONDA MASTER och BLONDA motor, som ändras i sina egna repon. Bygg om `Web/fx-core.js` med `tools/bygg-karna.sh`.
- Utseendet följer BLONDA MASTER (`ui/style.css` i blonda-master): 52 px huvud, 40 px rubrikrader, 24 px knappar (30 px på pekskärm), små versaler, rattar i grupper, linjer kant till kant, inga kort. Ändra inte till större knappar, reglage eller rundade kort.
- `Web/viz.js` = de levande bilderna i ENHANCE. De får bara visa verkligt ljud: `FX.tap` ger ljudet före och efter vald modul. En ny modul behöver en egen bild i `V`.
- `Web/kit.js` = kits (16 pads, `_Library/kits/<id>.json`, pekar på ljudens id), `Web/rec.js` + `Sources/Shared/Recorder.swift` = inspelning. Båda får sina beroenden från `app.js`.
- Vågformer ritas aldrig som prickar. Inga emojis. Versionen står i `VERSION` och visas uppe till vänster.
- Appen har inget med hans TP-7- eller packs-mappar att göra: den innehåller bara det han själv lägger in.
- Bygget (`.github/workflows/bygg.yml`) kör självtestet (`Web/selftest.js`) på Mac, iPad och iPhone och laddar sedan upp till TestFlight. Resultat och bilder hamnar på grenarna `ci-mac` och `ci-ios`.
- Pluggen: `Sources/Plug` (`Engine.cpp` = ljudmotorn, bara den rör ljudtråden; `SoundsAU.mm` = händelser från värden; `Unit.swift` = projektets tillstånd och ljuden i minnet; `View.swift` = fönstret) + `Web/plug.js`. Den kör samma sida som appen med `window.__plugin`; `ctx()` ger då `PLUGAUDIO` i stället för Web Audio, så att allt hörs på spåret. Nytt ljud i sidan måste gå via `ctx()`. Komponentens version i `project.yml` är 65536*major + 256*minor + patch: höj den vid varje version, så att Logic kontrollerar om pluggen. Komponenten heter `aumu Snds Blnd`: ändra aldrig det, parametrarnas nummer eller formatet på det sparade projektet (`prog` i plug.js), då slutar sparade Logic-projekt att fungera.
