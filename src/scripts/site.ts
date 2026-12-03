/**
 * Site-wide progressive enhancement: mobile menu, sticky-header state,
 * scroll-reveal, and the stat-strip count-up. No framework, no dependencies.
 * Fully inert under prefers-reduced-motion.
 */

// Static import: with build.inlineStylesheets: 'always' this is inlined
// into every page's <head> at build time like the rest of the site's CSS
// (see astro.config.mjs). Importing it dynamically alongside the JS below
// instead made Vite's runtime also try to fetch/preload a separate hashed
// CSS file that inlining never emits to disk — a real broken request,
// caught by Lighthouse's best-practices "errors-in-console" audit.
import 'glightbox/dist/css/glightbox.min.css';

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function initMobileMenu(): void {
  const toggle = document.querySelector<HTMLButtonElement>('[data-nav-toggle]');
  const menu = document.querySelector<HTMLElement>('[data-mobile-menu]');
  if (!toggle || !menu) return;

  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') === 'true';
    toggle.setAttribute('aria-expanded', String(!open));
    toggle.setAttribute('aria-label', open ? 'Open menu' : 'Close menu');
    menu.hidden = open;
  });
}

function initMegaMenu(): void {
  const triggers = document.querySelectorAll<HTMLButtonElement>('[data-mega-trigger]');
  if (triggers.length === 0) return;

  function closeAll(except?: HTMLButtonElement): void {
    triggers.forEach((btn) => {
      if (btn === except) return;
      btn.setAttribute('aria-expanded', 'false');
      const panelId = btn.getAttribute('aria-controls');
      const panel = panelId ? document.getElementById(panelId) : null;
      if (panel) panel.hidden = true;
    });
  }

  // Desktop dropdowns also open on mouse hover. Click and keyboard still
  // work exactly as before (touch and keyboard users never get a hover), so
  // this is an addition, not a replacement. The mobile accordion shares
  // [data-mega] but lives outside .site-header__nav, so it stays click-only.
  const hoverCapable = window.matchMedia('(hover: hover) and (pointer: fine)');
  const desktopMegas = document.querySelectorAll<HTMLElement>('.site-header__nav [data-mega]');

  triggers.forEach((trigger) => {
    trigger.addEventListener('click', (event) => {
      const panelId = trigger.getAttribute('aria-controls');
      const panel = panelId ? document.getElementById(panelId) : null;
      if (!panel) return;
      const open = trigger.getAttribute('aria-expanded') === 'true';
      // A mouse user's pointer is already over the trigger when they click
      // it, so hover has just opened the panel — toggling here would snap
      // it shut again. `detail > 0` leaves keyboard activation (Enter/Space,
      // detail === 0) as a normal toggle.
      const hoveredDesktopMega =
        hoverCapable.matches &&
        event.detail > 0 &&
        trigger.closest('.site-header__nav [data-mega]')?.matches(':hover');
      if (open && hoveredDesktopMega) return;
      closeAll(open ? undefined : trigger);
      trigger.setAttribute('aria-expanded', String(!open));
      panel.hidden = open;
    });
  });

  desktopMegas.forEach((mega) => {
    const trigger = mega.querySelector<HTMLButtonElement>('[data-mega-trigger]');
    const panel = mega.querySelector<HTMLElement>('[data-mega-panel]');
    if (!trigger || !panel) return;
    let closeTimer: number | undefined;

    mega.addEventListener('pointerenter', (event) => {
      if (event.pointerType !== 'mouse') return;
      window.clearTimeout(closeTimer);
      closeAll(trigger);
      trigger.setAttribute('aria-expanded', 'true');
      panel.hidden = false;
    });

    // Short grace period: the panel sits 10px below its trigger, and the
    // pointer has to cross that gap without the menu closing under it.
    mega.addEventListener('pointerleave', (event) => {
      if (event.pointerType !== 'mouse') return;
      closeTimer = window.setTimeout(() => {
        trigger.setAttribute('aria-expanded', 'false');
        panel.hidden = true;
      }, 180);
    });
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const openTrigger = Array.from(triggers).find(
      (btn) => btn.getAttribute('aria-expanded') === 'true',
    );
    if (!openTrigger) return;
    closeAll();
    openTrigger.focus();
  });

  document.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    if (target.closest('[data-mega]')) return;
    closeAll();
  });
}

