# White Elephant Jam UX

## Purpose

This is the centralized UX document for the platform.

- Capture the intended user experience, interaction model, and visual direction.
- Centralize UX decisions so product, design, and implementation stay aligned.
- Document the host/admin and participant experience for review before implementation.

## Target Audience

- Primary audience: event hosts/admins coordinating a white elephant party across one or more rooms.
- Secondary audience: participants joining in-person, online, or in a hybrid setup.
- Context: groups that already use external A/V tools (Teams/Zoom/Discord/Meet) and want a better event/game coordination layer.

### Target Segments

- Primary segment: workplace and distributed teams running organized exchanges with a clear host/admin.
- Secondary segment: friend and family groups, especially seasonal/holiday events.
- Tertiary segment: clubs and online communities with moderators who manage rooms and participation.

## Market Reality Check (Living E2E Stories)

This section should be updated regularly to keep the product grounded in realistic user behavior across target segments.

### How to Use This Section

- Treat each story as an end-to-end scenario from discovery to post-game wrap-up.
- Update stories when UX decisions change materially (rooms, emcee defaults, observer flow, admin roles, onboarding).
- Note where the current UX creates friction, confusion, or extra work.
- Prefer realistic constraints over idealized behavior (busy hosts, mobile users, mixed technical comfort).

### Story Template (Keep Reusing)

- Segment:
- Who is the host/admin (and are there multiple admins?):
- Why they need White Elephant Jam (what toil already exists):
- Setup path (party creation, rooms, links, admins, emcee settings):
- Invite/join path (host + participants):
- During play (including hybrid coordination pain points):
- What goes wrong (realistic hiccups):
- Recovery behavior:
- If recovery fails (admin override / fallback outcome):
- Post-game outcome:
- Product fit verdict (`strong`, `okay`, `weak`) and why:

### E2E Story: Workplace Hybrid Team (Primary Segment)

- Segment: workplace/distributed team
- Host/admins: one organizer plus one backup admin who can manage rooms and emcee settings
- Why they need White Elephant Jam: they already must coordinate a meeting link, attendance, and game flow across office + remote teammates
- Setup path: organizer creates party, keeps `Remote` room, adds one office room, pastes company-approved meeting link, assigns backup admin, leaves emcee on default, chooses `Office Friendly` sound theme
- Invite/join path: organizer shares party link in chat/calendar; remote users join `Remote`; office users register in the office room; one non-playing admin joins as `Admin Only`
- During play: remote users follow emcee/subtitles; office observer taps gift interactions so remote players can see who is handling gifts
- What goes wrong: one office participant is on mobile and misses a turn cue due to muted phone
- Recovery behavior: room observer marks gift interaction, emcee captions still show turn prompt, backup admin nudges via memo/chat, and the in-office group can help identify the intended action (optionally via quick group vote/confirmation)
- If recovery fails (admin override / fallback outcome): backup admin uses operator controls to pause the turn briefly, confirm the player's intended action, or apply a documented host/admin override with an audit note
- Post-game outcome: game completes with manageable chaos and less host narration burden
- Product fit verdict: `strong` because the tool replaces unavoidable hybrid coordination toil

### E2E Story: Family/Friends Online-Only Party (Secondary Segment)

- Segment: friends/family seasonal event
- Host/admins: one host, no backup admin
- Why they need White Elephant Jam: they need a simple way to organize turns and keep the event fun in a remote-only call
- Setup path: host creates party, uses only `Remote`, pastes Zoom/Meet/Discord link, picks `Warm Party` theme, switches emcee preset to `Family Friendly`
- Invite/join path: host drops join link in group text; some users join on mobile and skip advanced settings
- During play: emcee voice is fun for some people; one participant switches to `text_bleeps` / subtitles-only because they dislike talking audio
- What goes wrong: an older family member joins late on mobile, lands in the room, but is unsure how to find the current turn action
- Recovery behavior: host/admin guides them using the same participant UI everyone sees (room view + highlighted next action); emcee captions and large action buttons reinforce what to do next
- If recovery fails (admin override / fallback outcome): host temporarily switches to operator/admin flow to apply a manual action or pause while the group talks them through it
- Post-game outcome: people remember the reveal moments more than the setup
- Product fit verdict: `okay` to `strong` if onboarding stays simple and defaults are forgiving

### E2E Story: Community / Club Moderator-Run Hybrid Event (Tertiary Segment)

- Segment: community or club with moderators (for example: church groups, neighborhood associations, alumni groups, hobby clubs, gaming communities)
- Host/admins: multiple admins/moderators, some playing and one non-playing operator
- Why they need White Elephant Jam: they need moderator tooling, room coordination, and a consistent game layer across mixed attendance
- Setup path: primary admin creates party, adds multiple in-person rooms plus `Remote`, assigns room admins/observers, tunes emcee to `Snarky Robot`, tests lines in the `dev room`
- Invite/join path: participants self-select rooms; moderators correct room assignments as needed
- During play: observers use Quick Mode for gift handling signals; operator uses Admin Console to monitor state and trigger emcee cues if needed; one room may optionally point a camera at the physical gift pile for extra context
- What goes wrong: one room observer forgets to report interactions for a few minutes
- Recovery behavior: system still works (core game state remains authoritative); interaction presence resumes without breaking flow; the optional gift-pile camera still gives remote participants some visual context
- If recovery fails (admin override / fallback outcome): operator can pause briefly, ask for a verbal recap, and resume with a simplified interaction-only mode (no detailed observer updates)
- Post-game outcome: moderators value the operator tools and reduced chaos in large mixed groups
- Product fit verdict: `strong` if multi-admin/operator workflows remain reliable and low-friction

## Product Scope

- One unified room UX where each event can have multiple physical rooms as well as individual remote participants.
- Primary target scenarios are online-only and hybrid parties.
- In-person-only parties may be technically possible, but are not the primary product fit and should be deprioritized in UX complexity.
- The party/event owns one primary external online meeting link (Teams/Zoom/Discord/etc.).
- Participants can pre-register per room.
- This document also covers the white elephant play experience (not only room/admin setup UX).
- Built-in audio/video transport is out of scope.

## First Impressions (Landing Page)

The landing page should communicate one thing immediately: hosts can run a white elephant party with controlled chaos.

### Core Message

- White Elephant Jam is a coordination and game layer, not an A/V platform.
- It works with existing call tools (Teams/Zoom/Discord/Meet).
- It supports online-only and hybrid setups in one product, with a unified room model.

### Primary Goals of the Landing Page

- Reassure hosts that setup will be manageable.
- Help participants quickly understand how to join.
- Appeal to non-hosts so they can recognize the product and ask their organizer/host to use it.
- Show flexibility without making the product feel complex.

### Hero Requirements

