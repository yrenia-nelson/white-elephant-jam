import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildTears, tearsGone } from '../src/components/table3d/shockMarks';
import { makeStealFx } from '../src/components/table3d/stealFx';
import { buildFigure, disposeFigureScene, simpleKit } from '../src/components/table3d/pawn';
import { HAT_RISE, HEIGHT_RANGE, WIDTH_RANGE, figureLook, figureTop, nameTagY } from '../src/components/table3d/figureLook';

const ids = (n: number, prefix = 'player-') => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

describe('steal scene lifetimes', () => {
    it('disposes smoke even if the last puff already expired, without affecting another table', () => {
        const smoke = () => {
            const scene = new THREE.Scene();
            const fx = makeStealFx(scene);
            fx.puff('smoke', new THREE.Vector3(), () => 0.5, 0);
            const sphere = (scene.children[0] as THREE.Mesh).geometry;
            const disposed = { count: 0 };
            sphere.addEventListener('dispose', () => disposed.count++);
            return { fx, sphere, disposed };
        };
        const other = smoke();
        for (let i = 0; i < 3; i++) {
            const { sphere, fx, disposed } = smoke();
            expect(sphere).not.toBe(other.sphere);
            fx.step(1500);
            fx.clear();
            expect(disposed.count).toBe(1);
            expect(other.disposed.count).toBe(0);
        }
        other.fx.clear();
        expect(other.disposed.count).toBe(1);
    });

    it('shares body and face assets only within one renderer', () => {
        const kit = simpleKit();
        const build = (k: typeof kit) => buildFigure(k, '#ffffff', figureLook('a'), true, true);
        const a = build(kit), b = build(kit), other = build(simpleKit());
        const body = (f: typeof a) => (f.rig.children[0] as THREE.Mesh).geometry;
        const face = (f: typeof a) => (f.face.children[1] as THREE.Mesh).material;
        expect(body(a)).toBe(body(b));
        expect(face(a)).toBe(face(b));
        expect(body(a)).not.toBe(body(other));
        expect(face(a)).not.toBe(face(other));

        const scene = new THREE.Scene();
        scene.add(a.facing, b.facing);
        const tears = buildTears(kit.assets, a.face);
        const tear = (tears.drops[0].children[0] as THREE.Mesh).geometry;
        tearsGone(tears);
        const disposed: string[] = [];
        body(a).addEventListener('dispose', () => disposed.push('body'));
        (face(a) as THREE.Material).addEventListener('dispose', () => disposed.push('face'));
        tear.addEventListener('dispose', () => disposed.push('tear'));
        body(other).addEventListener('dispose', () => disposed.push('other'));
        disposeFigureScene(scene, kit);
        expect(disposed.sort()).toEqual(['body', 'face', 'tear']);
    });
});

