import { test } from '@playwright/test';
import { tabletLandscape, tabletPortrait } from './screens';

test.use({ hasTouch: true, isMobile: true });

for (const painted of [false, true])
  for (const screen of [tabletLandscape, tabletPortrait])
    test(`probe ${String(screen.width)} painted ${String(painted)}`, async ({ page }) => {
      await page.setViewportSize(screen);
      const session = await page.context().newCDPSession(page);
      await page.goto('/prototype.html#/agents/orchestrators/run-105/chat');
      const log = page.getByRole('log');
      await log.waitFor();
      const seen = await log.evaluate(async (element, paint) => {
        const events: string[] = [];
        Object.assign(window, { events });
        for (const type of ['touchstart', 'touchend', 'touchcancel', 'pointercancel', 'scroll'])
          document.addEventListener(
            type,
            (event) => events.push(`${type} ${(event.target as Element).tagName} ${String(element.scrollTop)}`),
            {
              capture: true,
              passive: true,
            },
          );
        if (paint) {
          await document.fonts.ready;
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        }
        const box = element.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + 10);
        return {
          x: box.x + box.width / 2,
          y: box.y + 10,
          note: `${String(element.scrollTop)} hit=${hit?.getAttribute('class')?.slice(0, 40) ?? ''} paint=${performance
            .getEntriesByType('paint')
            .map((entry) => entry.name)
            .join()}`,
        };
      }, painted);
      await session.send('Input.synthesizeScrollGesture', {
        x: seen.x,
        y: seen.y,
        xDistance: -40,
        yDistance: 200,
        gestureSourceType: 'touch',
        preventFling: true,
      });
      const after = await log.evaluate(async (element) => {
        const atResolve = element.scrollTop;
        for (let frame = 0; frame < 90; frame += 1) await new Promise((done) => requestAnimationFrame(done));
        const events = (window as unknown as { events: string[] }).events;
        return `resolve=${String(atResolve)} later=${String(element.scrollTop)} count=${String(events.length)} ${events.slice(0, 5).join(' | ')}`;
      });
      console.log(`PROBE ${String(screen.width)} painted=${String(painted)} start=${seen.note} ${after}`);
    });