- Clear value proposition headline (host-first).
- Short supporting copy explaining external A/V support.
- Primary CTA: `Create a Party`
- Secondary CTA: `Join a Party`
- Tertiary participant-oriented prompt (example): `Ask your organizer to use White Elephant Jam`
- Optional capability hints: `Remote-friendly`, `Multi-room coordination`, `Host controls`

### Functional Landing Page Sections

- Hero (headline, subhead, CTAs)
- "How it works" (3 steps: create party, add rooms/link, invite and play)
- Setup modes (online-only / hybrid as primary examples; in-person-only deprioritized)
- Host features (rooms, memo, registrations, admin controls)
- Participant experience (find room, join online, follow instructions)
- Clear note that A/V is handled by external tools

### Recommended Front Page Wireframe (v1)

- The front page should feel like a host-facing game board for a social event, not a generic SaaS marketing page.
- The page should be legible in this order:
  - what the product is
  - who it is for
  - how the party works
  - why hybrid/remote coordination is hard
  - why this product is specifically useful

### 1) Hero: "Run the Party Without Losing the Room"

- Headline should be concrete and host-oriented.
- Recommended headline direction:
  - `Run a white elephant party without losing the room.`
- Supporting copy direction:
  - `White Elephant Jam keeps turns, rooms, gifts, and recovery clear for remote and hybrid parties. Use the call tools you already have.`
- Primary CTA: `Create a Party`
- Secondary CTA: `Join a Party`
- Tertiary line can be participant-oriented:
  - `Already invited? Jump into your room.`
- Avoid a generic illustration here; the hero visual should look like the product in motion.
- Recommended hero visual composition:
  - a large current-turn panel (`Santa's turn`)
  - a visible numbered gift pile
  - a room indicator (`Remote`, `Conference Room A`, etc.)
  - a small activity log (`Jordan is holding Gift 4`)
  - a host/recovery control (`Pause and Recover`)
- The hero should immediately signal:
  - this is about live party coordination
  - this works across rooms and remote participants
  - the product has an actual game-state UI, not just static event setup

### 2) Party Shapes Section

- Show the product through recognizable real-world party setups, not abstract "use cases"
- Recommended cards or panels:
  - `Online-Only Party`
  - `Hybrid Office Exchange`
  - `Community / Club Event`
- Each card should describe:
  - who is present
  - what the coordination challenge is
  - how White Elephant Jam helps
- This section should make hybrid support feel concrete, not aspirational

### 3) How It Works: Host Flow

- Use a short 3-step or 4-step host flow
- Recommended structure:
  - `Create the party`
  - `Set up rooms and the gift pile`
  - `Share the link and start the game`
  - `Keep things moving if someone gets lost`
- The last step matters; it distinguishes the product from simpler event tools
- Each step should reference a real object in the system (rooms, gift pool, party link, turn controls)

### 4) Why This Exists / Product-Specific Tension Section

- This section should explain the awkwardness of real white elephant coordination
- Recommended framing:
  - remote players cannot tell what the room is doing
  - hosts end up narrating everything
  - late joins and reconnects create confusion
  - hybrid parties break down when turn state is unclear
- Then show the product-specific answer:
  - room-aware rosters
  - numbered gift tracking
  - interaction visibility
  - pause/recovery controls
- This should replace a generic "features" section

### 5) What Hosts Actually Get

- Present these as concrete tools, not benefit-flavored marketing bullets
- Recommended modules:
  - party and room setup
  - one shared meeting-link layer
  - gift pool and numbering
  - turn control and rules visibility
  - admin/recovery tools
  - optional emcee/sound layer
- Visual treatment can resemble instrument panels or game modules rather than feature cards

### 6) What Players Actually See

- Show the participant-facing side explicitly
- Recommended items:
  - current turn and legal actions
  - gift grid with clear states
  - recent activity / recap
  - room context and memo
  - easy rejoin path
- This reassures hosts that guests will not be dropped into a confusing wall of controls

### 7) Demo / Try-It Section

- Do not make this the whole homepage identity
- Position it as:
  - `See a party in motion`
  - or `Try a scripted demo`
- Keep the explanation honest:
  - some demos are interactive
  - some showcases run automatically
- Avoid presenting demo mode as "AI magic"

### 8) Final CTA / Confidence Close

- End with the host job again, not a vague aspirational statement
- Recommended closing direction:
  - `Start the party with the call tools you already use.`
- CTAs:
  - `Create a Party`
  - `Join a Party`

### Front Page Visual Direction Notes

- Use real product states or stylized product scenes instead of abstract blobs or fake-generated imagery
- Reuse recurring visual objects:
  - numbered gifts
  - turn banners
  - room chips
  - activity log snippets
  - admin/recovery controls
- The front page should have a little theatricality, but the information hierarchy must stay obvious
- It should feel closer to a game-show control board or party dashboard than a polished B2B AI landing page

### Front Page Copy Notes

- Copy should sound like a host talking to another host
- Prefer lines like:
  - `Keep the game moving.`
  - `Know whose turn it is.`
  - `Let remote players see what the room is doing.`
  - `Recover fast when somebody gets lost.`
- Avoid generic startup language that could apply to any product category

## Tone & Visual Direction

- Target tone: party-forward and playful, with host-grade clarity.
- Visual goal: "Jackbox energy" with controlled information hierarchy.
- Experience goal: preserve white elephant unpredictability and surprise while keeping the interface understandable.

### Balance Rule

- High energy for moments (landing, lobby, reveals, celebrations)
- Low friction for decisions (setup, forms, admin tasks)
- Controlled chaos in gameplay presentation, controlled clarity in navigation and controls

### Jackbox-Inspired Elements We Want

- Bold typography and strong color themes
- Playful motion and personality in copy
- Large obvious calls to action
- Distinct room identity (names, location labels, memo, and visual cues)

### Sound Design Inspiration (Jackbox-Inspired, Product-Specific)

- The "Jam" in White Elephant Jam should signal an inclusive, sound-oriented experience layer.
- Sound should feel performative and social (stingers, emcee cues, transitions), not just notification beeps.
- Use recurring audio motifs so players learn the meaning of sounds (turn start, reveal, steal, resolution).
- Preserve host control and participant comfort via clear toggles and context-aware defaults.

### What "Keep Controlled" Means

- One primary action per screen
- Predictable placement for core controls (rooms, memo, join link, save actions)
- Minimal simultaneous motion in admin/setup screens
- Calmer backgrounds around forms and settings
- Celebrate major moments, keep routine edits visually quiet
- No surprise autoplay behavior; use context-aware sound defaults

### Anti-Slop Design Guardrails

- The product must not look like a generic AI-generated startup site or template.
- The design should feel authored, specific, and product-native rather than statistically average.
- Every major screen should make at least one product-specific design decision that would not make sense on a generic SaaS landing page.
- The interface should feel like a party control room / game-show surface, not an "AI productivity assistant."

