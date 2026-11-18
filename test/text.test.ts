import { describe, it, expect } from 'vitest';
import { displayGiftText, giftNameFromLink, nameInitial } from '../shared/text';
import { guessGiftIcon, sanitizeGiftIcon } from '../shared/giftIcons';
import { parseAiIcons } from '../shared/aiIcon';
import recorded from '../worker/aiIconRecorded.json';

describe('gift text people actually type', () => {
    it('turns pasted product links into readable names', () => {
        expect(giftNameFromLink('https://www.amazon.com/Stanley-Quencher-FlowState-Stainless-Insulated/dp/B0CJZMP7L1/ref=sr_1_3?crid=2X'))
            .toBe('Stanley Quencher FlowState Stainless Insulated');
        expect(giftNameFromLink('look at this https://www.etsy.com/listing/1234567/personalized-dog-ornament-custom'))
            .toBe('Personalized dog ornament custom');
        expect(giftNameFromLink('https://a.co/d/3xYz')).toBe('Something from Amazon');
        expect(giftNameFromLink('amazon.com/dp/B0ABC')).toBe('Something from Amazon');
        expect(giftNameFromLink('Stanley cup')).toBeNull();
        expect(giftNameFromLink('socks from target.com')).toBeNull(); // a site name alone isn't a link
        expect(displayGiftText('Fuzzy socks')).toBe('Fuzzy socks');
    });

    it('guesses icons from whole words and common brands, and never guesses wildly', () => {
        expect(guessGiftIcon('stanley cup')).toBe('🥤');
        expect(guessGiftIcon('AirPods (used once lol)')).toBe('🎧');
        expect(guessGiftIcon('$25 Amazon gc')).toBe('💳');
        expect(guessGiftIcon('Lego Millennium Falcon')).toBe('🧱');
        expect(guessGiftIcon('that thing you wanted')).toBe('🎁'); // not a hat
        expect(guessGiftIcon('smart plug 2 pack')).toBe('🔌'); // not art
        expect(guessGiftIcon('spring cleaning kit')).toBe('🎁'); // not a ring
        expect(guessGiftIcon('a surprise!!')).toBe('🎁');
    });

    it('avatar initials keep emoji whole', () => {
        expect(nameInitial('🎄 Kai')).toBe('🎄');
        expect(nameInitial('  sam')).toBe('S');
        expect(nameInitial('')).toBe('?');
    });

    it('accepts any single emoji as a gift icon, and nothing else', () => {
        for (const ok of ['🦥', '🎸', '🧇', '☕', '🕯️', '👩🏽‍🍳', '🇯🇵', '❤️']) expect(sanitizeGiftIcon(ok)).toBe(ok);
        for (const bad of ['<script>', 'abc', '🦥🦥', '1', '', '🦥 sloth', 42, null]) expect(sanitizeGiftIcon(bad)).toBe('');
    });

    it('takes the emoji from a model reply, best first, and every recorded answer is a valid icon', () => {
        expect(parseAiIcons('🎸')).toEqual(['🎸']);
        expect(parseAiIcons(' 🎸 🎶 guitar 🎸')).toEqual(['🎸', '🎶']);
        expect(parseAiIcons('🎸 🎶 🌺 🪕 🎵', 4)).toHaveLength(4);
        expect(parseAiIcons('🍞 🍞\uFE0F 🍴')).toEqual(['🍞', '🍴']);
        expect(parseAiIcons('Guitar')).toEqual([]);
        expect(parseAiIcons('')).toEqual([]);
        for (const [description, icon] of Object.entries(recorded as Record<string, string>)) {
            expect(sanitizeGiftIcon(icon), description).toBe(icon);
        }
    });
});
