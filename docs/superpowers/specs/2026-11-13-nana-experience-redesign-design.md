# NANA Experience Redesign

## Purpose

Turn NANA from a functional card-game prototype into an easy social party game with enough tactical clarity to feel like a polished strategy game. Desktop defines the primary experience. Mobile remains a required responsive target, but desktop table composition leads the first implementation.

The redesign keeps the existing game rules and server-authoritative engine. It improves how players enter a room, understand the board, take actions, recover from interruptions, and remain together for another round.

## Product Principles

1. **State before decoration.** Whose turn it is, what phase is active, which actions are legal, and why the state changed must remain visible.
2. **One obvious action.** The interface reveals controls in context instead of repeating every possible action around the table.
3. **Keep normal matches uninterrupted.** Learning support belongs in a separate optional tutorial mode, not inside a player's first live or bot match.
4. **Keep the group together.** Lobby, reconnect, result, scoreboard, and rematch flows preserve the social room.
5. **Add depth without a metagame.** Tactical feedback and game-night scoring come before rankings, currencies, or large progression systems.

## Audit Findings

### Design

| Priority | Improvement | Reason |
| --- | --- | --- |
| P0 | Rebuild gameplay around one central table and compact seats | Repeated full player panels dilute hierarchy and scale poorly across player counts. |
| P0 | Add a persistent turn, phase, legal-action, and challenge-progress HUD | Critical state currently depends heavily on background color and temporary toasts. |
| P0 | Replace vertical Lowest/Highest buttons with contextual actions | Repeated controls dominate the table and are awkward to scan and operate. |
| P0 | Define separate table compositions for 2–3, 4, and 5–6 players | A single fixed arrangement cannot remain legible at every player count and viewport. |
| P1 | Establish a NANA-specific visual system | Chakra defaults, gray surfaces, and the gradient title make the product feel generic. |
| P1 | Define card states for actionable, selected, revealed, collected, and disabled cards | Existing hover motion does not communicate whether an action is legal or selected. |
| P1 | Correct accessibility semantics and reduced-motion behavior | Several icon buttons have incorrect accessible names, cards lack keyboard semantics, and motion has no complete reduced-motion path. |

### Flow

| Priority | Improvement | Reason |
| --- | --- | --- |
| P0 | Present three clear entry paths: friends, room code, and bots | Create, join, and single-player currently compete as stacked forms. |
| P0 | Add a dedicated room lobby | Players need seats, ready state, invite feedback, room settings, and explicit host controls before play. |
| P2 | Add a separate tutorial mode | Contextual teaching is valuable, but it should be a later-phase experience that players choose explicitly rather than an interruption inside a normal match. |
| P0 | Add persistent action feedback and a short public event history | Players need to understand what was revealed, whether a challenge continues, and why a turn ended. |
| P1 | Replace the confetti-only ending with a result room | Players need the winner, winning condition, collected sets, score update, and next actions. |
| P1 | Support rematch, setup changes, and return to room | Restart and Back Home do not preserve the social group. |
| P1 | Confirm destructive actions | Restarting, leaving, and transferring host ownership must not happen accidentally. |

### Features

| Priority | Improvement | Value |
| --- | --- | --- |
| P0 | Game-night scoreboard | Makes rematches meaningful without introducing a heavy progression system. |
| P1 | Quick reactions and turn nudges | Adds table presence without requiring constant chat. |
| P1 | Challenge tracker | Shows the revealed sequence and possible set path without changing game rules. |
| P1 | Room settings | Supports turn timer, bot seats, sound defaults, and private-room behavior. |
| P2 | Match history and lightweight player statistics | Adds retention after the core experience is polished. |
| P2 | Spectator and reconnect states | Makes multiplayer sessions more resilient and social. |
| P2 | PWA installation and resumable sessions | Supports repeat play after responsive gameplay is complete. |

Ranked ladders, currencies, and large progression systems are explicitly out of scope for the first redesign.

## End-to-End Experience

### 1. Choose How to Play

The home screen presents three distinct choices:

- **Play with friends** creates a room.
- **Join with code** opens a focused code-and-name form.
- **Play against bots** opens local game setup.

Returning players may reuse their saved name and avatar. The game rules remain available, but no longer compete with the primary mode choice.

### 2. Gather in the Room

The room lobby shows:

- occupied and open seats;
- each player's name, avatar, connection, and ready state;
- room code and copyable invite link;
- game settings that reflect player count;
- host ownership and the single Start game action.

The host cannot start until minimum requirements are met. The reason remains visible beside the disabled action.

### 3. Play a Readable Turn

Each turn follows the same interaction sequence:

