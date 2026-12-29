# WordWar store launch — your part

Updated 2026-11-11. ✅ = done, ⬜ = still yours to do. I handle builds,
signing, server configuration and submissions.

Identifiers:

| What | Value |
|---|---|
| Bundle ID / package | `dev.bonhomieinc.wordwar` |
| API | `https://wordwar-server-1ujy.onrender.com` |
| Privacy policy | `https://wordwar-server-1ujy.onrender.com/legal/privacy` |
| Terms | `https://wordwar-server-1ujy.onrender.com/legal/terms` |
| Delete account | `https://wordwar-server-1ujy.onrender.com/legal/delete-account` |
| Support | `https://wordwar-server-1ujy.onrender.com/legal/support` |
| Rewarded ad SSV callback | `https://wordwar-server-1ujy.onrender.com/api/ads/ssv` |
| App Store Connect app | WordWar Game Live, Apple ID 6832551406 |
| Play app | WordWar, organization account Bonhomie LLC |

## Status

### Done
- ✅ Apple: paid team (Bonhomie LLC, S9XX65426W), Sign in with Apple key on
  the server, banking for the Paid Apps agreement (the agreement goes active
  after the tax form, step 3), app record, shared secret on
  the server, distribution certificate / provisioning profile / push key on
  EAS, TestFlight build 1.0.0 (5) uploaded, internal TestFlight group.
- ✅ App Store Connect, 1.0.0 page: description, keywords, promotional text,
  support URL, copyright, subtitle, categories (Games: Word + Puzzle),
  screenshots (iPhone 6.9" and iPad 13", 4 each), review notes, content
  rights, age rating, price Free in all 175 countries, privacy policy URL.
- ✅ App Store Connect, App Privacy: published (Device ID and Advertising
  Data marked as used for tracking, matching the ATT prompt).
- ✅ App Store Connect, in-app purchases: all 17 complete (USD price,
  availability, en-US name/description, review screenshot from the shop).
- ✅ Google Play: app created, all App content declarations, store listing,
  closed testing release 1.0.0 (3) live to testers, license testing,
  Google-generated app signing. Full description fixed (no "Wordle", no hard
  line breaks) and queued in Publishing overview; it goes to Google with the
  production release.
- ✅ Google sign-in on Android: Web + two Android OAuth clients, consent
  screen in production, all client IDs on the server.
- ✅ Play Developer API: service account `play-console-api-access` invited
  (Active), JSON key on the server (`GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`) and
  in `mobile/play-service-account.json` for `eas submit`; all 17 one-time
  products created and active.
- ✅ AdMob: both apps, six ad units, rewarded SSV callback verified.
- ✅ Review account for both stores: `~/Downloads/wordwar-play-listing/review-account.txt`.

### Remaining — in the order to do them

- ✅ 2026-11-19 **Rewarded ads pay again.** Every AdMob reward callback had
  failed ("SSV signature INVALID"): Google signs the decoded query, the
  server checked the raw one. Daily Bonus, XP boost and free coins were
  never credited, so CLAIM kept coming back. Fixed on the server.
- ✅ 2026-11-19 **Leaderboard prizes** (server, live): when the daily, weekly
  or monthly board or the Daily Challenge closes (00:00 UTC; weekly Monday,
  monthly the 1st) the top 100 as shown win coins by tier (daily 1st 100,
  weekly 1st 400, monthly 1st 1,200, Daily Challenge 1st 75, down to 3/10/
  30/2 for 91–100); real players below 100 are told how close they were.
  One push per player per payout; the app shows a trophy celebration.
  Tables: `server/src/services/leaderboardRewardsService.ts`.
- ✅ 2026-11-19 **Store pages in every language**: App Store 50 languages on
  version 1.0.4, Google Play 80 (published 2026-11-19 together with Android
  1.0.3 (8), which had been approved but held by managed publishing).
  Source: `store-assets/localized/`.
- ✅ 2026-11-20 **Signed-out phones get no pushes** (server, all app
  versions): sign-out removes the device even when the session had already
  expired (that used to fail and leave it subscribed), expired sessions are
  skipped, and "log out everywhere" removes every device. Results and
  celebrations only reach signed-in players.
- ✅ 2026-11-20 **Players stay signed in.** Sessions used to end 30 days
  after sign-in with no refresh (everyone would have been signed out from
  mid-December). The app now trades its token for a fresh one on every
  launch (`POST /api/auth/refresh`, ships in 1.0.4); unused sessions still
  expire after 30 days.
- ✅ 2026-11-20 **Coming back to a match no longer fills empty rows with old
  guesses.** Returning to the app replays the match and the app appended the
  replay, repeating earlier (wrong) guesses into the empty rows (and could
  leave no row to play). Reproduced and fixed in the simulator; ships in 1.0.4.
- ⬜ 2026-11-20 **Sign in with Apple: new players can't sign up (Apple-side).**
  No Apple sign-in request has reached the server since Nov 12, while Google,
  email and guest work. App ID, entitlement and App Store profile are correct
  (checked). This matches Apple's 2026 "Sign Up Not Completed" problem for
  newer App IDs, which Apple fixes per app after a Feedback Assistant report
  with a sysdiagnose. **Yours to file** (text in the 2026-11-20 chat). 1.0.4
  now tells players to use Google, email or guest when Apple's sheet fails.