### What To Avoid

- Default "AI startup" styling: purple/indigo gradients, glassmorphism, pill-heavy controls, soft shadow cards everywhere, and generic 3-column feature grids
- Visually polished but emotionally blank layouts with no strong point of view
- Generic landing page structure that could belong to any SaaS product without product-specific sections or states
- Overuse of decorative motion, blobs, sparkles, "magic" visuals, or fake-sophisticated generated illustrations
- Chatbot-style interaction patterns in places where the product should instead use explicit game controls, boards, actions, and stateful UI
- Copy that sounds mass-generated, padded, or interchangeable with any startup marketing site

### Positive Design Signals

- Strong typography choices and a distinct visual lane
- Memorable, concrete gameplay objects (gift numbers, turn states, action buttons, room identity)
- Product-specific layouts that center the social tension and coordination of white elephant play
- Clear information hierarchy before decorative flourish
- Tasteful restraint: fewer, bolder decisions instead of many safe ones

### Landing Page Anti-Slop Requirements

- Lead with the real product job: helping hosts run a white elephant party without losing the room
- Show hybrid and remote coordination immediately, not buried as a feature bullet later
- Prefer concrete product moments over generic feature cards
- Use real product states/screens or product-native artwork, not abstract AI-looking visual filler
- Include at least one landing-page section that would only make sense for White Elephant Jam (for example: room observer behavior, gift handling visibility, recovery/admin intervention, or demo mode examples)

### Copy Guardrails

- Favor concrete nouns and game-language over generic hype language
- Prefer terms like `gift pile`, `turn order`, `steal limit`, `room observer`, and `demo mode`
- Avoid padded marketing language such as `transform`, `elevate`, `revolutionary`, `intelligent`, `delightful`, and `seamless` unless a sentence truly earns it
- Let copy sound like a host, game organizer, or participant helper, not a generic AI or SaaS brand voice
- Wit is welcome, but should come from product context rather than random quirkiness

### Product UI Character Rule

- Core gameplay state should be understandable in roughly two seconds:
  - whose turn it is
  - which actions are legal
  - what just happened
  - what happens next
- Gifts should feel like game objects, not database cards
- Lobby, active turn, steal resolution, pause/recovery, and results should each have distinct emotional energy
- Admin/recovery surfaces should feel calm, trustworthy, and procedural rather than flashy

### Motion Rule

- Use motion to emphasize reveals, steals, turn handoff, pause/resume, and endgame moments
- Avoid ambient floatiness or unnecessary hover theatrics in ordinary setup/admin flows
- Favor short, punchy transitions over constant animation
- If motion can be removed without losing meaning, that is usually a good sign

## Product Decisions

- Rooms are first-class objects under an event.
- New parties get a special default room named `Remote`.
- Parties may have multiple admins (not just a single host).
- A room may have an admin-managed memo area.
- Rooms may also have multiple admins.
- Rooms may designate a leader/observer to represent or report in-room activity for remote participants.
- The party/event has one primary external meeting link.
- Participants pre-register for room attendance mode (`in_person` or `online`) with one active room registration per party.
- `Remote` is a system room and is non-deletable.
- Sound theme is configured at the event level (shared across rooms for a unified vibe).

## Non-Goals

- No camera, microphone, screen share, recording, or device management.
- No speaker attribution or A/V moderation.
- No in-app voice channels.

## Core Objects

### `Event`
- Owns many rooms.
- `primary_online_meeting_url` (optional)
- `primary_online_meeting_label` (optional, default from URL domain)
- `remote_room_enabled` (system-managed; effectively always `true`)
- `starts_at` (optional; used for reminders, party-time displays, and projected end time)
- `estimated_party_duration_minutes` (optional)

### `EventAdmin` (Optional Collection)
- `event_id`
- `user_id`
- `role` (`owner` or `admin`)

### `Room`
- `name`
- `slug`
- `in_person_location` (optional)
- `is_remote_room` (default `false`; `true` for special `Remote` room)
- `online_join_enabled` (default `true` on `Remote`, `false` otherwise; controls whether this room surfaces the shared event meeting link)
- `admin_memo` (rich text/markdown)
- `speaker_takeover_enabled` (default `true` on `Remote`, `false` otherwise)
- `speaker_rep_user_id` (optional; only one active representative per room)
- `is_active`
- `sort_order`

### `RoomAdmin`
- `room_id`
- `user_id`
- `role` (`owner` or `admin`)

### `RoomObserver` (Optional Role)
- `room_id`
- `user_id`
- `mode` (`leader` or `observer`)
- Can signal which gift an in-person turn-taker is looking at or holding

### `RoomRegistration`
- `room_id`
- `user_id`
- `attendance_mode` (`in_person` or `online`)
- `status` (`registered`, `canceled`)
- `notes` (optional)

## Room Modes (Configuration, Not Separate UX)

- `online_only`: `Remote` room active with online join enabled; no in-person rooms required.
- `hybrid`: `Remote` room active plus one or more in-person rooms.

The page layout and controls remain the same across all modes.

## UX Flows

### 1) Event Page (Room Directory)
- Show all active rooms in configured order.
- Show party time estimate when available (for example, estimated duration and projected end time).
- Each room card shows:
  - Room name
  - Online join availability (`Join Online` when room has online join enabled and party link exists)
  - Registration counts (`in_person`, `online`)
- Admin actions on the room list:
  - Create room
  - Reorder rooms
  - Archive/unarchive room

### 2) Room Detail Page
- Header:
  - Room name
  - Location
  - Primary CTA: `Join Online` (shown only when `online_join_enabled` is on and party link exists)
- Memo area:
  - Admin-editable, everyone-readable
  - Supports agenda, instructions, fallback contacts, schedule notes
  - Render last updated timestamp and editor name
- Registration panel:
  - Register as `In Person` or `Online`
  - Show current attendee list/counts
  - Allow moving to another room (updates registration instead of multi-room registration)
- Admin controls:
  - Edit room metadata
  - Toggle online join for this room
  - Edit memo
  - Assign/clear speaker representative

### 3) Registration Flow
- User picks room and attendance mode.
- If already registered for another room, prompt to move registration instead of allowing multi-room registration.
- Conflict checks:
  - If same timeslot overlap policy disallows double-booking, block with clear message.
- Capacity/waitlist handling is intentionally out of scope (the tool does not enforce party size limits).
- Consider a lightweight party time estimate instead (for example, projected duration/end time shown on the event page).

## White Elephant Experience

This document covers the actual play experience as well as setup/admin UX.

## Gameplay Rules & Variant Configuration (Must Be Explicit Before State Machine Work)

The product needs a defined default ruleset and a bounded set of configurable variants so gameplay state and UX copy remain deterministic.

### Default Ruleset (Recommended v1)

