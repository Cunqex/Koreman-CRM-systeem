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
