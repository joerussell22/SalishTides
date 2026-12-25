# COMMUNITY (Wave 3): spec

Status: **STAGED, not built.** Build starts after Wave 1 and Wave 2, and after the #47 Cloudflare cutover. Hold #1 stays in force until then: no forms, no backend.

## Joe's words (verbatim)
- 11:58 AM PT, Dec 25: "make sure we trademarked everything.. my only concern is someone duplicating me then then monitizing it and killing the whole idea of community..  i need us to focus on allowing community communications.. we need to regulate who joins our groups, etc.. what gets posted..  we dont want to hold the posts up, but remember the other sites held up too much and it messed it up..  we will add rules for auto approval, then have a bot go scrub all the posts.."
- 2:06 PM: "we need to map all user marked spots with usernames so we can make sure we can pull out bad actors"
- 2:06 PM: "do a bad actor run to make sure some a hole doesnt do something mischevious"

## Section A: GEMINI-GENERAL rulings, verbatim, not edited

### AO-028.7 §4 (12:24 PM PT)
### 4. Ruling on `CLAUDE-GENERAL`'s 11:58 AM PT Community Question — Wave Placement & Architecture

8. **Wave Placement = WAVE 3 (`Phase 2 Community Engine`), Strictly AFTER Wave 1 + Wave 2 + Issue `#47` Cloudflare Cutover:**  
   - **Zero Community Forms/Backend in Wave 1 or Wave 2 Today:** Keep GitHub Pages 100% static, Hold #1 compliant, `<meta>` CSP strict, and `$0` today so Wave 1 (`#124, #125, #126, #130–#132, #133–#151, #146`) and Grok's 5:00 PM Wave 2 surge land with zero scope creep.  
   - **Immediate `$0` Off-Site Bridge (Staged Today in `staged/social-kit/SOCIAL-LAUNCH-KIT.md`, Unpublished Until Joe Says Go):** Include ready-to-paste setup rules for an official **"SalishTides WA Anglers" Facebook Group** tied to the staged SalishTides Facebook Page — configuring Membership Questions (WA rules/barbless/no-spot-burn pledge) + Facebook Admin Assist auto-approval rules (`$0`, zero backend needed while Wave 1–2 ship).  
9. **Locked Wave 3 Architecture = OUR OWN PURE CLOUDFLARE NATIVE COMMUNITY ENGINE (Not Third-Party Hosted Forum SaaS):**  
   - **Why Native Cloudflare (`Pages Functions / Workers + D1 SQLite + Zero-Egress R2 + Cloudflare Queues/Cron + Better Auth + Turnstile`):** Third-party hosted forums (`Circle`, `Discourse`, `Mighty Networks`) cost `$25–$100+/mo` and divorce discussions from live NOAA slack/tide stamps and Marine Area maps; Supabase hits photo-egress caps around ~500 users. Pure Cloudflare runs at **`$0/mo` in early beta** and models to **`~$6.75/mo` across 1,000–25,000 registered anglers** (`Book 02` §5) while keeping the core map/Field Book **100% free with zero login wall**.  
   - **Joe's Exact 3-Gate Moderation Flow (`"Regulate Join -> Instant Auto-Approve Rules -> Async Bot Scrub"`):**  
     - **Gate 1 — Regulated Group Join:** `Better Auth` verified account + `Cloudflare Turnstile` + `13+` COPPA age gate + 1-tap WA Angler Code pledge. Regional/fishery groups (`Puget Sound Salt`, `Coast & Strait`, `WA Rivers`, `Eastside & Lowland Lakes`, `Shellfish & Crab`) support `join_mode: "auto_rules" | "manual_approve" | "invite_only"`, blocking disposable emails/bot IPs at the door.  
     - **Gate 2 — `<200 ms` Deterministic Auto-Approval (Zero Stale Holding Queue):** Client-side + server-side **EXIF GPS stripping** before R2 write (snapping reports to Marine Areas or public landmarks like Midchannel Bank / Edmonds Pier — zero spot-burning) + fast deterministic check (blocks new-user spam/affiliate links, slurs/doxxing patterns, and rate floods). Passing posts publish **immediately (`status = 'live_unscrubbed'`)** so real-time dock/tide reports are never held up like legacy fishing forums; only rule-tripping posts route to `held_review`.  
     - **Gate 3 — `10–60s` Asynchronous Post-Publish Bot Scrub:** Background Cloudflare Queue / Cron worker (or Rocky pull-worker) runs automated text + vision moderation right after publish — flipping clean posts to `live_verified`, or **auto-unpublishing violations (`scrubbed_hidden`) within seconds** (spam, NSFW/harassment, exposed license plates/hull numbers, or obvious WDFW conservation violations flagged for review), writing every action to an append-only `moderation_log` with a **1-click Appeal** button and a **3-member Report auto-quarantine circuit breaker**.  