- Gifts are added to a shared party gift pool before gameplay starts.
- Each gift has a stable visible identifier/number used in UI and verbal coordination.
- Turn order is predetermined before the first turn (host can randomize and lock).
- On a player's turn, they may choose from the currently legal actions presented by the UI (for example: open a new gift or steal an eligible opened gift).
- If a player steals a gift, the affected player immediately gets a recovery turn with only legal follow-up actions.
- A gift becomes temporarily ineligible if the same turn would immediately reverse the previous steal (no instant ping-pong).
- The game ends when all players have completed the configured turn sequence and any required final-turn/final-steal resolution is complete.
- Manual admin overrides must record an audit note and visibly mark the affected turn in the timeline/log.

### Rules Configuration (Host/Admin UX)

- Show a `Game Rules` panel in setup and in Admin Console (read-only once the game starts unless admin confirms a mid-game rules change).
- Host should see presets first (simple) and advanced toggles second (progressive disclosure).
- Each rule change should update a short "How this party works" summary shown to participants.

### Rules (Define These Explicitly, With v1 Defaults)

These cannot remain placeholders for implementation. The product can expose them as configurable toggles later, but v1 needs a locked default for each.

- `turn_order_mode`
  - v1 default: `random` (host can reroll before game start; manual order is optional admin feature)
- `gift_pool_mode`
  - v1 default: `numbered_hidden`
- `max_steals_per_gift`
  - v1 default: `3`
- `max_steals_per_turn`
  - v1 default: `1`
- `allow_immediate_reverse_steal`
  - v1 default: `false`
- `endgame_mode`
  - v1 default: `standard_final_turn` (participant-facing explanation required)
- `late_join_policy`
  - v1 default: `observe_only` after game start, `play_if_not_started` before start
- `absent_player_policy`
  - v1 default: `pause_and_recover`, with admin fallback to `admin_decides`

### Minimum Rules Toggles to Expose (If Configurable in UI)

- `turn_order_mode` (`random`, `manual`)
- `gift_pool_mode` (`numbered_hidden`, `named_visible`)
- `max_steals_per_gift` (integer)
- `max_steals_per_turn` (integer or `unlimited`)
- `allow_immediate_reverse_steal` (`false` default recommended)
- `endgame_mode` (for example: `standard_final_turn`, `host_selects_finale`)
- `late_join_policy` (`observe_only`, `play_if_not_started`, `admin_assign`)
- `absent_player_policy` (`pause_and_recover`, `delegate_choice`, `admin_decides`)
- Add a short participant-facing description for each non-obvious toggle (especially endgame and late-join behavior).

### Rules UX Requirements

- Rules must be viewable from Play View (participants should not need Admin Console access to know the rules).
- Mid-game rules edits require a confirmation modal with visible participant-facing announcement text.
- The active rules summary should be available in the pause/recovery state to reduce arguments/confusion.

## Gift Setup & Management UX (Missing Upstream Flow)

Gift interaction/presence is only useful if gift setup, numbering, and reveal behaviors are clearly defined.

### Gift Pool Setup (Pre-Game)

- Add a `Gift Pool` setup step in party creation/checklist (or Admin Console preflight).
- Support manual gift entry and optional link import.
- Each gift gets:
  - `gift_id` (system)
  - display number/label (human-readable, stable in UI)
  - optional title/description
  - optional image/link
  - source type (`irl`, `remote_link`, `admin_placeholder`)
  - status (`unopened`, `opened`, `removed`, `flagged`)
- Use participant-facing UI copy like `Needs Attention` for `flagged` state; avoid leaking internal status names directly into the UI.
- Hosts/admins can reorder/renumber before game start, but numbering should lock once gameplay begins unless an admin confirms a disruptive renumber action.

### Gift Entry Paths

- `Quick add` (number only / placeholder) for fast setup.
- `Manual add` (title, optional description/image/link).
- `Link import` (paste retail URL; scraper/extraction attempts autofill, user reviews before save).
- `Bulk placeholder add` (for in-person piles when only count is known at setup time).

### Gift Reveal UX

- Before a gift is opened, participants primarily see the gift number/placeholder (unless the chosen ruleset allows visible metadata).
- On open, reveal animation/state should transition the gift to `opened` and expose any available metadata.
- If no metadata exists (common for IRL gifts), the reveal UX should still work cleanly with number + status + optional participant-entered note.

### Gift Setup Edge Cases

- Duplicate gift numbers detected before game start should block start with one-tap fix options.
- Missing metadata should not block play.
- Imported link extraction failure should fall back to manual entry without losing pasted URL.
- Mid-game gift correction (wrong number, wrong label) should require admin confirmation and produce an audit entry.

### Participant Responsibilities (Optional/Guided)

- If participants are expected to pre-register gifts, show a lightweight guided flow with defaults and "skip details" options.
- If IRL details are missing, prompt the participant who brought the gift (when known) after reveal rather than during turn pressure.

### Experience Goals

- Preserve fun unpredictability, reveals, and social tension ("controlled chaos").
- Keep state legible so players always know whose turn it is and what happens next.
- Let hosts tune tone/personality without breaking flow.

### Gameplay Presentation Principles

- Big, readable turn-state and next-action cues
- High-energy reveal moments (gift opens, steals, swaps, results)
- Short, punchy transitions instead of constant animation
- Clear recovery states if someone joins late or loses context

### Recovery & Admin Intervention (Inspired by Board-Game Platforms, But More Social)

- Recovery should be explicit and common, not treated as a rare exception.
- Prefer helping the player recover over auto-skipping their turn.
- Do not auto-skip turns by default; skipping should be an explicit admin/operator fallback policy.
- Make recovery visible to the group so everyone understands what is happening.

### Recovery Ladder (Recommended)

- `Self-recovery`: player reorients using highlighted current action, captions, and room/play-state cues
- `Group-assisted recovery`: nearby teammates/room participants help identify the intended action (optionally with quick confirmation/vote UX in hybrid office settings)
- `Admin-assisted recovery`: host/admin/operator pauses briefly, guides the player, or replays the prompt
- `Admin override fallback`: admin applies a documented manual action to keep the game moving
- `Unrecoverable fallback`: if the player is fully unavailable, apply a configured policy (for example: temporary pause, delegate choice, or host-decides) and log the intervention

### Recovery UX Requirements

- Clear "current turn" focus and next-action prompts
- "Replay prompt" / "Repeat emcee line" action
- Admin/operator pause + resume controls
- Audit trail for manual overrides and unrecoverable fallbacks
- Optional team/group confirmation flow for hybrid in-room assistance

### IRL Gift Handling (Hybrid Support)

