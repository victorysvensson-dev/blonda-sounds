# BLONDA SOUNDS

Ljudbibliotek och ljudeditor för Mac, iPad och iPhone.

## 0.17.1
- BEAT: håll inne ett steg (eller högerklicka på Mac) och välj 1, 2, 3 eller 4 slag i steget, för snabba fills. Följer med i export och MIDI.
- Rättat: på iPhone Duo hamnade PLAY i BEAT under klockan. Rättat: med EDIT öppet på Duo låg kitets rattar ovanpå paddarna; nu visas paddarna, och CLOSE EDIT ligger i kitets rubrikrad. ENHANCE får hela ytan där.

## 0.17.0
- BEAT: en stegsekvenser där det öppna kitets 16 pads är raderna. Byt mellan SOUNDS och BEAT högst upp. Fyra mönster (A–D) med 1, 2 eller 4 takter, tempo och swing. Tryck sätter eller tar bort ett steg, drag i sidled målar, drag uppåt eller nedåt ändrar värdet: Velocity, Pitch, Chance eller Nudge.
- Mac och iPad: hela kitet som 16 rader, 16 eller 32 steg, det valda ljudet till höger med liknande ljud att byta till. iPhone Duo och smala fönster: PADS (paddarna bredvid 16 stora steg) eller GRID, där ZOOM gör raden man är på stor.
- Varje pad har Decay, Punch och Filter i beatet. Tune, Pan och Level är kitets egna.
- REC skriver det man spelar på paddarna, tangenterna eller via MIDI. ROLL upprepar en pad som hålls. MUTE och UNDO.
- EXPORT: loopen till biblioteket (exakt längd, det som klingar ut fortsätter i början), WAV, eller MIDI som pluggen spelar med samma kit.
- Beats sparas i egna filer (_Library/beats) och följer med i iCloud och i biblioteksfilen. Kits är oförändrade. BEAT finns inte i pluggen än.

## 0.16.1
- Spelar man en pad visas dess ljud längst ner, med namn, vågform och en markör som följer ljudet, även med ändrad Pitch. Edit, Enhance, Info och Export gäller då det ljudet. I Chop står loopen kvar.
- Den gula raden i listan är fortfarande det ljud man har valt i biblioteket, och det är det som Assign, Add sound och Chop loop använder.
- Stående läge: biblioteket ligger överst och kitet under. Rec är en ikon där, så att sökrutan får plats.

## 0.16.0
- Plugg: BLONDA SOUNDS finns nu som instrument (Audio Unit, AUv3) i Logic Pro, GarageBand, AUM m.fl. på Mac, iPad och iPhone. Den följer med appen och visar samma bibliotek. Första gången väljer man biblioteksmappen, samma som i appen.
- MIDI: KEYS spelar det valda ljudet över hela klaviaturen (rot på ljudets egen ton om den är säker, annars C3), PADS spelar ett kit på C1–D#2 (36–51). Anslagskänslighet, pitch bend (två halvtoner), sustainpedal, mono, one-shot/hold/loop. Volume, Attack, Release och Tune går att automatisera. Lock håller kvar det MIDI spelar medan man bläddrar.
- Allt som spelas i pluggen hörs på spåret i Logic, även provlyssning och effekter. Vad som spelas sparas i projektet.
- I appen spelar anslutna MIDI-klaviaturer och pads det öppna kitet, annars det valda ljudet.
- Noter skrivs som i Logic och Live: C3 är mitten på pianot (var C4).
- Rättat: TestFlight-versionen för Mac saknade rätten att använda mikrofonen, så inspelning gick inte där.

## 0.15.0
- Sync: ny knapp uppe till höger som läser om biblioteket och hämtar hem alla ljud från iCloud, så att de spelas direkt och utan nät. Siffran på knappen är hur många ljud som bara finns i iCloud. Under hämtningen visar den procent; tryck igen för att stoppa. Skärmen hålls vaken så länge.

## 0.14.1
- De levande bilderna är lättare att rita (färre färgbyten per bild) och gamla ritytor släpps direkt.

## 0.14.0
- Auto chop: CHOP har fått AUTO, som hittar slagen i en loop, känner igen kick, snare, hihat och percussion, hoppar över dem som låter likadant och väljer det renaste av varje. TO KIT lägger dem på fasta platser: kick 1–2, snare 3–4, hihat 5–8, percussion 9–12.
- I ett kit: markera en loop och tryck på CHOP LOOP (eller More, Chop selected loop to pads), så hamnar delarna på de tomma paddarna.
- Delar från CHOP får taggen Chop och läggs inte längre i loopens mapp. Ångra tar bort dem igen.

## 0.13.0
- Levande bilder för alla 13 effekter i ENHANCE. De ritas ur ljudet precis före och precis efter effekten, på den plats som hörs: kompressorns kurva och nerdragning, anslaget i PUNCH, övertonerna från SATURATOR, det som CLIPPER och LIMITER tar, rummet som lyser upp, bandet som rullar, stereobredd per frekvens. Mätare för in, ut och nerdragning.
- Kits: att nudda en tom pad markerar den bara. Ljud läggs dit med Add sound, med Assign eller genom att dra dit det. Edit i kits stänger också med samma knapp.
- Utfälld iPhone Duo på bredden: det öppna ljudet får hela ytan i stället för att listan kläms ihop till en rand. Pilen till vänster går tillbaka till listan.

