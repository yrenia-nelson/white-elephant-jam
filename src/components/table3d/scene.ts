/**
 * The 3D table, drawn like a cheap, low-spec game: chunky flat-shaded low-poly shapes in a few strong
 * colours, dark outlines for legibility, blob shadows instead of shadow maps, no textures. Imperative
 * three.js behind a tiny API; TableView owns the React side (name tags, buttons, the action bar).
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { WrapShape } from '../../../shared/wrap';

export type SceneGift = {
    id: string;
    /** Wrapped on the pile, or opened in front of its holder. */
    state: 'wrapped' | 'opened';
    shape: WrapShape;
    k: number;
    paper: string;
    ribbon: string;
    x: number; y: number; z: number; rotY: number;
    /** Opened gifts in a big party ride on their holder's seat (drawn as a bubble, not in 3D). */
    hidden?: boolean;
};
export type SceneSeat = { playerId: string; x: number; z: number; scale: number; color: string; active: boolean };
export type SceneModel = { R: number; extent: number; gifts: SceneGift[]; seats: SceneSeat[]; selectedId: string | null };
export type Pick = { giftId?: string; playerId?: string };
export type Handlers = {
    /** A tap (not a drag): what's under it, or null for empty table. */
    onTap?: (hit: Pick | null) => void;
    /** Someone grabbed a wrapped gift and wiggled it back and forth. */
    onWiggle?: (giftId: string) => void;
    /** The camera moved (redraw anything pinned to the scene). `moved`: the player has moved it. */
    onView?: (moved: boolean) => void;
};

export interface TableScene {
    update(model: SceneModel): void;
    resize(width: number, height: number): void;
    /** What's under a point on the canvas (CSS pixels from its top-left). Bows count as part of their gift. */
    pick(x: number, y: number): Pick | null;
    /** A world point on the canvas, in CSS pixels (`behind`: it's behind the camera). */
    project(x: number, y: number, z: number): { x: number; y: number; behind: boolean };
    shake(giftId: string): void;
    /** Back to the starting view. */
    resetView(): void;
    setHandlers(handlers: Handlers): void;
    dispose(): void;
}

const OUTLINE = '#2b2118';
const SELECTED = '#f8b229';
const TABLE_TOP = 0;
const FLOOR = -0.9;

