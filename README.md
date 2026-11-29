# Mina recept

PWA med sparade recept, receptförslag från ICA, inköpslista och steg-för-steg-läge.

- Egna recept ligger i `RECIPES` i `index.html`. Recept som sparas i appen ligger i telefonens lagring.
- ICA-förslagen ligger i `ica.json` och hämtas av `scripts/hamta-ica.js`
  (körs varje måndag av GitHub Actions, eller manuellt under Actions → Hämta ICA-recept).
- Bumpa `VERSION` i `sw.js` vid ändringar.
