# Werkafspraken voor Claude

## Git en deploy
- Werk direct op `main`: commit en push wijzigingen meteen naar `main`. Geen
  feature-branches en geen pull requests, tenzij Benoît daar zelf om vraagt.
- Elke push naar `main` zet de site automatisch live via GitHub Pages
  (`.github/workflows/deploy.yml`). Controleer na een push of die run slaagt.
- Draai vóór elke push `npm run typecheck` en `npm run build`; push niet als
  een van beide faalt.
- Commit `tsconfig.app.tsbuildinfo` niet mee; dat is buildcache.

## Supabase
- Project: "Koreman CRM systeem" (ref `kmsedmsywlzqlcsyzjas`, eu-west-1).
- Schemawijzigingen altijd als nieuw bestand in `supabase/migrations/` én
  toepassen op het project. Edge Functions na wijziging opnieuw deployen.
- Draai tests (`supabase/tests/`) alleen in een transactie die terugdraait;
  er staat productiedata in deze database.

## Stalen
- Bron: Excel "Stalenlijst" in OneDrive (tabblad Stalenlijst) is leidend.
  Een geplande taak draait op de 1e van elke maand om 06:52 en roept `public.sync_samples()`
  aan; die verwijdert stalen die niet meer in Excel staan.
- Foto's komen niet mee met de maandelijkse sync (de connector leest alleen
  tekst). Nieuwe foto's: `python3 scripts/stalen_import.py <xlsx> <out.json>
  --photos public/stalen`, de foto's committen en de JSON (met photo_*) één keer
  door `sync_samples()` halen.
- "In bezit van" wordt gekoppeld via `sample_holder_aliases` (Koreman koppelt
  onbekende namen op de pagina Stalen).

## Bestellen (catalogus en orderflow)
- Designs staan in `designs` (bron: B2B-site, `supabase/seed/designs_b2b.sql`),
  prijzen per m² per maakwijze in `design_prices`, toeslag in `catalog_settings`.
  Beheer via de pagina Catalogus (admin).
- De prijs per orderregel rekent de database uit (trigger `order_lines_a_price`;
  de naam begint met `a_` zodat hij vóór `order_lines_check_collection` loopt).
  `src/features/catalog/pricing.ts` is alleen een spiegel voor de live prijs in
  de browser; houd die twee gelijk.
- Maatwerk (+toeslag, één keer): afwijkende maat, vorm, kleur of maakwijze.
- Status: ingediend (Aangevraagd) → goedgekeurd (Bevestigd) → in_productie →
  onderweg → geleverd; plus afgekeurd/geannuleerd/retour. "Betaald" is een
  markering (`paid_at`), geen status; commissie wordt dan geboekt.
- Bestellingen gaan via `place_order()` (security definer, controleert zelf
  wie waarvoor mag bestellen: eigen architecten, of als hoofdagent die van je
  subagenten; de order komt dan op naam van de subagent). Berichten en
  statusregels staan in `order_messages`.
