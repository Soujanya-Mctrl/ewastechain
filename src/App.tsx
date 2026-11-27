import { useMemo, useState, type ReactNode } from 'react';
import {
  ArrowRightIcon,
  BrandIcon,
  CollectionIcon,
  CopyIcon,
  DeviceIcon,
  RecyclerIcon,
  ResolverIcon,
  ReviewerIcon,
} from './Icons';
import './styles.css';

export type ClaimView = {
  id: bigint;
  owner: string;
  state: number;
  version: number;
  deadline: bigint;
  minted: boolean;
  evidence: string;
};

export type RoleId = 'owner' | 'collector' | 'recycler' | 'reviewer' | 'resolver';

export type RoleInfo = {
  id: RoleId;
  label: string;
  summary: string;
};

export function RoleIcon({ id, size = 16 }: { id: RoleId; size?: number }) {
  if (id === 'collector') return <CollectionIcon size={size} />;
  if (id === 'recycler') return <RecyclerIcon size={size} />;
  if (id === 'reviewer') return <ReviewerIcon size={size} />;
  if (id === 'resolver') return <ResolverIcon size={size} />;
  return <DeviceIcon size={size} />;
}

export const ROLE_DIRECTORY: readonly RoleInfo[] = [
  { id: 'owner', label: 'Device Owner', summary: 'Registers a device, can raise a concern during review, and receives the final recycling passport.' },
  { id: 'collector', label: 'Collection Point', summary: 'Confirms physical handover and collection of a registered device.' },
  { id: 'recycler', label: 'Recycler', summary: 'Submits recycling evidence and uploads corrections if requested.' },
  { id: 'reviewer', label: 'Reviewer', summary: 'Checks submitted evidence and opens the review window or requests corrections.' },
  { id: 'resolver', label: 'Dispute Resolver', summary: 'Resolves owner concerns and can invalidate compromised claims.' },
] as const;

export type NavItem = {
  id: string;
  label: string;
  badge?: string | number;
};

export type WorkspaceProps = {
  mode: 'demo' | 'testnet';
  address?: string;
  role?: RoleInfo;
  roleSwitcher?: ReactNode;
  navItems?: readonly NavItem[];
  activeNav?: string;
  onSelectNav?: (id: string) => void;
  sidePanel?: ReactNode;
  customMain?: ReactNode;
  hideClaimShell?: boolean;
  headerActions?: ReactNode;
  walletExtra?: ReactNode;
  actions: ReactNode;
  claim?: ClaimView;
  busy?: boolean;
  notice?: string;
  transaction?: string;
};

const STATES = [
  'Not started',
  'Registered',
  'Collected',
  'Evidence submitted',
  'Under review',
  'Disputed',
  'Accepted',
  'Invalid',
] as const;

const STEPS = ['Register', 'Collect', 'Evidence', 'Review', 'Outcome'] as const;

function shortenAddress(address?: string) {
  if (!address) return 'No wallet connected';
  return /^0x[0-9a-f]{40}$/i.test(address) ? `${address.slice(0, 6)}…${address.slice(-4)}` : address;
}

function currentStep(state = 0) {
  if (state <= 1) return 0;
  if (state === 2) return 1;
  if (state === 3) return 2;
  if (state === 4 || state === 5) return 3;
  return 4;
}