// Two independent filter dimensions (industry tabs, service dropdown) that
// narrow the same grid together (AND, not OR); "All" always matches.
function initProjectFilter(): void {
  const cards = document.querySelectorAll<HTMLElement>('[data-project-sector]');
  const empty = document.querySelector<HTMLElement>('[data-project-empty]');
  const groups = document.querySelectorAll<HTMLElement>('[data-filter-group]');
  if (groups.length === 0 || cards.length === 0) return;

  const active: Record<string, string> = { industry: 'All', service: 'All' };

  function applyFilters(): void {
    let visibleCount = 0;
    cards.forEach((card) => {
      const sectorMatch =
        active.industry === 'All' || card.dataset.projectSector === active.industry;
      const services = (card.dataset.projectServices ?? '').split(' ');
      const serviceMatch = active.service === 'All' || services.includes(active.service);
      const match = sectorMatch && serviceMatch;
      card.hidden = !match;
      if (match) visibleCount += 1;
    });
    if (empty) empty.hidden = visibleCount > 0;
  }

  groups.forEach((group) => {
    const groupName = group.dataset.filterGroup;
    if (!groupName) return;
    if (group instanceof HTMLSelectElement) {
      const select = () => {
        active[groupName] = group.value;
        applyFilters();
      };
      group.addEventListener('change', select);
      // A browser may restore the previous choice on "back".
      select();
      return;
    }
    const tabs = group.querySelectorAll<HTMLButtonElement>('.filter-tab');
    tabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        tabs.forEach((t) => t.setAttribute('aria-pressed', 'false'));
        tab.setAttribute('aria-pressed', 'true');
        active[groupName] = tab.dataset.filter ?? 'All';
        applyFilters();
      });
    });
  });
}

// Fields the form validates client-side. novalidate on the <form> element
// suppresses the browser's native error bubbles (inconsistent styling,
// don't reliably reach screen readers) — this replaces that with inline,
// aria-describedby-linked errors instead, not with nothing.
const VALIDATED_FIELD_IDS = ['name', 'email', 'message'];

function fieldErrorMessage(field: HTMLInputElement | HTMLTextAreaElement): string {
  const label =
    field.labels?.[0]?.textContent?.replace(/\s*\(optional\)\s*/, '').trim() ?? 'This field';
  if (field.validity.valueMissing) return `${label} is required.`;
  if (field.validity.typeMismatch) return `Enter a valid email address.`;
  return `${label} isn't valid.`;
}

function validateField(field: HTMLInputElement | HTMLTextAreaElement): boolean {
  const errorEl = document.getElementById(`${field.id}-error`);
  if (!errorEl) return true;

  if (field.validity.valid) {
    field.removeAttribute('aria-invalid');
    errorEl.hidden = true;
    errorEl.textContent = '';
    return true;
  }

  field.setAttribute('aria-invalid', 'true');
  errorEl.hidden = false;
  errorEl.textContent = fieldErrorMessage(field);
  return false;
}

