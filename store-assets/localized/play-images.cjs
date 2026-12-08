// Google Play listing images. Read-only unless --apply.
// node store-assets/localized/play-images.cjs  -> which languages carry which image types
// node store-assets/localized/play-images.cjs --apply phoneScreenshots en-US store-assets/android-screenshots/*.png
//   -> replaces that set in order and commits the edit (Google reviews it; managed publishing needs Publish).
const path = require('path'), fs = require('fs');
const root = path.join(__dirname, '../..');
const base = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/dev.bonhomieinc.wordwar';
const up = 'https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/dev.bonhomieinc.wordwar';
const TYPES = ['phoneScreenshots', 'sevenInchScreenshots', 'tenInchScreenshots', 'featureGraphic', 'icon', 'tvBanner', 'tvScreenshots', 'wearScreenshots'];
(async () => {
  const { JWT } = require(path.join(root, 'server/node_modules/google-auth-library'));
  const creds = require(path.join(root, 'mobile/play-service-account.json'));
  const c = new JWT({ email: creds.client_email, key: creds.private_key, scopes: ['https://www.googleapis.com/auth/androidpublisher'] });
  const edit = (await c.request({ url: `${base}/edits`, method: 'POST', data: {} })).data;
  const apply = process.argv[2] === '--apply';
  try {
    if (!apply) {
      const det = (await c.request({ url: `${base}/edits/${edit.id}/details` })).data;
      console.log('default language:', det.defaultLanguage);
      const langs = (await c.request({ url: `${base}/edits/${edit.id}/listings` })).data.listings.map((l) => l.language);
      const have = {};
      for (const lang of langs) for (const t of TYPES) {
        const imgs = (await c.request({ url: `${base}/edits/${edit.id}/listings/${lang}/${t}` })).data.images || [];
        if (imgs.length) (have[`${t} x${imgs.length}`] ||= []).push(lang);
      }
      console.log(langs.length, 'listings'); for (const [k, v] of Object.entries(have)) console.log(k, '->', v.join(' '));
    } else {
      const [, , , type, langs, ...files] = process.argv;
      for (const lang of langs.split(',')) {
        await c.request({ url: `${base}/edits/${edit.id}/listings/${lang}/${type}`, method: 'DELETE' });
        for (const f of files) {
          await c.request({ url: `${up}/edits/${edit.id}/listings/${lang}/${type}?uploadType=media`, method: 'POST', headers: { 'Content-Type': 'image/png' }, body: fs.readFileSync(f) });
        }
        const n = ((await c.request({ url: `${base}/edits/${edit.id}/listings/${lang}/${type}` })).data.images || []).length;
        console.log(lang, type, 'now', n);
      }
      await c.request({ url: `${base}/edits/${edit.id}:commit`, method: 'POST' });
      console.log('committed');
    }
  } finally {
    if (!apply) await c.request({ url: `${base}/edits/${edit.id}`, method: 'DELETE' }).catch(() => {});
  }
})().catch((e) => { console.error(e.response?.data?.error?.message || e.message); process.exit(1); });
