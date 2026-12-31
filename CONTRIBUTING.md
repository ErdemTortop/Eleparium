# Katkı / Contributing

**Türkçe.** Hata bildirimi, fikir ve kod katkısı memnuniyetle karşılanır. Büyük bir değişiklikten önce bir issue aç. Kod göndermeden önce `npm test` ve `npx tsc --noEmit` temiz geçmeli. Görsel değişikliklerde önce/sonra ekran görüntüsü ekle.

**English.** Bug reports, ideas and code are welcome. Open an issue before a large change. `npm test` and `npx tsc --noEmit` must pass. For visual changes, add before and after screenshots.

## Yeni tür veya eşya / Adding a species or item

1. `src/data/catalog.ts`: kaydı ekle, adını iki dilde yaz / add the entry with its name in both languages.
2. Balık / fish: `src/gfx/fishmodel.ts`. Bitki / plant: `src/gfx/plants.ts`. Kök / wood: `src/gfx/driftwood.ts`.
3. `npm run dev`, sonra / then `http://localhost:5188/sheet.html?c=animal`.

Yalnızca kendi ürettiğin ya da CC0 lisanslı görselleri ekle. / Only add assets you made yourself or that are CC0.