export function createTableScene(canvas: HTMLCanvasElement): TableScene {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
    scene.add(new THREE.HemisphereLight('#fffaf0', '#b9a98a', 1.6));
    const sun = new THREE.DirectionalLight('#ffffff', 1.6);
    sun.position.set(-4, 10, 6);
    scene.add(sun);

    // Shared materials and geometry (a few dozen objects at most, so no instancing needed).
    const mats = new Map<string, THREE.Material>();
    const mat = (color: string) => {
        let m = mats.get(color);
        if (!m) mats.set(color, (m = new THREE.MeshLambertMaterial({ color, flatShading: true })));
        return m;
    };
    const outlineMat = new THREE.MeshBasicMaterial({ color: OUTLINE, side: THREE.BackSide });
    const selectedMat = new THREE.MeshBasicMaterial({ color: SELECTED, side: THREE.BackSide });
    const shadowMat = new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.22, depthWrite: false });
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    const circle = new THREE.CircleGeometry(1, 16);

    const mesh = (geo: THREE.BufferGeometry, color: string, outline = 1.06) => {
        const m = new THREE.Mesh(geo, mat(color));
        if (outline) {
            const o = new THREE.Mesh(geo, outlineMat);
            o.scale.setScalar(outline);
            o.userData.outline = true;
            m.add(o);
        }
        return m;
    };
    const blob = (r: number, y = 0.012) => {
        const b = new THREE.Mesh(circle, shadowMat);
        b.rotation.x = -Math.PI / 2;
        b.scale.setScalar(r);
        b.position.y = y;
        return b;
    };

    // The room: a rug, and an octagonal table with a cloth over it.
    let staticGroup = new THREE.Group();
    scene.add(staticGroup);
    let builtR = 0;
    const buildRoom = (R: number) => {
        if (R === builtR) return;
        builtR = R;
        scene.remove(staticGroup);
        staticGroup = new THREE.Group();
        const rug = new THREE.Mesh(new THREE.CircleGeometry(R + 3.4, 8), mat('#cfe0c3'));
        rug.rotation.x = -Math.PI / 2;
        rug.rotation.z = Math.PI / 8;
        rug.position.y = FLOOR;
        const cloth = new THREE.Mesh(new THREE.CylinderGeometry(R, R + 0.15, 0.9, 8), mat('#fbf6ec'));
        cloth.position.y = TABLE_TOP - 0.45;
        cloth.rotation.y = Math.PI / 8;
        const hem = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.16, R + 0.16, 0.12, 8), mat('#e35d4f'));
        hem.position.y = FLOOR + 0.06;
        hem.rotation.y = Math.PI / 8;
        staticGroup.add(rug, cloth, hem);
        scene.add(staticGroup);
    };

    const bow = (color: string, y: number, giftId: string) => {
        const g = new THREE.Group();
        for (const s of [-1, 1]) {
            const loop = mesh(new THREE.ConeGeometry(0.16, 0.34, 4), color, 1.1);
            loop.rotation.z = (s * Math.PI) / 2.6;
            loop.position.set(s * 0.15, y + 0.1, 0);
            g.add(loop);
        }
        const knot = mesh(new THREE.BoxGeometry(0.12, 0.12, 0.12), color, 1.15);
        knot.position.y = y + 0.05;
        g.add(knot);
        // The bow is a generous tap target: on a heaped pile it's often all you can see of a gift.
        const hit = new THREE.Mesh(new THREE.SphereGeometry(0.36, 6, 4), hitMat);
        hit.position.y = y + 0.1;
        hit.userData.giftId = giftId;
        g.add(hit);
        return g;
    };

    /** The wrapped present, at size 1 (the group is scaled). */
    const buildWrapped = (g: SceneGift) => {
        const grp = new THREE.Group();
        const { paper, ribbon } = g;
        let top = 0;
        if (g.shape === 'box' || g.shape === 'flat') {
            const [w, h, d] = g.shape === 'flat' ? [1.3, 0.3, 0.95] : [0.9, 0.75, 0.9];
            const body = mesh(new THREE.BoxGeometry(w, h, d), paper, 1.05);
            body.position.y = h / 2;
            const b1 = mesh(new THREE.BoxGeometry(w + 0.02, h + 0.02, 0.16), ribbon, 0);
            b1.position.y = h / 2;
            const b2 = mesh(new THREE.BoxGeometry(0.16, h + 0.02, d + 0.02), ribbon, 0);
            b2.position.y = h / 2;
            grp.add(body, b1, b2);
            top = h;
        } else if (g.shape === 'tube') {
            const body = mesh(new THREE.CylinderGeometry(0.32, 0.32, 1.0, 6), paper);
            body.position.y = 0.5;
            const neck = mesh(new THREE.CylinderGeometry(0.14, 0.2, 0.32, 6), paper, 1.08);
            neck.position.y = 1.16;
            const band = mesh(new THREE.CylinderGeometry(0.335, 0.335, 0.14, 6), ribbon, 0);
            band.position.y = 0.62;
            grp.add(body, neck, band);
            top = 1.32;
        } else if (g.shape === 'bag') {
            // A gift bag: tissue paper puffing out, a card tucked in the front, rope handles.
            const body = mesh(new THREE.BoxGeometry(0.85, 0.95, 0.5), paper, 1.05);
            body.position.y = 0.475;
            const fold = mesh(new THREE.BoxGeometry(0.87, 0.12, 0.52), ribbon, 0);
            fold.position.y = 0.9;
            for (const s of [-1, 1]) {
                const handle = mesh(new THREE.TorusGeometry(0.16, 0.035, 4, 8, Math.PI), ribbon, 0);
                handle.position.set(s * 0.02, 0.95, s * 0.14);
                grp.add(handle);
            }
            const tissue = new THREE.Group();
            tissue.userData.tissue = true;
            const tissueColors = ['#ffffff', '#ffe0ea', '#ffffff'];
            [[-0.22, -0.35], [0.05, 0.1], [0.25, 0.4]].forEach(([x, tilt], i) => {
                const t = mesh(new THREE.ConeGeometry(0.2, 0.42, 4), tissueColors[i], 1.08);
                t.position.set(x, 1.08, (i - 1) * 0.06);
                t.rotation.z = tilt;
                tissue.add(t);
            });
            tissue.position.y = 0;
            const card = mesh(new THREE.BoxGeometry(0.34, 0.24, 0.03), '#fffdf5', 1.1);
            card.position.set(0.18, 1.0, 0.24);
            card.rotation.set(-0.25, 0, 0.18);
            const cardStripe = mesh(new THREE.BoxGeometry(0.34, 0.05, 0.032), '#e35d4f', 0);
            cardStripe.position.y = 0.06;
            card.add(cardStripe);
            grp.add(body, fold, tissue, card);
            // Soft and tall: the tissue is a fine place to grab it too.
            const hit = new THREE.Mesh(new THREE.SphereGeometry(0.4, 6, 4), hitMat);
            hit.position.y = 1.05;
            hit.userData.giftId = g.id;
            grp.add(hit);
            top = -1;
        } else {
            const body = mesh(new THREE.IcosahedronGeometry(0.55, 0), paper);
            body.scale.set(1.1, 0.8, 1);
            body.position.y = 0.45;
            grp.add(body);
            top = 0.86;
        }
        if (top > 0) grp.add(bow(ribbon, top, g.id));
        grp.add(blob(g.shape === 'flat' ? 0.75 : 0.55));
        return grp;
    };

    /** An opened gift: an open box in its paper, in front of whoever holds it (the item floats above, in HTML). */
    const buildOpened = (g: SceneGift) => {
        const grp = new THREE.Group();
        const box = mesh(new THREE.BoxGeometry(0.66, 0.3, 0.66), g.paper, 1.06);
        box.position.y = 0.15;
        const inside = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.56), mat('#3b2a20'));
        inside.rotation.x = -Math.PI / 2;
        inside.position.y = 0.302;
        const lid = mesh(new THREE.BoxGeometry(0.7, 0.08, 0.7), g.paper, 1.06);
        lid.position.set(-0.42, 0.2, 0.1);
        lid.rotation.z = 1.1;
        grp.add(box, inside, lid, blob(0.45));
        return grp;
    };

    type Obj = {
        group: THREE.Group;
        state: SceneGift['state'];
        target: THREE.Vector3;
        anim: { from: THREE.Vector3; to: THREE.Vector3; t0: number; dur: number; arc: number } | null;
        shakeT0: number;
        k: number;
        key: string;
        lift: number;
    };
    const gifts = new Map<string, Obj>();
    const pawns = new Map<string, { group: THREE.Group; ring: THREE.Mesh; active: boolean; key: string }>();
    let first = true;
    let selectedId: string | null = null;

    const tagHits = (group: THREE.Object3D, giftId: string) => group.traverse(o => { if (!o.userData.giftId) o.userData.giftId = giftId; });
    // Selected: a thick gold outline (thin lines vanish on a phone), and the gift lifts a little.
    const setOutline = (o: Obj, selected: boolean) => {
        o.group.traverse(c => {
            if (!c.userData.outline) return;
            if (c.userData.baseScale === undefined) c.userData.baseScale = c.scale.x;
            (c as THREE.Mesh).material = selected ? selectedMat : outlineMat;
            c.scale.setScalar(selected ? c.userData.baseScale + 0.1 : c.userData.baseScale);
        });
        o.lift = selected && o.state === 'wrapped' ? 0.25 : 0;
        dirty = true;
    };

    const update = (model: SceneModel) => {
        buildRoom(model.R);
        const now = performance.now();
        const seen = new Set<string>();
        for (const g of model.gifts) {
            seen.add(g.id);
            const target = new THREE.Vector3(g.x, g.y, g.z);
            const key = `${g.state}|${g.shape}|${g.paper}|${g.ribbon}|${g.hidden ? 1 : 0}`;
            let o = gifts.get(g.id);
            if (!o) {
                const group = g.state === 'wrapped' ? buildWrapped(g) : buildOpened(g);
                tagHits(group, g.id);
                group.position.copy(target);
                group.rotation.y = g.rotY;
                group.scale.setScalar(g.state === 'wrapped' ? g.k : 1);
                group.visible = !g.hidden;
                scene.add(group);
                o = { group, state: g.state, target, anim: null, shakeT0: -1, k: g.k, key, lift: 0 };
                gifts.set(g.id, o);
                if (!first) {
                    o.group.scale.setScalar(0.01);
                    o.anim = { from: target.clone().add(new THREE.Vector3(0, 1.5, 0)), to: target, t0: now, dur: 500, arc: 0 };
                }
                continue;
            }
            if (o.key !== key) {
                // Unwrapped (or its look changed): swap the model in place, then it flies to its holder.
                const from = o.group.position.clone();
                scene.remove(o.group);
                const group = g.state === 'wrapped' ? buildWrapped(g) : buildOpened(g);
                tagHits(group, g.id);
                group.position.copy(from);
                group.rotation.y = g.rotY;
                group.scale.setScalar(g.state === 'wrapped' ? g.k : 1);
                group.visible = !g.hidden;
                scene.add(group);
                o.group = group;
                o.state = g.state;
                o.key = key;
            }
            o.k = g.k;
            if (!o.target.equals(target)) {
                const from = o.group.position.clone();
                const far = from.distanceTo(target);
                o.anim = { from, to: target, t0: now, dur: Math.min(1000, 350 + far * 90), arc: g.state === 'opened' ? Math.min(2.5, 0.6 + far * 0.25) : 0.3 };
                o.target = target;
            }
            o.group.rotation.y = g.rotY;
        }
        for (const [id, o] of gifts) {
            if (!seen.has(id)) {
                scene.remove(o.group);
                gifts.delete(id);
            }
        }

        const seatSeen = new Set<string>();
        for (const s of model.seats) {
            seatSeen.add(s.playerId);
            const key = `${s.color}|${s.scale}`;
            let p = pawns.get(s.playerId);
            if (!p || p.key !== key) {
                if (p) scene.remove(p.group);
                const group = new THREE.Group();
                const body = mesh(new THREE.CylinderGeometry(0.28, 0.48, 1.0, 6), s.color);
                body.position.y = 0.5;
                const head = mesh(new THREE.IcosahedronGeometry(0.33, 0), s.color, 1.08);
                head.position.y = 1.32;
                const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.8, 16), new THREE.MeshBasicMaterial({ color: SELECTED }));
                ring.rotation.x = -Math.PI / 2;
                ring.position.y = 0.015;
                group.add(body, head, ring, blob(0.6, 0.01));
                group.traverse(c => { c.userData.playerId = s.playerId; });
                group.scale.setScalar(s.scale);
                scene.add(group);
                p = { group, ring, active: false, key };
                pawns.set(s.playerId, p);
            }
            p.group.position.set(s.x, FLOOR, s.z);
            p.active = s.active;
            p.ring.visible = s.active;
        }
        for (const [id, p] of pawns) {
            if (!seatSeen.has(id)) {
                scene.remove(p.group);
                pawns.delete(id);
            }
        }

        if (selectedId !== model.selectedId) {
            if (selectedId) { const o = gifts.get(selectedId); if (o) setOutline(o, false); }
            selectedId = model.selectedId;
            if (selectedId) { const o = gifts.get(selectedId); if (o) setOutline(o, true); }
        } else if (selectedId) {
            const o = gifts.get(selectedId);
            if (o) setOutline(o, true);
        }
        if (first || Math.abs(lastExtent - model.extent) > 0.01 || lastR !== model.R) {
            lastR = model.R;
            frame(model.extent, first || !userMoved);
            first = false;
        }
        dirty = true;
    };

    // The camera starts close on the table top (the pile and opened gifts are what you read); you can
    // orbit, zoom (wheel or pinch) and pan (right-drag or two fingers) to look around, within limits:
    // never under the table, never far off it.
    let width = 1, height = 1, lastExtent = 6, lastR = 4.2;
    let userMoved = false;
    const ELEVATION = (55 * Math.PI) / 180;
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.14;
    controls.minPolarAngle = 0.12;
    controls.maxPolarAngle = 1.2;
    controls.screenSpacePanning = false;
    controls.rotateSpeed = 0.7;
    controls.zoomSpeed = 0.9;
    controls.addEventListener('start', () => { userMoved = true; });
    controls.addEventListener('change', () => {
        // Keep the view on the table: the point we orbit around stays over it.
        const t = controls.target;
        const r = Math.hypot(t.x, t.z), max = lastR * 0.9;
        if (r > max) { t.x *= max / r; t.z *= max / r; }
        t.y = 0;
        dirty = true;
        viewChanged = true;
    });
    /** Distance that fits a circle of this radius on screen, looking down at ELEVATION. */
    const fitDistance = (radius: number) => {
        const v = (camera.fov * Math.PI) / 180;
        const h = 2 * Math.atan(Math.tan(v / 2) * camera.aspect);
        const dh = (radius + 0.3) / Math.tan(h / 2);
        const dv = (radius * Math.sin(ELEVATION) + 1.2) / Math.tan(v / 2);
        return Math.max(dh, dv) * 1.02;
    };
    const frame = (extent: number, moveCamera: boolean) => {
        lastExtent = extent;
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        controls.maxDistance = fitDistance(extent) * 1.25;
        controls.minDistance = 3.2;
        if (moveCamera) {
            // Framed on the table top (seats around the edge may be half in view; zoom out to see everyone).
            const d = fitDistance(lastR * 0.92);
            controls.target.set(0, 0, 0.3);
            camera.position.set(0, d * Math.sin(ELEVATION), 0.3 + d * Math.cos(ELEVATION));
            camera.lookAt(controls.target);
            userMoved = false;
        }
        controls.update();
        dirty = true;
        viewChanged = true;
    };

    // Taps select, drags move the camera, and grabbing a wrapped gift and wiggling it shakes it.
    let handlers: Handlers = {};
    let press: { x: number; y: number; t: number; giftId: string | null; lastX: number; dir: number; turns: number; t0: number } | null = null;
    const local = (e: PointerEvent) => {
        const r = canvas.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const onDown = (e: PointerEvent) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        const { x, y } = local(e);
        const hit = api.pick(x, y);
        const grab = hit?.giftId && gifts.get(hit.giftId)?.state === 'wrapped' ? hit.giftId : null;
        // On a wrapped gift, the drag is yours to wiggle, not the camera's.
        controls.enabled = !grab;
        press = { x, y, t: performance.now(), giftId: grab, lastX: x, dir: 0, turns: 0, t0: performance.now() };
    };
    const onMove = (e: PointerEvent) => {
        if (!press?.giftId) return;
        const { x } = local(e);
        const dx = x - press.lastX;
        if (Math.abs(dx) < 4) return;
        const dir = Math.sign(dx);
        const now = performance.now();
        if (now - press.t0 > 900) { press.turns = 0; press.t0 = now; }
        if (press.dir && dir !== press.dir) press.turns++;
        press.dir = dir;
        press.lastX = x;
        // The gift follows your hand a little, so the wiggle feels physical.
        const o = gifts.get(press.giftId);
        if (o) { o.group.rotation.z = Math.max(-0.35, Math.min(0.35, (x - press.x) * -0.01)); dirty = true; }
        if (press.turns >= 3) {
            handlers.onWiggle?.(press.giftId);
            press.turns = 0;
            press.t0 = now + 600; // one shake per wiggle, then a breather
        }
    };
    const onUp = (e: PointerEvent) => {
        if (!press) return;
        const { x, y } = local(e);
        const moved = Math.hypot(x - press.x, y - press.y);
        const o = press.giftId ? gifts.get(press.giftId) : null;
        if (o && o.shakeT0 < 0) { o.group.rotation.z = 0; dirty = true; }
        if (moved < 8 && performance.now() - press.t < 700) handlers.onTap?.(api.pick(x, y));
        press = null;
        controls.enabled = true;
    };
    canvas.addEventListener('pointerdown', onDown, { capture: true });
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);

    // Draw only when something changed or moves (at most ~30 frames a second): an idle table costs
    // nothing, which matters on phones and when several players share a slow machine.
    let dirty = true;
    let viewChanged = true;
    let last = 0;
    const tick = (t: number) => {
        if (controls.update()) dirty = true;
        const animating = [...gifts.values()].some(o => o.anim || o.shakeT0 >= 0);
        if (!animating && !dirty) return;
        if (t - last < 30) return;
        last = t;
        dirty = false;
        for (const o of gifts.values()) {
            if (o.anim) {
                const p = Math.min(1, (t - o.anim.t0) / o.anim.dur);
                const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
                o.group.position.lerpVectors(o.anim.from, o.anim.to, e);
                o.group.position.y += Math.sin(Math.PI * p) * o.anim.arc;
                const base = o.state === 'wrapped' ? o.k : 1;
                if (o.group.scale.x < base) o.group.scale.setScalar(Math.max(0.01, base * Math.min(1, p * 1.4)));
                if (p >= 1) {
                    o.group.position.copy(o.anim.to);
                    o.group.scale.setScalar(base);
                    o.anim = null;
                }
            }
            if (!o.anim) o.group.position.y = o.target.y + o.lift;
            if (o.shakeT0 >= 0) {
                const p = (t - o.shakeT0) / 650;
                const w = Math.sin(p * Math.PI * 7) * (1 - p) * 0.25;
                o.group.rotation.z = w;
                o.group.rotation.x = w * 0.4;
                o.group.traverse(c => {
                    // Tissue paper rustles a beat behind the bag.
                    if (c.userData.tissue) c.rotation.z = Math.sin(p * Math.PI * 9 + 1) * (1 - p) * 0.4;
                });
                if (p >= 1) {
                    o.group.rotation.z = 0;
                    o.group.rotation.x = 0;
                    o.group.traverse(c => { if (c.userData.tissue) c.rotation.z = 0; });
                    o.shakeT0 = -1;
                }
            }
        }
        renderer.render(scene, camera);
        if (viewChanged) {
            viewChanged = false;
            handlers.onView?.(userMoved);
        }
    };
    renderer.setAnimationLoop(tick);

    const raycaster = new THREE.Raycaster();
    const api: TableScene = {
        update,
        resize(w, h) {
            width = Math.max(1, w);
            height = Math.max(1, h);
            renderer.setSize(width, height, false);
            frame(lastExtent, !userMoved);
        },
        pick(x, y) {
            raycaster.setFromCamera(new THREE.Vector2((x / width) * 2 - 1, -(y / height) * 2 + 1), camera);
            const targets: THREE.Object3D[] = [...[...gifts.values()].filter(o => o.group.visible).map(o => o.group), ...[...pawns.values()].map(p => p.group)];
            for (const hit of raycaster.intersectObjects(targets, true)) {
                if (hit.object.userData.giftId) return { giftId: hit.object.userData.giftId as string };
                if (hit.object.userData.playerId) return { playerId: hit.object.userData.playerId as string };
            }
            return null;
        },
        project(x, y, z) {
            const v = new THREE.Vector3(x, y, z).project(camera);
            return { x: ((v.x + 1) / 2) * width, y: ((1 - v.y) / 2) * height, behind: v.z > 1 };
        },
        shake(giftId) {
            const o = gifts.get(giftId);
            if (o) o.shakeT0 = performance.now();
        },
        resetView() {
            frame(lastExtent, true);
        },
        setHandlers(h) {
            handlers = h;
        },
        dispose() {
            renderer.setAnimationLoop(null);
            controls.dispose();
            canvas.removeEventListener('pointerdown', onDown, { capture: true });
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
            scene.traverse(o => {
                const m = o as THREE.Mesh;
                if (m.geometry) m.geometry.dispose();
            });
            for (const m of mats.values()) m.dispose();
            renderer.dispose();
        },
    };
    return api;
}