describe("each player's figure", () => {
    it('is the same for the same id, every time (so every screen draws them alike)', () => {
        for (const id of ids(50)) expect(figureLook(id)).toEqual(figureLook(id));
        // Real ids look like this (random ids from the server).
        expect(figureLook('k3j9x2')).toEqual(figureLook('k3j9x2'));
    });

    it('stays within its build, and its parts go together', () => {
        for (const id of ids(500)) {
            const f = figureLook(id);
            expect(f.height).toBeGreaterThanOrEqual(HEIGHT_RANGE[0]);
            expect(f.height).toBeLessThanOrEqual(HEIGHT_RANGE[1]);
            expect(f.width).toBeGreaterThanOrEqual(WIDTH_RANGE[0]);
            expect(f.width).toBeLessThanOrEqual(WIDTH_RANGE[1]);
            if (f.accessory === 'earmuffs') expect(['none', 'bow', 'beanie']).toContain(f.hat);
            if (f.accessory === 'bowtie') expect(f.scarf).toBeNull();
        }
    });

    it('varies: a table of 24 has many hats, scarves and faces, and few exact twins', () => {
        const table = ids(24, 'p').map(id => figureLook(id));
        expect(new Set(table.map(f => f.hat)).size).toBeGreaterThanOrEqual(6);
        expect(new Set(table.map(f => f.face)).size).toBeGreaterThanOrEqual(3);
        expect(table.filter(f => f.scarf).length).toBeGreaterThanOrEqual(4);
        expect(table.filter(f => f.hat === 'none').length).toBeGreaterThanOrEqual(1);
        const outfits = new Set(table.map(f => `${f.hat}|${f.hatColor}|${f.scarf}|${f.accessory}|${f.face}`));
        expect(outfits.size).toBeGreaterThanOrEqual(22);
        // Across many players every kind turns up.
        const many = ids(2000).map(id => figureLook(id));
        for (const hat of Object.keys(HAT_RISE).filter(h => h !== 'crown')) expect(many.some(f => f.hat === hat)).toBe(true);
        for (const a of ['none', 'glasses', 'bowtie', 'earmuffs']) expect(many.some(f => f.accessory === a)).toBe(true);
    });

    it('puts the name tag over its head and hat (a plain figure where it always was)', () => {
        const plain = { height: 1, width: 1, hat: 'none' as const, hatColor: '#fff', scarf: null, accessory: 'none' as const, face: 'plain' as const };
        expect(nameTagY(plain)).toBeCloseTo(2.15, 5);
        for (const id of ids(200)) {
            const f = figureLook(id);
            expect(nameTagY(f)).toBeGreaterThan(figureTop(f));
            expect(figureTop(f)).toBeGreaterThan(1.5);
            expect(figureTop(f)).toBeLessThan(2.4);
        }
    });
});

describe("a look a player picks", () => {
    it('leaves an unpicked figure exactly as the game picked it', () => {
        for (const id of ids(100)) {
            expect(figureLook(id, null)).toEqual(figureLook(id));
            expect(figureLook(id, {})).toEqual(figureLook(id));
        }
    });

    it('never gives anyone a crown unless they pick one', () => {
        expect(ids(3000).some(id => figureLook(id).hat === 'crown')).toBe(false);
    });

    it('goes over the automatic look, keeping the build and whatever was not picked', () => {
        const id = ids(40).find(i => figureLook(i).scarf === null && figureLook(i).hat !== 'crown')!;
        const auto = figureLook(id);
        const mine = figureLook(id, { hat: 'crown', hatColor: '#1e8449', scarf: '#3867d6' });
        expect(mine).toEqual({ ...auto, hat: 'crown', hatColor: '#1e8449', scarf: '#3867d6', accessory: auto.accessory === 'bowtie' ? 'none' : auto.accessory });
        expect(figureLook(ids(40).find(i => figureLook(i).scarf)!, { scarf: 'none' }).scarf).toBeNull();
    });

    it('settles clashes: a picked part wins over an automatic one; of two picked, the hat and the scarf win', () => {
        const withScarf = ids(200).find(i => figureLook(i).scarf)!;
        expect(figureLook(withScarf, { accessory: 'bowtie' })).toMatchObject({ accessory: 'bowtie', scarf: null });
        expect(figureLook(withScarf, { accessory: 'bowtie', scarf: '#d63031' })).toMatchObject({ accessory: 'none', scarf: '#d63031' });
        const tall = ids(200).find(i => figureLook(i).hat === 'topHat')!;
        expect(figureLook(tall, { accessory: 'earmuffs' })).toMatchObject({ accessory: 'earmuffs', hat: 'none' });
        expect(figureLook(tall, { accessory: 'earmuffs', hat: 'santa' })).toMatchObject({ accessory: 'none', hat: 'santa' });
        expect(figureLook(tall, { accessory: 'earmuffs', hat: 'beanie' })).toMatchObject({ accessory: 'earmuffs', hat: 'beanie' });
    });

    it('draws every pickable hat, with the name tag over it', () => {
        const kit = simpleKit();
        for (const hat of Object.keys(HAT_RISE) as Array<keyof typeof HAT_RISE>) {
            const look = figureLook('a', { hat });
            const f = buildFigure(kit, '#4b5563', look);
            expect(f.look.hat).toBe(hat);
            expect(nameTagY(look)).toBeGreaterThan(figureTop(look));
        }
    });
});
