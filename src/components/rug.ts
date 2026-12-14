import type { RoomStyle } from '../../shared/protocol';

type Brush = CanvasRenderingContext2D;
export type WovenStyle = Exclude<RoomStyle, 'classic'>;

// A traditional eight-pointed star, woven from eight diamond petals.
function star(ctx: Brush, x: number, y: number, r: number) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(r, r);
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
        ctx.moveTo(0, -0.14);
        ctx.lineTo(0.19, -0.57);
        ctx.lineTo(0, -1);
        ctx.lineTo(-0.19, -0.57);
        ctx.closePath();
        ctx.rotate(Math.PI / 4);
    }
    ctx.fill();
    ctx.restore();
}

function winter(ctx: Brush, w: number, h: number, dark: boolean) {
    const field = dark ? '#214744' : '#87b4a2';
    const pine = dark ? '#112e30' : '#38685e';
    const wool = dark ? '#c59871' : '#ffe1a1';
    const inset = (margin: number, color: string) => {
        ctx.fillStyle = color;
        ctx.fillRect(margin, margin, w - margin * 2, h - margin * 2);
    };
    inset(0, pine);
    inset(0.07, wool);
    inset(0.12, dark ? '#823a39' : '#ad4337');
    inset(0.57, wool);
    inset(0.62, pine);
    inset(0.77, field);
    // Fit a whole number of diamonds between each pair of corner stars.
    ctx.fillStyle = wool;
    for (const x of [0.345, w - 0.345]) for (const y of [0.345, h - 0.345]) star(ctx, x, y, 0.24);
    for (const length of [w, h, w, h]) {
        const count = Math.round((length - 0.69) / 0.68);
        for (let i = 1; i < count; i++) {
            const x = 0.345 + i * (length - 0.69) / count;
            ctx.save();
            ctx.translate(x, 0.345);
            ctx.rotate(Math.PI / 4);
            ctx.fillRect(-0.12, -0.12, 0.24, 0.24);
            ctx.fillStyle = pine;
            ctx.fillRect(-0.045, -0.045, 0.09, 0.09);
            ctx.restore();
        }
        ctx.translate(length, 0);
        ctx.rotate(Math.PI / 2);
    }
    // Keep the field low contrast behind the pawns, gold turn ring and chat.
    ctx.beginPath();
    ctx.rect(0.77, 0.77, w - 1.54, h - 1.54);
    ctx.clip();
    ctx.fillStyle = dark ? '#93cdc428' : '#fff6cc55';
    for (let i = -Math.ceil(w / 2); i <= w / 2; i++) {
        for (let j = -Math.ceil(h / 2); j <= h / 2; j++) {
            const x = w / 2 + i * 1.22, y = h / 2 + j * 1.22;
            if ((i + j) % 2) star(ctx, x, y, 0.37);
            else {
                ctx.fillRect(x - 0.1, y - 0.032, 0.2, 0.064);
                ctx.fillRect(x - 0.032, y - 0.1, 0.064, 0.2);
            }
        }
    }
}

/** Cross two sets of stripes so the overlapping threads make the darker checks. */
function hearthside(ctx: Brush, w: number, h: number, dark: boolean) {
    ctx.fillStyle = dark ? '#742d3b' : '#b3474a';
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    const reach = Math.max(w, h);
    for (let axis = 0; axis < 2; axis++) {
        for (let i = -Math.ceil(reach / 4); i <= reach / 4; i++) {
            const x = i * 2.15;
            ctx.fillStyle = '#241c354d';
            ctx.fillRect(x - 0.38, -reach, 0.76, 2 * reach);
            ctx.fillStyle = '#162b39a6';
            for (const dx of [-0.46, -0.21, 0.16, 0.41]) ctx.fillRect(x + dx, -reach, 0.05, 2 * reach);
            ctx.fillStyle = '#ffe6bc54';
            for (const dx of [-0.06, 0.03]) ctx.fillRect(x + dx, -reach, 0.03, 2 * reach);
            ctx.fillStyle = '#ffc662a6';
            ctx.fillRect(x + 1.05, -reach, 0.05, 2 * reach);
        }
        ctx.rotate(Math.PI / 2);
    }
    ctx.restore();
    ctx.lineWidth = 0.24;
    ctx.strokeStyle = '#531e2c';
    ctx.strokeRect(0.12, 0.12, w - 0.24, h - 0.24);
    ctx.strokeStyle = '#f4c886';
    ctx.lineWidth = 0.04;
    ctx.setLineDash([0.1, 0.07]);
    ctx.strokeRect(0.12, 0.12, w - 0.24, h - 0.24);
}

function midnight(ctx: Brush, w: number, h: number, dark: boolean) {
    ctx.fillStyle = dark ? '#162241' : '#2c416d';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#ddb877';
    for (const inset of [0.13, 0.25]) {
        ctx.lineWidth = inset === 0.13 ? 0.05 : 0.025;
        ctx.strokeRect(inset, inset, w - 2 * inset, h - 2 * inset);
    }
    // A staggered repeat of gold four-point stars and smaller pinpricks of light.
    for (let y = 0.78, row = 0; y < h - 0.6; y += 1.12, row++) {
        for (let x = 0.88 + (row % 2) * 1.15; x < w - 0.6; x += 2.3) {
            ctx.save();
            ctx.translate(x, y);
            ctx.fillStyle = dark ? '#be9f73' : '#ebc788';
            ctx.beginPath();
            for (let i = 0; i < 4; i++) {
                ctx.lineTo(0, i % 2 ? -0.16 : -0.29);
                ctx.lineTo(0.04, -0.04);
                ctx.rotate(Math.PI / 2);
            }
            ctx.fill();
            ctx.fillStyle = '#adbfe3';
            ctx.fillRect(0.5, 0.23, 0.055, 0.055);
            ctx.fillRect(-0.46, -0.28, 0.07, 0.07);
            ctx.restore();
        }
    }
}

/** The host's sample and the table share the same pattern, in room units. */
export function drawRug(ctx: Brush, style: WovenStyle, w: number, h: number, dark: boolean) {
    ctx.save();
    ({ winter, hearthside, midnight })[style](ctx, w, h, dark);
    ctx.restore();
}
