# Verifiera sparande och import

## Lokala tester

Kör från projektroten med Node 24 och installerade appberoenden.

```sh
npm run test:amex
npm ci --prefix tests/postgres
npm test --prefix tests/postgres
node_modules/.bin/tsc --noEmit
npm run lint
npm run build
```

Det första kommandot kör alla TypeScript-tester i tests. PostgreSQL-testerna använder en egen låsfil och startar PGlite i minnet. De tar ingen anslutningssträng. Varje test återställer sina ändringar.

Testdatabasen läser ursprungliga tabell- och enumdefinitioner för ekonomin och två policyer för utgifter. För övriga beroenden används ett begränsat syntetiskt schema. Testerna kör de två nya migrationerna. De provar bland annat fel efter radering av budgetrader, fel på fördelning, gammal version, skottår, återförsök, returer, sent inkomna granskningsrader, aliasfel, listor och partnerns rätt att läsa men inte radera. Övriga behörigheter, parallella anslutningar och Supabase Auth kräver separat verifiering.

## Inför leverans

1. Kontrollera i en separat Supabase-testmiljö med syntetiska data att nödvändiga tabeller finns. Hela det äldre schemat finns inte i migrationerna. Jämför särskilt import_staging, products, product_aliases, receipt_items och kreditkortens trigger. Bekräfta att PostgREST tillåter minst 1 000 rader per sida.
2. Kör först `20261228120000_atomic_finance.sql` och sedan `20261228121000_review_and_lists.sql` i testmiljön före den nya klienten. De nya funktionerna kör med anroparens behörigheter. Verifiera tabellrättigheter och RLS via den vanliga klienten. Ingen migrering av gamla belopp eller kortkopplingar behövs.
3. Konfigurera CRON_SECRET för schemalagda jobb. Utan den avvisas även det dagliga jobbet och registrering av återkommande utgifter. Verifiera med isolerade tjänster och avstängda externa utskick.
4. Kör inloggning, lösenordsåterställning och kontobyte med två testkonton i samma hushåll och ett tredje utanför. Kontrollera att en utloggad besökare hamnar på inloggning och att tidigare data aldrig visas.
5. Redigera samma budget i två flikar. Det andra sparandet ska få en konflikt och första fördelningen finnas kvar. Prova delvis kortbetalda rader och gamla budgetar. Om en historisk rad saknar synlig kategori avbryter formuläret sparandet för att skydda raden.
6. Registrera samma månads återkommande utgifter från knappen och jobbet samtidigt. Kontrollera en utgift per mall även vid kort månad. Som tidigare kan en borttagen förekomst skapas igen vid ny registrering.
7. Stäm av det andra av två kort med samma utgivare. Kontrollera kopplingen efter omladdning, även för en retur. Manuell granskning sparas som en transaktion. Vid serverfel ska omgången finnas kvar. Vid tappat svar, läs om omgången innan nytt försök. Direkt filimport behåller delresultat och de synkade källorna har kvar sina egna funktioner.
8. Prova sammanfogning av kvittoprodukter med och utan befintliga id:n, dubbletter bland alias och återläsning av en ny inköpslista. Kontrollera att pris- och kvittohistorik finns kvar.
9. Mät kallstart, antal nätverksanrop och verklig tid till korrekt saldo med olika historiklängder på mobil. Kontrollera summor med över 1 000 köp och fel på andra sidan. Mät hela filimporten separat från matchningen.

Undvik att blanda äldre öppna klienter med den nya skrivvägen under verifieringen. Vid återgång kan den tidigare appversionen användas med de tillagda funktionerna och den nya valfria kolumnen kvar. Äldre klienter saknar skyddet för transaktionerna.