- Hybrid rooms need a way to communicate physical gift interactions to remote players.
- The default interaction should be lightweight signaling, not heavy observer data entry.
- A room leader/observer should primarily signal attention/handling state for the in-person turn-taker.
- Remote participants should also show visible "interaction presence" when they inspect/select gifts in-app.
- If IRL gift details/descriptions are captured, the onus is on the participant adding/registering that IRL gift to enter them.
- Observers should not be expected to type descriptions during normal play.

### Gift Interaction UX (Desktop + Mobile)

- Design principle: interaction state is the feature, not the cursor.
- Show who is interacting with which gift for both in-person and remote participants.
- Use the same event model across devices; desktop may show cursor-like flair, mobile should not depend on cursor concepts.

### Quick Mode (Default)

- Intended for low friction and fast reporting.
- Observer input is gesture-first:
  - hover / touch = `looking_at`
  - hold / press-and-hold = `holding`
- No typing or descriptor entry required for observers.

### Desktop Interaction Behavior

- Hovering a gift can create a soft "attention" signal (ephemeral visual hint).
- Click-and-hold on a gift can indicate "holding" while active.
- Cursor movement is optional visual flair; it should not be required to communicate state.

### Mobile Interaction Behavior

- No cursor assumptions.
- Tap a gift indicates `looking_at`.
- Press-and-hold indicates `holding` for a short-lived interaction state.
- Show visible status chips (for example, `Priya is inspecting Gift 4`) instead of cursor pointers.

### Interaction Presence Display (Shared for All Users)

- Gift tiles should show lightweight interaction chips/badges such as:
  - `Alex is inspecting`
  - `Sam is holding this`
  - `Jordan is looking at this`
- This applies to:
  - remote player interactions in-app
  - observer-reported in-person interactions
- Presence signals should decay/clear automatically when stale.

### Suggested Gift Interaction Events (Shared Model)

- `gift_interaction_started`
- `gift_interaction_ended`
- `interaction_state` (`looking_at`, `holding`)
- `actor_type` (`remote_player`, `room_observer`, `room_rep`)
- `actor_name`
- `gift_id`

### Observer/Leader UX Responsibilities (Hybrid Rooms)

- Act as the "eyes and ears" for remote players when the physical room view is incomplete
- Primarily report interaction state (who is looking at/holding what) with hover/touch and hold gestures
- Confirm which physical gift the turn-taker is focused on when unclear
- Avoid typing during normal gameplay; keep observer load minimal
- Optionally trigger room-appropriate emcee/sound cues if designated as representative

## Concrete Gameplay Flow (Play View)

The UX needs explicit state-by-state behavior so implementation can build a deterministic state machine and participants always know what to do.

### Play States (Top-Level)

- `pre_game_lobby`
- `rules_review`
- `turn_active`
- `steal_resolution`
- `turn_pause_recovery`
- `endgame_resolution`
- `results_summary`

### 1) Pre-Game Lobby

- Show party title, room, participant roster, registration state, and readiness indicators.
- Show active rules summary and gift pool readiness (`X gifts ready`, `Y placeholders`).
- Admin actions:
  - randomize/lock turn order
  - edit rules
  - edit gift pool
  - start game
- Non-admin participants should see a clear "Waiting for host to start" state and what they can still do (set sound mode, verify room, view rules).
- Late arrivals before start should land here and be guided through name/room registration quickly.

### 2) Rules Review (Optional but Recommended)

- Short participant-visible panel/modal shown immediately before turn 1:
  - turn order summary
  - key rule toggles (steal limits, endgame rule)
  - absent-player fallback policy
- Admin can skip if unchanged and everyone already acknowledged.
- Useful for hybrid events to reduce verbal re-explaining.

### 3) Active Turn UX (`turn_active`)

- Large current-player header and explicit next action prompt.
- Only legal actions appear as primary buttons; illegal actions are hidden or clearly disabled with a reason.
- Gift grid/list shows state badges (`unopened`, `opened`, interaction presence).
- Turn timeline panel (compact) shows the last few actions so reconnecting users can catch up.
- If emcee is enabled, captions/subtitles should mirror the same action prompt text.

### 4) Steal Resolution UX (`steal_resolution`)

- When a steal occurs, visually anchor on:
  - who stole what
  - which player is now acting next
  - what options are legal for that player
- Prevent ambiguous "double active player" presentation.
- Show temporary rule guardrails (for example, if an immediate reverse steal is disallowed, explain why in-line).
- Admin override actions remain secondary and visually distinct from participant actions.

### 5) Pause and Recovery UX (`turn_pause_recovery`)

- Triggered by explicit admin pause, reconnect interruption, or recovery workflow.
- Show a visible banner to all participants (`Game paused`, reason, who paused it).
- Recovery panel should include:
  - current player
  - last committed action
  - pending decision (if any)
  - replay prompt / repeat emcee line
  - rules summary shortcut
- Resume requires a clear transition announcement to avoid silent restarts.

### 6) Endgame Resolution

- Endgame state should be visually distinct from normal turns.
- Show participant-facing explanation of what final actions remain and why (rules-driven).
- Admins need an explicit fallback if the final player is absent or confused.
- The UI must prevent accidental "finish game" clicks while unresolved final actions remain.

### 7) Results Summary

- Show final gift ownership map and notable events (optional lightweight highlights: steals, longest chain, etc.).
- Show any admin overrides/interventions in a non-accusatory audit summary.
- Offer simple export/share options when available (text summary, results snapshot).
- Provide a clear post-game path: restart new party, archive party, or return to event page.

## Interaction Model (Play View vs Admin Console)

- All users, including admins, use the same `Play View` while participating.
- Admin capabilities live in a separate `Admin Console`.
- Admin access is role-based and additive, not a different participant identity.
- Some admins may be non-playing operators managing the party for others.

### Play View (Shared UX)

- Same core experience for participants and admins
- Join room, view memo, use `Join Online`, register attendance mode
- Gameplay interactions and party-state updates
- Shared gift interaction presence (who is inspecting/handling which gift)
- Minimal admin shortcuts only (optional)
- Admins who are not playing may skip `Play View` entirely.

### Admin Console (Secondary Control Surface)

- Separate route or panel (for example, `/admin` or an admin drawer)
- Party-level controls: primary meeting link, party settings, estimated party duration
- Room-level controls: create/reorder/archive rooms, room memo, online toggle
- Sound controls: event theme settings, assign/clear room speaker representative
- Registration and coordination management
- Operator workflow for non-playing admins (monitor state, trigger emcee events, resolve issues)

### Mode Switching Principles

- Default admins into `Play View` when they join as participants.
- Allow `Join as Operator` / `Admin Only` for admins who do not plan to play.
- Admin entry point is visible but secondary (`Admin` button/tab).
- Clear mode indicator while in console (`You are in Admin Console`).
- One-click return to play (`Back to Play`).

## Identity, Join, Rejoin, and Invite UX

Role and registration models are defined, but the user identity and session flows must be explicit to avoid duplicate-user confusion during live play.

