# VED AI Assistant

The chatbot is an independent, opt-in support feature. The public widget and both assistant endpoints remain disabled unless the frontend build flag and server flag are both explicitly enabled.

## Flags and model

- `VITE_VED_AI_ASSISTANT_ENABLED=true` — include and mount the widget in the frontend build.
- `VED_AI_ASSISTANT_ENABLED=true` — enable the assistant API handlers.
- `GROQ_API_KEY` — existing server-only Groq credential. Never add it to a `VITE_` variable.
- `GROQ_CHAT_MODEL` — optional chat-only model; when empty, the handler uses `GROQ_MODEL`, then `openai/gpt-oss-120b`.

The feature is disabled by default. The two enable flags must be coordinated for a controlled release; leaving either unset/false disables the assistant experience or endpoint. No database schema, collection, index, production data, or stored conversation is used.

## Endpoints and privacy

- `POST /api/public/support/assistant` — public support questions, IP limited.
- `POST /api/partner/assistant` — partner-only read-only summaries, protected by the existing session validation and `PARTNER` role middleware, additionally limited per authenticated partner.

The API accepts only `{ "message": "..." }`. It rejects extra identity/context fields. The partner identity is derived from the authenticated request's database-backed session. Account statistics, balances, referral counts, leaderboard position and tracking links are returned directly from server-side allowlisted queries and are never included in Groq requests.

For general support, raw visitor text is never sent to Groq. The server classifies a fixed FAQ topic locally and sends only the topic key, a language label, and server-authored verified answer facts. Sensitive input is redacted and short-circuited. Prompt-injection text is refused locally. No conversation is stored in MongoDB, browser storage, or server logs; the widget keeps its temporary chat state in React memory and clears it when the session/account identity changes. All assistant responses use no-store cache headers.

Groq calls have an 8-second timeout, a bounded server-authored context and a 240-token cap. Missing credentials, quota/network errors, and malformed responses fall back to the local verified FAQ copy.

## Read-only behavior

Partner lead and wallet aggregates are grouped in MongoDB by the authenticated partner identifier and do not project customer identity fields. Campaign links are generated with the same helper as the existing partner campaigns endpoint. Sub-team links are selected by authenticated ownership and formatted with the existing sub-team link builder. The assistant cannot mutate account, campaign, lead, commission, wallet, or withdrawal data and never creates click or tracking records.

The widget is mounted in the public app shell and non-admin partner/public pages, except login/registration/recovery forms. It is not mounted in the Admin panel or the standalone Unlock Success customer registration page.
