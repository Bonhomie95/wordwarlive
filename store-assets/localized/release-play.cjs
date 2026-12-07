// Uploads an Android App Bundle to Google Play's production track, with every
// listing's whatsNew as the release notes, in one edit.
// node store-assets/localized/release-play.cjs <app.aab> [--dry]
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '../..');
const pkg = 'dev.bonhomieinc.wordwar';
const api = 'https://androidpublisher.googleapis.com';
const base = `${api}/androidpublisher/v3/applications/${pkg}`;
const version = require(path.join(root, 'mobile/app.json')).expo.version;
const aab = process.argv[2];
const notes = fs
  .readdirSync(__dirname)
  .filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(fs.readFileSync(path.join(__dirname, f), 'utf8')))
  .flatMap((j) => (j.play || []).map((language) => ({ language, text: j.whatsNew })));

(async () => {
  if (!aab || !fs.existsSync(aab)) throw new Error('usage: release-play.cjs <app.aab> [--dry]');
  const tooLong = notes.filter((n) => n.text.length > 500);
  if (tooLong.length) throw new Error(`Play allows 500 characters: ${tooLong.map((n) => n.language).join(' ')}`);
  if (!notes.every((n) => n.text.includes(version))) throw new Error(`some whatsNew is not for ${version}`);
  console.log(`${version}: ${notes.length} languages of release notes`);
  if (process.argv.includes('--dry')) return;

  const { JWT } = require(path.join(root, 'server/node_modules/google-auth-library'));
  const creds = require(path.join(root, 'mobile/play-service-account.json'));
  const c = new JWT({ email: creds.client_email, key: creds.private_key, scopes: ['https://www.googleapis.com/auth/androidpublisher'] });
  const edit = (await c.request({ url: `${base}/edits`, method: 'POST', data: {} })).data;
  try {
    const bundle = (
      await c.request({
        url: `${api}/upload/androidpublisher/v3/applications/${pkg}/edits/${edit.id}/bundles?uploadType=media`,
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        data: fs.readFileSync(aab),
        timeout: 15 * 60 * 1000,
      })
    ).data;
    console.log(`uploaded versionCode ${bundle.versionCode}`);
    await c.request({
      url: `${base}/edits/${edit.id}/tracks/production`,
      method: 'PUT',
      data: {
        track: 'production',
        releases: [{ name: version, versionCodes: [String(bundle.versionCode)], status: 'completed', releaseNotes: notes }],
      },
    });
    await c.request({ url: `${base}/edits/${edit.id}:commit`, method: 'POST' });
    console.log(`committed: ${version} (${bundle.versionCode}) to production`);
  } catch (e) {
    await c.request({ url: `${base}/edits/${edit.id}`, method: 'DELETE' }).catch(() => {});
    throw new Error(e.response?.data?.error?.message || e.message);
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