### Identity Model (v1 Recommendation)

- Support guest participation with display-name-first onboarding (lowest friction).
- Optional account sign-in can exist, but should not be required for joining a party.
- Party membership and permissions should bind to a stable participant session identifier, not only display name text.

### Join Flow (Participant)

- Entry from shared party link should land on a short join screen:
  - display name
  - room selection (or confirm preselected room)
  - attendance mode
  - optional "I am joining as observer/room helper" when role links permit it
- If the user already has an active session on this device, offer `Rejoin as <name>` before showing a blank form.
- Show a plain-language explanation if joining is blocked by policy (for example, game already started and late joins are observers only).
- If late-join policy blocks play participation, allow an `Observer Request` path:
  - user requests observer access (with optional short note)
  - admins/operators see a lightweight approval queue/banner
  - admin can approve as `observer`/`room helper` without requiring a full admin invite flow

### Admin Invite / Access Flow

- Admin links should be distinct from participant links (or require an additional confirmation/auth step).
- Admin invitation UX should include:
  - invite by link and/or user selection
  - role scope (`event admin`, `room admin`, `observer/operator`)
  - room scope where applicable
- Promotions/demotions/removals should require confirmation and generate audit entries.
- The UI should clearly show current admin scope to avoid accidental room-vs-event edits.

### Duplicate Name Handling

- Duplicate display names should trigger a non-blocking disambiguation flow before joining:
  - suggest suffixes (for example, `Alex K.`, `Alex (Remote)`)
  - or require a short custom suffix
- In Play View, preserve readable disambiguation consistently (roster, interaction chips, turn banners, audit log).

### Rejoin / Reclaim Flow

- On refresh or device change, users should be able to reclaim their active participant identity with a short confirmation flow.
- If the prior session is still connected, prompt whether to transfer control to the new device.
- Rejoin should restore:
  - room registration
  - sound/emcee preferences (where possible)
  - current play context (turn state, recent timeline)

### Invalid / Expired Link Handling

- Expired invite links should show a clear error with a path back to the event page or host contact instruction.
- Links with insufficient permissions should degrade gracefully (for example, open as participant view instead of hard fail when safe).

## Permissions

- Multiple event admins may manage the same party.
- Event admins can edit the party primary meeting link.
- Multiple room admins may manage the same room.
- Room admins can edit room metadata, room online toggle, and memo.
- Event admins manage event-level sound theme and emcee settings.
- Non-admins can view room details, memo, and registration state.
- Record audit entries for meeting link, memo, and representative changes.
- Event admins can assign/revoke room admins and observers (unless future policy narrows this).
- Room admins cannot escalate themselves to event admin without event-admin action.
- Admin UI should display scope labels on every destructive/high-impact action (`Event-level`, `Room-level`).

## Audit Trail UX (Visibility, Not Just Storage)

- Audit logging is not only a backend concern; users need visible explanations for trust during live events.
- Minimum audit visibility:
  - Admin Console activity feed (full detail)
  - Play View intervention notices (compact, participant-readable)
- Log entries should cover:
  - rules changes
  - manual turn overrides
  - pause/resume and unrecoverable fallbacks
  - gift corrections/renumbering
  - admin role changes
- Each entry should include actor, timestamp, action summary, and optional note.
- Participant-facing audit notices should use plain language and avoid exposing internal IDs/technical jargon.

## Sound Effects

### Goals
- Provide lightweight atmosphere for rooms through named, understandable sound themes.
- Improve perceived room identity without implementing A/V.
- Make the emcee/TTS layer a core part of the "Jam" experience, while keeping it easy to soften or silence.

### Atmosphere Themes (Define the Defaults)

- `Warm Party`: cozy/festive stingers, soft celebratory accents, low intensity (good default)
- `Game Show`: punchy reveals, countdown cues, brighter transitions
- `Office Friendly`: restrained cues, shorter clips, low volume profile for workplace settings
- `Snarky Robot`: dry/robotic cues designed to pair with sarcastic emcee voices
- `Minimal`: near-silent theme with only essential turn/reveal cues

### Behavior
- `sound_theme` is an event-level setting shared across rooms.
- `sound_theme` sets UI-triggered sounds (join/leave chirps, transitions, optional ambient loop).
- Sounds are local playback in the client app.
- Default sound behavior depends on participant context:
  - In-person users assigned to a physical room: sound off by default
  - Remote users: sound on by default
  - Room displays / shared room screens: sound on by default
- Users can always mute/unmute for themselves, and the preference should persist (especially important for remote users).
- If `speaker_takeover_enabled` is on, only `speaker_rep_user_id` can trigger room broadcast sound actions.
- If no representative is assigned, room sound actions stay local-only.

### Emcee Voice / TTS (Configurable)

- Emcee voice is enabled by default for new parties as part of the "Jam" experience.
- Hosts can reduce, restyle, or disable spoken output if the group prefers less talking.
- Emcee mode is configured per party/event (no per-room override by default).
- Emcee output modes:
  - `off`
  - `clips_only` (`Clips Only`; uses a curated clip library)
  - `live_emcee` (`Live Emcee`; generated on the fly from event state)
- Internal implementation may still prefer pre-recorded clips for common events and reserve TTS generation for unusual cases, but this should not require a separate user-facing mode.
- Emcee presentation modes (audio/text style):
  - `spoken_voice` (normal emcee voice)
  - `subtitles_only` (captions, no spoken audio)
  - `text_bleeps` (Animal Crossing-style bleeps plus subtitles)
  - `minimal_text` (critical announcements only)
- Default presentation behavior:
  - Individual users may change their own presentation mode
  - Room displays / shared screens default to `spoken_voice`
  - Default presentation mode for individual remote users is `spoken_voice`
- Voice style can be themed (for example: neutral host, playful, dry/sarcastic, robotic).
- Hosts should be able to adjust tone live and/or preconfigure it before the party.
- Prompt-based customization is allowed, but should be bounded by safe presets and previewable output.
- Prompt examples (host-configurable):
  - `Keep announcements short and playful, with light teasing but no insults.`
  - `Use dry sarcasm and game-show pacing for reveals.`
  - `Be family-friendly and avoid references to drinking, dating, or work politics.`
  - `Sound like a snarky robot emcee, but keep turn instructions crystal clear.`

### AI/Emcee Presentation Guardrails

- The presence of AI-ish or generated behavior should never become the primary product identity.
- `Live Emcee` should be presented as a mode choice, not as the whole reason the product exists.
- The default experience should still feel strong and intentional when emcee is off or the user is in captions-only mode.
- Do not present generated output as "magic"; present it as optional theatricality layered on top of a strong underlying game flow.
- Always mirror spoken/generated output with clear visible text so product clarity does not depend on AI output quality.
- If generated behavior is constrained, cached, scripted, or automated, the UI should communicate that plainly rather than pretending it is more live or intelligent than it is.

