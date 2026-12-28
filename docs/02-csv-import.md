# 02 — CSV-import

Senast uppdaterad: 2026-12-28

## Flödet

Tim laddar upp CSV → du parsar och kategoriserar mot `category_mappings` →
skriver raderna till `import_staging` → Tim granskar via valet **"Automatisk import"**
under Importera CSV. Han bockar, justerar och sparar. Resten självdör efter ~48h.

---

## Köp från Apple Pay

En automatisering i iPhone-appen Genvägar skickar varje köp till Homebase.
Guiden finns under Mer › iPhone-genvägar.

- Adress: `POST /api/wallet/kort`, samma för alla kreditkort. Fälten `nyckel`,
  `handlare`, `belopp` och `kort` skickas som JSON.
- Nyckeln är personlig och avgör vems köpet är. Bara dess hash sparas, i
  `wallet_ingest_tokens`.
- `kort` avgör `bank`: `Amex`, `Norwegian` eller `Kreditkort` (alla andra kort).
  Går kortet inte att känna igen används standardkortet.
- Köpen väntar i `import_staging` och granskas under Automatisk import. Kommer
  det fler medan granskningen är öppen läggs de till. Bara granskade rader sparas.

---

## Filformat per bank

| Bank | Avgränsare | Datumformat | Tecken |
|---|---|---|---|
| SEB | semikolon | — | utgifter negativa → invertera till positiva |
| Swedbank | komma, hoppa metadatarad 1 | — | utgifter negativa → invertera till positiva |
| Amex | komma | MM/DD/YYYY | **detekteras per fil** |

### Amex-tecken

Hårdkoda aldrig en flip. Upptäck konventionen dynamiskt i varje fil.

Nuvarande exporter har köp positiva och returer negativa — vilket redan är
målkonventionen, alltså ingen inversion. Men kontrollera alltid innan import.
Formatet har ändrats förr.

---

## Importsekvens

1. Hämta `category_mappings` (`ORDER BY priority DESC, hit_count DESC`)
2. Slå upp kategori-UUID:n i `categories`
3. Kontrollera dubbletter mot **både** `expenses` och `import_staging`,
   på datumintervall + bank
4. INSERT i `import_staging` med gemensamt `batch_id` via CTE (se `01-databas.md`)

### Inlärda regler (appen)

När en kategori väljs eller ändras för hand vid import i appen skapas en regel i
`category_mappings` (`match_type = 'contains'`, `priority = 50`, banken satt),
eller så får en befintlig regel med samma mönster den nya kategorin. Mönstret
tas fram med `suggestPatternFromDescription()` ("ICA NARA SOLNA" → "ICA NARA").
Betalsätt som Swish, Bankgiro, Autogiro och överföringar blir aldrig regler
(`isLearnablePattern()`), och ett mönster som fått olika kategorier i samma
import hoppas över. Från Claudes importkö lärs bara rader där kategorin ändrats.

---

### När en fil räknas som inläst (appen)

Filen loggas i `bank_file_uploads` när importen sparats utan fel, eller direkt
om alla rader redan finns. Misslyckas någon rad loggas den inte, och appen
säger hur många köp som inte kunde sparas.

Köp från Apple Pay räknas aldrig som fil. De fångar bara köp med telefonen, så
abonnemang, nätköp och extrakort saknas tills bankens fil lästs in. Därför står
påminnelsen kvar även om det finns nyare köp på kortet.

---

## Vad som ska med — Amex-faktura

ALLA transaktioner på fakturan ska in som utgifter. Både köp OCH
krediteringar/returer (negativa belopp från handlare).

**Enda undantaget:** själva betalningen av fakturan/skulden — t.ex. raden
"Betalning Mottagen" under "Nya inbetalningar". Det är den enda post som
exkluderas på en Amex-faktura.

---

## Vad som ska med — övrigt

**Exkludera:**
- Swish till Amanda (`46705204919`)
- Bankinterna poster: kortfakturabetalningar, lön, överföringar mellan egna konton

**Inkludera:**
- Alla andra Swish
- Alla handlarreturer (dessa är INTE bankinterna)

---

## Fältregler

| Fält | Regel |
|---|---|
| `amount` | utgifter positiva |
| returer | `is_refund = true` + negativt `amount` — krävs av check-constraint |
| `cost_assignment` | default `'shared'`. Gissa aldrig utifrån kortinnehavare. |
| kategori | lämna blank vid osäkerhet |
| `is_ccm` | `true` för Amex, `false` för SEB/Swedbank |

### Undantag för `is_ccm`

Amex-betalningsraden som dyker upp i **Swedbank** får `is_ccm = true` och
kategori Kreditkort. Det är den enda SEB/Swedbank-raden som ska ha `is_ccm = true`.

### Returer och `cost_assignment`

Är raden en retur av ett tidigare köp med känd `cost_assignment` — återanvänd
samma värde. Annars blir returen bokförd på fel person och saldot driftar.

### Utlägg

Kan förifyllas redan vid CSV-bearbetning. `amount` = korttotal, budgetandelen
härleds vid import. Rent utlägg = båda shares 0.

---

## Periodgränser

Periodgränser är **inte** exakta kalenderdatum. En faktura kan innehålla en
transaktion daterad dagen innan angivet "från"-datum, på grund av skillnaden
mellan Amex auktoriserings- och bokföringsdatum.

Filtrera därför aldrig strikt på fakturans angivna datumintervall vid
avstämning. Jämför transaktion för transaktion. Se `03-ccm-avstamning.md`.

---

## Nya merchant-regler

Efter varje importsession dyker okända merchants upp. Lägg dem som nya regler i
`category_mappings` i `ziplastiwvjcfrtjihwj`. Aktuell kandidatlista finns i
`01-databas.md`.
