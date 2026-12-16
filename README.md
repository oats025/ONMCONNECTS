# ONMCONNECT

Mining marketplace and investment network. One Bun server, PostgreSQL, a React front end.
The server needs no installed packages; the website is already built into `public/assets`.

## Try it on your computer
With Docker: `docker compose up --build`, open http://localhost:3000.
Without Docker (needs Bun and PostgreSQL): `DATABASE_URL=postgres://... bun server/index.ts`

**Admin access:** set `OWNER_EMAIL` to your address, then register and verify that address. Only that account
can be administrator. Without `OWNER_EMAIL`, you can grant it by command instead:

    docker compose exec app bun server/cli.ts make-admin you@example.com

Tables are created automatically at start. `bun run seed` adds fictional test data for development only; it refuses to run in production, so a live site never contains sample data.

## Put it online
1. Host: any service that runs a Dockerfile and keeps it running (Render, Railway, Fly.io, a VPS).
   Run **one instance**: live chat and rate limits are held in memory.
2. Database: managed PostgreSQL. On Supabase use the *session* connection string.
3. Files: attach a persistent disk at `/data`, or set the S3_* values for a private bucket.
   Without one of these, uploads vanish on redeploy.
4. Copy the settings in `.env.example` into the host. `APP_URL` must be your https address.
5. Email: verify your domain at resend.com and set `RESEND_API_KEY`.
6. Payments: add keys for the methods you have accounts for. Start with each provider's test mode.
7. Turn on automatic database backups.

## What is tested, and what is not
`DATABASE_URL=<EMPTY throwaway database> bun test` (it wipes that database) covers registration,
trial, moderation, search, file access, messaging, expiry, all four payment paths, admin and security.
Payment gateways and email were **simulated**. Before launch, make a real test payment, a renewal and a
cancellation with every gateway you switch on, and check an email arrives.

## Owner admin
1. Set `OWNER_EMAIL`, `ADMIN_PATH` (your secret address) and `ADMIN_SETUP_KEY` on the server.
2. Visit `https://yourdomain.com/<ADMIN_PATH>` and create the owner account. Sign-up then closes for good.
3. Bookmark that address and sign in there. `/admin` and the admin API answer "not found" to everyone else.
- **Analytics:** visitors and page views (cookie-free), money received, new members, top pages and listings.
- **Wallet:** the site holds no money. "Withdraw" asks Stripe to pay your bank (asks for your password).
  Set Stripe payouts to Manual if you want to choose when. DPO Pay and crypto are withdrawn on their own sites;
  you can note those here. A restricted Stripe key needs read access to Balance and write access to Payouts.

## Growth features
- **Invite & earn**: every member has an invite link. When a friend makes their first full payment, the inviter gets 30 free days (max 12 rewards, once per friend).
- **Search-friendly pages**: /minerals/:mineral, /minerals/:mineral/:country, /mines-for-sale/:country, /investments/:country. Server-rendered with JSON-LD; pages with no listings are noindex and left out of the sitemap.
- **Saved-search alerts**: members save a search from any browse page; a daily job emails new matches (needs RESEND_API_KEY). One-tap unsubscribe.
- **Guides and FAQ**: /guides and the home-page FAQ (FAQPage markup). Edit text in shared/guides.ts.

## Equipment and logistics
Two extra sections, `/equipment` (machinery, vehicles, spare parts) and `/logistics` (haulage, freight, customs, warehousing, inspection). They use the same US$50 a month membership as everything else. A sixth account type, "Equipment & Logistics Provider", can publish them; mine owners, suppliers and mining companies can too. Categories and fields are in shared/config.ts.

## Membership bundles
Members can prepay 1, 3, 6 or 12 months: US$50, US$135 (10% off), US$255 (15% off) and US$480 (20% off). Edit `BUNDLES` in shared/config.ts to change them. Bundles are one payment with no automatic renewal, available with Stripe, DPO Pay and crypto; PayPal sells the monthly auto-renewing plan only. The credited months are checked against the amount the provider confirms, so a cheaper payment can never buy a longer bundle.