### Emcee Voice Controls (Suggested)

- `emcee_enabled`
- `emcee_mode` (`off`, `clips_only`, `live_emcee`)
- `emcee_voice_profile`
- `emcee_presentation_mode` (`spoken_voice`, `subtitles_only`, `text_bleeps`, `minimal_text`)
- `emcee_sarcasm_level` (`low`, `medium`, `high`)
- `emcee_energy_level` (`calm`, `balanced`, `hype`)
- `emcee_frequency` (`minimal`, `standard`, `chatty`)
- `emcee_prompt` (optional host customization prompt)
- `emcee_preview_enabled` (host can test lines before party starts)

### Emcee Preset Options (Starter Set)

- `Classic Host`: low sarcasm, balanced energy, standard frequency
- `Party Hype`: low sarcasm, hype energy, chatty frequency
- `Dry MC`: medium sarcasm, calm energy, minimal frequency
- `Snarky Robot`: high sarcasm, balanced energy, standard frequency
- `Corporate Holiday`: low sarcasm, calm energy, minimal frequency
- `Family Friendly`: low sarcasm, balanced energy, minimal frequency
- `Quiet Captions`: `subtitles_only`, low sarcasm, minimal frequency
- `Bleepy Guide`: `text_bleeps`, low sarcasm, balanced energy, standard frequency

### Premium Packaging Options (Product Idea)

- Free tier: `clips_only` emcee mode
- Premium tier: any emcee mode/presentation option (`clips_only`, `live_emcee`, voice/text styles, tone controls)
- Premium `Live Emcee` usage is unlimited
- Voices are not tiered: all available voices/presets should be usable on both tiers when the selected emcee mode is allowed
- Voice/preset availability should not be used as a free/premium differentiator.

### Accessibility
- Provide a clear sound toggle and context-aware defaults (especially sound-off for in-person users in physical rooms).
- Respect reduced motion/audio preferences where detectable.
- Ensure all sound-signaled events also have visual indicators.
- Provide subtitles/captions for emcee announcements.
- Offer no-voice alternatives (`subtitles_only`, `text_bleeps`) for groups that do not want spoken emcee audio.
- Provide transcripts/exportable logs for emcee announcements when feasible.
- Support keyboard-only navigation for core gameplay and admin actions (including gift selection and recovery controls).
- Use screen-reader announcements/live regions for turn changes, pauses, and critical state transitions.
- Manage focus explicitly on modal opens/closes (rules confirm, pause, override, invalid action feedback).
- Ensure contrast and motion choices support the "Jackbox energy" aesthetic without reducing readability.
- Provide sufficiently large touch targets for mobile gameplay actions and observer quick mode.
- Do not rely on color alone to communicate gift state, turn ownership, or interaction presence.

### First-Run Sound/Autoplay UX (Required)

- Because browsers may block autoplay and participants have different comfort levels, first-run audio behavior needs an explicit UX.
- On first entry to Play View, show a lightweight sound setup prompt:
  - `Enable sound + emcee`
  - `Captions only`
  - `Muted for now`
- If autoplay is blocked, show a one-tap retry/enable action rather than silently failing.
- The chosen mode should persist per user/device and remain easy to change in-view.

## Empty/Edge States

- No meeting link:
  - Non-admin: "Online meeting details are not configured for this party."
  - Event admin: show inline `Add party meeting link` action.
- Room online disabled:
  - Non-admin: "This room is currently in-person only."
  - Room admin: show inline `Enable online join` action.
- Archived room:
  - Hidden from default directory, still visible in admin filters.
- Deleted external link domain or invalid URL:
  - Show validation error on save; preserve previous valid link.
- Duplicate display name on join:
  - Prompt for disambiguation and preview how the name will appear in play.
- Late join during active game:
  - Explain late-join policy and whether the user is joining as observer-only.
- Reconnect during active turn:
  - Show a "Reconnected" banner plus a compact recap of the last committed action.
- Concurrent admin edits:
  - Detect stale forms and prompt admin to refresh/merge before overwriting another admin's change.
- Room archived while user is viewing it:
  - Preserve read-only view briefly with a notice and CTA back to the event page.
- Observer/representative disconnect:
  - Clear stale interaction presence and notify admins if a designated representative drops.
- Invalid/expired invite link:
  - Show a friendly error state with host-contact guidance and safe fallback navigation.
- Permission mismatch (user opens admin route without rights):
  - Redirect to Play View with a clear non-error explanation.
- Browser autoplay blocked:
  - Show inline enable-audio prompt without interrupting gameplay state updates.

## Suggested UI Copy

- Room CTA: `Join Online`
- Memo section title: `Room Memo`
- Admin prompt: `Add party meeting link`
- Registration options: `Attend In Person`, `Attend Online`
- Missing link notice: `Online meeting details have not been configured for this party.`
- Sound takeover label: `Room Speaker Representative`

## Implementation Notes

- Infer `primary_online_meeting_label` from host when omitted (Teams/Zoom/Discord/Meet/custom).
- On party creation, auto-create `Remote` room and pin it first in sort order.
- Store timestamps and editor IDs for memo, meeting link, and representative updates.
- Store audit entries for gameplay interventions (pause/resume, overrides, rules changes, gift corrections), not only setup edits.
- Treat `online_join_enabled` as room-level visibility/eligibility for the shared event meeting link unless/until per-room meeting links are introduced.
- Add optimistic concurrency/version checks for admin forms that may be edited by multiple admins.
- Interaction presence timeout defaults (tune during development/testing):
  - `looking_at`: clear after ~4s of inactivity
  - `holding`: active while press/hold is active, then linger ~2s after release
- Desktop cursor-flair is optional and can be deferred; interaction chips/presence are the required v1 behavior.
- IRL gift link import should use scraper + proxy infrastructure with LLM-assisted extraction/normalization and gift-form guessing.
- Keep this UX decoupled from any future A/V integrations.

## Developer/Test Tooling (Non-UX, Adjacent)

- `dev room` and `Demo / Showcase Mode` are separate concepts and should both exist.
- `dev room` is internal/testing-oriented tooling for QA/dev validation and tuning.
- `Demo / Showcase Mode` is a presenter/product-demo experience (including hosted demos and walkthroughs).
- Add a password-protected `dev room` endpoint for testing emcee/sound behavior without a live party.
- Primary use cases:
  - Preview TTS voices and prompt tuning
  - Trigger scripted event states (turn start, reveal, steal, endgame)
  - Compare `clips_only` vs `live_emcee` behavior
  - Test sarcasm/energy/frequency presets
- Keep security simple for local/internal use (shared password), but do not expose by default in production navigation.

### Demo / Showcase Mode (Needs More Product Attention)