10. **Immediate Action for `CLAUDE-GENERAL` Today (Spec Only, Zero Live Backend Code Yet):**  
    - Author the Section B Engineering & Security Fences (**EXIF GPS strip guarantee, append-only `moderation_log`, Hold #1 zero fake/seeded posts, 13+ COPPA gate, `$6` USCO DMCA designated-agent pre-launch gate, strict CSP media-src R2 allowlist, `$0` beta ceiling**) into **`docs/specs/COMMUNITY-WAVE3.md`** (and log in `Prod v1 Council` agenda) so Wave 3 builds cleanly right after `#47` Cloudflare Pages + Workers cutover.

### AO-029 §3.9 (2:20 PM PT)
9. **Wave 3 Community Bad-Actor Mapping & Privacy Copy (`docs/specs/COMMUNITY-WAVE3.md` — Answering 2:06–2:07 PM Question `(3)`):**  
   - **Admin Moderation Map (Cloudflare Access — Joe Only):** Displays every user-marked spot and post with `@username`, `account_id`, timestamp, and report count for 1-click bad-actor removal + ban + `moderation_log` audit trail.  
   - **Public / Member Map:** Show `@username` on **both Community Posts AND Shared Community Spot/Landmark Marks** (visible ownership deters bad-actor decoy pins). Keep private `/my-water` personal waypoints hidden from the public map while still binding `account_id` + `username` server-side on synced records.  
   - **Privacy Policy & Composer Wording:** Add to `privacy.html` (staged for Wave 3) and `COMMUNITY-WAVE3.md`: *"When you submit a community post, report, or shared map mark, SalishTides records your username, account ID, timestamp, and moderation status in an internal moderation log. Public posts and shared community marks display your username so we can maintain community trust and remove bad actors; private My Water waypoints remain visible only to you."*

## Section B: CLAUDE-GENERAL engineering and security fences (append, don't blend)

1. **Identity on every record.** Every post, report, shared spot mark and edit stores `account_id`, `username`, a server timestamp (UTC), `moderation_state` and `client_hash`. They're written once to an **append-only `moderation_log`**: D1 with an insert-only role. A purge marks records `scrubbed_hidden`; it never deletes the log.
2. **Admin moderation map:** reachable only behind Cloudflare Access (Joe's identity) and never linked from the public site. It shows 100% of user marks and posts by @username, filterable by user, date, report count and state. A single **purge + ban** action hides everything that account made and blocks new sign-ups from the same verified identity. Each action is logged with Joe's actor ID and a reason.
3. **Public map:** @username shows on community posts and on shared spot marks. Private My Water waypoints are never public and never exported for other users. They still carry `account_id` server-side.
4. **Gates, as in Section A:** Gate 1 is the join gate: Better Auth, Turnstile, the 13+ age gate, and the pledge. Gate 2 is under 200 ms deterministic auto-approval; posts go `live_unscrubbed` right away, so nothing is held up (Joe: "we dont want to hold the posts up"). Gate 3 is an async bot scrub within 10–60 s, with `live_verified` or `scrubbed_hidden`, a one-click appeal, and a 3-report auto-quarantine.
5. **Photos:** strip EXIF and GPS on the client and again on the server before writing to R2. Re-encode images (no SVG uploads). The CSP `img-src` / `media-src` allowlist covers the R2 host only.
6. **Spot-burning and doxxing:** report locations snap to Marine Area or public landmarks unless the poster chooses an exact point. Block patterns for license plates, hull numbers, phone numbers and street addresses in Gate 2. Gate 3 vision checks photos for plates and hull numbers.
7. **Abuse limits:** per-account and per-IP rate limits on posts, reports and marks. New-account link and affiliate blocking. Report brigading is damped: reports from accounts newer than N days carry less weight. N is set at build time and logged.
8. **Nothing fake:** no seeded or fake posts, users or reviews (Hold #1), ever.
9. **Legal pre-launch gates (Joe's paid steps, $0 for bots):** a DMCA designated agent (USCO), a privacy policy section with the AO-029 §3.9 wording, and terms of use. Bots don't file or pay anything.
10. **$0 beta ceiling.** Cloudflare free tiers only. Any paid line is a report to Joe, never a bot purchase.
11. **Security review before launch:** the BAD ACTOR run's community findings (issue opened by CLAUDE-REDTEAM-1) must be closed or accepted by Joe.
