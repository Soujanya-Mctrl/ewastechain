import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ROLE_DIRECTORY, RoleIcon, type RoleId } from './App';
import {
  ArrowRightIcon,
  BrandIcon,
  CheckCircleIcon,
  ClockIcon,
  EyeOffIcon,
  LockIcon,
  WalletShieldIcon,
} from './Icons';

const HERO_IMAGE = '/images/hero-nature.jpg';
const PROBLEM_IMAGE_1 = '/images/problem-earth.jpg';
const PROBLEM_IMAGE_2 = '/images/problem-leaf.jpg';

/** Interactive lifecycle stages shown in the "How it works" stepper. */
const STEPS = [
  {
    num: '01',
    title: 'REGISTER DEVICE',
    role: 'Device Owner',
    roleId: 'owner' as const,
    status: 'Registered',
    version: 'v0',
    detail: 'Sign in to register a device and open Claim #01.',
  },
  {
    num: '02',
    title: 'CONFIRM COLLECTION',
    role: 'Collection Point',
    roleId: 'collector' as const,
    status: 'Collected',
    version: 'v0',
    detail: 'Collection point confirms physical handover.',
  },
  {
    num: '03',
    title: 'SUBMIT EVIDENCE',
    role: 'Recycler',
    roleId: 'recycler' as const,
    status: 'Evidence v1',
    version: 'v1',
    detail: 'Recycler attaches evidence (corrections increment v1 → v2).',
  },
  {
    num: '04',
    title: 'REVIEW & CHALLENGE',
    role: 'Reviewer & Dispute Resolver',
    roleId: 'reviewer' as const,
    status: 'Under Review',
    version: 'v1',
    detail: 'Reviewer opens a timed window for owner concerns.',
  },
  {
    num: '05',
    title: 'ISSUE PASSPORT',
    role: 'Device Owner',
    roleId: 'owner' as const,
    status: 'Passport Issued',
    version: 'v1',
    detail: 'Non-transferable passport is minted to the owner wallet.',
  },
] as const;

const MINIMAL_ROLES = [
  { id: 'owner' as const, label: 'Device Owner', summary: 'Registers device, raises concerns, receives passport.' },
  { id: 'collector' as const, label: 'Collection Point', summary: 'Confirms physical handover of the device.' },
  { id: 'recycler' as const, label: 'Recycler', summary: 'Submits or corrects recycling evidence.' },
  { id: 'reviewer' as const, label: 'Reviewer', summary: 'Verifies evidence and opens the review window.' },
  { id: 'resolver' as const, label: 'Dispute Resolver', summary: 'Resolves owner concerns or invalidates claims.' },
] as const;

/**
 * Non-logged-in landing page explaining the e-waste problem, 5-stage claim
 * lifecycle, and role-based access model with scroll-driven transitions.
 */