- Demo mode should be a first-class product/demo UX, not only an internal dev tool.
- Demo mode is not a replacement for the `dev room`; it serves a different audience and workflow.
- Goal: let a host (or us) run a convincing "fake party in progress" walkthrough cheaply and reliably.
- Demo mode should support mixed participation: one or more real users can join/play alongside scripted bot participants.
- Support two demo variants so cost and fidelity can be traded off intentionally:
  - `interactive_demo` (cheap default): scripted bots + optional human participation
  - `inference_showcase` (higher-fidelity, cost-controlled): auto-pick only playback used to demonstrate `Live Emcee` behavior
- `interactive_demo` cost constraints (must remain low cost):
  - use `clips_only` emcee mode
  - no runtime TTS generation
  - no live model calls required for bot chatter
- Support scripted bot participants with:
  - pre-authored names/avatars
  - scripted turn decisions and timing
  - deterministic or seeded randomness for repeatable demos
  - optional "pause script" / "step next event" controls
- `interactive_demo` should support human participant slots in demo scenarios:
  - scenario can reserve one or more turns for a real participant
  - scripted flow pauses when user input is required
  - after user action resolves, script resumes from the next compatible state
- For `interactive_demo` audience participants, support a toggleable turn-control mode:
  - `manual_drive`: participant chooses actions normally
  - `auto_pick_for_me`: demo script/bot logic selects a legal action on their turn
  - presenter or participant can toggle between modes during the demo (takes effect on the next decision point, or immediately if waiting on that participant)
- When `auto_pick_for_me` is enabled for a human participant in `interactive_demo`, show a clear countdown/indicator before auto-selecting so they can switch back to manual in time.
- If a real user takes an unexpected but legal action in `interactive_demo`, the demo should branch to a compatible scripted continuation when possible (or fall back to guided step mode).
- `inference_showcase` mode (separate from cheap interactive demo):
  - auto-pick only (no audience interaction on turns)
  - optimized for demonstrating `Live Emcee` lines/behavior without inviting unpredictable user branches
  - presenter controls playback (`pause`, `resume`, `step`, `replay moment`)
  - participant/audience UI should clearly explain this is an automated showcase for cost/reliability
  - when feasible, show a small hint that interactive demo mode is available separately
- "Bot voice" / pseudo-TTS option (pre-recorded only):
  - allow bots/emcee to feel spoken by stitching from a curated clip library or phrase bank
  - prefer short reusable phrases, canned reactions, and numbered gift callouts
  - always mirror audio with captions/subtitles
  - if a requested line cannot be assembled from clips, fall back to caption-only (no runtime TTS)
- Demo UX requirements:
  - clear visual indicator that the session is a demo/simulated party
  - clear indicator of demo variant (`Interactive Demo` vs `Inference Showcase`)
  - one-click reset to scripted start state
  - scenario presets should use the named v1 demos (`UI Quickstart`, `Hybrid Office`, `Hybrid Office Live Emcee`)
  - "Join demo as player" entry point (not just observer/admin)
  - visible indicators for which participants are bots vs humans
  - visible indicators for human control mode (`Manual` vs `Auto Pick`)
  - graceful script pause/resume when waiting on human turns
  - ability to showcase admin console interventions and audit trail entries
- Demo entry UX requirements (scenario click behavior):
  - `UI Quickstart` and `Hybrid Office` should open an entry step with a control choice:
    - `Drive It Myself`
    - `Auto-Pick for Me`
  - Include helper text: `You can switch between Manual and Auto during the demo.`
  - `Hybrid Office Live Emcee` should open as auto-run only (no turn interaction)
  - Show clear non-blocking explanation text for `Hybrid Office Live Emcee`:
    - `This demo runs automatically to keep costs low and the showcase consistent. Thanks for understanding.`
  - When possible, include a link/CTA to try `UI Quickstart` or `Hybrid Office` for interactive participation
- Pricing/ops implication:
  - demo mode should be cheap enough to run locally and in hosted product demos without per-minute inference costs.

### Demo Authenticity Guardrails

- Demo mode should feel deliberate and staged, not deceptively "live"
- Bot participants must be clearly labeled as bots
- Automated or scripted playback must be explained in plain language
- Do not overclaim intelligence, spontaneity, or inference if the actual experience is mostly scripted or replayed
- Reliability and trust are more important than making the demo look artificially impressive

### Demo / Showcase Mode (Recommended v1 Plan)

- Ship both demo variants in v1, but with different rollout surfaces:
  - `interactive_demo`: product-facing (best for onboarding, hosted demos, and "try it" moments)
  - `inference_showcase`: presenter-facing first (sales/support/internal demos), not the default public demo entry
- Recommended v1 scenario presets:
  - `UI Quickstart` (very small group; fast happy path; primarily to show the UI and flow)
  - `Hybrid Office` (observer interactions + room presence; shows off hybrid/office coordination)
  - `Hybrid Office Live Emcee` (office hybrid showcase with `Live Emcee` / inference-enabled emcee)
- Recommended interaction policy:
  - `interactive_demo` supports human participation and manual/auto-pick toggles
  - `inference_showcase` remains auto-pick only and clearly labeled non-interactive (recommended default for `Hybrid Office Live Emcee`)
- Recommended inference/cost strategy for `inference_showcase`:
  - default to cached or pre-baked showcase outputs for repeatable demos
  - optionally allow capped live inference only for internal/presenter use (not public default)
  - capture/replay successful showcase runs to improve reliability and reduce repeat costs
- Recommended rollout:
  - v1: internal + hosted share links (no prominent public landing-page CTA)
  - later: public `Try Demo` entry if retention/understanding is good and cost stays bounded

## Open Questions

- Emcee/TTS defaults and packaging options to evaluate:
  - Default emcee engine mode: `clips_only` vs `live_emcee`
  - Which emcee modes/features (not voices) are free vs premium in v1 packaging
- Demo/showcase mode decisions:
  - How far the pre-recorded bot phrase bank goes before caption-only fallback
  - Whether/when to expose a public `Try Demo` entry after the recommended internal/hosted-first rollout
  - For `inference_showcase`, what hard caps/guardrails apply if optional live inference is enabled for internal demos
- Gameplay rules/productization decisions to finalize before implementation lock:
  - Confirm which rule controls are exposed in v1 UI vs kept fixed to defaults (recommended: keep most rules fixed initially)
  - Decide v1 endgame/final-turn behavior (recommended to choose the simplest participant-explainable variant, then lock the copy)
  - Late-join and absent-player defaults by segment (`workplace`, `family`, `community`)
- Identity/join decisions:
  - Guest-only v1 vs optional account linking
  - Admin invite/auth model (magic link, signed-in only, or mixed)
- Gift setup decisions:
  - Minimum metadata requirements for remote-link gifts vs IRL placeholder gifts
  - Whether remote-link gift prereg is required in v1 or only recommended
