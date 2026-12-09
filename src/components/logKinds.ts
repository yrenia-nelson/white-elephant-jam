import type { ComponentType, CSSProperties } from "react";
import {
    ArchiveRestore, Check, RotateCcw, Flag, Gift, Hourglass, KeyRound, Play, Settings2, Sparkles, Undo2, UserMinus, UserPen, UserPlus, Vote,
} from "lucide-react";
import type { GameEvent, GameEventType } from "../../shared/protocol";
import { Burglar } from "./Burglar";

export type Kind = { icon: ComponentType<{ className?: string; style?: CSSProperties }>; tone: string; move: boolean };

/** Icon, color and whether it's a game move (vs. housekeeping) for each kind of event. */
export const KINDS: Record<GameEventType, Kind> = {
    UNWRAPPED: { icon: Gift, tone: "text-amber-500 bg-amber-50", move: true },
    // Steals (and the final-turn swap) get the cartoon burglar (beanie, mask, stripes): says "robbery" at a glance.
    STOLEN: { icon: Burglar, tone: "text-festive-red bg-red-50", move: true },
    SWAPPED: { icon: Burglar, tone: "text-festive-red bg-red-50", move: true },
    PASSED_FINAL: { icon: Check, tone: "text-festive-green bg-green-50", move: true },
    // Boomerang mode: every gift is open and play comes back the other way.
    BOOMERANG: { icon: RotateCcw, tone: "text-violet-600 bg-violet-50", move: true },
    STARTED: { icon: Play, tone: "text-festive-green bg-green-50", move: true },
    FORCE_STARTED: { icon: Play, tone: "text-festive-green bg-green-50", move: true },
    DEMO_STARTED: { icon: Sparkles, tone: "text-festive-green bg-green-50", move: true },
    FORCED_END_GAME: { icon: Flag, tone: "text-gray-600 bg-gray-100", move: true },
    VOTED_FOR: { icon: Vote, tone: "text-sky-600 bg-sky-50", move: true },
    AUTO_PLAY: { icon: Vote, tone: "text-sky-600 bg-sky-50", move: true },
    TIMED_OUT: { icon: Hourglass, tone: "text-orange-500 bg-orange-50", move: true },
    TURN_DEFERRED: { icon: Hourglass, tone: "text-gray-600 bg-gray-100", move: true },
    FORCED_NEXT_TURN: { icon: Hourglass, tone: "text-gray-600 bg-gray-100", move: true },
    UNDONE: { icon: Undo2, tone: "text-gray-600 bg-gray-100", move: true },
    JOINED: { icon: UserPlus, tone: "text-gray-500 bg-gray-100", move: false },
    REJOINED: { icon: UserPlus, tone: "text-gray-500 bg-gray-100", move: false },
    PLAYER_REMOVED: { icon: UserMinus, tone: "text-gray-500 bg-gray-100", move: false },
    GIFT_ADDED: { icon: Gift, tone: "text-gray-500 bg-gray-100", move: false },
    GIFT_UPDATED: { icon: Settings2, tone: "text-gray-500 bg-gray-100", move: false },
    GIFT_REMOVED: { icon: Gift, tone: "text-gray-500 bg-gray-100", move: false },
    CO_ADMIN_UPDATED: { icon: Settings2, tone: "text-gray-500 bg-gray-100", move: false },
    HOST_ROLE: { icon: Settings2, tone: "text-gray-500 bg-gray-100", move: false },
    STAND_IN_HOST: { icon: Settings2, tone: "text-gray-500 bg-gray-100", move: false },
    SEAT_RELEASED: { icon: KeyRound, tone: "text-gray-500 bg-gray-100", move: false },
    BOOMERANG_SET: { icon: Settings2, tone: "text-gray-500 bg-gray-100", move: false },
    OWN_GIFT_SET: { icon: Settings2, tone: "text-gray-500 bg-gray-100", move: false },
    TIMER_CHANGED: { icon: Hourglass, tone: "text-gray-500 bg-gray-100", move: false },
    DEMO_STOPPED: { icon: Flag, tone: "text-gray-500 bg-gray-100", move: false },
    RENAMED: { icon: UserPen, tone: "text-gray-500 bg-gray-100", move: false },
    RESTORED: { icon: ArchiveRestore, tone: "text-sky-600 bg-sky-50", move: false },
};
export const FALLBACK: Kind = { icon: Settings2, tone: "text-gray-500 bg-gray-100", move: false };

/** True for events that are part of the play-by-play (used for "Moves only" and unread counts). */
export const isMoveEvent = (e: GameEvent) => (KINDS[e.type] ?? FALLBACK).move;
