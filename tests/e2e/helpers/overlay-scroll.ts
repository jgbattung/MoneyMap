import { expect, type ElementHandle, type Locator, type Page } from "@playwright/test";

// Proves that a user can reach every control of an open drawer, sheet, dialog or popover.
//
// A control is reachable when its whole box can be brought inside the viewport and every
// clipping ancestor by wheel scrolling over the overlay. Playwright's own actions scroll
// elements into view by means a user does not have, so nothing here clicks, focuses or
// calls scrollIntoView: only real wheel events move the content.

// Radix renders hidden native inputs and selects beside its triggers, marked aria-hidden.
const CONTROLS = ["input", "textarea", "button", '[role="combobox"]', '[role="switch"]', '[role="checkbox"]']
  .map((selector) => `${selector}:not([aria-hidden="true"])`)
  .join(", ");

const MAX_WHEELS = 40; // per control
const MAX_IDLE_WHEELS = 3; // wheels in a row that move nothing before a control counts as stuck

type Handle = ElementHandle<SVGElement | HTMLElement>;

// Reads where a control is, how far to wheel to bring it in, and where to put the pointer.
// Waits for the position to hold still for `stillFrames` first, because a wheel event scrolls
// asynchronously. Pass 0 only when nothing has moved since the last wait. Pass the position before
// the wheel as `from`: once the control has left it, the scroll has begun and a shorter wait will do.
function measure(control: Handle, overlay: Handle, stillFrames = 8, from?: number) {
  return control.evaluate(async (el, { overlayEl, stillFrames, from }) => {
    const TOLERANCE = 1; // px, for fractional layout

    let lastTop = el.getBoundingClientRect().top;
    for (let still = 0; still < (from === undefined || lastTop === from ? stillFrames : 3); ) {
      await new Promise(requestAnimationFrame);
      const top = el.getBoundingClientRect().top;
      still = top === lastTop ? still + 1 : 0;
      lastTop = top;
    }

    type Area = { top: number; right: number; bottom: number; left: number };
    const viewport: Area = { top: 0, left: 0, right: window.innerWidth, bottom: window.innerHeight };

    // The part of `area` left visible by `node` and everything around it.
    const clip = (node: Element | null, area: Area): Area => {
      for (let n = node; n && n !== document.body; n = n.parentElement) {
        const style = getComputedStyle(n);
        if (style.overflowX !== "visible" || style.overflowY !== "visible") {
          const r = n.getBoundingClientRect();
          const top = r.top + n.clientTop;
          const left = r.left + n.clientLeft;
          area = {
            top: Math.max(area.top, top),
            left: Math.max(area.left, left),
            right: Math.min(area.right, left + n.clientWidth),
            bottom: Math.min(area.bottom, top + n.clientHeight),
          };
        }
        if (style.position === "fixed") break; // laid out against the viewport
      }
      return area;
    };

    const box = el.getBoundingClientRect();
    const visible = clip(el.parentElement, viewport);
    const inside =
      el.isConnected &&
      box.width > 0 &&
      box.height > 0 &&
      box.top >= visible.top - TOLERANCE &&
      box.left >= visible.left - TOLERANCE &&
      box.right <= visible.right + TOLERANCE &&
      box.bottom <= visible.bottom + TOLERANCE;

    // Wheel over the control's own scroll container, or over the overlay when it has none.
    let scroller: Element = overlayEl;
    for (let n = el.parentElement; n && overlayEl.contains(n); n = n.parentElement) {
      const overflowY = getComputedStyle(n).overflowY;
      if ((overflowY === "auto" || overflowY === "scroll") && n.scrollHeight > n.clientHeight) {
        scroller = n;
        break;
      }
    }
    const r = scroller.getBoundingClientRect();
    const over = clip(scroller.parentElement, viewport);
    const pointer = {
      x: (Math.max(r.left, over.left) + Math.min(r.right, over.right)) / 2,
      y: (Math.max(r.top, over.top) + Math.min(r.bottom, over.bottom)) / 2,
    };

    // Positive scrolls down, negative scrolls up. Brings the control to the top of its scroll container,
    // so the controls after it are often in view already and need no wheel of their own.
    const wheelBy = Math.floor(box.top - Math.max(r.top, over.top));

    return { inside, top: box.top, wheelBy, pointer };
  }, { overlayEl: overlay, stillFrames, from });
}

function describe(control: Handle) {
  return control.evaluate((el) => {
    const text = (node: Element | null | undefined) => node?.textContent?.trim() ?? "";
    const value = (node: Element) => (node instanceof HTMLInputElement ? node.value : "");
    // For an unnamed control: the nearest text or field value around it.
    const beside = () => {
      for (let n = el.parentElement; n; n = n.parentElement) {
        const near = text(n) || Array.from(n.querySelectorAll("input"), value).find(Boolean);
        if (near) return `unnamed, beside "${near}"`;
      }
      return "unnamed";
    };
    const labels = "labels" in el ? Array.from((el as HTMLInputElement).labels ?? []) : [];
    const name =
      el.getAttribute("aria-label") ||
      labels.map(text).join(" ") ||
      text(el) ||
      el.getAttribute("placeholder") ||
      beside();
    return `${el.getAttribute("role") ?? el.tagName.toLowerCase()}: ${name}`;
  });
}

// Waits for the opening transition or animation of the overlay to end. A cancelled one rejects, but has ended too.
export async function settle(overlay: Locator) {
  await overlay.evaluate((el) =>
    Promise.allSettled(el.getAnimations({ subtree: true }).map((animation) => animation.finished))
  );
}

/** Wheels over the overlay to reach each visible control and returns the ones it cannot reach. */
export async function findUnreachableControls(page: Page, overlay: Locator): Promise<string[]> {
  await settle(overlay);
  const overlayHandle = (await overlay.elementHandle())!;
  const unreachable: string[] = [];
  let checked = 0;

  for (const control of (await overlay.locator(CONTROLS).elementHandles()) as Handle[]) {
    if (!(await control.isVisible())) continue;
    checked++;

    // The overlay has settled, and the previous control's last measurement waited for its scroll to end.
    let position = await measure(control, overlayHandle, 0);
    for (let wheels = 0, idle = 0; !position.inside && wheels < MAX_WHEELS && idle < MAX_IDLE_WHEELS; wheels++) {
      await page.mouse.move(position.pointer.x, position.pointer.y);
      await page.mouse.wheel(0, position.wheelBy);
      const next = await measure(control, overlayHandle, 8, position.top);
      idle = next.top === position.top ? idle + 1 : 0;
      position = next;
    }
    if (!position.inside) unreachable.push(await describe(control));
  }

  expect(checked, "the overlay should contain controls to check").toBeGreaterThan(0);
  return unreachable;
}

/** Fails with the names of every visible control that wheel scrolling cannot bring on screen. */
export async function expectControlsReachable(page: Page, overlay: Locator) {
  expect(await findUnreachableControls(page, overlay), "controls cut off, not reachable by scrolling").toEqual([]);
}

/** Fails with the names of the controls that are not fully on screen right now. Scrolls nothing. */
export async function expectFullyVisible(overlay: Locator, controls: Locator[], when: string) {
  const overlayHandle = (await overlay.elementHandle())!;
  const cutOff: string[] = [];
  for (const [i, locator] of controls.entries()) {
    const control = (await locator.elementHandle())!;
    // The first wait covers them all: nothing scrolls in between.
    if (!(await measure(control, overlayHandle, i === 0 ? 8 : 0)).inside) cutOff.push(await describe(control));
  }
  expect(cutOff, `controls not fully visible ${when}`).toEqual([]);
}
