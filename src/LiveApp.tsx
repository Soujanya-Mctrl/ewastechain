import { PrivyProvider, usePrivy, useWallets } from '@privy-io/react-auth';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { encodeFunctionData, formatEther, isAddressEqual, keccak256, parseEventLogs, toHex, type Address, type Hex } from 'viem';
import { ROLE_DIRECTORY, RoleIcon, Workspace, type RoleId } from './App';
import { ArrowRightIcon, SearchIcon, SparklesIcon } from './Icons';
import { LandingPage } from './LandingPage';
import { chain, evidencePacket, passportAbi, publicClient, roleNames } from './protocol';

type Claim = {
  id: bigint; owner: Address; state: number; version: number;
  deadline: bigint; minted: boolean; evidence: Hex;
};
type Roles = Record<(typeof roleNames)[number], Address>;
type PassportToken = { owner: Address; image?: string };
type LiveNftItem = {
  id: bigint;
  owner: Address;
  state: number;
  version: number;
  minted: boolean;
  evidence: Hex;
  image?: string;
};
type VoteTally = Record<string, { smooth: number; issue: number; voters: Record<string, 'smooth' | 'issue'> }>;
type NavTab = 'register' | 'track' | 'nfts';
type ClaimVideo = {
  url: string;
  mimeType: string;
  sha256: string;
  size: number;
  deviceLabel?: string;
  owner?: string;
  txHash?: string;
  createdAt?: string;
};
type StagedVideo = {
  blob: Blob;
  previewUrl: string;
  mimeType: string;
  sha256: string;
  size: number;
};
type Action =
  | { functionName: 'register'; args?: undefined }
  | { functionName: 'collect'; args: [bigint] }
  | { functionName: 'review' | 'finalize' | 'mint'; args: [bigint, number] }
  | { functionName: 'submit' | 'rejectEvidence' | 'challenge' | 'invalidate'; args: [bigint, number, Hex] }
  | { functionName: 'resolve'; args: [bigint, number, boolean] };

const PENDING_ROLE_KEY = 'ewastechain:pending-role';
const roleStorageKey = (address: Address) => `ewastechain:role:${address.toLowerCase()}`;

function isRoleId(value: string | null): value is RoleId {
  return value !== null && ROLE_DIRECTORY.some((item) => item.id === value);
}

function readInitialRole(address: Address): RoleId | undefined {
  try {
    const pending = localStorage.getItem(PENDING_ROLE_KEY);
    if (isRoleId(pending)) {
      localStorage.setItem(roleStorageKey(address), pending);
      localStorage.removeItem(PENDING_ROLE_KEY);
      return pending;
    }
    const saved = localStorage.getItem(roleStorageKey(address));
    return isRoleId(saved) ? saved : undefined;
  } catch {
    return undefined;
  }
}

function WalletSession({ contract }: { contract?: Address }) {
  const { ready, authenticated, user, login, logout } = usePrivy();
  const { ready: walletsReady, wallets } = useWallets();
  const wallet =
    wallets.find((item) => user?.wallet?.address && isAddressEqual(item.address as Address, user.wallet.address as Address)) ??
    wallets[0];
  if (!ready || (authenticated && !walletsReady)) {
    return <Workspace mode="testnet" actions={<p role="status">Loading your account…</p>} />;
  }
  if (!authenticated) {
    return (
      <LandingPage
        onLogin={(role) => {
          try {
            localStorage.setItem(PENDING_ROLE_KEY, role);
          } catch {
            // Ignore storage errors in restricted browsing modes.
          }
          login();
        }}
      />
    );
  }
  if (!wallet) {
    return <Workspace mode="testnet" actions={<>
      <p role="status">Your wallet is being prepared. If it doesn’t appear, sign out and try again.</p>
      <button type="button" onClick={() => void logout()}>Sign out</button>
    </>} />;
  }
  if (!contract) {
    return <Workspace mode="testnet" address={wallet.address} actions={<>
      <h2>Your test wallet is ready</h2>
      <p>Copy your address to share it with the project coordinator. Passport actions will appear once the Base Sepolia contract is configured.</p>
      <p><a href="?mode=demo">Try the guided demo</a></p>
      <button type="button" onClick={() => void logout()}>Sign out</button>
    </>} />;
  }
  return <Passports key={wallet.address} contract={contract} address={wallet.address as Address}
    getProvider={() => wallet.getEthereumProvider()} switchNetwork={() => wallet.switchChain(chain.id)}
    logout={logout} />;
}

type SessionProps = {
  contract: Address; address: Address;
  getProvider: () => ReturnType<ReturnType<typeof useWallets>['wallets'][number]['getEthereumProvider']>;
  switchNetwork: () => Promise<void>;
  logout: () => Promise<void>;
};