- ⏳ 2026-11-20 **1.0.4 submitted to both stores**: keyboard fits short
  phones, interstitials preloaded every 3–5 games, Daily Bonus on the UTC
  day, launch intro, prize strips + celebrations, sign-out always
  unsubscribes, sessions refresh on launch, match resume fix, Apple
  fallback hint. Built locally (EAS free builds are used up until Dec 1).
  - iOS build 21 (replaced 18 and 19 in the queue; 20 failed to sign
    because another project's iOS build ran at the same time): Waiting for
    Review, releases automatically on approval. The 49 new languages first needed
    the Apple TV privacy-policy text (copied from English).
  - Android versionCode 14 (replaced 12 and 13): production track, full
    rollout, in Google's review. Managed publishing is on, so after approval
    press **Publish** in Play Console → Publishing overview.
  - ✅ Both live: iOS on approval, Android published 2026-11-26.
- ⏳ 2026-11-27 **1.0.5 (your 13-point list)**: rank ladder, stats sheets,
  rolling-avatar matchmaking, rewards that wait for AdMob's confirmation and
  animate in, keep-awake during matches and ads, chime + vibration on
  opponent found, sharing with an install link, rating prompt, notification
  opt-in card, on-device reminders. Details and the analytics baseline:
  `docs/RELEASE_1.0.5.md`.
  - iOS build 22: Waiting for Review (submitted 2026-11-27 02:30 UTC),
    releases automatically on approval. New English subtitle "Multiplayer
    Word Guess Battle", new keywords, gameplay screenshot first.
  - Android: push notifications now work through Firebase project
    `wordwar-f8e38` (FCM key on EAS). Production release 1.0.5 (16) with
    What's New in 80 languages and the new short description; after Google
    approves, press **Publish** (managed publishing).
- ⏳ 2026-11-27 **1.0.6 (sound + vibration fix)**: the owner tested 1.0.5 and
  heard no sound, with weak vibration. Causes: Android muted the chime
  whenever the phone was on vibrate/silent, iOS follows the silent switch,
  and Android haptics ran at 12-27% strength. 1.0.6 (8be16e3) adds sounds
  across the game, stronger vibration, and Volume / Strength bars in
  Settings. Verified on the Android emulator in vibrate mode (playback and
  vibration logs).
  - The owner asked to ship it at once instead of after 1.0.5, so 1.0.6
    replaces 1.0.5 in review on iOS (1.0.5 never reached iPhones). iOS: the 1.0.5
    submission was withdrawn and the same App Store version renamed 1.0.6
    (subtitle, keywords and screenshots kept). Android: 1.0.5 (16) was
    already published on 2026-11-27 (the owner's test found the silent chime
    there).
  - What's New covers both releases in all 78 listings.
  - More owner feedback the same day went into 1.0.6 before review: tap
    sounds on almost every button and key, a sonar ping while searching, a
    drum roll into win / loss / draw stings, an every-other-sound fix on
    iPhone, the keyboard locks after 6 guesses (the server also refuses a
    7th guess, live since 502d07e; bots stop at 6 too), shorter onboarding,
    and much higher rank bands (Legend 4000 RP; everyone re-tiered).
  - 1.0.6 was replaced in review by 1.0.7 the same day (see below).
- ⏳ 2026-11-27 **1.0.7**: tap a leaderboard player for their daily /
  weekly / monthly / all-time standings; challenge anyone to Classic or a
  Mystery duel (animated invite, push when offline, re-delivered when their
  app connects; challenge matches don't add leaderboard wins); a short
  Wiktionary meaning of the answer on results and Daily; a looping
  gameplay preview on a phone on the welcome screen (animated WebP from a
  real recording, ads cropped out); expo-doctor clean (expo-asset added,
  SDK 57 patches). Server live (0612d3f, d2e39f9, c5baa0b), checked end to
  end against production (19/19).
  - ✅ **Android 1.0.7 (27) live:** Google approved it 2026-11-27 18:23Z;
    published 19:47Z at full rollout (Play listing "Updated on Nov 27").
  - ✅ **iOS 1.0.7 build 33 live** (32 + iOS keyboard fix for the
    Mystery word fields; released automatically on approval). What's New
    covers 1.0.6 + 1.0.7 in all 78 listings.
- ⏳ 2026-12-29 **1.0.15 (Daily Challenge reminders): live on Android, iOS
  submitted**, on the owner's OK. Built from a9097eb (CI green); What's New in
  all 78 listings (ad1e6e6).
  - iOS: build 45 (`wordwar-builds/1.0.15/wordwar-1.0.15-45.ipa`, sha256
    7f2d9627…e9d9, EAS submission 4729b750) on version 8ff18307,
    reviewSubmission 0ac4cb70: Waiting for Review since 14:48Z. It goes live
    by itself on approval. The review notes no longer name Redis, describe
    the reminders, and say that the screen recording is attached to 1.0.2
    (later versions never carried it).
  - ✅ **Android live:** versionCode 39 (`wordwar-1.0.15-39.aab`, sha256
    e8385a02…60b5) with 80 release notes, sent 14:58Z. Google approved it
    within about two hours; published 17:02Z at full rollout (managed
    publishing), and the public page showed it a minute later. The release was
    started on the emulator first: it opens on the welcome screen, also after
    being closed.
  - App (76fa4a2): a banner that slides in at random on Home, Profile, Ranks
    and the match result, and one phone alert a day at a random time (12:00
    to 22:00 local); both stop once that day's word is solved and follow
    Settings > Reminders. Tapping either opens the Daily Challenge. The
    banner waits for pop-ups, video ads and the intro (f590684). Also
    f86f00b: the app asks for an opponent again after every reconnect; tried
    in the iPhone simulator with the network cut for 3 s and 10 s and with
    the server restarted, Classic and Mystery: the search went on each time.
  - Checked on the iPhone simulator and the Android emulator against a local
    server: the banner's buttons, solved / new player / switch off / Shop /
    search / match (no banner), the alert with the app open (silent), in the
    background, closed and during a match, and a normal start afterwards.
  - Server, live for every version since 2026-12-29T09:15Z: `/me` sends
    `dailySolvedOn` (e5163ed); nobody plays three matches in a row without a
    4-5 letter word (c3f7823).
- ✅ 2026-12-29 **iOS 1.0.14 (build 44) live**, released automatically on
  approval at 06:00Z; resubmitted 2026-12-24. Apple rejected
  build 43 on 2026-12-23 (guideline 5.1.1(iv), reviewed on an iPad Air):
  Apple's tracking prompt appeared after "Do not consent" on Google's GDPR
  form. Fixed in eda5ab3: the app asks for tracking only where GDPR doesn't
  apply, or when the player agreed to personalized ads, and a change under
  Settings > Legal > Privacy options applies at once. Build 44 also carries
  cab89d7 (season notice timing). Built from eda5ab3 (CI green) into
  `wordwar-builds/1.0.14/wordwar-1.0.14-44.ipa` (sha256 79c176dc…dcaa0, EAS
  submission 634634d0). Same version 35012f14 and reviewSubmission 60603d96,
  in review from 2026-12-24 09:54Z. Android 1.0.14 (38) went live on
  2026-12-23 and never shows this prompt, so it needed no new build.
  - Review notes, section 5, now say which prompt shows in which region and
    how to see both answers. Keep that true when the consent flow changes.
  - Checked in the simulator with the live AdMob messages, forcing the
    region: Europe "Do not consent" (build 43's code showed the prompt, the
    fix doesn't, also after a relaunch), Europe "Consent" (one prompt), both
    changes of mind in the privacy options form, a US state and elsewhere
    ("About ads in WordWar", then the prompt).
- ✅ 2026-12-22 **1.0.14 (ranked seasons) submitted to both stores** (Android
  live 2026-12-23, iOS 2026-12-29 with build 44, see above). Built
  from 2f195a7 (CI green) into
  `/Users/bonhomie/Documents/DEV/mobile/wordwar-builds/1.0.14/`: iOS build 43
  `wordwar-1.0.14-43.ipa` (sha256 a190ef13…85a7, EAS submission 301aae99)
  and Android versionCode 38 `wordwar-1.0.14-38.aab` (sha256 470f54db…58e5).
  iOS version 1.0.14 (35012f14-405a-4ef2-b98d-7a0e71d50b38) is in review
  (reviewSubmission 60603d96-9b1d-4d8d-8a57-7802037e05c1, ~01:05Z) and
  releases automatically on approval. Android 38 is on the production track
  with 80 release notes (release-play.cjs); managed publishing is on, so
  someone presses Publish after Google approves. What's New in all 78
  listings (English 2f195a7, the other 74 7007dad). Review notes: the
  computer opponent now joins "within about 10 seconds" (said 20).
  - Server (2fa04af, 6e9d740; live for every version): ranked seasons roll
    over every 90 days again. Season 2 opened 2026-12-22T00:00:02Z with no
    drop (Season 1 ended before launch); from Season 3 (~2027-03-22) ranks
    above 1,000 RP drop by up to 200 at the season start. `/api/me` sends
    `season` {id, name, startsAt, endsAt, announce, drop, nextDrop}; the
    reset is stored on the user as `rank_season_reset` {season_id, from, to}.
  - App 1.0.14 (fb956f6): a one-time "New ranked season" sheet on Home for
    players who joined before the season started, showing their drop when
    there was one (e.g. 1,450 → 1,250 RP, Silver → Bronze); it waits for the
    leaderboard-prize pop-up. The rank card says "Season N ends in X days";
    the rank ladder states the next season's drop.
  - Checked in the simulator against a local server: the Season 2 notice
    (no drop) after the prize pop-up, still dismissed after a restart, the
    drop version (a local Season 3) and the ladder note.
  - Still to do before Season 3: reset the computer players' rank points
    the same way (they never drop today).
- ✅ 2026-12-18 **1.0.13 (streak rewards) live on both stores.** iOS 42
  released automatically on approval at 06:06Z (App Store lookup shows
  1.0.13); Google approved Android 37 on 2026-12-17 and I pressed Publish at
  ~08:30Z on 2026-12-18 (full rollout).
- 2026-12-17 **1.0.13 (streak rewards) submitted to both stores.** Built
  from 66612e5 + 589f2ab (CI green) into
  `/Users/bonhomie/Documents/DEV/mobile/wordwar-builds/1.0.13/`: iOS build 42
  `wordwar-1.0.13-42.ipa` (sha256 57de28de…e116, EAS submission 5e071d49)
  and Android versionCode 37 `wordwar-1.0.13-37.aab` (sha256 3e5c0a38…7db8).
  iOS version 1.0.13 (ba3fccf4-f047-43fd-acfb-e3e4372dcddd) is in review
  (reviewSubmission e5fa3cfb-2e29-490c-97b7-90172bf04c2b, 21:01Z) and
  releases automatically on approval. Android 37 is on the production track
  with 80 release notes (release-play.cjs); managed publishing is on, so
  someone presses Publish after Google approves. What's New in all 78
  listings (7d7c097).
  - Server (589f2ab, live for every version): reward days 5, 10, 15, 20, 25,
    30, 50, 75 and 100, each paying 10 coins and 1/5 of a hint per streak
    day (30 days earn 1,350 coins and 21 hints with the daily +10s); the
    Daily Bonus video pays +2 coins per live streak day (up to +60) on top
    of its 30. `/api/me` sends the table, the next reward and the video
    extra. Apps up to 1.0.12 list only 5/10/25/50/100 in the streak sheet
    but get every reward. 1.0.13's streak sheet and What's New state the
    video rate, so don't lower +2/+60 either. Same day (7f160bf): the
    results screen's "Coin balance" now includes the streak's coins (it
    showed the balance before them, e.g. 54 instead of 114 on a day-5 win).
  - Checked in the simulator against a local server: Home at 0 days, at 7
    days ("Play today to keep it") and after playing ("Done for today");
    the streak sheet; the Daily Bonus extra (+14 at 7 days, paid); real
    day-5 and day-10 matches (reward card, next-reward line, balance).
  - App 1.0.13 (66612e5): a streak card on Home right above PLAY (days,
    "Play today to keep it" / "Done for today", the next reward and
    progress); the streak sheet lists every reward day; match results show
    the next reward; the Daily Bonus card shows the streak extra; the streak
    reminder names the reward when the next match lands on one.
  - AdMob IDFA explainer ("About ads in WordWar", shown before Apple's
    tracking prompt): "WordWar is free thanks to ads." removed at the
    owner's request, published 2026-12-17.
- ✅ 2026-12-15 **1.0.12 live on both stores.** Play submission 25 approved
  01:24Z and published 01:42Z on 2026-12-15 (full rollout); iOS 41 was
  READY_FOR_SALE by 2026-12-16 09:58Z (released automatically on approval).
- ✅ 2026-12-16 **Purchases open on both stores; no app update needed.** The
  owner reports the Paid Apps agreement Active. Android already worked: the
  owner's license-tester orders on 2026-12-14 (7,500 Coins 21:35Z, Starter
  Bundle 22:02Z, both Processed, none voided) were verified by the server and
  granted (`POST /coins/packs/mega/purchase` and
  `/coins/bundles/starter/purchase` answered 200). All 17 Play products are
  ACTIVE in 174 regions; all 17 App Store purchases are APPROVED. Still
  unproven: one real iPhone purchase through the server's Apple check (the
  pinned root and the G6 intermediate pass it with Apple's real
  certificates). An owned Starter Bundle, Remove Ads or cosmetic is re-sent
  at every Android launch by `reconcilePurchases` and answered 200 without a
  second grant; that is expected.
  - App: Daily Challenge prizes are claimed on the Daily screen the day
    after, by rank, before the new puzzle starts (claiming never costs solve
    time); solving pays nothing on the spot. Leaderboards say they rank by
    wins minus losses. In a match, a yellow notice shows when the opponent's
    connection is weak, with a countdown to the win; the result line says
    "X left or lost connection" on a forfeit. Hints and Reveal send the row
    being typed, so they skip letters already typed in the right place. The
    out-of-guesses line waits for the last flip and never shows after a
    solve. The Daily solved panel and share text show the real time (were
    0s until a reload). Email sign-in and sign-up keep fields and buttons
    above the keyboard (Android).
  - Server (live for every version): ranking by wins minus losses, then
    fewer losses (4348e18); hints skip typed letters (475edf1); connection
    watch (c0cb3c4): pings every 5 s, the rival is told at 8 s of silence,
    15 s of silence loses to a connected player, a bot match pauses its
    clock and bot until the player is back (up to 10 minutes); match_over
    says 'forfeit' for quits and drops (24f4d85); Daily Challenge prizes are
    stored at close and claimed with POST /api/daily/claim, while apps up to
    1.0.11 get theirs paid on open (db0f800); the Daily guess returns the
    solve time (4a1f051); 1,906 more accepted guesses: days, months,
    countries, capitals, major cities, nationalities, languages, holidays
    and modern words (f077747, listed in `server/src/data/dictionary-extra.txt`).
    On 2026-12-15 the owner cut it to plain English with countries as the
    only place names, leaving 880: no cities, capitals, continents, seas,
    rivers, mountains, deserts or regions; no loanwords (food, dress,
    festivals, religious terms, manga, sudoku, emoji…); no second spellings
    or nicknames; nothing Nigerian except the country and its people (also
    out: ENABLE's naira and kobo, and RAMEN and MANGA from the answers).
    Ordinary words that are also city names (paris, berlin, boston, nice,
    cologne) stay. The 1.0.12 What's New still says "countries, cities".
    The first production payout with claimable prizes ran clean at
    2026-12-15 00:07Z.
  - Tested on the WordWar_Test emulator (dev build against a local server):
    claim popup and count-up, a real midnight payout (1st place, 75 coins,
    claimed), the hint skipping six typed letters, the weak-connection
    notice (shown at 9 s, gone when the rival came back, win at 15 s for a
    frozen and for a killed rival), the forfeit line, and a bot match that
    waited through 42 s in airplane mode with its clock paused. Release 36
    (universal APK) starts on the V1.0.12 welcome screen.
  - Built 2026-12-15 from 8fefee4 (CI green). Files are outside the repo in
    `/Users/bonhomie/Documents/DEV/mobile/wordwar-builds/1.0.12/`: iOS build
    41 `wordwar-1.0.12-41.ipa` (sha256 f6dff0f8…d17a) and Android
    versionCode 36 `wordwar-1.0.12-36.aab` (sha256 7f66cad1…2f35). The
    keyboard-only builds (iOS 40, Android 35) are in
    `superseded-do-not-upload/`.
  - iOS: build 41 uploaded with `eas submit` (EAS submission e5b63fc9),
    VALID at 00:59Z. Version 1.0.12 (7affb76e-755d-44da-9950-a36ece7ec132)
    created through the iris API; What's New in all 50 languages from
    8fefee4. Review submission fd204bbc-1b88-45e1-8ec3-3115f093a840 →
    Waiting for Review at about 01:00Z; releases automatically on approval.
  - Android: 36 committed to the production track with `release-play.cjs`
    (full rollout, notes in 80 languages; read back: completed ["36"]).
    Managed publishing: press Publish after Google approves. The browser
    pane's Play Console sign-in has expired, so the owner signs in again
    (or presses Publish themselves).
  - What's New: English in 4 listings (5dbaeef), 74 machine translations
    (8fefee4); least certain: am, zu, sw, eu, hy, ky, kk, mn, lo, km, my,
    si, or.
- ✅ 2026-12-14 **1.0.11 live on both stores (iOS 39, Android 33), plus
  the Holiday Double Prizes event (published).** Android 33 went live when
  it was published from Play Console at about 21:40Z on 2026-12-14.
  - App: invite codes. Every player has a permanent 8-character code on the
    Friends screen (INVITE FRIENDS card, SHARE INVITE) and in every result
    they share. A player in their first 7 days enters a friend's code in the
    Friends JOIN field (8 characters = invite code, 6 = match code). Both
    get 100 coins after the new player's next real match (at least one
    guess, no quit); an inviter is paid for at most 10 friends. The rating
    prompt now comes after the 2nd win (was 3 days or 3 launches), still at
    most 3 asks. On iOS the Friends screen scrolls the code field above the
    keyboard.
  - Server (live for every version): `GET /api/invites/me`,
    `POST /api/invites/redeem`, payout at match end (2aeedf0); grants are in
    `coin_grants` with source `invite_reward`. Holiday Double Prizes: boards
    closing after 2026-12-20 00:00Z, up to 2027-01-05 00:00Z, pay double
    (db0a591).
  - Store: App Store in-app event "Holiday Double Prizes" (Competition,
    Dec 20 to Jan 4; appEvent 6847032670; art in
    `store-assets/events/holiday-2026/`, 2dce46d), submitted 08:56Z (review
    submission 35285c85-34d1-45b0-aad1-eba368a24b11). English keywords
    (en-US, en-GB, en-CA): dropped brain and vocabulary, added vs, 2, two,
    player (94 of 100 characters); en-AU keeps its own list. What's New in
    all 78 listings (0a6d85d). The 74 non-English texts are machine
    translations; the least certain are zu, sw, am, my, km, lo, si, or, hy,
    ka, kk, ky, mn, is.
  - Built 2026-12-14 from f34b762. Files are outside the repo in
    `/Users/bonhomie/Documents/DEV/mobile/wordwar-builds/1.0.11/`: iOS build
    39 `wordwar-1.0.11-39.ipa` (sha256 6315cb8c…b32c) and Android
    versionCode 32 `wordwar-1.0.11-32.aab` (sha256 7acb3f37…88b0).
  - iOS: build 39 uploaded with `eas submit` (EAS submission d98486d7),
    VALID. Version 1.0.11 (0d27f818-b06d-4c36-bcef-22468dba8f69) created
    through ASC's iris API; What's New in all 50 languages from 0a6d85d.
    Review submission bac1ebcc-b1df-462b-bf6e-6708b9c6a383 → Waiting for
    Review at 09:47Z; releases automatically on approval. Apple accepted it
    while the event's submission was still waiting.
  - Android: versionCode 32 committed to the production track with
    `release-play.cjs` (full rollout, notes in 80 languages), then replaced
    the same day by **versionCode 33** (979b70b, `wordwar-1.0.11-33.aab`,
    sha256 0bdd1ac9…97ce) → Google review. If managed publishing holds it
    after approval, press Publish.
  - Why 33: testing 32 on an Android 17 emulator showed the keyboard covering
    the Friends code field. The app runs edge-to-edge (React Native 0.86),
    where `adjustResize` no longer shrinks the screen. 33 pads the screen by
    the keyboard on Android (the ScrollView then scrolls the focused field
    into view), and the keyboard's Go key submits the code. Checked on 33 at
    full size and at a 2200 px tall screen (field scrolled from y 1581 to
    1045, typed code visible, Go submitted it). The Go key reaches iOS with
    its next build; iOS 39 keeps automaticallyAdjustKeyboardInsets.
  - Tested: server suite (151 passed), invite tests on real matches, CI
    green on 2aeedf0, f34b762 and 0a6d85d, `check:release` endpoints. In the
    iOS simulator (dev build, local server): invite card, a wrong and a right
    code, payout after a match with a computer player (inviter +100, new
    player +100), the rating sheet after the 2nd win, the invite line in
    shared results. Android 32 and 33 themselves (universal APK via
    bundletool, installed over 1.0.10 with the login kept) against
    production: invite card and code, SHARE INVITE text, the invite line in
    leaderboard and match shares, a made-up code refused, three ranked
    matches (2 wins, 1 loss), Play's in-app review requested 1.8 s after the
    2nd win (logcat; Play shows no sheet for sideloaded builds), every tab,
    no crash. Server log: invites endpoints 200/304/400 as expected, no 5xx.
    Not tested: the bonus push notifications (would need a second
    production account), the iOS store binary (simulators can't run it).
- ✅ 2026-12-11 **1.0.10 live on both stores (iOS 38, Android 31).** iOS
  released 2026-12-11 04:41 UTC (iTunes lookup: 1.0.10); the public Play page
  shows the 1.0.10 What's New ("Updated on Dec 10"). Built 2026-12-09 to be
  held until Sunday; the owner said to send it the next morning.
  - App: an "Update required" screen when the server says this version is
    too old (Update now → the store page); 2 hints for words of 6+ letters
    (was 8+); Scramble jumbles the rival's board letters for 5 s (visual
    only, SCRAMBLED badge; was a 1.5 s cover), and Scramble/Lock confirm to
    the player who used them; a notice when the phone is offline or its
    connection is slow (game-socket ping over 1.5 s twice in a row), shown
    for 6 s and again each minute while it lasts (it covers the match
    clock); Android says "offline" only if the game socket is down too;
    matchmaking radar shows new random initials each search; Contact
    support uses support@bonhomieinc.dev.
  - Server (live for every version): `GET /api/app/status` +
    `MIN_IOS_VERSION` / `MIN_ANDROID_VERSION` (e8bf705); hint cap 2 from 6
    letters in matches and the daily, Scramble on a computer player delays
    its next guess 5 s, `net_ping` (59041b5, 9b2fb59).
  - Built 2026-12-09 from 397c3b9 (uploaded 2026-12-10, see below). Files are
    outside the repo in `/Users/bonhomie/Documents/DEV/mobile/wordwar-builds/1.0.10/`: iOS build 38 `wordwar-1.0.10-38.ipa`
    (sha256 aa3aa309…f6a9, App Store profile, Bonhomie LLC) and Android
    versionCode 31 `wordwar-1.0.10-31.aab` (sha256 7caa7c6f…9986, upload key
    E6:14:…:98). iOS 37 / Android 30 (from fdbf2fd, before the notice fix)
    are in `superseded-do-not-upload/`, never uploaded. What's New in all 78
    listings (4adb7a8). Checked in the simulator against a local server: 2
    hints on a 6-letter word, a rival's Scramble jumbling typed letters and
    the hint, the toast for the player who scrambles, the slow notice on the
    results screen after a match through a 2 s delay proxy (not caught on
    the match screen itself). Android 31 itself (universal APK via
    bundletool) on an Android 17 emulator: launches, no false "offline" in
    the first 20 s, the offline notice wraps to 2 lines at 360 dp and
    clears ~3 s after the network returns. Not tested: getting back into a
    match after the connection drops; Android reporting no internet while
    the game socket is up (the false-"offline" case; the emulator can't
    produce it, so that fix is logic only).
  - ✅ 2026-12-10 ~06:30Z **submitted to both stores** (owner: "send the
    latest update to both stores", so not waiting for Sunday). iOS 1.0.9
    (36) had already been approved and released (Ready for Sale).
  - iOS: build 38 uploaded with `eas submit` (EAS submission 73ab71fa),
    VALID within ~5 min. New version 1.0.10
    (5bc5d302-79a0-4721-88c1-b9b185d37fc9) created through ASC's iris API:
    it inherited all 50 localizations, the screenshots, the app preview and
    the App Review details. What's New set in all 50 languages from the
    listing files @9d9a5ac; review notes unchanged. Review submission
    339d59e2-c2c8-4fd1-a9b9-5b61eda4bedc → Waiting for Review, releases
    automatically on approval.
  - Android: versionCode 31 committed to the production track with
    `release-play.cjs` (full rollout, notes in 80 languages) → Google
    review. Publishing is managed: after approval someone presses Publish
    in Play Console (the browser's Play Console sign-in had expired).
  - Update screen: only apps from 1.0.10 on ask the server, so it can
    first be used when 1.0.11 ships: once 1.0.11 is live in a store (allow
    about a day), set `MIN_IOS_VERSION` / `MIN_ANDROID_VERSION` to 1.0.11 on
    Render and every 1.0.10 app shows the update screen. Empty = off.
- ✅ 2026-12-08 **1.0.9: store media + polish (live on both).** First store item is now a
  24 s gameplay video of one real ranked match (`store-assets/video/`), and
  every screenshot is a real capture with Play-safe captions. App: glow no
  longer boxed in on iOS, tab screens without the empty band above the tab
  bar, daily prize strip fits. Server (already live for every version):
  matchmaking finds a rival in ~10 s, word meanings warmed up before the
  results screen, computer players' names from around the world. What's New
  in all 78 listings (0c74597). Built locally (iOS build 36, Android 29).
  - iOS: version 1.0.9 with the app preview (poster 00:00:15:29) + 6 iPhone
    6.9" + 6 iPad 13" screenshots on en-US (the other 49 languages inherit),
    What's New in 50 languages, releases automatically on approval. Build 36
    submitted 2026-12-09 06:47 UTC (submission f4358ab9) → Waiting for Review.
  - Android versionCode 29: production track, release notes in 80 languages;
    approved 2026-12-08 16:01 UTC, **published 2026-12-09 06:48 UTC**
    (submission 20). The 6 new phone screenshots (en-US; other languages
    inherit) were published 2026-12-08 (submission 19).
  - Play promo video (2026-12-09): https://www.youtube.com/watch?v=Bfq8Ypffk2M
    (the owner's YouTube upload of `wordwar-play-1080x1920.mp4`) set on en-US
    via the API (other languages inherit); approved and **published
    2026-12-09** (shows on Google Play within about an hour).
  - Support email is support@bonhomieinc.dev everywhere (843965e): Privacy,
    Terms, the server's support and delete-account pages (live now); the
    app's Contact support switches with the next app build.
  - Apple age rating: the new Shared Location and Dating and Relationships
    questions answered No on the 1.0.9 app info (rating stays 4+).
    "Contests" (compete for rankings or rewards) stays None by the owner's
    decision (2026-12-09); answering it would make WordWar 13+ and drop
    Afghanistan and Morocco.
  - China mainland: was selected in availability but never on sale
    (MISSING_GRN: games need a China game licence). Deselected 2026-12-09 on
    the owner's word, so Apple's China Security Assessment and AIGC
    declaration (due 2027-01-31) no longer apply. 174 territories remain
    (Hong Kong, Macau, Taiwan included).
- ✅ 2026-12-07/08 **1.0.8 live on both stores.**
- 2026-12-07 **1.0.8 submitted to both stores**: lighter welcome screen (big
  gameplay preview, PLAY NOW, Apple full width on iOS, Google | Email), the
  intro greets returning players by name and tags the way in they used last
  ("LAST USED"); one Email button that checks the address first (password
  step for an account, sign-up with the address filled in for a new one;
  server `POST /api/auth/email/check`, live 2026-12-07); sign-up offers Apple
  (iOS) and Google; R8 for Android (Play vitals flagged DEX optimization as
  "Bad behavior", fix by Feb 2027). Review notes: welcome → Email → enter
  the email → Continue → password → Sign in. What's New in all 78 listings
  (044bc0b). Built locally.
  - iOS build 35 (34 failed to sign, same cause as 20): Waiting for Review
    since 11:03Z, releases automatically on approval.
  - Android versionCode 28: production track, full rollout, release notes
    in 80 Play languages (`store-assets/localized/release-play.cjs`), in
    Google's review. After approval press **Publish** in Play Console →
    Publishing overview.
- ✅ 2026-11-15: **Updates live on both stores.** iOS 1.0.2 (build 14) released
  ("Ready for Sale"); Play published Android 1.0.1 (7) at full rollout plus the
  title "WordWar: 1v1 Word Game". Existing users get them as normal store
  updates (Play: within ~1 h; App Store: within 24 h).
- ✅ 2026-11-15 AdMob: iOS app **Verified** (app-ads.txt found via the 1.0.1
  Marketing URL) → "Getting ready" (AdMob review). Android verified 2026-11-14.
- ✅ 2026-11-15 Android Google sign-in: added the missing OAuth client for Play's
  real signing key (see Reference). Google applies it within minutes to hours.

- ✅ 2026-11-11: **iOS 1.0.0 released** (build 12, all 17 in-app purchases
  approved) — "Ready for Distribution". Apple says the store page can take up
  to 24 h to appear. Purchases stay unavailable to players until the Paid Apps
  agreement is active (step 3); the free game works fully.
- ✅ 2026-11-12 11:55 UTC: **iOS 1.0.1** (build 13) in App Review — the same
  app with: the Marketing URL https://bonhomieinc.dev (where AdMob looks for
  app-ads.txt on iOS), the new store name **"WordWar: 1v1 Word Game"**
  (was "WordWar Game Live"), the subtitle "Race a live rival to the word" and
  keywords without words already in the name/subtitle. The home-screen name
  stays "WordWar". Release is manual: press "Release this version" when Apple
  approves it. Google Play keeps the title "WordWar" until Google finishes its
  first review; then I'll rename it to match.
- ✅ 2026-11-14: **Both apps are live.** Google Play:
  https://play.google.com/store/apps/details?id=dev.bonhomieinc.wordwar —
  App Store: https://apps.apple.com/us/app/id6832551406 (1.0.1 released; the
  public page switches to the new name within ~24 h).
- ✅ 2026-11-14 AdMob: Android linked and verified (app-ads.txt found through
  the Play website) — AdMob review 2–3 days, then "Limited ad serving" lifts.
  iOS linked to the App Store listing (search the full US App Store URL); its
  app-ads.txt check ("Verify app" in AdMob → WordWar iOS → App settings) works
  once Apple's public data shows 1.0.1 with the Marketing URL.
- ✅ 2026-11-14 Availability: iOS app and all 17 purchases on sale in all 175
  App Store countries (new countries auto-added); Play app in all 177
  countries + rest of world, all 17 products active in all 174 billing
  regions (new regions auto-added).
- ✅ 2026-11-14 AdMob → Privacy & messaging: "WordWar US states" (opt-out of
  sale/sharing, US states with privacy laws) and "WordWar ATT explainer"
  (iOS, neutral wording: "Either choice is fine") published.
- ✅ 2026-11-14 App Store promotional text: "Race a live opponent to the hidden
  word. Fast 1v1 matches, daily challenges and season rewards. Free to play!"
- ✅ (released 2026-11-15) 2026-11-14 08:13 UTC: iOS 1.0.2 (build 14) in App Review. Google consent
  now runs before Apple's tracking prompt so the ATT explainer can show (more
  players allow tracking → better-paying ads). Press Release when approved:
  https://appstoreconnect.apple.com/apps/6832551406/distribution/ios/version/inflight
- ⬜ AdMob → Payments → Settings: **United States tax info is empty** — add it
  (yours to do) or Google can hold/withhold ad payouts.
- ✅ 2026-11-14 AdMob → Privacy & messaging → European regulations: message
  "WordWar EU consent" **published** for both WordWar apps (English; buttons
  Consent / Do not consent / Manage options; privacy policy
  https://wordwar-server-1ujy.onrender.com/legal/privacy; Google's 199 common
  ad partners). Players in the EEA, UK and Switzerland see it on first launch
  (it can take up to an hour to start showing); Settings → "Privacy options"
  reopens it.
- ✅ (published 2026-11-15) 2026-11-14: Android 1.0.1 (Block & leave fix) building → Play production;
  Play title renamed to "WordWar: 1v1 Word Game". Both go to Google review and
  then wait for Publish (managed publishing).
- ✅ 2026-11-12 11:55 UTC: **iOS 1.0.1** (build 13) in App Review — the same
  app with: the Marketing URL https://bonhomieinc.dev (where AdMob looks for
  app-ads.txt on iOS), the new store name **"WordWar: 1v1 Word Game"**
  (was "WordWar Game Live"), the subtitle "Race a live rival to the word" and
  keywords without words already in the name/subtitle. The home-screen name
  stays "WordWar". Release is manual: press "Release this version" when Apple
  approves it. Google Play keeps the title "WordWar" until Google finishes its
  first review; then I'll rename it to match.
