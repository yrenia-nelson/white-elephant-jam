import * as THREE from 'three';
import { drawRug, type WovenStyle } from '../rug';
import { weakDevice } from '../gpuBudget';

// These surfaces are painted once when the room is built. The marks live in the room's
// coordinates so they turn with the seats, and don't add any objects to pick or animate.
type Brush = CanvasRenderingContext2D;
function surface(w: number, h: number, fallback: string, paint: (ctx: Brush) => void) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const material = new THREE.MeshBasicMaterial({ color: fallback });
    material.userData.own = true; // drop() releases both the material and its map
    if (ctx) {
        paint(ctx);
        material.color.set('#fff');
        material.map = new THREE.CanvasTexture(canvas);
        material.map.colorSpace = THREE.SRGBColorSpace;
    }
    return material;
}

/** Six courses of staggered floorboards. The ends and grain wrap across the tile seam. */
export function floorboards(dark: boolean, span: number) {
    const planks = dark ? ['#523832', '#493231', '#553a34', '#4d3530'] : ['#dca574', '#e1ad7b', '#d79e6d', '#e5b381'];
    const material = surface(512, 512, planks[0], ctx => {
        ctx.scale(512 / 600, 512 / 600);
        ctx.fillStyle = dark ? '#362326' : '#bd835b';
        ctx.fillRect(0, 0, 600, 600);
        for (let row = 0; row < 6; row++) {
            const y = row * 100;
            for (const x of [row * 227 % 600 - 600, row * 227 % 600]) {
                ctx.fillStyle = planks[row % planks.length];
                ctx.fillRect(x + 1, y + 1, 598, 98);
                ctx.fillStyle = dark ? '#fff1c513' : '#ffe9b864';
                ctx.fillRect(x + 2, y + 1, 596, 3);
                for (let i = 0; i < 7; i++) {
                    ctx.fillStyle = i % 2 ? '#4b1e130e' : '#ffefca12';
                    ctx.fillRect(x + (row * 31 + i * 101) % 330, y + 12 + 12 * i, 60 + (row * 73 + i * 67) % 205, 2 + i % 3);
                }
            }
        }
    });
    if (material.map) {
        material.map.wrapS = material.map.wrapT = THREE.RepeatWrapping;
        material.map.repeat.set(span / 6, span / 6);
    }
    return material;
}

export function wovenRug(style: WovenStyle, w: number, h: number, dark: boolean) {
    const width = weakDevice() ? 512 : 1024;
    const height = Math.round(width * h / w);
    return surface(width, height, dark ? '#214744' : '#87b4a2', ctx => {
        ctx.scale(width / w, height / h);
        drawRug(ctx, style, w, h, dark);
    });
}

/** A plain ivory cloth with the stitching confined to the outer hem. */
export function tablecloth(style: WovenStyle, w: number, h: number) {
    const width = weakDevice() ? 512 : 1024;
    const height = Math.round(width * h / w);
    const ivory = '#fffaf0';
    const material = surface(width, height, ivory, ctx => {
        ctx.scale(width / w, height / h);
        ctx.fillStyle = ivory;
        ctx.fillRect(0, 0, w, h);
        ctx.beginPath();
        ctx.roundRect(0.155, 0.155, w - 0.31, h - 0.31, 0.18);
        ctx.strokeStyle = { winter: '#36645a', hearthside: '#973538', midnight: '#263961' }[style];
        ctx.lineWidth = 0.13;
        ctx.stroke();
        ctx.strokeStyle = '#ffe6b4';
        ctx.lineWidth = 0.032;
        ctx.setLineDash([0.11, 0.075]);
        ctx.stroke();
    });
    // ExtrudeGeometry's cap UVs are the original shape coordinates, centred on (0, 0).
    material.map?.offset.set(0.5, 0.5);
    material.map?.repeat.set(1 / w, 1 / h);
    return material;
}