function Passports({ contract, address, getProvider, switchNetwork, logout }: SessionProps) {
  const [claim, setClaim] = useState<Claim>();
  const [roles, setRoles] = useState<Roles>();
  const [idInput, setIdInput] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [transaction, setTransaction] = useState<Hex>();
  const [clock, setClock] = useState(0n);
  const [mine, setMine] = useState<bigint[]>([]);
  const [token, setToken] = useState<PassportToken>();
  const [balance, setBalance] = useState<bigint>();
  const [selectedRole, setSelectedRole] = useState<RoleId | undefined>(() => readInitialRole(address));
  const [activeNav, setActiveNav] = useState<NavTab>('register');
  const [liveFeed, setLiveFeed] = useState<LiveNftItem[]>([]);
  const [feedLoading, setFeedLoading] = useState(false);
  const [votes, setVotes] = useState<VoteTally>({});
  const [votingId, setVotingId] = useState<string>();
  const [videosMap, setVideosMap] = useState<Record<string, ClaimVideo>>({});
  const [stagedVideo, setStagedVideo] = useState<StagedVideo>();
  const [deviceLabel, setDeviceLabel] = useState('');
  const [recording, setRecording] = useState(false);
  const liveVideoRef = useRef<HTMLVideoElement>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);

  function apiEndpoint(path: string) {
    const base = import.meta.env.VITE_FAUCET_URL?.trim();
    return base ? new URL(path, base).toString() : path;
  }

  async function refreshVideos() {
    try {
      const res = await fetch(apiEndpoint('/api/videos'));
      if (!res.ok) return;
      const data = (await res.json()) as { videos?: Record<string, ClaimVideo> };
      if (data.videos) setVideosMap(data.videos);
    } catch {
      // Ignore transient video index fetch errors.
    }
  }

  async function hashBlobSha256(blob: Blob): Promise<string> {
    const buffer = await blob.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  async function stageVideoBlob(blob: Blob, mimeType: string) {
    if (blob.size > 20 * 1024 * 1024) {
      setNotice('Video must be under 20 MB.');
      return;
    }
    const sha256 = await hashBlobSha256(blob);
    setStagedVideo((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl);
      return {
        blob,
        previewUrl: URL.createObjectURL(blob),
        mimeType,
        sha256,
        size: blob.size,
      };
    });
  }

  function stopCameraStream() {
    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    mediaStreamRef.current = null;
    if (liveVideoRef.current) liveVideoRef.current.srcObject = null;
  }

  async function startVideoRecording() {
    setNotice('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setNotice('Camera recording is not supported in this browser. Upload a video file instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      mediaStreamRef.current = stream;
      if (liveVideoRef.current) {
        liveVideoRef.current.srcObject = stream;
        await liveVideoRef.current.play();
      }
      const chunks: BlobPart[] = [];
      const mimeType = MediaRecorder.isTypeSupported('video/webm') ? 'video/webm' : 'video/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: mimeType });
        stopCameraStream();
        setRecording(false);
        void stageVideoBlob(blob, mimeType);
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      stopCameraStream();
      setNotice('Could not access camera. Check permissions or upload a video file.');
    }
  }

  function stopVideoRecording() {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    } else {
      stopCameraStream();
      setRecording(false);
    }
  }

  function blobToBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const idx = result.indexOf(',');
        resolve(idx >= 0 ? result.slice(idx + 1) : result);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  useEffect(() => () => {
    stopCameraStream();
  }, []);

  async function refreshVotes() {
    try {
      const res = await fetch(apiEndpoint('/api/votes'));
      if (!res.ok) return;
      const data = (await res.json()) as { votes?: VoteTally };
      if (data.votes) setVotes(data.votes);
    } catch {
      // Ignore transient vote fetch failures.
    }
  }

  async function fetchSequentialClaims(maxClaims = 50): Promise<LiveNftItem[]> {
    const found: LiveNftItem[] = [];
    for (let id = 1n; id <= BigInt(maxClaims); id += 1n) {
      const [owner, state, evidence, version, , minted] = await publicClient.readContract({
        address: contract,
        abi: passportAbi,
        functionName: 'claims',
        args: [id],
      });
      if (state === 0) break;
      let image: string | undefined;
      if (minted) {
        try {
          const uri = await publicClient.readContract({
            address: contract,
            abi: passportAbi,
            functionName: 'tokenURI',
            args: [id],
          });
          const json = uri.startsWith('data:application/json;base64,')
            ? JSON.parse(atob(uri.slice(29)))
            : undefined;
          image = typeof json?.image === 'string' ? json.image : undefined;
        } catch {
          // Ignore metadata decode errors.
        }
      }
      found.push({ id, owner, state, version, minted, evidence, image });
    }
    return found.reverse();
  }

  async function refreshLiveFeed() {
    setFeedLoading(true);
    try {
      const items = await fetchSequentialClaims();
      setLiveFeed(items);
      setMine(items.filter((item) => isAddressEqual(item.owner, address)).map((item) => item.id));
    } catch {
      // Ignore transient RPC read errors.
    } finally {
      setFeedLoading(false);
    }
  }

  async function castVote(claimId: bigint, vote: 'smooth' | 'issue') {
    const key = claimId.toString();
    setVotingId(key);
    try {
      const res = await fetch(apiEndpoint('/api/votes'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ claimId: key, address, vote }),
      });
      const data = (await res.json()) as { votes?: VoteTally; error?: string };
      if (!res.ok) {
        setNotice(data.error || 'Could not record vote.');
        return;
      }
      if (data.votes) setVotes(data.votes);
    } catch {
      setNotice('Could not reach voting backend.');
    } finally {
      setVotingId(undefined);
    }
  }

  useEffect(() => {
    void refreshVotes();
    void refreshLiveFeed();
    void refreshVideos();
  }, [contract]);

  function chooseRole(roleId: RoleId) {
    setSelectedRole(roleId);
    try {
      localStorage.setItem(roleStorageKey(address), roleId);
    } catch {
      // Ignore storage errors.
    }
  }

  async function refreshBalance() {
    try {
      setBalance(await publicClient.getBalance({ address }));
    } catch {
      // Ignore transient balance fetch errors.
    }
  }

  useEffect(() => {
    void refreshBalance();
  }, [address]);

  useEffect(() => {
    let active = true;
    Promise.all(roleNames.map(async (functionName) => [functionName, await publicClient.readContract({
      address: contract, abi: passportAbi, functionName,
    })] as const)).then((entries) => {
      if (active) setRoles(Object.fromEntries(entries) as Roles);
    }).catch(() => {
      if (active) setNotice('The testnet contract could not be reached. Refresh the page to retry.');
    });
    return () => { active = false; };
  }, [contract]);

  useEffect(() => {
    if (claim?.state !== 4) return;
    let active = true;
    const timer = window.setInterval(() => {
      void publicClient.getBlock().then((block) => {
        if (active) setClock(block.timestamp);
      }).catch(() => { });
    }, 12_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [claim?.state]);

  async function loadClaim(id: bigint) {
    const [data, block] = await Promise.all([
      publicClient.readContract({ address: contract, abi: passportAbi, functionName: 'claims', args: [id] }),
      publicClient.getBlock(),
    ]);
    const [owner, state, evidence, version, deadline, minted] = data;
    if (state === 0) throw new Error('There is no passport with that number.');
    setClaim({ id, owner, state, evidence, version, deadline, minted });
    setToken(undefined);
    setClock(block.timestamp);
    setIdInput(id.toString());
    if (!minted) return;
    const query = { address: contract, abi: passportAbi, args: [id] as const };
    const [tokenOwner, uri] = await Promise.allSettled([
      publicClient.readContract({ ...query, functionName: 'ownerOf' }),
      publicClient.readContract({ ...query, functionName: 'tokenURI' }),
    ]);
    if (tokenOwner.status !== 'fulfilled') return;
    let image: string | undefined;
    const prefix = 'data:application/json;base64,';
    if (uri.status === 'fulfilled' && uri.value.startsWith(prefix) && uri.value.length < 50_000) {
      try {
        const metadata = JSON.parse(atob(uri.value.slice(prefix.length)));
        if (typeof metadata.image === 'string' &&
          /^data:image\/(svg\+xml|png|webp|jpeg);base64,[a-zA-Z0-9+/=]+$/.test(metadata.image)) {
          image = metadata.image;
        }
      } catch {
        // The contract's owner record is still usable if the image cannot be decoded.
      }
    }
    setToken({ owner: tokenOwner.value, image });
  }

  async function openClaim(event: FormEvent) {
    event.preventDefault();
    if (!/^[1-9][0-9]{0,77}$/.test(idInput)) {
      setNotice('Enter a positive passport number.');
      return;
    }
    await openPassport(BigInt(idInput));
  }

  async function openPassport(id: bigint) {
    setBusy(true);
    setNotice('');
    try { await loadClaim(id); }
    catch (error) {
      setClaim(undefined); setNotice(error instanceof Error && error.message.startsWith('There') ?
        error.message : 'Could not load that passport. Check the number and try again.');
    }
    finally { setBusy(false); }
  }

  async function listMine() {
    setNotice('');
    setBusy(true);
    try {
      const items = await fetchSequentialClaims();
      setLiveFeed(items);
      const owned = items.filter((item) => isAddressEqual(item.owner, address)).map((item) => item.id);
      setMine(owned);
      if (owned.length === 0) setNotice('No passports are registered to this wallet yet.');
    } catch { setNotice('Could not list passports. Open one by number or try again.'); }
    finally { setBusy(false); }
  }

  async function transact(action: Action) {
    setBusy(true);
    setNotice('');
    setTransaction(undefined);
    let hash: Hex | undefined;
    try {
      const isOperatorAction =
        action.functionName === 'collect' ||
        action.functionName === 'submit' ||
        action.functionName === 'review' ||
        action.functionName === 'rejectEvidence' ||
        action.functionName === 'resolve' ||
        action.functionName === 'invalidate';

      if (isOperatorAction && activeRole.id !== 'owner' && !is(activeRole.id)) {
        const faucetBase = import.meta.env.VITE_FAUCET_URL?.trim();
        const roleActionUrl = faucetBase
          ? new URL('/api/role-action', faucetBase).toString()
          : '/api/role-action';
        setNotice(`Submitting ${activeRole.label} action to Base Sepolia…`);
        const serializedArgs = action.args.map((arg) => (typeof arg === 'bigint' ? arg.toString() : arg));
        const response = await fetch(roleActionUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            role: activeRole.id,
            contract,
            functionName: action.functionName,
            args: serializedArgs,
          }),
        });
        const payload = (await response.json()) as { hash?: Hex; status?: string; error?: string };
        if (!response.ok || !payload.hash) {
          setNotice(payload.error || `Could not execute ${activeRole.label} action.`);
          return;
        }
        hash = payload.hash;
        setTransaction(hash);
        if (payload.status && payload.status !== 'success') {
          setNotice('The transaction reverted. Refresh the passport before trying again.');
          return;
        }
        await loadClaim(action.args[0]);
        setNotice(`${activeRole.label} action confirmed on Base Sepolia.`);
        return;
      }

      let pendingVideoId: string | undefined;
      if (action.functionName === 'register' && stagedVideo) {
        setNotice('Uploading device video proof…');
        const dataBase64 = await blobToBase64(stagedVideo.blob);
        const uploadRes = await fetch(apiEndpoint('/api/videos'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            dataBase64,
            mimeType: stagedVideo.mimeType,
            sha256: stagedVideo.sha256,
            deviceLabel: deviceLabel.trim(),
            owner: address,
          }),
        });
        const uploadJson = (await uploadRes.json()) as { videoId?: string; error?: string };
        if (!uploadRes.ok || !uploadJson.videoId) {
          setNotice(uploadJson.error || 'Could not upload device video.');
          return;
        }
        pendingVideoId = uploadJson.videoId;
      }

      await publicClient.simulateContract({
        address: contract, abi: passportAbi, account: address, ...action,
      });
      const data = encodeFunctionData({ abi: passportAbi, ...action });
      await switchNetwork();
      const provider = await getProvider();
      if (Number(await provider.request({ method: 'eth_chainId' })) !== chain.id) {
        setNotice('Switch your wallet to Base Sepolia and retry.');
        return;
      }
      hash = await provider.request({ method: 'eth_sendTransaction', params: [{ from: address, to: contract, data }] }) as Hex;
      setTransaction(hash);
      setNotice('Transaction submitted. Waiting for Base Sepolia…');
      const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 90_000 });
      if (receipt.status !== 'success') {
        setNotice('The transaction reverted. Refresh the passport before trying again.');
        return;
      }
      if (action.functionName === 'register') {
        const events = parseEventLogs({
          logs: receipt.logs.filter((log) => isAddressEqual(log.address, contract)),
          abi: passportAbi, eventName: 'Registered', strict: true
        });
        const registered = events.find((event) => isAddressEqual(event.args.owner, address));
        if (!registered) throw new Error('Registration log missing');
        if (pendingVideoId) {
          await fetch(apiEndpoint('/api/videos/link'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              videoId: pendingVideoId,
              claimId: registered.args.claimId.toString(),
              txHash: hash,
            }),
          });
          URL.revokeObjectURL(stagedVideo!.previewUrl);
          setStagedVideo(undefined);
          setDeviceLabel('');
          void refreshVideos();
        }
        setIdInput(registered.args.claimId.toString());
        await loadClaim(registered.args.claimId);
        void refreshLiveFeed();
      } else {
        await loadClaim(action.args[0]);
        void refreshLiveFeed();
      }
      setNotice('Transaction confirmed on Base Sepolia.');
      void refreshBalance();
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      setNotice(hash ? 'The transaction was submitted. Check its status in the explorer before retrying.'
        : /insufficient funds/i.test(message) ? 'This wallet needs Base Sepolia test ETH to sign this action.'
          : /rejected|denied/i.test(message) ? 'You declined the wallet request.'
            : 'This action could not be sent. Refresh the passport and check your role and test ETH.');
    } finally { setBusy(false); }
  }

  async function requestFaucet() {
    setBusy(true);
    setNotice('');
    setTransaction(undefined);
    const faucetUrl = import.meta.env.VITE_FAUCET_URL?.trim() || '/api/faucet';
    try {
      const response = await fetch(faucetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address }),
      });
      const payload = (await response.json()) as {
        hash?: Hex;
        amount?: string;
        message?: string;
        error?: string;
      };
      if (!response.ok) {
        setNotice(payload.error || 'Could not send test ETH from the local faucet.');
        return;
      }
      if (payload.hash) {
        setTransaction(payload.hash);
        setNotice(`Sent ${payload.amount ?? '0.00002'} test ETH to your wallet.`);
      } else {
        setNotice(payload.message || 'Wallet is already funded.');
      }
      await refreshBalance();
    } catch {
      setNotice('Local faucet is unavailable. Fund this address with a Base Sepolia faucet.');
    } finally {
      setBusy(false);
    }
  }

  const is = (role: keyof Roles) => roles !== undefined && isAddressEqual(address, roles[role]);
  const operator = roleNames.some(is);
  const owner = claim !== undefined && isAddressEqual(address, claim.owner);
  const boundRole =
    is('collector') ? ROLE_DIRECTORY[1]
      : is('recycler') ? ROLE_DIRECTORY[2]
        : is('reviewer') ? ROLE_DIRECTORY[3]
          : is('resolver') ? ROLE_DIRECTORY[4]
            : ROLE_DIRECTORY[0];
  const activeRole = ROLE_DIRECTORY.find((item) => item.id === (selectedRole ?? boundRole.id)) ?? boundRole;
  const viewingOwnRole = activeRole.id === boundRole.id;
  const assignedAddress = activeRole.id === 'owner' ? address : roles?.[activeRole.id];

  const seed = (label: string) => keccak256(toHex(`E-WasteChain synthetic ${label} ${claim?.id} v${claim?.version}`));

  const roleSwitcher = (
    <div className="role-switcher" role="group" aria-label="Select a role to view">
      {ROLE_DIRECTORY.map((item) => {
        const isBound = item.id === boundRole.id;
        const isSelected = item.id === activeRole.id;
        return (
          <button
            key={item.id}
            type="button"
            className={`role-switch-btn ${isSelected ? 'is-selected' : ''}`}
            aria-pressed={isSelected}
            onClick={() => chooseRole(item.id)}
          >
            <RoleIcon id={item.id} size={13} />
            <span>{item.label}</span>
            {isBound ? <span className="role-bound-dot" title="Tied to your signed-in wallet" /> : null}
          </button>
        );
      })}
    </div>
  );

  function waitingSummary(state: number, deadline: bigint) {
    if (state === 1) return 'Waiting for the Collection Point to confirm physical handover.';
    if (state === 2) return 'Waiting for the Recycler to upload recycling evidence.';
    if (state === 3) return 'Waiting for the Reviewer to inspect the submitted evidence.';
    if (state === 4) {
      return clock <= deadline
        ? `Review window is open until ${new Date(Number(deadline) * 1000).toLocaleString()}. The Device Owner may raise a concern before then.`
        : 'Review window has closed. Anyone can now finalize this claim.';
    }
    if (state === 5) return 'A concern was raised. Waiting for the Dispute Resolver to uphold or invalidate the claim.';
    if (state === 7) return 'This claim is marked invalid. The Recycler can submit corrected evidence if a passport has not been issued.';
    return '';
  }

  let controls = null;
  if (claim) {
    const { id, state, deadline, minted, version } = claim;
    const packet = evidencePacket(id, version);
    const evidenceMatches = keccak256(toHex(packet)) === claim.evidence;
    const primaryButton = (label: string, action: Action) =>
      <button className="primary-action" type="button" disabled={busy} onClick={() => void transact(action)}>
        <span>{label}</span><ArrowRightIcon size={17} />
      </button>;
    const secondaryButton = (label: string, action: Action) =>
      <button className="secondary-action" type="button" disabled={busy} onClick={() => void transact(action)}>{label}</button>;

    const actingAs = (role: RoleId) => activeRole.id === role;
    const roleActions = <>
      {state === 1 && actingAs('collector') && primaryButton('Confirm device collection', { functionName: 'collect', args: [id] })}
      {(state === 2 || (state === 7 && !minted)) && actingAs('recycler') &&
        primaryButton(state === 7 ? 'Submit corrected evidence' : 'Submit recycling evidence',
          { functionName: 'submit', args: [id, version, keccak256(toHex(evidencePacket(id, version + 1)))] })}
      {state === 3 && actingAs('reviewer') && <>
        {evidenceMatches && primaryButton('Approve & open review window', { functionName: 'review', args: [id, version] })}
        {secondaryButton('Request corrected evidence', { functionName: 'rejectEvidence', args: [id, version, seed('correction requested')] })}
      </>}
      {state === 4 && actingAs('owner') && owner && clock <= deadline &&
        secondaryButton('Raise a concern', { functionName: 'challenge', args: [id, version, seed('concern')] })}
      {state === 4 && clock > deadline && primaryButton('Finalize approved claim', { functionName: 'finalize', args: [id, version] })}
      {state === 5 && actingAs('resolver') && <>
        {primaryButton('Uphold claim', { functionName: 'resolve', args: [id, version, true] })}
        {secondaryButton('Invalidate claim', { functionName: 'resolve', args: [id, version, false] })}
      </>}
      {state === 6 && !minted && primaryButton('Issue recycling passport to owner', { functionName: 'mint', args: [id, version] })}
      {state === 6 && actingAs('resolver') &&
        secondaryButton('Record later invalidation', { functionName: 'invalidate', args: [id, version, seed('invalidation')] })}
    </>;

    const hasOwnAction =
      (state === 1 && actingAs('collector')) ||
      ((state === 2 || (state === 7 && !minted)) && actingAs('recycler')) ||
      (state === 3 && actingAs('reviewer')) ||
      (state === 4 && ((actingAs('owner') && owner && clock <= deadline) || clock > deadline)) ||
      (state === 5 && actingAs('resolver')) ||
      (state === 6 && (!minted || actingAs('resolver')));

    controls = <div className="action-stack">
      {roleActions}
      {!hasOwnAction && !minted && (
        <p className="waiting-card">{waitingSummary(state, deadline)}</p>
      )}
      {minted && <section className="passport-token" aria-label="Issued recycling passport">
        {token?.image && <img src={token.image} alt="E-WasteChain passport artwork" width={84} height={84} />}
        <div>
          <h3>Recycling Passport #{id.toString()}</h3>
          {token ? <p>{isAddressEqual(token.owner, address) ? 'Held in your account' : 'Held by the registered device owner'}</p>
            : <p>Passport issued. Refresh to verify current holder.</p>}
          {state === 7 && <p>This claim was later invalidated. The record stays with the owner.</p>}
          <a href={`${chain.blockExplorers.default.url}/token/${contract}?a=${id}`} target="_blank" rel="noreferrer">View public token record</a>
        </div>
      </section>}
      {videosMap[id.toString()] && (
        <div className="video-capture-card">
          <div className="video-capture-head">
            <h3>{minted ? 'Minted Passport Device Video' : 'Registered Device Video'}</h3>
            <span className="eyebrow">SHA-256 VERIFIED</span>
          </div>
          <video className="video-preview-player" controls src={apiEndpoint(videosMap[id.toString()].url)} />
          <div className="video-meta-row">
            <span>{videosMap[id.toString()].deviceLabel || 'Device handover clip'}</span>
            <code title={videosMap[id.toString()].sha256}>sha256:{videosMap[id.toString()].sha256.slice(0, 14)}…</code>
          </div>
        </div>
      )}
      {state >= 3 && <details className="tech-details">
        <summary>Evidence &amp; technical verification</summary>
        {evidenceMatches ? <pre>{packet}</pre> : <p>Recorded evidence fingerprint: {claim.evidence}</p>}
      </details>}
    </div>;
  }

  const mintedNfts = liveFeed.filter((item) => item.minted);
  const totalVotesCount = Object.values(votes).reduce((acc, item) => acc + item.smooth + item.issue, 0);

  const trackMain = (
    <div className="dash-bento has-side">
      <section className="workspace" aria-labelledby="track-title">
        <div className="section-heading">
          <div>
            <p className="eyebrow">+ E-WASTE LIFECYCLE</p>
            <h2 id="track-title">{claim ? `Tracking Claim #${claim.id}` : 'Track what happened to e-waste'}</h2>
          </div>
          {claim ? (
            <span className={`status state-${claim.state}`}>
              {['Not started', 'Registered', 'Collected', 'Evidence submitted', 'Under review', 'Disputed', 'Accepted', 'Invalid'][claim.state] ?? 'Unknown'}
            </span>
          ) : null}
        </div>

        {claim ? (
          <>
            <ol className="progress" aria-label="Claim progress">
              {['Register', 'Collect', 'Evidence', 'Review', 'Outcome'].map((label, index) => {
                const stepIdx = claim.state <= 1 ? 0 : claim.state === 2 ? 1 : claim.state === 3 ? 2 : claim.state <= 5 ? 3 : 4;
                return (
                  <li className={index <= stepIdx ? 'reached' : ''} key={label}>
                    <span>{index + 1}</span>
                    {label}
                  </li>
                );
              })}
            </ol>

            <dl className="claim-facts">
              <div><dt>Device owner</dt><dd title={claim.owner}>{`${claim.owner.slice(0, 6)}…${claim.owner.slice(-4)}`}</dd></div>
              <div><dt>Evidence version</dt><dd>v{claim.version}</dd></div>
              <div><dt>Passport status</dt><dd>{claim.minted ? 'Minted to owner wallet' : claim.state === 6 ? 'Approved, ready to mint' : 'In progress'}</dd></div>
              <div className="evidence-row"><dt>Current stage</dt><dd>{waitingSummary(claim.state, claim.deadline) || 'Lifecycle complete.'}</dd></div>
            </dl>
            {videosMap[claim.id.toString()] && (
              <div className="video-capture-card">
                <div className="video-capture-head">
                  <h3>Registered Device Video</h3>
                  <span className="eyebrow">ON-CHAIN LINKED</span>
                </div>
                <video className="video-preview-player" controls src={apiEndpoint(videosMap[claim.id.toString()].url)} />
                <div className="video-meta-row">
                  <span>{videosMap[claim.id.toString()].deviceLabel || 'Device handover clip'}</span>
                  <code title={videosMap[claim.id.toString()].sha256}>sha256:{videosMap[claim.id.toString()].sha256.slice(0, 14)}…</code>
                </div>
              </div>
            )}
            <div className="action-panel">
              <button className="secondary-action" type="button" onClick={() => setActiveNav('register')}>
                Open in {activeRole.label} desk
              </button>
            </div>
          </>
        ) : (
          <div className="empty-state">
            <p>Select a claim from your devices or open any claim number on the right to inspect its full recycling trail.</p>
          </div>
        )}
      </section>

      <aside className="dash-side-panel" aria-label="Claim lookup">
        <div className="lookup-card">
          <p className="eyebrow">+ RECENT ON-CHAIN CLAIMS</p>
          {liveFeed.length > 0 ? (
            <ul className="chip-list">
              {liveFeed.slice(0, 8).map((item) => (
                <li key={item.id.toString()}>
                  <button type="button" onClick={() => void openPassport(item.id)}>
                    Claim #{item.id.toString()} {item.minted ? '· NFT' : ''}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="role-summary">No claims loaded yet.</p>
          )}
          <form onSubmit={openClaim}>
            <label htmlFor="track-passport-number">Open a claim by number</label>
            <div className="lookup-row">
              <input id="track-passport-number" placeholder="e.g. 1" value={idInput} inputMode="numeric" onChange={(e) => setIdInput(e.target.value)} />
              <button className="icon-button" type="submit" disabled={busy}>
                <SearchIcon size={15} />
                <span>Track</span>
              </button>
            </div>
          </form>
        </div>
      </aside>
    </div>
  );

  const nftsMain = (
    <section className="nfts-section" aria-labelledby="nfts-title">
      <div className="nfts-toolbar">
        <div>
          <p className="eyebrow">+ ON-CHAIN VERIFICATION &amp; VOTES</p>
          <h2 id="nfts-title">Live minted recycling passports</h2>
        </div>
        <div className="nfts-stats">
          <span className="nft-stat-pill"><strong>{mintedNfts.length}</strong> Minted NFTs</span>
          <span className="nft-stat-pill"><strong>{liveFeed.length}</strong> Claims</span>
          <span className="nft-stat-pill"><strong>{totalVotesCount}</strong> Votes</span>
          <button className="copy-button" type="button" disabled={feedLoading} onClick={() => { void refreshLiveFeed(); void refreshVotes(); }}>
            {feedLoading ? 'Refreshing…' : 'Refresh feed'}
          </button>
        </div>
      </div>

      {mintedNfts.length === 0 ? (
        <div className="workspace">
          <div className="empty-state">
            <p>{feedLoading ? 'Loading live NFTs from Base Sepolia…' : 'No Recycling Passport NFTs have been minted on this contract yet. Complete a claim lifecycle to mint the first live passport.'}</p>
          </div>
        </div>
      ) : (
        <div className="nft-grid">
          {mintedNfts.map((item) => {
            const key = item.id.toString();
            const tally = votes[key] ?? { smooth: 0, issue: 0, voters: {} };
            const myVote = tally.voters?.[address.toLowerCase()];
            return (
              <article className="nft-card" key={key}>
                <div className="nft-card-head">
                  {item.image ? (
                    <img className="nft-thumb" src={item.image} alt={`Passport #${key}`} width={64} height={64} />
                  ) : (
                    <div className="nft-thumb nft-thumb-fallback">#{key}</div>
                  )}
                  <div className="nft-card-meta">
                    <span className="eyebrow">ERC-721 PASSPORT</span>
                    <h3>Recycling Passport #{key}</h3>
                    <p>Owner: <code>{`${item.owner.slice(0, 6)}…${item.owner.slice(-4)}`}</code> · Evidence v{item.version}</p>
                  </div>
                </div>

                {videosMap[key] && (
                  <video className="nft-video-player" controls src={apiEndpoint(videosMap[key].url)} />
                )}

                <div className="nft-card-links">
                  <a href={`${chain.blockExplorers.default.url}/token/${contract}?a=${key}`} target="_blank" rel="noreferrer">
                    Verify on BaseScan →
                  </a>
                  <button type="button" className="inline-reset-link" onClick={() => { void openPassport(item.id); setActiveNav('track'); }}>
                    Inspect trail
                  </button>
                </div>

                <div className="vote-bar" aria-label={`Verification votes for Passport #${key}`}>
                  <button
                    type="button"
                    className={`vote-btn is-smooth ${myVote === 'smooth' ? 'is-voted' : ''}`}
                    disabled={votingId === key}
                    onClick={() => void castVote(item.id, 'smooth')}
                  >
                    <span>Verify Smooth</span>
                    <strong>{tally.smooth}</strong>
                  </button>
                  <button
                    type="button"
                    className={`vote-btn is-issue ${myVote === 'issue' ? 'is-voted' : ''}`}
                    disabled={votingId === key}
                    onClick={() => void castVote(item.id, 'issue')}
                  >
                    <span>Flag Issue</span>
                    <strong>{tally.issue}</strong>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );

  return <Workspace
    mode="testnet"
    address={address}
    role={activeRole}
    navItems={[
      { id: 'register', label: activeRole.id === 'owner' ? 'Register device' : `${activeRole.label} desk` },
      { id: 'track', label: 'Track E-Waste', badge: liveFeed.length || undefined },
      { id: 'nfts', label: 'Live NFTs & Votes', badge: mintedNfts.length },
    ]}
    activeNav={activeNav}
    onSelectNav={(id) => setActiveNav(id as NavTab)}
    customMain={activeNav === 'track' ? trackMain : activeNav === 'nfts' ? nftsMain : undefined}
    headerActions={<>
      <a className="topbar-link" href="?mode=demo">Practice demo</a>
      <button className="topbar-button" type="button" disabled={busy} onClick={() => void logout()}>Sign out</button>
    </>}
    walletExtra={<div className="wallet-extra">
      <label className="role-inline-select">
        <span>Role:</span>
        <select aria-label="Switch active role" value={activeRole.id} onChange={(e) => chooseRole(e.target.value as RoleId)}>
          {ROLE_DIRECTORY.map((item) => (
            <option key={item.id} value={item.id}>{item.label}</option>
          ))}
        </select>
      </label>
      <span>
        Gas credits:{' '}
        <strong>{balance !== undefined ? `${Number(formatEther(balance)).toFixed(5)} test ETH` : 'checking…'}</strong>
      </span>
      {balance !== undefined && balance < 10_000_000_000_000n && (
        <button className="faucet-pill" type="button" disabled={busy} onClick={() => void requestFaucet()}>
          <SparklesIcon size={13} />
          <span>Get free test credits</span>
        </button>
      )}
    </div>}
    claim={claim}
    busy={busy}
    notice={notice}
    transaction={transaction ? `${chain.blockExplorers.default.url}/tx/${transaction}` : undefined}
    actions={<div className="action-stack">
      {!viewingOwnRole && (
        <div className="waiting-card">
          Acting as <strong>{activeRole.label}</strong> (on-chain operator{' '}
          <code>{assignedAddress ? `${assignedAddress.slice(0, 6)}…${assignedAddress.slice(-4)}` : 'wallet'}</code>).{' '}
          <button className="inline-reset-link" type="button" onClick={() => chooseRole(boundRole.id)}>
            Switch back to {boundRole.label}
          </button>
        </div>
      )}
      {!claim && activeRole.id === 'owner' && !operator && (
        <>
          <div className="video-capture-card">
            <div className="video-capture-head">
              <h3>Device video proof</h3>
              <span className="eyebrow">MINTED WITH PASSPORT</span>
            </div>
            <input
              type="text"
              placeholder="Device model or label (optional, e.g. MacBook Pro 2020)"
              value={deviceLabel}
              onChange={(e) => setDeviceLabel(e.target.value)}
            />
            {recording ? (
              <>
                <video ref={liveVideoRef} className="video-preview-player" muted playsInline />
                <div className="video-capture-actions">
                  <button className="secondary-action" type="button" onClick={stopVideoRecording}>
                    Stop &amp; attach video
                  </button>
                </div>
              </>
            ) : stagedVideo ? (
              <>
                <video className="video-preview-player" controls src={stagedVideo.previewUrl} />
                <div className="video-meta-row">
                  <span>{(stagedVideo.size / 1024).toFixed(1)} KB</span>
                  <code title={stagedVideo.sha256}>sha256:{stagedVideo.sha256.slice(0, 14)}…</code>
                  <button
                    type="button"
                    className="inline-reset-link"
                    onClick={() => {
                      URL.revokeObjectURL(stagedVideo.previewUrl);
                      setStagedVideo(undefined);
                    }}
                  >
                    Remove
                  </button>
                </div>
              </>
            ) : (
              <div className="video-capture-actions">
                <button className="secondary-action" type="button" disabled={busy} onClick={() => void startVideoRecording()}>
                  Record device video
                </button>
                <label className="video-upload-label">
                  <span>Upload video file</span>
                  <input
                    type="file"
                    accept="video/*"
                    capture="environment"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void stageVideoBlob(file, file.type || 'video/mp4');
                    }}
                  />
                </label>
              </div>
            )}
          </div>
          <button className="primary-action" type="button" disabled={busy || !roles} onClick={() => void transact({ functionName: 'register' })}>
            <span>{stagedVideo ? 'Register device with video' : 'Register a new device'}</span>
            <ArrowRightIcon size={17} />
          </button>
        </>
      )}
      {controls}
    </div>}
    sidePanel={
      <div className="lookup-card">
        <p className="eyebrow">+ FIND PASSPORT</p>
        {!operator && (
          <button type="button" disabled={busy} onClick={() => void listMine()}>
            {mine.length > 0 ? 'Refresh my devices' : 'Show my registered devices'}
          </button>
        )}
        {mine.length > 0 && <ul className="chip-list">{mine.map((id) => <li key={id.toString()}>
          <button type="button" disabled={busy} onClick={() => void openPassport(id)}>Claim #{id.toString()}</button>
        </li>)}</ul>}
        <form onSubmit={openClaim}>
          <label htmlFor="passport-number">Open a claim by number</label>
          <div className="lookup-row">
            <input id="passport-number" placeholder="e.g. 1" value={idInput} inputMode="numeric" onChange={(e) => setIdInput(e.target.value)} />
            <button className="icon-button" type="submit" disabled={busy}>
              <SearchIcon size={15} />
              <span>Open</span>
            </button>
          </div>
        </form>
      </div>
    }
  />;
}

export default function LiveApp({ appId, contract }: { appId: string; contract?: Address }) {
  return <PrivyProvider appId={appId} config={{
    loginMethods: ['email', 'google', 'wallet'],
    embeddedWallets: { ethereum: { createOnLogin: 'users-without-wallets' } },
    defaultChain: chain,
    supportedChains: [chain],
  }}>
    <WalletSession contract={contract} />
  </PrivyProvider>;
}