function initEnquiryForm(): void {
  const form = document.querySelector<HTMLFormElement>('[data-enquiry-form]');
  const status = document.querySelector<HTMLElement>('[data-form-status]');
  if (!form || !status) return;

  const submitButton = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  const validatedFields = VALIDATED_FIELD_IDS.map((id) =>
    form.querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${id}`),
  ).filter((field): field is HTMLInputElement | HTMLTextAreaElement => field !== null);

  // Re-validate a field as the visitor fixes it, rather than only on the
  // next submit attempt — but only once it's already been flagged, so
  // errors don't appear before anyone has tried to submit.
  for (const field of validatedFields) {
    field.addEventListener('input', () => {
      if (field.getAttribute('aria-invalid') === 'true') validateField(field);
    });
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();

    const results = validatedFields.map((field) => validateField(field));
    if (results.includes(false)) {
      const firstInvalid = validatedFields.find(
        (field) => field.getAttribute('aria-invalid') === 'true',
      );
      firstInvalid?.focus();
      return;
    }

    const honeypot = form.querySelector<HTMLInputElement>('#company-website');
    if (honeypot && honeypot.value.trim() !== '') {
      // Silently "succeed" for the bot without ever hitting the network —
      // never tell an automated submitter which signal caught it.
      status.hidden = false;
      status.dataset.state = 'success';
      status.textContent = "Thanks — we'll be in touch shortly.";
      form.reset();
      return;
    }

    if (submitButton) submitButton.disabled = true;
    status.hidden = true;

    try {
      const response = await fetch(form.action, {
        method: form.method,
        body: new FormData(form),
        headers: { Accept: 'application/json' },
      });

      if (!response.ok) throw new Error(`Request failed: ${response.status}`);

      status.dataset.state = 'success';
      status.textContent = "Thanks — we'll be in touch shortly.";
      form.reset();
    } catch {
      // No server-side handler exists yet (hosting/serverless platform not
      // chosen — see CLAUDE.md). This is the honest fallback until one
      // does: never claim success for a submission that went nowhere.
      status.dataset.state = 'error';
      status.textContent =
        'Something went wrong sending this. Please email info@cgcontrols.ie directly for now.';
    } finally {
      status.hidden = false;
      if (submitButton) submitButton.disabled = false;
    }
  });
}

async function initLightbox(): Promise<void> {
  const triggers = document.querySelectorAll<HTMLAnchorElement>('[data-glightbox]');
  if (triggers.length === 0) return;

  // Code-split: only pages that actually have a gallery/diagram image pay
  // for this chunk (see CLAUDE.md performance budget). CSS is imported
  // statically above, not here — see that comment.
  const { default: GLightbox } = await import('glightbox');

  GLightbox({
    selector: '[data-glightbox]',
    touchNavigation: true,
    keyboardNavigation: true,
    closeOnOutsideClick: true,
    zoomable: true,
    draggable: !reduceMotion,
    loop: false,
    openEffect: reduceMotion ? 'none' : 'zoom',
    closeEffect: reduceMotion ? 'none' : 'zoom',
    slideEffect: reduceMotion ? 'none' : 'slide',
  });
}

function initHeaderScroll(): void {
  const header = document.querySelector<HTMLElement>('[data-site-header]');
  if (!header) return;

  const onScroll = () => {
    header.dataset.scrolled = String(window.scrollY > 40);
  };
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });
}

function initReveal(): void {
  const targets = document.querySelectorAll<HTMLElement>('[data-reveal]');
  if (targets.length === 0) return;

  // Content is visible by default in CSS (works with no JS at all). Only
  // once we're committed to actually running the reveal do we opt in via
  // this class — then, and only then, does [data-visible="false"] hide
  // anything. See src/styles/global.css.
  if (reduceMotion || typeof IntersectionObserver === 'undefined') return;

  document.documentElement.classList.add('js-reveal');

  const hero = document.querySelector<HTMLElement>('[data-reveal="hero"]');
  const scrollTargets = new Set(targets);
  if (hero) scrollTargets.delete(hero);

  scrollTargets.forEach((el) => {
    el.dataset.visible = 'false';
  });

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const el = entry.target as HTMLElement;
        el.dataset.visible = 'true';
        if (el.dataset.reveal === 'stats') animateStats(el);
        observer.unobserve(el);
      }
    },
    { threshold: 0.2 },
  );

  scrollTargets.forEach((el) => observer.observe(el));

  // Hero content: reveal shortly after load, not scroll-triggered.
  if (hero) {
    hero.dataset.visible = 'false';
    window.setTimeout(() => {
      hero.dataset.visible = 'true';
    }, 60);
  }
}

function animateStats(container: HTMLElement): void {
  const counters = container.querySelectorAll<HTMLElement>('[data-count-to]');
  const duration = 900;
  const start = performance.now();

  const step = (now: number) => {
    const progress = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - progress, 3);
    counters.forEach((el) => {
      const target = Number(el.dataset.countTo ?? '0');
      const suffix = el.dataset.countSuffix ?? '';
      el.textContent = `${Math.round(target * eased)}${suffix}`;
    });
    if (progress < 1) requestAnimationFrame(step);
  };

  if (reduceMotion) {
    counters.forEach((el) => {
      const target = el.dataset.countTo ?? '0';
      const suffix = el.dataset.countSuffix ?? '';
      el.textContent = `${target}${suffix}`;
    });
    return;
  }

  requestAnimationFrame(step);
}

// The Decap-era "Edit this page" floating link (BaseLayout's old cmsEntry
// prop + this file's initCmsEditAffordance()) relied on checking a plain
// `decap-cms-user` localStorage key for login state — Decap's own backend
// wrote that key client-side. Keystatic's GitHub storage mode instead
// authenticates via an httpOnly session cookie (confirmed by reading
// @keystatic/core's own API handler source, not assumed), which public-
// page JS cannot read at all — there is no safe client-side way to detect
// a logged-in editor any more, so this feature was removed rather than
// faked. An editor still reaches any entry directly from Keystatic's own
// admin dashboard at /keystatic/. See docs/CMS-KEYSTATIC.md.

initMobileMenu();
initMegaMenu();
initProjectFilter();
initEnquiryForm();
initHeaderScroll();
initReveal();
void initLightbox();
