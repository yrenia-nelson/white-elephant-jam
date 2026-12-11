import * as THREE from 'three';

/**
 * An IOU card's face: the letters in the ribbon's color on cream. The table and the unwrap both
 * draw it. It's drawn at 512x384: in the unwrap the card comes up close, and at 128x96 the letters
 * went soft. And it's marked as sRGB (as the canvas is), or the ribbon's color comes out pale.
 */
export function iouTexture(color: string): THREE.CanvasTexture {
    const S = 4;
    const c = document.createElement('canvas');
    c.width = 128 * S; c.height = 96 * S;
    const ctx = c.getContext('2d');
    if (ctx) {
        ctx.scale(S, S);
        ctx.fillStyle = '#fffdf5';
        ctx.fillRect(0, 0, 128, 96);
        ctx.fillStyle = color;
        ctx.font = 'bold 44px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('IOU', 64, 46);
        ctx.fillRect(16, 78, 96, 5);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
}
