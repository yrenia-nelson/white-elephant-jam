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
- Optional setup hints: `Hybrid`, `Online`, `Multiple Rooms`

### Functional Landing Page Sections

- Hero (headline, subhead, CTAs)
- "How it works" (3 steps: create party, add rooms/link, invite and play)
- Setup modes (online-only / hybrid as primary examples; in-person-only deprioritized)
- Host features (rooms, memo, registrations, admin controls)
- Participant experience (find room, join online, follow instructions)
- Clear note that A/V is handled by external tools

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
- Distinct room identity (including optional sound themes)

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

## Product Decisions

- Rooms are first-class objects under an event.
- New parties get a special default room named `Remote`.
- Parties may have multiple admins (not just a single host).
- A room may have an admin-managed memo area.
- Rooms may also have multiple admins.
- Rooms may designate a leader/observer to represent or report in-room activity for remote participants.
- The party/event has one primary external meeting link.
- Participants pre-register for room attendance mode (`in_person` or `online`).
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
- `online_join_enabled` (default `true` on `Remote`, `false` otherwise)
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
- Can signal in-room gift interactions for remote participants (with optional details when helpful)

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
- Capacity/waitlist handling is intentionally out of scope for the initial UX.
- Consider a lightweight party time estimate instead (for example, projected duration/end time shown on the event page).

## White Elephant Experience

This document covers the actual play experience as well as setup/admin UX.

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
- A room leader/observer can mark when an in-person person is handling a gift (pick up, shake, squeeze, open, put back).
- Remote participants should also show visible "interaction presence" when they inspect/select gifts in-app.
- Structured descriptors (color, weight, rattle, etc.) are optional bonus details, not required for normal flow.
- Any descriptors shown in play view are descriptive clues, not authoritative truth.

### Gift Interaction UX (Desktop + Mobile)

- Design principle: interaction state is the feature, not the cursor.
- Show who is interacting with which gift for both in-person and remote participants.
- Use the same event model across devices; desktop may show cursor-like flair, mobile should not depend on cursor concepts.

### Quick Mode (Default)

- Intended for low friction and fast reporting.
- Click/tap a gift tile to open a small action menu.
- Common actions:
  - `picked_up`
  - `shaken`
  - `squeezed`
  - `opened`
  - `put_back`
  - `considering`
- Optional actor selection if the observer is reporting on behalf of someone in the physical room.

### Detail Mode (Optional)

- Available when the observer wants to add extra clues.
- Optional attributes:
  - `gift_style` (box, bag, tube, irregular, envelope, mystery shape)
  - `color` (primary color or patterned)
  - `size` (small, medium, large)
  - `weight` (light, medium, heavy)
  - `rattle` (none, slight, obvious)
  - `squishiness` (rigid, semi-soft, soft)
  - `notes` (free text for commentary or clues)
- Should be skippable without blocking gameplay.

### Desktop Interaction Behavior

- Hovering a gift can create a soft "attention" signal (ephemeral visual hint).
- Clicking a gift opens the quick action menu.
- Cursor movement is optional visual flair; it should not be required to communicate state.

### Mobile Interaction Behavior

- No cursor assumptions.
- Tap a gift to open the quick action menu.
- Press-and-hold may indicate "currently handling" for a short-lived interaction state.
- Show visible status chips (for example, `Priya is inspecting Gift 4`) instead of cursor pointers.

### Interaction Presence Display (Shared for All Users)

- Gift tiles should show lightweight interaction chips/badges such as:
  - `Alex is inspecting`
  - `Sam shook this`
  - `Jordan opened this`
- This applies to:
  - remote player interactions in-app
  - observer-reported in-person interactions
- Presence signals should decay/clear automatically when stale.

### Suggested Gift Interaction Events (Shared Model)

- `gift_interaction_started`
- `gift_interaction_ended`
- `gift_action` (`picked_up`, `shaken`, `squeezed`, `opened`, `put_back`, `considering`, `selected`)
- `actor_type` (`remote_player`, `room_observer`, `room_rep`)
- `actor_name`
- `gift_id`
- `details` (optional structured descriptors)

### Observer/Leader UX Responsibilities (Hybrid Rooms)

- Act as the "eyes and ears" for remote players when the physical room view is incomplete
- Primarily report interaction state (who is handling what) with low-friction clicks/taps
- Confirm which physical gift is being discussed/opened when unclear
- Add optional descriptors only when useful (for example, for suspense or clarification)
- Optionally trigger room-appropriate emcee/sound cues if designated as representative

## Interaction Model (Play View vs Admin Console)

- All users, including admins, use the same `Play View` while participating.
- Admin capabilities live in a separate `Admin Console`.
- Admin access is role-based and additive, not a different participant identity.
- Some admins may be non-playing operators managing the party for others.

### Play View (Shared UX)

