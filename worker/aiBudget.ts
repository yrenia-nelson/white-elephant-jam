import { DurableObject } from "cloudflare:workers";

/**
 * One counter for the whole site (a single instance, named "global"): how many AI calls were made
 * today, across every game. Players and games are free to create, so per-player caps alone can't
 * bound the bill; this does. Past the cap, suggestions stop until tomorrow (UTC) and the app falls
 * back to its own rules.
 */
export class AiBudget extends DurableObject<Env> {
    /** Takes one call from today's budget; false when it's spent. */
    async take(): Promise<boolean> {
        const day = new Date().toISOString().slice(0, 10);
        const row = await this.ctx.storage.get<{ day: string; used: number }>("usage");
        const used = row?.day === day ? row.used : 0;
        const limit = Number(this.env.AI_DAILY_LIMIT) || 0;
        if (used >= limit) {
            if (used === limit) {
                console.warn(`AI daily budget of ${limit} calls is spent; suggestions are off until tomorrow (UTC).`);
                await this.ctx.storage.put("usage", { day, used: used + 1 }); // warn once
            }
            return false;
        }
        await this.ctx.storage.put("usage", { day, used: used + 1 });
        return true;
    }

    async usage(): Promise<{ day: string; used: number; limit: number }> {
        const day = new Date().toISOString().slice(0, 10);
        const row = await this.ctx.storage.get<{ day: string; used: number }>("usage");
        return { day, used: row?.day === day ? Math.min(row.used, Number(this.env.AI_DAILY_LIMIT) || 0) : 0, limit: Number(this.env.AI_DAILY_LIMIT) || 0 };
    }
}

/** Asks the global budget for one AI call. Fails closed: if the counter can't be reached, no call. */
export async function takeAiBudget(env: Env): Promise<boolean> {
    try {
        return await env.AI_BUDGET.get(env.AI_BUDGET.idFromName("global")).take();
    } catch (e) {
        console.warn("AI budget unavailable:", (e as Error)?.message);
        return false;
    }
}