- ✅ (published 2026-11-14) 2026-11-14: **Google approved Android 1.0.0 (6)** and the description fix.
  Both wait under Publishing overview → "Changes ready to publish" until you
  press **Publish**:
  https://play.google.com/console/developers/4852878029712266831/app/4974758962474734649/publishing
- ✅ (released 2026-11-14) 2026-11-14: **Apple approved iOS 1.0.1** (new name, Marketing URL) —
  "Pending Developer Release". Press **Release this version**:
  https://appstoreconnect.apple.com/apps/6832551406/distribution/ios/version/inflight
- ✅ 2026-11-14: AdMob iOS app linked to the App Store listing (found by
  searching the full US App Store URL; the store ID and name searches didn't
  find it). app-ads.txt verification fails until 1.0.1 is live, because 1.0.0
  has no Marketing URL; then AdMob → Apps → WordWar iOS → Check for updates.
  Android gets linked after you press Publish on Play.
- ✅ 2026-11-11 07:36 UTC: iOS 1.0.0 resubmitted with build 12 and all 17
  in-app purchases — "Waiting for Review". Apple had paused it at 05:06 UTC
  (Guideline 2.1 "Information Needed", no bug found) and asked for written
  answers plus a screen recording; both are now in App Review Information.
  Build 12 adds: blocking your opponent leaves the match, the Apple button no
  longer spins the Google one, a reinstall starts fresh (practice word,
  signed out). The recording shows everything Apple listed except a
  purchase, which can't work until the Paid Apps agreement is active (step
  3). If Apple asks again, record a short clip of a Shop purchase once the
  agreement shows Active.