- Same core experience for participants and admins
- Join room, view memo, use `Join Online`, register attendance mode
- Gameplay interactions and party-state updates
- Shared gift interaction presence (who is inspecting/handling/opening which gift)
- Minimal admin shortcuts only (optional)
- Admins who are not playing may skip `Play View` entirely.

### Admin Console (Secondary Control Surface)

- Separate route or panel (for example, `/admin` or an admin drawer)
- Party-level controls: primary meeting link, party settings
- Room-level controls: create/reorder/archive rooms, room memo, online toggle
- Sound controls: theme settings, assign/clear speaker representative
- Registration and coordination management
- Operator workflow for non-playing admins (monitor state, trigger emcee events, resolve issues)

### Mode Switching Principles

- Default admins into `Play View` when they join as participants.
- Allow `Join as Operator` / `Admin Only` for admins who do not plan to play.
- Admin entry point is visible but secondary (`Admin` button/tab).
- Clear mode indicator while in console (`You are in Admin Console`).
- One-click return to play (`Back to Play`).

## Permissions

- Multiple event admins may manage the same party.
- Event admins can edit the party primary meeting link.
- Multiple room admins may manage the same room.
- Room admins can edit room metadata, room online toggle, and memo.
- Event admins manage event-level sound theme and emcee settings.
- Non-admins can view room details, memo, and registration state.
- Record audit entries for meeting link, memo, and representative changes.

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
  - `pre_recorded_only` (uses a curated clip library)
  - `reactive_tts` (generated on the fly from event state)
  - `hybrid` (pre-recorded clips first, TTS fallback for dynamic events)
- Emcee presentation modes (audio/text style):
  - `spoken_voice` (normal emcee voice)
  - `subtitles_only` (captions, no spoken audio)
  - `text_bleeps` (Animal Crossing-style bleeps plus subtitles)
  - `minimal_text` (critical announcements only)
- Voice style can be themed (for example: neutral host, playful, dry/sarcastic, robotic).
- Hosts should be able to adjust tone live and/or preconfigure it before the party.
- Prompt-based customization is allowed, but should be bounded by safe presets and previewable output.
- Prompt examples (host-configurable):
  - `Keep announcements short and playful, with light teasing but no insults.`
  - `Use dry sarcasm and game-show pacing for reveals.`
  - `Be family-friendly and avoid references to drinking, dating, or work politics.`
  - `Sound like a snarky robot emcee, but keep turn instructions crystal clear.`

### Emcee Voice Controls (Suggested)

- `emcee_enabled`
- `emcee_mode` (`off`, `pre_recorded_only`, `reactive_tts`, `hybrid`)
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

- Free tier: `pre_recorded_only` emcee mode
- Premium tier: any emcee mode/presentation option (`pre_recorded_only`, `reactive_tts`, `hybrid`, voice/text styles, tone controls)
- Voices are not tiered: all available voices/presets should be usable on both tiers when the selected emcee mode is allowed

### Accessibility
- Provide a clear sound toggle and context-aware defaults (especially sound-off for in-person users in physical rooms).
- Respect reduced motion/audio preferences where detectable.
- Ensure all sound-signaled events also have visual indicators.
- Provide subtitles/captions for emcee announcements.
- Offer no-voice alternatives (`subtitles_only`, `text_bleeps`) for groups that do not want spoken emcee audio.
- Provide transcripts/exportable logs for emcee announcements when feasible.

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
- Keep this UX decoupled from any future A/V integrations.

## Developer/Test Tooling (Non-UX, Adjacent)

- Add a password-protected `dev room` endpoint for testing emcee/sound behavior without a live party.
- Primary use cases:
  - Preview TTS voices and prompt tuning
  - Trigger scripted event states (turn start, reveal, steal, endgame)
  - Compare pre-recorded vs reactive TTS behavior
  - Test sarcasm/energy/frequency presets
- Keep security simple for local/internal use (shared password), but do not expose by default in production navigation.

## Open Questions

- Should capacity be per room overall, or per attendance mode?
- Should users be allowed to register for multiple rooms in the same event by default?
- Should waitlist auto-promote, and if so, in what order?
- Should sound themes be event-level presets or fully custom per room?
- Should the `Remote` room be archivable, or permanently present but hideable?
- How much structured IRL gift metadata should observers be asked to provide before it becomes too much friction?
- Should observer reporting be freeform, structured, or a hybrid of both?
- Should desktop cursor-flair be included in v1, or ship interaction chips only first?
- How long should interaction presence persist before auto-clearing?
- Emcee/TTS defaults and packaging options to evaluate:
  - Default emcee engine mode: `pre_recorded_only` vs `hybrid`
  - Default emcee presentation mode: `spoken_voice` vs `text_bleeps` in some contexts
  - Party-level only config vs per-room override support
  - Fixed preset sliders only vs host prompt customization
  - Premium split: reactive TTS usage limits / quotas vs unlimited
  - Which preset voices ship in base vs premium (`Classic Host`, `Snarky Robot`, etc.)
