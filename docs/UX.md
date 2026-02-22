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
- Can submit in-room updates (gift handling notes, room status cues) for remote participants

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

### IRL Gift Handling (Hybrid Support)

- Hybrid rooms need a way to communicate physical gift interactions to remote players.
- Gift metadata capture should work for both in-person physical gifts and remote-shared gifts/links.
- A room leader/observer (and remote users when relevant) can submit gift descriptions during play.
- Start with freeform chat-style input, then extract structured metadata in the background.
- The observer flow should feel conversational: if important details are missing, ask a short follow-up question in-thread.
- Support optional prefill from:
  - Natural-language description (for example, "small heavy red box that rattles")
  - Product link (for example, Amazon or similar) to prefill title/category/brand/details when available
- Suggested structured attributes to extract/populate (not all required up front):
  - `gift_style` (box, bag, tube, irregular, envelope, mystery shape)
  - `color` (primary color or patterned)
  - `size` (small, medium, large)
  - `weight` (light, medium, heavy)
  - `rattle` (none, slight, obvious)
  - `squishiness` (rigid, semi-soft, soft)
  - `notes` (free text for funny commentary or extra clues)
- These observations should be visible in play view as descriptive metadata, not treated as authoritative truth.

### Observer/Leader UX Responsibilities (Hybrid Rooms)

- Act as the "eyes and ears" for remote players when the physical room view is incomplete
- Confirm which physical gift is being discussed/opened
- Report notable physical interactions remote users cannot see clearly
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
- Emcee/TTS defaults and packaging options to evaluate:
  - Default emcee engine mode: `pre_recorded_only` vs `hybrid`
  - Default emcee presentation mode: `spoken_voice` vs `text_bleeps` in some contexts
  - Party-level only config vs per-room override support
  - Fixed preset sliders only vs host prompt customization
  - Premium split: reactive TTS usage limits / quotas vs unlimited
  - Which preset voices ship in base vs premium (`Classic Host`, `Snarky Robot`, etc.)