- ✅ 2026-11-10 21:57 UTC: iOS 1.0.0 (build 11, production) and all 17 in-app
  purchases in App Review — "Waiting for Review". Build 11 replaced build 10
  (practice round now uses the game keyboard; friendlier no-ad messages).
  Build 9 was rejected (ITMS-91064: the privacy manifest said tracking with
  no tracking domains; fixed in app.config.ts). Release is manual: approval
  publishes nothing.
- ✅ 2026-11-10 22:27 UTC: Android 1.0.0 (6) on the Play **Production** track
  (`eas submit --profile play-production`), sent to Google review
  automatically after the quick checks. The fixed full description is
  approved and waits under "Changes ready to publish". Managed publishing is
  on, so nothing goes live until you press Publish.
- ✅ Google Cloud key-creation policy restored; Play payout bank account
  verified. Apple bank account (UK, GBP) added — "Processing" for up to 24 h.

#### 1. ✅ MongoDB Atlas: password rotated
Done 2026-11-10: the `joe` password was rotated and the new connection
string is on Render (server reconnected, readiness green).

#### 2. ✅ Hosting: paid plan since 2026-12-22, no Redis since 2026-12-28
- ✅ 2026-12-22: `wordwar-server` is on Starter, out of the free pool.
- ✅ 2026-12-28: the server needs only MongoDB (`2b14426`). Until then it
  borrowed the free Redis of another project (`fault`). That was suspended at
  13:17 UTC; at 16:17 someone pressed Play, the server crashed and could not
  restart until the Redis was resumed (back at 16:25). `fault` no longer
  matters to WordWar, and `REDIS_URL` on Render is unused.