1. The Turn HUD announces the active player and reveal step.
2. The active player selects a seat or public card.
3. The Action Dock shows only legal actions for that target.
4. Confirmation sends the existing game action.
5. The revealed card moves into the Challenge Ribbon.
6. The ribbon explains whether the challenge continues, fails, or completes a set.
7. The Event Rail records the result and any turn transition.

### 4. Understand the Outcome

The result room shows the winner, winning condition, collected sets, decisive reveal, and game-night scoreboard. Available actions are Rematch, Change setup, and Leave room. Rematch is a room-level vote so the group remains together.

### Future: Separate Tutorial Mode

A later phase may add **Learn NANA** as a separate mode outside the normal multiplayer and bot-match flows. It uses a scripted table state to teach one concept at a time: selecting a target, revealing lowest or highest, continuing a challenge, collecting a set, and recognizing each winning condition.

Tutorial guidance attaches to the relevant seat, public card, Action Dock, or Challenge Ribbon. Players may move backward, retry a step, leave at any time, and reopen the complete rules. Tutorial progress has no effect on room state, match history, or game-night scores.

## Visual Direction

The identity is **playful tabletop, not casino and not dashboard**.

### Color Tokens

| Role | Value | Use |
| --- | --- | --- |
| Night felt | `#102F27` | Application frame and deep table surround |
| Table felt | `#1D614B` | Main play surface |
| Card ivory | `#FFF4D6` | Cards, paper tabs, and high-emphasis text surfaces |
| Turn gold | `#F5C85B` | Active turn, legal primary action, and challenge progress |
| Player coral | `#E9875F` | Avatars, reactions, and important reveal moments |
| Ink | `#18211E` | Text and borders on light surfaces |

Semantic status colors remain separate and must meet contrast requirements. Turn state must never rely on felt color alone.

### Typography

- **Bricolage Grotesque:** game title, player names, turn announcements, challenge outcomes, and result moments.
- **DM Sans:** controls, labels, explanations, chat, and settings.
- Numeric counts use tabular figures to keep cards, scores, and timers stable.

### Shape and Iconography

Cards keep soft corners. Contextual actions use compact paper tabs and ribbons instead of unrelated dashboard cards. One outlined icon family is used throughout. Emoji are allowed only as social reactions, never as structural controls.

### Signature Element

The **Challenge Ribbon** is the one memorable visual mechanism. It contains up to three reveal slots, names the current challenge, and changes state from active to success or failure. It replaces transient challenge toasts with a persistent tactical object at the center of the table.

### Generated Image Assets

Custom-generated imagery should give NANA a cohesive identity where illustration, texture, or character adds value. Generated images complement the interface; they do not replace semantic HTML, responsive layout, readable text, or interactive controls.

The first asset set should include:

| Asset | Purpose | Direction |
| --- | --- | --- |
| Card backs | Make hidden cards recognizable as NANA at every size | Bold central mark, simple edge pattern, strong silhouette, no tiny text |
| Felt-table background | Add tactile depth without reducing card contrast | Seamless low-frequency texture with restrained lighting and no baked-in UI |
| Player avatars | Give seats personality and improve social recognition | Inclusive illustrated portraits with consistent framing and transparent backgrounds |
| Mascot | Support onboarding, empty states, and friendly system guidance | One expressive character derived from the playful NANA card world |
| Reaction stickers | Add lightweight table presence | Small readable expressions designed for dark felt and short display durations |
| Lobby illustrations | Make create, join, waiting, and bot modes distinct | Small scene-based illustrations that remain secondary to the primary action |
| Empty and recovery states | Explain an open seat, reconnecting player, or missing room | Calm situational illustrations paired with direct recovery copy |
| Promotional artwork | Provide social previews, repository imagery, and launch material | High-resolution compositions based on the same palette, cards, mascot, and table materials |

Generated assets follow these constraints:

- Do not generate interface text, buttons, status labels, room codes, or rules inside images.
- Do not communicate turn, selection, error, or winning state through imagery alone.
- Preserve card readability by keeping table textures quiet beneath interactive regions.
- Produce transparent-background variants for avatars, mascot poses, and reactions.
- Generate desktop and mobile crops when a scene cannot crop safely with CSS.
- Export production raster assets as optimized WebP or AVIF with PNG only when transparency or source quality requires it.
- Keep icons as a consistent vector library rather than generating raster icon sets.
- Record the prompt, model, date, intended use, source file, and export variants for every generated production asset.
- Review every asset for visual artifacts, unintended text, cultural stereotypes, licensing concerns, and consistency with the approved palette before inclusion.
- Provide useful alternative text for meaningful illustrations and empty alternative text for purely decorative textures.

Suggested production locations are:

