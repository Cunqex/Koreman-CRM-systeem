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