export function LandingPage({ onLogin }: { onLogin: (role: RoleId) => void }) {
  const [activeStep, setActiveStep] = useState(0);
  const [autoPlay, setAutoPlay] = useState(true);
  const [navFloating, setNavFloating] = useState(false);
  const [navScrolled, setNavScrolled] = useState(false);
  const [navHidden, setNavHidden] = useState(false);
  const [signInOpen, setSignInOpen] = useState(false);
  const [chosenRole, setChosenRole] = useState<RoleId>('owner');
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!autoPlay) return;
    const timer = window.setInterval(() => {
      setActiveStep((prev) => (prev + 1) % STEPS.length);
    }, 3600);
    return () => window.clearInterval(timer);
  }, [autoPlay]);

  // Drive hero blur, photo zoom, parallax, and floating navbar morph/auto-hide via scroll.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let idleTimer = 0;
    const updateHeroScroll = () => {
      rafId = 0;
      const y = window.scrollY;
      const limit = Math.max(window.innerHeight * 0.65, 320);
      const progress = Math.min(1, Math.max(0, y / limit));
      if (!reduced) {
        root.style.setProperty('--hero-progress', progress.toFixed(4));
      }
      setNavFloating(y > 36);
      setNavScrolled(y > window.innerHeight * 0.72);
    };

    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(updateHeroScroll);
      if (window.scrollY > 36) {
        setNavHidden(true);
        window.clearTimeout(idleTimer);
        idleTimer = window.setTimeout(() => setNavHidden(false), 260);
      } else {
        window.clearTimeout(idleTimer);
        setNavHidden(false);
      }
    };

    updateHeroScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
      window.clearTimeout(idleTimer);
    };
  }, []);

  // Trigger blur-to-sharp text reveals and directional card entrances once on scroll.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const targets = root.querySelectorAll<HTMLElement>('[data-reveal]');
    if (typeof IntersectionObserver === 'undefined') {
      targets.forEach((el) => el.classList.add('is-visible'));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.14, rootMargin: '0px 0px -36px 0px' },
    );
    targets.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  const current = STEPS[activeStep];

  return (
    <div className="sol-root" ref={rootRef}>
      <header className={`sol-nav ${navFloating ? 'is-floating' : ''} ${navScrolled ? 'is-scrolled' : ''} ${navHidden ? 'is-hidden' : ''}`}>
        <a className="sol-brand" href="#top" aria-label="E-WasteChain home">
          <span className="sol-brand-mark" aria-hidden="true"><BrandIcon size={16} /></span>
          <span>E-WasteChain</span>
        </a>
        <nav className="sol-nav-links" aria-label="Page sections">
          <a href="#problem">Problem</a>
          <a href="#accountability">Architecture</a>
          <a href="#how-it-works">How it works</a>
          <a href="#roles">Roles</a>
        </nav>
        <div className="sol-nav-actions">
          <a className="sol-ghost-pill" href="?mode=demo">Demo</a>
          <button className="sol-pill-cta sol-pill-cta-sm" type="button" onClick={() => setSignInOpen(true)}>
            <span>Sign in</span>
            <span className="sol-cta-circle" aria-hidden="true"><ArrowRightIcon size={12} /></span>
          </button>
        </div>
      </header>

      <div className="sol-hero-sticky">
        <div className="sol-hero-shell" id="top">
          <div className="sol-hero-bg" aria-hidden="true">
            <img className="sol-hero-photo" src={HERO_IMAGE} alt="" loading="eager" />
            <div className="sol-hero-scrim" />
          </div>

          <div className="sol-wordmark hero-anim hero-anim-1" aria-hidden="true">E-WASTECHAIN</div>

        <div className="sol-hero-bottom">
          <div className="sol-hero-left hero-anim hero-anim-2">
            <p className="sol-hero-kicker">Verifiable e-waste tracking on Base Sepolia.</p>
            <h1 className="sol-hero-title">
              FOLLOW YOUR DEVICE<br />AFTER HANDOVER
            </h1>
          </div>

          <div className="sol-hero-cards hero-anim hero-anim-3">
            <div className="sol-stat-card">
              <div className="sol-stat-badge" aria-hidden="true">
                <CheckCircleIcon size={14} />
              </div>
              <strong>5 ROLES</strong>
              <p>Separated duties per step.</p>
            </div>
            <div className="sol-stat-card">
              <div className="sol-stat-badge" aria-hidden="true">
                <LockIcon size={14} />
              </div>
              <strong>SOULBOUND</strong>
              <p>Bound to owner wallet.</p>
            </div>
          </div>
        </div>
        </div>
      </div>

      <main className="sol-main">
        <section id="problem" className="sol-section">
          <div className="sol-split-head reveal-text" data-reveal="blur">
            <span className="sol-kicker">+ THE PROBLEM</span>
            <div className="sol-head-right">
              <h2 className="sol-two-tone">
                Devices disappear after drop-off.{' '}
                <span>Owners have no proof of what happened next.</span>
              </h2>
            </div>
          </div>

          <div className="sol-duo-grid">
            <article className="sol-feature-panel reveal-card" data-reveal="left" style={{ '--seq': '220ms' } as CSSProperties}>
              <div className="sol-panel-visual sol-panel-photo">
                <img src={PROBLEM_IMAGE_1} alt="Dismantled laptop hardware" loading="lazy" />
                <div className="sol-panel-overlay">
                  <EyeOffIcon size={20} />
                  <span>NO TRAIL</span>
                </div>
              </div>
              <div className="sol-panel-copy">
                <strong>0%</strong>
                <span className="sol-panel-sub">OWNER VISIBILITY</span>
                <p>After handover, you cannot tell if a device was recycled or dumped.</p>
              </div>
            </article>

            <article className="sol-feature-panel reveal-card" data-reveal="right" style={{ '--seq': '380ms' } as CSSProperties}>
              <div className="sol-panel-visual sol-panel-photo">
                <img src={PROBLEM_IMAGE_2} alt="Printed circuit board components" loading="lazy" />
                <div className="sol-panel-overlay">
                  <ClockIcon size={20} />
                  <span>NO REVIEW</span>
                </div>
              </div>
              <div className="sol-panel-copy">
                <strong>1-PARTY</strong>
                <span className="sol-panel-sub">UNCHECKED CLAIMS</span>
                <p>Self-reported receipts lack independent checks or owner recourse.</p>
              </div>
            </article>
          </div>
          <div className="sol-rule-footer reveal-text" data-reveal="blur" style={{ '--seq': '500ms' } as CSSProperties} aria-hidden="true"><span>01</span><span>02</span></div>
        </section>

        <section id="accountability" className="sol-section">
          <div className="sol-split-head reveal-text" data-reveal="blur">
            <span className="sol-kicker">+ ARCHITECTURE</span>
            <div className="sol-head-right">
              <h2 className="sol-two-tone">
                One role per step.{' '}
                <span>Versioned evidence preserves every correction.</span>
              </h2>
              <a className="sol-pill-cta" href="?mode=demo">
                <span>Try interactive demo</span>
                <span className="sol-cta-circle" aria-hidden="true"><ArrowRightIcon size={13} /></span>
              </a>
            </div>
          </div>

          <div className="sol-bento-grid">
            <div className="sol-bento-left">
              <article className="sol-mini-card reveal-card" data-reveal="left" style={{ '--seq': '220ms' } as React.CSSProperties}>
                <span className="sol-mini-icon" aria-hidden="true"><CheckCircleIcon size={14} /></span>
                <div>
                  <h3>VERSIONED</h3>
                  <p>Corrections increment v1 → v2 safely.</p>
                </div>
              </article>
              <article className="sol-mini-card reveal-card" data-reveal="left" style={{ '--seq': '360ms' } as React.CSSProperties}>
                <span className="sol-mini-icon" aria-hidden="true"><WalletShieldIcon size={14} /></span>
                <div>
                  <h3>LIVE STATUS</h3>
                  <p>Metadata reflects live contract state.</p>
                </div>
              </article>
            </div>

            <div className="sol-bento-showcase reveal-card" data-reveal="right" style={{ '--seq': '440ms' } as React.CSSProperties}>
              <img className="sol-showcase-photo" src={HERO_IMAGE} alt="" loading="lazy" />
              <div className="sol-showcase-scrim" aria-hidden="true" />
              <div className="sol-passport-preview">
                <div className="sol-passport-top">
                  <span className="sol-passport-chip">ERC-721</span>
                  <span className="sol-passport-chip sol-chip-live">LIVE</span>
                </div>
                <strong>E-WasteChain Passport #01</strong>
                <p>Non-transferable record bound to the owner wallet.</p>
              </div>
              <div className="sol-rule-footer sol-rule-dark" aria-hidden="true"><span>01</span><span>04</span></div>
            </div>
          </div>
        </section>

        <section id="how-it-works" className="sol-band-full">
          <div className="sol-band-inner">
            <div className="sol-split-head reveal-text" data-reveal="blur">
              <span className="sol-kicker">+ HOW IT WORKS</span>
              <div className="sol-head-right">
                <h2 className="sol-two-tone">
                  Five steps from drop-off to passport.{' '}
                  <span>Select a stage to inspect.</span>
                </h2>
              </div>
            </div>

            <div className="sol-stepper-card">
              <div className="sol-stepper-visual reveal-card" data-reveal="left" style={{ '--seq': '220ms' } as React.CSSProperties}>
                <div className="sol-stepper-tabs" role="tablist" aria-label="Workflow steps">
                  {STEPS.map((item, idx) => (
                    <button
                      key={item.num}
                      type="button"
                      role="tab"
                      aria-selected={idx === activeStep}
                      className={idx === activeStep ? 'is-active' : idx < activeStep ? 'is-done' : ''}
                      onClick={() => {
                        setAutoPlay(false);
                        setActiveStep(idx);
                      }}
                    >
                      {item.num}
                    </button>
                  ))}
                </div>
                <div className="sol-stepper-stage" key={current.num}>
                  <span className={`role-pill role-${current.roleId}`}>
                    <RoleIcon id={current.roleId} size={12} />
                    <span>{current.role}</span>
                  </span>
                  <div className="sol-stage-meta">
                    <span>Status: <strong>{current.status}</strong></span>
                    <span>Evidence: <strong>{current.version}</strong></span>
                  </div>
                </div>
              </div>

              <div className="sol-stepper-copy reveal-card" data-reveal="right" style={{ '--seq': '360ms' } as React.CSSProperties} key={`copy-${current.num}`}>
                <span className="sol-step-num">{current.num}</span>
                <h3>{current.title}</h3>
                <p>{current.detail}</p>
              </div>
            </div>

            <div className="sol-rule-footer" aria-hidden="true">
              <span>{current.num}</span>
              <span>05</span>
            </div>
          </div>
        </section>

        <section id="roles" className="sol-section">
          <div className="sol-split-head reveal-text" data-reveal="blur">
            <span className="sol-kicker">+ ROLES</span>
            <div className="sol-head-right">
              <h2 className="sol-two-tone">
                Role-based access.{' '}
                <span>Your account unlocks only your actions.</span>
              </h2>
            </div>
          </div>

          <ul className="sol-roles-grid">
            {MINIMAL_ROLES.map((item, idx) => {
              const dir = idx % 3 === 0 ? 'left' : idx % 3 === 2 ? 'right' : 'up';
              return (
                <li
                  key={item.id}
                  className="sol-role-tile reveal-card"
                  data-reveal={dir}
                  style={{ '--seq': `${200 + idx * 120}ms` } as React.CSSProperties}
                >
                  <span className={`role-card-icon role-${item.id}`}><RoleIcon id={item.id} size={16} /></span>
                  <h3>{item.label}</h3>
                  <p>{item.summary}</p>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="sol-closing-cta reveal-card" data-reveal="up" style={{ '--seq': '160ms' } as React.CSSProperties}>
          <div>
            <span className="sol-kicker sol-kicker-light">+ GET STARTED</span>
            <h2>Sign in to see your role.</h2>
          </div>
          <div className="sol-closing-actions">
            <button className="sol-pill-cta sol-pill-cta-light" type="button" onClick={() => setSignInOpen(true)}>
              <span>Sign in or connect wallet</span>
              <span className="sol-cta-circle sol-cta-circle-dark" aria-hidden="true"><ArrowRightIcon size={13} /></span>
            </button>
            <a className="sol-ghost-pill sol-ghost-light" href="?mode=demo">Demo</a>
          </div>
        </section>

        <footer className="sol-footer">
          <p>Synthetic prototype on Base Sepolia.</p>
        </footer>
      </main>

      {signInOpen && (
        <div
          className="role-modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSignInOpen(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setSignInOpen(false);
          }}
        >
          <div className="role-modal" role="dialog" aria-modal="true" aria-labelledby="role-modal-title">
            <div className="role-modal-head">
              <div>
                <span className="sol-kicker">+ SIGN IN</span>
                <h2 id="role-modal-title">Choose your role</h2>
              </div>
              <button
                className="role-modal-close"
                type="button"
                aria-label="Close role selection"
                onClick={() => setSignInOpen(false)}
              >
                ×
              </button>
            </div>
            <p className="role-modal-copy">
              Select the role you want to sign in with. Operator permissions are verified against your wallet address on Base Sepolia.
            </p>
            <div className="role-modal-list" role="radiogroup" aria-label="Available roles">
              {ROLE_DIRECTORY.map((item) => {
                const selected = item.id === chosenRole;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`role-modal-option ${selected ? 'is-selected' : ''}`}
                    onClick={() => setChosenRole(item.id)}
                  >
                    <span className={`role-card-icon role-${item.id}`}><RoleIcon id={item.id} size={16} /></span>
                    <span className="role-modal-option-text">
                      <strong>{item.label}</strong>
                      <span>{item.summary}</span>
                    </span>
                    <span className="role-modal-check" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
            <div className="role-modal-actions">
              <button
                className="sol-pill-cta"
                type="button"
                onClick={() => {
                  setSignInOpen(false);
                  onLogin(chosenRole);
                }}
              >
                <span>Continue as {ROLE_DIRECTORY.find((item) => item.id === chosenRole)?.label}</span>
                <span className="sol-cta-circle" aria-hidden="true"><ArrowRightIcon size={13} /></span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