```text
public/img/brand/       mascot and identity artwork
public/img/cards/       card backs and future owned card faces
public/img/table/       felt and environmental textures
public/img/avatars/     player avatar set
public/img/reactions/   quick reaction stickers
public/img/scenes/      lobby, empty, and recovery illustrations
public/img/marketing/   social previews and promotional artwork
docs/design/assets.md   prompt, provenance, review, and export manifest
```

The existing card faces may remain during the interface redesign, but a future owned card-art set should replace internet-sourced imagery before commercial distribution.

### Motion

Motion is limited to:

- one card-deal entrance;
- card movement into the Challenge Ribbon;
- challenge success or failure;
- a restrained winning flourish.

Hover tilt becomes subtle. Reduced-motion mode removes tilt, large movement, and confetti while preserving immediate state changes.

## Experience Architecture

The existing server-authoritative game engine remains the source of truth. A presentation layer derives clear view models from public game state. Components do not reimplement game rules.

### Experience Units

| Unit | Responsibility |
| --- | --- |
| Mode Chooser | Friends, room-code, and bot entry paths |
| Room Lobby | Seats, readiness, invite, settings, and host actions |
| Game Table | Responsive seat ring and central public zone |
| Turn HUD | Active player, phase, remaining reveal count, and connection status |
| Challenge Ribbon | Revealed sequence, challenge result, and collected set |
| Action Dock | Legal actions for the selected seat or public card |
| Event Rail | Reveal, collection, disconnect, and turn-change history |
| Social Rail | Chat, quick reactions, and turn nudges |
| Result Room | Winner reason, round summary, scoreboard, and rematch vote |

### State Flow

1. The server publishes the authoritative public game state.
2. Pure selectors derive seat layout, turn messaging, challenge progress, legal targets, score summary, and recovery state.
3. Components render view models without interpreting game rules.
4. Seat or card selection remains local UI state.
5. Confirmed actions use the existing multiplayer action contract.
6. Updated state and public events explain the result through the Challenge Ribbon and Event Rail.

The same view-model contracts should support multiplayer and local bot mode so both experiences use the same table components.

## Failure and Recovery

- Invalid or expired room codes preserve the player's name, explain the specific problem, and return focus to the code field.
- Rejected actions preserve the selected target, explain the rejection beside the Action Dock, and refresh legal actions.
- A lost connection freezes actions but leaves the last confirmed table visible with reconnect progress.
- Disconnected seats remain visible with a grace timer. Hosts may wait, replace with a bot, or remove the seat when rules permit.
- Restart, leave-room, and host-transfer actions require confirmation.
- Errors remain near the affected control; critical outcomes are not communicated only through toasts.

## Accessibility

- Every card and action is keyboard operable with a visible focus indicator.
- Icon controls have accurate accessible names; the Rules and GitHub actions must not be announced as Mute.
- Turn, selection, challenge result, and disconnected state use text and shape in addition to color.
- Status changes are announced through an appropriate live region without replaying the entire board.
- Dialog focus is trapped and restored correctly.
- Chat and persistent rails do not obscure focused controls.
- The table remains usable at 200% browser zoom and with user text spacing overrides.
- Reduced-motion behavior is tested independently from sound settings.

## Quality Strategy

| Layer | Coverage |
| --- | --- |
| View-model unit tests | Seat layouts, legal-action labels, challenge progress, and results for 2–6 players |
| Component interaction tests | Keyboard and pointer selection produce the correct existing action payloads |
| Game-flow integration tests | Create/join, ready/start, normal turn, collection, result, rematch, and reconnect; tutorial flow is tested separately when added |
| Responsive visual tests | No overlap or clipping at 390, 768, 1024, and 1440 widths for every player-count composition |
| Accessibility tests | Names, landmarks, focus order, dialogs, contrast, live status, zoom, and reduced motion |
| Asset quality checks | Generated-image dimensions, compression, transparency, responsive crops, alternative text, provenance, and absence of unintended text or artifacts |
| Real-browser sessions | Complete two-player and six-player games including chat, disconnect, and result paths |

## Acceptance Criteria

The redesign succeeds when a new player can:

1. enter or create a room without assistance;
2. identify whose turn it is and the current reveal step;
3. discover and perform a legal reveal using keyboard or pointer;
4. explain why the challenge continued, failed, or completed a set;
5. recover from a short connection interruption without losing context; and
6. start a rematch with the same group without returning to the home screen.

## Suggested Delivery Sequence

1. Presentation selectors and responsive table foundations.
2. Mode chooser and room lobby.
3. Turn HUD, contextual Action Dock, and Challenge Ribbon.
4. Event Rail and accessibility pass.
5. Result room, scoreboard, and rematch flow.
6. Social reactions, room options, reconnect improvements, and PWA work.
7. Separate Learn NANA tutorial mode.