export function Workspace({
  mode,
  address,
  role,
  navItems,
  activeNav,
  onSelectNav,
  sidePanel,
  customMain,
  hideClaimShell = false,
  headerActions,
  walletExtra,
  actions,
  claim,
  busy = false,
  notice,
  transaction,
}: WorkspaceProps) {
  const step = currentStep(claim?.state);
  const accepted = claim?.state === 6;
  const [copyMessage, setCopyMessage] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);

  async function copyAddress() {
    if (!address) return;
    try {
      await navigator.clipboard.writeText(address);
      setCopyMessage('ID copied.');
    } catch {
      setCopyMessage('Copy was blocked. Select the full ID to copy it manually.');
    }
  }

  return (
    <div
      className="dash-shell"
      aria-busy={busy}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && menuOpen) setMenuOpen(false);
      }}
    >
      <div className="dash-mobile-bar">
        <a className="brand" href="#workspace" aria-label="E-WasteChain home">
          <span className="brand-mark" aria-hidden="true"><BrandIcon size={16} /></span>
          <span>E-WasteChain</span>
        </a>
        <div className="dash-mobile-actions">
          <span className={`network-chip ${mode}`}>{mode === 'testnet' ? 'Live Testnet' : 'Guided demo'}</span>
          <button
            type="button"
            className="dash-hamburger-btn"
            aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((prev) => !prev)}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              {menuOpen ? (
                <>
                  <path d="M6 6l12 12" />
                  <path d="M18 6l-12 12" />
                </>
              ) : (
                <>
                  <path d="M4 7h16" />
                  <path d="M4 12h16" />
                  <path d="M4 17h16" />
                </>
              )}
            </svg>
          </button>
        </div>
      </div>

      {menuOpen ? (
        <div className="dash-drawer-backdrop" aria-hidden="true" onClick={() => setMenuOpen(false)} />
      ) : null}

      <aside className={`dash-sidebar ${menuOpen ? 'is-open' : ''}`} aria-label="Workspace navigation and account">
        <div className="dash-sidebar-top">
          <a className="brand" href="#workspace" aria-label="E-WasteChain home">
            <span className="brand-mark" aria-hidden="true"><BrandIcon size={18} /></span>
            <span>E-WasteChain</span>
          </a>
          <span className={`network-chip ${mode}`}>{mode === 'testnet' ? 'Live Testnet' : 'Guided demo'}</span>
        </div>

        {navItems && navItems.length > 0 ? (
          <nav className="dash-nav-section" aria-label="Dashboard sections">
            <span className="eyebrow">+ WORKSPACE</span>
            <div className="dash-nav-list">
              {navItems.map((item) => {
                const active = item.id === activeNav;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`dash-nav-btn ${active ? 'is-active' : ''}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => {
                      onSelectNav?.(item.id);
                      setMenuOpen(false);
                    }}
                  >
                    <span>{item.label}</span>
                    {item.badge !== undefined ? <span className="dash-nav-badge">{item.badge}</span> : null}
                  </button>
                );
              })}
            </div>
          </nav>
        ) : null}

        {address ? (
          <section className="wallet-card dash-wallet-card" aria-label="Account and role">
            <div className="wallet-meta">
              <p className="label">{mode === 'demo' ? 'Practice identity' : 'Connected wallet'}</p>
              {mode === 'testnet' ? (
                <button className="copy-button" type="button" onClick={() => void copyAddress()}>
                  <CopyIcon size={13} />
                  <span>Copy ID</span>
                </button>
              ) : (
                <span className="connection-dot connected" aria-label="Active practice identity" />
              )}
            </div>
            <code className="wallet-address" title={address}>{shortenAddress(address)}</code>
            {walletExtra}
            {copyMessage ? <span className="copy-message" role="status">{copyMessage}</span> : null}
          </section>
        ) : null}

        {mode === 'demo' ? (
          <aside className="demo-note" role="note">
            <strong>Practice workspace</strong>
            <span>Every person, device and action here is simulated. Roles switch automatically so you can walk through the full lifecycle.</span>
          </aside>
        ) : null}

        {headerActions ? (
          <div className="dash-sidebar-footer">
            {headerActions}
          </div>
        ) : null}
      </aside>

      <main className="dash-main">
        <header className="dash-header" aria-labelledby="page-title">
          <div>
            <p className="eyebrow">+ ACCOUNTABLE RECYCLING</p>
            <h1 id="page-title">Recycling workspace</h1>
            <p className="hero-copy">
              Each participant signs only their stage—from handover to verified recycling passport.
            </p>
          </div>
          {role ? (
            <div className="dash-header-meta">
              <span className={`role-pill role-${role.id}`}>
                <RoleIcon id={role.id} size={13} />
                <span>{role.label}</span>
              </span>
              {claim ? <span className={`status state-${claim.state}`}>{STATES[claim.state] ?? 'Unknown'}</span> : null}
            </div>
          ) : null}
        </header>

        {customMain ? (
          customMain
        ) : (
        <div className={`dash-bento ${sidePanel ? 'has-side' : ''}`}>
          <section className="workspace" id="workspace" aria-labelledby="workspace-title">
            {role ? (
              <div className="role-banner" aria-label="Role summary">
                <p className="role-summary">{role.summary}</p>
              </div>
            ) : null}

            {!hideClaimShell ? (
              <>
                <div className="section-heading">
                  <div>
                    <p className="eyebrow">Device passport</p>
                    <h2 id="workspace-title">{claim ? `Claim #${claim.id}` : 'Start a claim'}</h2>
                  </div>
                  {claim ? <span className={`status state-${claim.state}`}>{STATES[claim.state] ?? 'Unknown'}</span> : null}
                </div>

                {claim ? (
                  <>
                    <ol className="progress" aria-label="Claim progress">
                      {STEPS.map((item, index) => (
                        <li className={index <= step ? 'reached' : ''} key={item} aria-current={index === step ? 'step' : undefined}>
                          <span>{index + 1}</span>
                          {item}
                        </li>
                      ))}
                    </ol>

                    <dl className="claim-facts">
                      <div><dt>Device owner</dt><dd title={claim.owner}>{shortenAddress(claim.owner)}</dd></div>
                      <div><dt>Evidence version</dt><dd>v{claim.version}</dd></div>
                      <div><dt>Recycling passport</dt><dd>{claim.minted ? 'In owner wallet' : accepted ? 'Ready to issue' : 'Issued after approval'}</dd></div>
                      <div className="evidence-row"><dt>Verification record</dt><dd title={claim.evidence}>{claim.evidence ? 'Verified fingerprint on file' : 'Waiting for recycler'}</dd></div>
                    </dl>
                  </>
                ) : mode === 'demo' ? (
                  <div className="empty-state">
                    <span aria-hidden="true"><DeviceIcon size={22} /></span>
                    <p>Register a device or open an existing claim number to see what your role can do next.</p>
                  </div>
                ) : null}
              </>
            ) : null}

            {notice ? <p className="notice" role="status">{notice}</p> : null}
            {transaction ? <p className="transaction">Receipt <a href={transaction} target="_blank" rel="noreferrer">view public record</a></p> : null}

            <div className="action-panel">
              {busy ? <span className="spinner" aria-hidden="true" /> : null}
              {actions}
            </div>
          </section>

          {sidePanel ? (
            <aside className="dash-side-panel" aria-label="Claim lookup">
              {sidePanel}
            </aside>
          ) : null}
        </div>
        )}

        <footer className="dash-footer">
          <p>Each step is signed by an independent role. Technical blockchain details are handled automatically in the background.</p>
        </footer>
      </main>
    </div>
  );
}