## 0.12.3
- Rättat: appen kunde vara helt tom länge på iPhone och iPad när biblioteket låg i iCloud. Sidan väntade på att alla filer skulle hämtas, en i taget. Nu syns appen direkt, ljuden kommer efter hand (åtta i taget) och appen minns biblioteket till nästa start.
- Att spela ett ljud som inte har hämtats än stoppar inte längre resten av biblioteket.

## 0.12.2
- Rättat: en pad kunde bli tyst om man tryckte precis när biblioteket lästes om (t.ex. när iCloud hade ändrat något).

## 0.12.1
- Ny ikon: vita staplar på svart med en gul, samma familj som SEQ.3, MASTER och AMALGAMATE.

## 0.12.0
- FOLDERS, KITS och TYPES går att fälla ihop: tryck på rubriken. Hopfälld visar rubriken hur många den innehåller, och programmet minns valet.

## 0.11.0
- MAPPAR: läggs en mapp in får programmet samma mappar som på datorn. Ljud som redan finns hamnar i rätt mapp om man lägger in mappen igen. Typer och taggar finns kvar bredvid. En mapp kan byta namn eller tas bort (ljuden är kvar).
- Säger filnamnet inte vad det är för ljud avgör mappen (en hi-hat i "Hats" blir Hat).
- Spelhuvudet och tiden följer det man hör, även med fördröjning i ljudkort och hörlurar.
- Nederdelen har samma höjd för alla ljud: INFO visar alltid samma rutor och CHOP har fast plats för 32 delar.
- "Removing" syns direkt när ljud tas bort.

## 0.10.0
- INSPELNING: REC spelar in från mikrofonen eller ljudkortet (24 bitar), klipper tystnaden före och efter och öppnar ljudet i EDIT. Har ljudkortet fler än två ingångar går det att välja par.
- KITS: 16 pads bredvid listan. Tryck på en tom pad för att lägga dit det valda ljudet, eller dra dit det. ASSIGN byter ljud på en pad, REC spelar in direkt till den. Varje pad har volym, tonhöjd, panorering, One-shot/Hold/Loop och choke-grupp.
- Kits sparas av sig själva, en fil per kit i `_Library/kits/`, och följer med i iCloud och i biblioteksfilen.
- CHOP har TO KIT: delarna sparas och hamnar på pads. MORE i kitet fyller tomma pads, kopierar, exporterar en WAV per pad och tar bort.
- På Mac spelar tangenterna ZXCV, ASDF, QWER och 1234 kitet.

## 0.9.1
- iPhone Duo: en remsa i kanten med stora knappar för upp och ned (håll inne för att springa genom listan), plats i listan, play, favorit, liknande och slumpa. Finns både utfälld och hopfälld, och på liggande pekskärm utan remsa som en smal spalt.
- Osparade ändringar ligger kvar på ljudet när man bläddrar vidare och tillbaka.
- R på tangentbordet väljer ett slumpat ljud ur listan.

## 0.9.0
- Nytt utseende efter BLONDA MASTER och AMALGAMATE: mindre text och knappar, rubrikrader, linjer kant till kant, versionen i prickar och det valda ljudet i accentfärg.
- EDIT och ENHANCE har rattar i grupper. Dra uppåt eller nedåt (Shift = fint), dubbelklick nollställer, dubbelklick på siffran skriver ett värde, hjulet finjusterar.
- ENHANCE visar alla 13 moduler på rad som en kedja med egen av/på-knapp, och EQ visar alla band samtidigt med en bred graf. Dubbelklick på en EQ-punkt nollställer den, hjulet ändrar bredden.
- Rättat: ändrades ett ljud precis när biblioteksmappen lästes om kunde den äldre läsningen skriva över ändringen.
- Tid och längd visas bredvid spelknappen. UNDO, RESET och SAVE ligger i rubrikraden.

## 0.8.0
- TRUNCATE i EDIT: dra i vågen för att markera det som ska vara kvar och tryck TRUNCATE (eller T). Går att göra flera gånger, ångra och nollställa tills man sparar. Dubbelklick tar bort markeringen.
- Hela gränssnittet är putsat: lugnare färger med gult bara där det betyder något, samlade knappgrupper, rubriker i listan som sorterar, reglage som visar hur långt från noll de står, och EDIT uppdelat i fyra tydliga delar.
- CMD+Z ångrar i EDIT och ENHANCE.

## 0.7.0
- Hör vilken not ett ljud är (med Hz, cent och hur säkert det är), vilket ackord ett slag är, tonart med Camelot och andra möjliga tonarter, och ackord per takt i loopar. Syns i listan och under INFO. Ljud som redan finns gås igenom av sig själva; det man själv har satt ändras inte.
- EDIT > TUNE TO: stämmer ljudet till en not, även när det ligger lite snett.

## 0.6.1
- iPhone: Edit, Enhance, Chop och Info fyller hela skärmen, LIST tar en tillbaka. Jämnare textstorlek och smalare rullister.

## 0.6.0
- Första riktiga appen. Ljuden ligger som vanliga filer i en egen mapp (Mac: Musik/BLONDA SOUNDS, iPad och iPhone: Filer), sorterade efter typ.
- LIBRARY > Choose folder: välj en mapp i iCloud Drive, och samma mapp på de andra maskinerna, så hålls de i synk. Ljuden kopieras dit, den gamla mappen rörs inte.
- Dra ut ljud som riktiga filer till Finder, Logic och Live (Mac) och till andra appar (iPad och iPhone).
- Biblioteksfilen från testversionen (V0.5) öppnas med LIBRARY > Open library file.