## Equipment Listing Pack
Sellers without a membership can buy 5 equipment listings for US$30 (each public for 60 days after approval). Change `EQUIPMENT_PACK` in shared/config.ts. It is one payment (Stripe, DPO or crypto; not PayPal) and does not give messaging or buyer contact details, which still need a membership. Members with an active membership publish equipment listings without using credits.

## Light theme and lite mode
Visitors can switch between the dark and a light theme (button in the menu and footer). **Lite mode** (footer) is for slow or expensive connections: no photos until the visitor taps "Load photos", no animations, system fonts instead of the web font. It switches on by itself for visitors whose browser reports a slow connection or data-saver, until they choose otherwise. Choices are remembered per browser.

## Requests, news and languages
- **Requests for quotes** (/requests): members post what they need (minerals, equipment, transport). Details and budget are for active members; sellers, equipment dealers and logistics providers respond, which opens a private conversation. Open for 30 days; limited to 5 posts a day; admins can remove a request.
- **News** (/news): write articles in the admin "news" tab. Published ones get their own page, search markup and a sitemap entry.
- **Languages**: menus and buttons in English, French, Portuguese, Spanish, Arabic (right-to-left) and Chinese. Listings, guides and news stay in their written language.

## More features
- **Currency choice**: visitors view prices in about 30 currencies (indicative; billing is always US$). Update rates in `CURRENCIES` in shared/config.ts now and then.
- **Languages**: menus and buttons in English, French and Portuguese (web/i18n.ts). Listings and guides stay in their written language.
- **Share**: WhatsApp and copy-link buttons on listings; optional WhatsApp chat button (set CONTACT_WHATSAPP).
- **Contact details**: CONTACT_EMAIL, CONTACT_PHONE, CONTACT_WHATSAPP, CONTACT_ADDRESS show in the footer.
- **Featured listings**: sellers press "Feature" and you get a notification and email; you grant it in the admin Listings tab (take payment for it yourself, for example by PayPal).
- **Reviews**: members can review each other only after both have sent messages. Admins can hide a review.
- **Document expiry**: sellers can set an expiry date on a licence or permit; they are reminded 30 days before and the badge is removed after.
- **Two-step sign-in**: Dashboard, Security tab (authenticator app). Turn it on for the admin account. If a phone is lost, run `bun server/cli.ts reset-2fa you@example.com`.
- **Email all members** (admin tab "email") and a **monthly revenue email** to the owner on the 1st.
- **Installable app**: members can add the site to their phone's home screen (needs https).

## Before launch
- Have a qualified lawyer review the Terms and Privacy text (web/copy.ts, also editable in the admin Content tab). The public pages no longer carry a draft banner, so do this before you take payments.
- [ ] Lawyer review of Terms and Privacy (Admin → Content). They are drafts.
- [ ] Confirm which licences apply to a marketplace advertising gold, diamonds and mines in your country.
- [ ] Ask each payment provider whether they accept a mining marketplace.
- [ ] Add your own photograph: Admin → Content → Homepage photograph.
- [ ] Decide your refund policy.
- [ ] Independent security review. Consider virus scanning for uploads.

## Rules built in
- The trial starts when the email is verified, with no card. Trial members have full access.
- Paid months are added after the trial or current period, so paying early loses nothing.
- Payments: PayPal (auto-renews), bank card (Stripe auto-renews; DPO Pay is a prepaid month) and cryptocurrency (prepaid month).
  Admin → Payments shows which are on and what is missing.
- New and edited listings wait for approval. Expired members' listings are hidden (configurable).
- Licence files are visible only to the owner and administrators.
- Staff can read a private conversation only if a participant reported it, and the access is logged.

## Not included
Automated ID/company checks (you review documents by hand), escrow for deals, SMS, other languages,
multiple currencies, two-factor sign-in, and self-service account deletion.

## Layout
`server/` API, billing, jobs, schema · `web/` pages · `shared/config.ts` price, minerals, countries, form fields ·
`tests/` end-to-end tests. After changing `web/`, run `bun install && bun run build`.