- Can go now: both keep-awake pings (`server/src/index.ts` and
  `.github/workflows/keep-awake.yml`). They do no harm.

Before that: 2026-11-29 05:17Z → 2026-12-01 01:24Z Render suspended the whole workspace
("Free Tier Usage Exceeded", ~44 h; AdMob shows the gap). The 750 free hours
a month are shared by every free web service in the workspace; WordWar alone
uses ~24 h a day, and since Dec 1 ambodo-api (~9 h/day) and manendi-api
(~5 h/day) run too, so December's pool empties around **Dec 19–22** and
everything stays down until Jan 1. Moving `wordwar-server` to Starter
(~$7/mo, same URL) takes it out of the free pool and leaves the others well
inside it.

Earlier notes:
You kept Render's free plan. The server pings its own public URL every 10
minutes (`server/src/index.ts`, only when `RENDER_EXTERNAL_URL` is set) so App
Review never hits a 50 s cold start; `.github/workflows/keep-awake.yml` is a
backup (GitHub had not run its schedule yet). ✅ 2026-11-20: `TRUST_PROXY` is now
3. With 1, every player was keyed on Render's internal load-balancer address
(10.x), so all players shared the per-IP rate limits; measured with a
temporary echo endpoint (client, edge, internal LB), spoof-proof at 3.