function demoClaim(state: number, version = 1, minted = false): ClaimView {
  return {
    id: 1n,
    owner: 'Practice owner A',
    state,
    version,
    deadline: 0n,
    minted,
    evidence: state >= 3 ? '0xa41f…9e72' : '',
  };
}

export function Demo() {
  const [claim, setClaim] = useState<ClaimView>();
  const [notice, setNotice] = useState('Choose the next action to walk through the process.');

  const action = useMemo(() => {
    if (!claim) return { label: 'Register device', actor: 'Device owner', roleId: 'owner' as const, run: () => setClaim(demoClaim(1)) };
    if (claim.state === 1) return { label: 'Confirm collection', actor: 'Collection point', roleId: 'collector' as const, run: () => setClaim({ ...claim, state: 2 }) };
    if (claim.state === 2) return { label: 'Submit recycling evidence', actor: 'Recycler', roleId: 'recycler' as const, run: () => setClaim({ ...claim, state: 3, evidence: '0xa41f…9e72' }) };
    if (claim.state === 3) return { label: 'Open independent review', actor: 'Reviewer', roleId: 'reviewer' as const, run: () => setClaim({ ...claim, state: 4 }) };
    if (claim.state === 4) return { label: 'Accept after review window', actor: 'Reviewer', roleId: 'reviewer' as const, run: () => setClaim({ ...claim, state: 6 }) };
    if (claim.state === 5) return { label: 'Mark claim invalid', actor: 'Dispute resolver', roleId: 'resolver' as const, run: () => setClaim({ ...claim, state: 7 }) };
    if (claim.state === 7) return { label: 'Submit corrected evidence', actor: 'Recycler', roleId: 'recycler' as const, run: () => setClaim({ ...claim, state: 3, version: claim.version + 1, evidence: '0xc82d…1b46' }) };
    if (claim.state === 6 && !claim.minted) return { label: 'Mint passport to wallet', actor: 'Device owner', roleId: 'owner' as const, run: () => setClaim({ ...claim, minted: true }) };
    return undefined;
  }, [claim]);

  const activeRole = ROLE_DIRECTORY.find((item) => item.id === (action?.roleId ?? 'owner'));

  function runAction() {
    if (!action) return;
    action.run();
    setNotice(`${action.actor} completed “${action.label}”.`);
  }

  function dispute() {
    if (!claim) return;
    setClaim({ ...claim, state: 5 });
    setNotice('The device owner raised a concern. Finalisation is paused for resolution.');
  }

  return (
    <Workspace
      mode="demo"
      address="Practice owner A"
      role={activeRole}
      claim={claim}
      notice={notice}
      actions={
        <div className="action-stack">
          {action ? (
            <>
              <p className="actor-label">Acting as <strong>{action.actor}</strong></p>
              <button className="primary-action" type="button" onClick={runAction}>{action.label}<ArrowRightIcon size={17} /></button>
            </>
          ) : <p className="complete-message">Passport minted to the owner wallet. The practice flow is complete.</p>}
          {claim?.state === 4 ? <button className="secondary-action" type="button" onClick={dispute}>Raise a concern instead</button> : null}
          {claim ? <button className="text-action" type="button" onClick={() => { setClaim(undefined); setNotice('Practice flow reset.'); }}>Reset demo</button> : null}
        </div>
      }
    />
  );
}

export default function App() {
  return <Demo />;
}
