# Campaign distribution rollout notes

These two features remain disabled by default. Do not prepare production objects or enable either feature until the release has separate approval.

## Short-link routing

The Node application registers `GET /c/:token` before the API not-found handler and before the production static/SPA fallback. If VED's Nginx server block proxies all application paths to the same VED Node upstream, no Nginx change is required. If that server block proxies only `/api/` and serves `/` from static files, add a VED-only `/c/` location that proxies to the same upstream used by `/api/`, preserving the request host and HTTPS forwarded-proto header. Do not change shared/default server blocks or other project locations. Verify with a known synthetic short link that `/c/<token>` reaches the VED API and returns the expected first-party campaign landing redirect.

Short-link resolution remains enabled for already issued tokens when `VED_SHORT_LINKS_ENABLED=false`; that flag controls generation only. The resolver rejects query-string attribution overrides, loads the stored canonical campaign ID, validates the active partner or owned sub-team link, and redirects to the existing campaign route. LIVE and PAUSED campaigns follow the same public landing availability as long tracking links; the existing campaign/lead endpoints retain their current status rules. The resolver itself creates no click or lead.

## Additive MongoDB preparation

Prepare only these five collections in the selected VED database after target/permission review. The application does not initialize them or their indexes automatically in production or staging. The Campaign model's first-publication state fields are additive fields in existing campaign documents; no new Campaign index is required. No transaction or FCV command is required for these collections.

| Collection | Index name | Key | Options |
| --- | --- | --- | --- |
| `campaignshortlinks` | `campaign_short_token_unique` | `{ token: 1 }` | unique |
| `campaignshortlinks` | `campaign_short_context_unique` | `{ campaignId: 1, partnerId: 1, referralCode: 1, subTeamTrackingId: 1 }` | unique |
| `campaignannouncementevents` | `campaign_email_event_announcement_unique` | `{ announcementKey: 1 }` | unique |
| `campaignannouncementevents` | `campaign_email_event_worker` | `{ state: 1, nextAttemptAt: 1, leaseUntil: 1, createdAt: 1 }` | non-unique |
| `campaignannouncementrecipients` | `campaign_email_recipient_event_partner_unique` | `{ eventId: 1, partnerId: 1 }` | unique |
| `campaignannouncementrecipients` | `campaign_email_recipient_worker` | `{ eventId: 1, state: 1, nextAttemptAt: 1, leaseUntil: 1, createdAt: 1 }` | non-unique |
| `campaignannouncementrecipients` | `campaign_email_unsubscribe_token_unique` | `{ unsubscribeTokenHash: 1 }` | unique, sparse |
| `campaignemailpreferences` | `campaign_email_preference_partner_unique` | `{ partnerId: 1 }` | unique |
| `campaignemaildispatchlocks` | `campaign_email_dispatch_lock_key_unique` | `{ key: 1 }` | unique |

Confirmed by Mongoose model metadata: the event collection is `campaignannouncementevents`. None of the nine schema indexes uses TTL or a partial filter. MongoDB supplies each collection's built-in `_id_` index separately.

Preparation procedure: in the authorized target database, list collections and indexes first; create each missing collection only; create each missing named index with the exact key/options above; if an existing same-name or same-key index has different options, stop for review rather than dropping/replacing it. Re-list and compare every name/key/unique/sparse option with these definitions. The runtime readiness checks are read-only in staging/production and will leave each flag's dependent behavior unavailable until the required objects exist.

## Campaign email controls

There are exactly two notification events: an admin-confirmed one-time combined snapshot of currently LIVE campaigns (`initial-live-campaigns:v1`), and one event for each new campaign's first publication (`first-publication:<campaignId>`). No login, daily/weekly schedule, edit, pause/resume, or historical scan creates an event. The recurring worker is only a queue processor for durable pending events.

The first-publication intent is written with the campaign create/status update. A worker can recover a PENDING intent after restart or a later audit/write failure. Existing campaigns without that marker are never backfilled. New drafts receive a `NEVER_PUBLISHED` marker; direct-live publication while notifications are disabled is marked DISABLED. A prior legacy draft without the marker will not auto-announce because its publication history cannot be safely inferred; create a new draft after rollout if that campaign should qualify.

Before enabling email notifications, verify the current Brevo daily quota and reserve the needed OTP/password-recovery capacity. Configure `VED_BREVO_DAILY_EMAIL_QUOTA`, `VED_CAMPAIGN_EMAIL_TRANSACTIONAL_RESERVE`, `VED_CAMPAIGN_EMAIL_DAILY_LIMIT`, and `VED_CAMPAIGN_EMAIL_MIN_INTERVAL_MS` as strict base-10 integers. Effective campaign sends are capped by `min(campaign daily limit, provider quota - transactional reserve)`; absent/malformed values fail closed, and zero means no campaign dispatch. These controls do not alter the existing Brevo OTP or recovery sender.