#### 3. ✅ Tax form → Paid Apps agreement (Active, owner, 2026-12-16)
App Store Connect → Business shows **U.S. Form W-9: Missing Tax Info** (the
account's address is Dallas, TX, so Apple asks for a W-9), the bank account
"Processing", and the Paid Apps Agreement "Pending User Info". Until it is
Active nobody on iPhone can buy coins, Remove Ads or the Pass (all 17
products are approved), even in TestFlight sandbox.

#### 4. ✅ Cloudflare: crawlers can read app-ads.txt
`https://bonhomieinc.dev/app-ads.txt` returns 200 with all three publisher
lines (the "Skip App Ads" rule now also skips Security Level). AdMob checks
it once the apps are live: Android uses the Play listing website
(bonhomieinc.dev); iOS needs the App Store Marketing URL set to
https://bonhomieinc.dev in the next version.

#### 5. ✅ EU Digital Services Act
Trader status is Active for all 27 EU countries (App Store Connect →
Business → Compliance, 2026-11-10).

#### 6. Before you release the approved apps
Approval publishes nothing on either store. Before you press "Release this
version" (App Store Connect) or Publishing overview → Publish (Play):
- ⬜ You make one TestFlight sandbox purchase (needs step 3). The server now
  verifies every purchase with Apple/Google, so this proves the whole path.
- ✅ 2026-11-11 03:41 UTC: server switched to production (NODE_ENV=production,
  verified purchases, CORS limited to the admin panel, metrics token — it's in
  Render → wordwar-server → Environment, TRUST_PROXY=1). Smoke-tested: guest
  sign-in works, receipt-less and fake purchases are refused.

#### 7. ✅ Right after release: link the stores in AdMob (done 2026-11-14/15)
AdMob shows both WordWar apps as "Requires review — Limited ad serving: Add
store to lift limit". AdMob → Apps → Add store can only find the app once its
store page is public (searching `dev.bonhomieinc.wordwar` finds nothing yet).
After linking, AdMob reviews the app (usually a few days), lifts the limit
and starts reading app-ads.txt (already live). I can do the linking.

Optional: the macOS, tvOS and visionOS 1.0 drafts in App Store Connect are
unused (WordWar is iPhone/iPad only). They forced the Apple TV privacy-policy
text I added; they can be deleted from App Store Connect if you prefer.

## In-app products (identical in both stores)

| Product ID | Type | USD | Display name |
|---|---|---|---|
| `dev.bonhomieinc.wordwar.remove_ads` | Non-consumable | 4.99 | Remove Ads |
| `dev.bonhomieinc.wordwar.battlepass.premium` | Consumable | 3.99 | Premium Battle Pass |
| `dev.bonhomieinc.wordwar.bundle.starter` | Consumable | 2.99 | Starter Bundle |
| `dev.bonhomieinc.wordwar.coins.pebble` | Consumable | 0.99 | 100 Coins |
| `dev.bonhomieinc.wordwar.coins.pocket` | Consumable | 4.99 | 550 Coins |
| `dev.bonhomieinc.wordwar.coins.treasure` | Consumable | 9.99 | 1,200 Coins |
| `dev.bonhomieinc.wordwar.coins.vault` | Consumable | 19.99 | 2,700 Coins |
| `dev.bonhomieinc.wordwar.coins.mega` | Consumable | 49.99 | 7,500 Coins |
| `dev.bonhomieinc.wordwar.cosmetic.theme_neon` | Non-consumable | 2.99 | Neon Pulse Theme |
| `dev.bonhomieinc.wordwar.cosmetic.theme_paper` | Non-consumable | 2.99 | Paperback Theme |
| `dev.bonhomieinc.wordwar.cosmetic.theme_obsidian` | Non-consumable | 4.99 | Obsidian Theme |
| `dev.bonhomieinc.wordwar.cosmetic.victory_confetti` | Non-consumable | 3.99 | Confetti Storm |
| `dev.bonhomieinc.wordwar.cosmetic.victory_lightning` | Non-consumable | 7.99 | Lightning |
| `dev.bonhomieinc.wordwar.cosmetic.avatar_fox_01` | Non-consumable | 1.99 | Fox Avatar |
| `dev.bonhomieinc.wordwar.cosmetic.avatar_owl_01` | Non-consumable | 1.99 | Owl Avatar |
| `dev.bonhomieinc.wordwar.cosmetic.nameplate_gold` | Non-consumable | 2.99 | Gold Nameplate |
| `dev.bonhomieinc.wordwar.cosmetic.nameplate_rainbow` | Non-consumable | 5.99 | Spectrum Nameplate |

Both stores already have all 17 (Play: created through the Play Developer API on 2026-11-10; the CSV in `~/Downloads/wordwar-play-listing/` is no longer needed).

## Reference: fingerprints and IDs
- Play app-signing SHA-1 (the key Play actually signs APKs with, read from the
  Play-generated APK on 2026-11-15): `7D:89:17:A4:7B:8E:4A:B9:95:81:97:7C:94:C5:FF:03:38:99:FD:0F`
  (SHA-256 `1B:2D:11:A7:…:90:F8`). Its Android OAuth client "WordWar Android
  (Play signing, current key)" was missing, which is why Google sign-in failed
  on the Play Store app. The older client with `E2:51:54:5E:…:13:4E` is kept;
  the APK also carries a post-quantum v3.2 signer for Android 17+.
- EAS upload-key SHA-1: `E6:14:7A:AC:EF:C7:31:23:FE:A0:99:B3:05:65:CB:13:CF:28:E9:98`
- AdMob app + unit IDs: `mobile/eas.json` → build.production.env
- Android bundles in Downloads: `wordwar-1.0.0-3.aab` (live to testers),
  `wordwar-1.0.0-4.aab` (spare)
