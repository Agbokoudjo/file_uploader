import { describe, expect, it } from 'vitest';
import { createLimiter } from '../src/utils';

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('createLimiter', () => {
    it('never runs more than `concurrency` tasks at once', async () => {
        const limit = createLimiter(3);
        let active = 0, peak = 0;
        await Promise.all(Array.from({ length: 20 }, () => limit(async () => {
            peak = Math.max(peak, ++active);
            await delay(5);
            active--;
        })));
        expect(peak).toBe(3);
    });

    it('starts queued tasks in order and returns each result', async () => {
        const limit = createLimiter(2);
        const started: number[] = [];
        const results = await Promise.all([0, 1, 2, 3, 4].map((i) => limit(async () => { started.push(i); await delay(3); return i * 2; })));
        expect(started).toEqual([0, 1, 2, 3, 4]);
        expect(results).toEqual([0, 2, 4, 6, 8]);
    });

    it('keeps going after a failure, and rejects only that task', async () => {
        const limit = createLimiter(1);
        const a = limit(async () => { throw new Error('boom'); });
        const b = limit(async () => 'ok');
        await expect(a).rejects.toThrow('boom');
        await expect(b).resolves.toBe('ok');
    });

    it('turns a synchronous throw into a rejection without blocking the queue', async () => {
        const limit = createLimiter(1);
        const a = limit((() => { throw new Error('sync'); }) as () => Promise<never>);
        const b = limit(async () => 'next');
        await expect(a).rejects.toThrow('sync');
        await expect(b).resolves.toBe('next');
    });

    it.each([0, -1, 1.5, NaN, -Infinity])('rejects an invalid concurrency (%s)', (n) => {
        expect(() => createLimiter(n)).toThrow(TypeError);
    });

    it('accepts Infinity, as p-limit does: every task starts at once', async () => {
        const limit = createLimiter(Infinity);
        let active = 0, peak = 0;
        await Promise.all(Array.from({ length: 10 }, () => limit(async () => {
            peak = Math.max(peak, ++active);
            await delay(5);
            active--;
        })));
        expect(peak).toBe(10);
    });

    it('stays fast and ordered with many queued tasks', async () => {
        const limit = createLimiter(5);
        const started: number[] = [];
        const t0 = performance.now();
        await Promise.all(Array.from({ length: 30000 }, (_, i) => limit(async () => { started.push(i); })));
        expect(started).toEqual(Array.from({ length: 30000 }, (_, i) => i));
        expect(performance.now() - t0).toBeLessThan(2000);
    });
});