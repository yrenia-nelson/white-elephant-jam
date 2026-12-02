import { describe, expect, it } from 'vitest';
import { ownGiftNotes } from '../src/components/ownGift';
import { shakeLine } from '../shared/wrap';
import type { Gift } from '../shared/protocol';

const gift = (over: Partial<Gift> = {}): Gift => ({
    id: 'g1', description: 'Cast-iron skillet', submittedById: 'me', ownerId: null, isUnwrapped: false, stealsLeft: 3,
    wrap: { size: 'shoebox', shape: 'box', weight: 'heavy', sound: 'thud' },
    ...over,
});

describe('ownGiftNotes', () => {
    it('tells the giver what is inside, how it is wrapped, and the line a shake gives', () => {
        expect(ownGiftNotes(gift(), 'me')).toEqual({
            name: 'Cast-iron skillet',
            wrapped: 'Shoebox · Box',
            shaken: shakeLine('heavy', 'g1', 'box', 'thud'),
        });
    });
    it('goes by the shape when an older wrapping has no sound, as a shake does', () => {
        expect(ownGiftNotes(gift({ wrap: { size: 'big', shape: 'bag', weight: 'light' } }), 'me')?.shaken).toBe(shakeLine('light', 'g1', 'bag', 'rustle'));
    });
    it('says nothing to anyone else, or once it is open', () => {
        expect(ownGiftNotes(gift(), 'you')).toBeNull();
        expect(ownGiftNotes(gift(), null)).toBeNull();
        expect(ownGiftNotes(gift({ isUnwrapped: true }), 'me')).toBeNull();
        // What another player's screen gets for a wrapped gift: no name, no giver.
        expect(ownGiftNotes(gift({ description: '', submittedById: null }), 'me')).toBeNull();
    });
    it('leaves the shake line out when the wrapping has no weight', () => {
        expect(ownGiftNotes(gift({ wrap: undefined }), 'me')).toEqual({ name: 'Cast-iron skillet', wrapped: 'Wrapped gift', shaken: null });
    });
});
