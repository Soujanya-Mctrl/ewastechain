import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, isAbsolute, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createPublicClient,
  createWalletClient,
  getAddress,
  http,
  isAddress,
  parseAbi,
  parseEther,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { baseSepolia } from 'viem/chains';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

export function loadDotEnv(cwd = process.cwd()) {
  const env = { ...process.env };
  const allowedKeys = new Set([
    'FAUCET_CORS_ORIGIN',
    'BASE_SEPOLIA_RPC_URL',
    'FAUCET_PRIVATE_KEY',
    'COLLECTOR_PRIVATE_KEY',
    'RECYCLER_PRIVATE_KEY',
    'REVIEWER_PRIVATE_KEY',
    'RESOLVER_PRIVATE_KEY',
  ]);
  const envPath = resolve(cwd, '.env');
  if (!existsSync(envPath)) return env;
  try {
    const content = readFileSync(envPath, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIndex = line.indexOf('=');
      if (eqIndex <= 0) continue;
      const key = line.slice(0, eqIndex).trim();
      if (!allowedKeys.has(key)) continue;
      let value = line.slice(eqIndex + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"'))
        || (value.startsWith("'") && value.endsWith("'"))
      ) value = value.slice(1, -1);
      if (!env[key]?.trim()) env[key] = value;
    }
  } catch {
    // A missing local configuration must not prevent the public read-only server from starting.
  }
  return env;
}

function setCorsHeaders(res, origin = '*', methods = 'GET, OPTIONS') {
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Methods', methods);
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function sendJson(res, status, payload, corsOrigin, methods) {
  setCorsHeaders(res, corsOrigin, methods);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function isMiddlewarePath(req, fullPath) {
  const path = (req.url || '').split('?')[0];
  return path === '' || path === '/' || path === fullPath || path.startsWith(`${fullPath}/`);
}

function passThrough(req, next, fullPath) {
  if (isMiddlewarePath(req, fullPath)) return false;
  if (next) next();
  return true;
}

const OPERATOR_ROLES = ['collector', 'recycler', 'reviewer', 'resolver'];
const OPERATOR_FUNCTIONS = new Set(['collect', 'submit', 'review', 'rejectEvidence', 'resolve', 'invalidate']);
const OPERATOR_ABI = parseAbi([
  'function collect(uint256)',
  'function submit(uint256, uint32, bytes32)',
  'function review(uint256, uint32)',
  'function rejectEvidence(uint256, uint32, bytes32)',
  'function resolve(uint256, uint32, bool)',
  'function invalidate(uint256, uint32, bytes32)',
]);

function readJsonBody(req) {
  return new Promise((resolveBody, rejectBody) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk.toString('utf8');
      if (raw.length > 16_384) rejectBody(new Error('Body too large'));
    });
    req.on('end', () => {
      try {
        resolveBody(raw ? JSON.parse(raw) : {});
      } catch {
        rejectBody(new Error('Invalid JSON'));
      }
    });
    req.on('error', rejectBody);
  });
}

export function resolveFaucetKey(env = process.env, cwd = process.cwd()) {
  const fromEnv = env.FAUCET_PRIVATE_KEY?.trim();
  if (fromEnv && /^0x[0-9a-fA-F]{64}$/.test(fromEnv)) return fromEnv;
  const burnersPath = resolve(cwd, '.burners/wallets.json');
  if (!existsSync(burnersPath)) return undefined;
  try {
    const burners = JSON.parse(readFileSync(burnersPath, 'utf8'));
    const key = burners.deployer?.privateKey?.trim();
    if (key && /^0x[0-9a-fA-F]{64}$/.test(key)) return key;
  } catch {
    return undefined;
  }
  return undefined;
}

export function resolveRoleKey(role, env = process.env, cwd = process.cwd()) {
  if (!OPERATOR_ROLES.includes(role)) return undefined;
  const envKey = env[`${role.toUpperCase()}_PRIVATE_KEY`]?.trim();
  if (envKey && /^0x[0-9a-fA-F]{64}$/.test(envKey)) return envKey;
  const burnersPath = resolve(cwd, '.burners/wallets.json');
  if (!existsSync(burnersPath)) return undefined;
  try {
    const burners = JSON.parse(readFileSync(burnersPath, 'utf8'));
    const key = burners[role]?.privateKey?.trim();
    if (key && /^0x[0-9a-fA-F]{64}$/.test(key)) return key;
  } catch {
    return undefined;
  }
  return undefined;
}

export function createFaucetMiddleware(env = process.env) {
  const corsOrigin = env.FAUCET_CORS_ORIGIN?.trim() || '*';
  return async function faucetMiddleware(req, res, next) {
    if (passThrough(req, next, '/api/faucet')) return;
    if (req.method === 'OPTIONS') {
      setCorsHeaders(res, corsOrigin);
      res.statusCode = 204;
      res.end();
      return;
    }
    if (req.method === 'GET') {
      sendJson(res, 200, {
        ok: true,
        enabled: false,
        network: 'base-sepolia',
        message: 'Public faucet drips are disabled. Use an external Base Sepolia faucet.',
      }, corsOrigin);
      return;
    }
    sendJson(res, 403, {
      error: 'Public faucet drips are disabled. Fund your wallet through an external Base Sepolia faucet.',
    }, corsOrigin);
  };
}

export function createOperatorMiddleware(env = process.env, cwd = process.cwd()) {
  const corsOrigin = env.FAUCET_CORS_ORIGIN?.trim() || '*';
  let txQueue = Promise.resolve();
  const enqueue = (fn) => {
    const run = txQueue.then(fn, fn);
    txQueue = run.catch(() => {});
    return run;
  };

  return async function operatorMiddleware(req, res, next) {
    if (passThrough(req, next, '/api/role-action')) return;
    if (req.method === 'OPTIONS') {
      setCorsHeaders(res, corsOrigin, 'POST, OPTIONS');
      res.statusCode = 204;
      res.end();
      return;
    }
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Use POST /api/role-action.' }, corsOrigin, 'POST, OPTIONS');
      return;
    }

    let payload;
    try {
      payload = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid JSON.' }, corsOrigin, 'POST, OPTIONS');
      return;
    }

    const { role, contract, functionName, args } = payload;
    if (typeof role !== 'string' || !OPERATOR_ROLES.includes(role)) {
      sendJson(res, 400, { error: 'Invalid operator role.' }, corsOrigin, 'POST, OPTIONS');
      return;
    }
    if (typeof contract !== 'string' || !isAddress(contract)) {
      sendJson(res, 400, { error: 'Invalid contract address.' }, corsOrigin, 'POST, OPTIONS');
      return;
    }
    if (typeof functionName !== 'string' || !OPERATOR_FUNCTIONS.has(functionName)) {
      sendJson(res, 400, { error: 'Unsupported operator action.' }, corsOrigin, 'POST, OPTIONS');
      return;
    }
    if (!Array.isArray(args) || args.length === 0) {
      sendJson(res, 400, { error: 'Missing action arguments.' }, corsOrigin, 'POST, OPTIONS');
      return;
    }

    const roleKey = resolveRoleKey(role, env, cwd);
    if (!roleKey) {
      sendJson(res, 503, { error: `Operator wallet for ${role} is not configured on the server.` }, corsOrigin, 'POST, OPTIONS');
      return;
    }

    try {
      const parsedArgs = args.map((item, idx) => (idx === 0 ? BigInt(String(item)) : item));
      const rpcUrl = env.BASE_SEPOLIA_RPC_URL?.trim() || 'https://sepolia.base.org';
      const transport = http(rpcUrl);

      const result = await enqueue(async () => {
        const account = privateKeyToAccount(roleKey);
        const publicClient = createPublicClient({ chain: baseSepolia, transport });
        const walletClient = createWalletClient({ account, chain: baseSepolia, transport });

        const minGas = parseEther('0.000005');
        const topUpAmount = parseEther('0.000015');
        const gasBuffer = parseEther('0.00001');
        const roleBalance = await publicClient.getBalance({ address: account.address });

        if (roleBalance < minGas) {
          const faucetKey = resolveFaucetKey(env, cwd);
          if (faucetKey) {
            const faucetAccount = privateKeyToAccount(faucetKey);
            const faucetBalance = await publicClient.getBalance({ address: faucetAccount.address });
            if (faucetBalance >= topUpAmount + gasBuffer) {
              const faucetClient = createWalletClient({ account: faucetAccount, chain: baseSepolia, transport });
              const topUpHash = await faucetClient.sendTransaction({
                account: faucetAccount,
                chain: baseSepolia,
                to: account.address,
                value: topUpAmount,
                kzg: undefined,
              });
              await publicClient.waitForTransactionReceipt({ hash: topUpHash, timeout: 60_000 });
            }
          }
        }

        const hash = await walletClient.writeContract({
          account,
          chain: baseSepolia,
          address: getAddress(contract),
          abi: OPERATOR_ABI,
          functionName,
          args: parsedArgs,
        });
        const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 60_000 });
        return { hash, status: receipt.status };
      });

      sendJson(res, 200, result, corsOrigin, 'POST, OPTIONS');
    } catch (err) {
      sendJson(
        res,
        500,
        { error: err instanceof Error ? err.message : 'Operator transaction failed.' },
        corsOrigin,
        'POST, OPTIONS',
      );
    }
  };
}

export function createVotesMiddleware(env = process.env, cwd = process.cwd()) {
  const corsOrigin = env.FAUCET_CORS_ORIGIN?.trim() || '*';
  const votesPath = resolve(cwd, '.burners/votes.json');

  function summarizeVotes() {
    if (!existsSync(votesPath)) return {};
    try {
      const data = JSON.parse(readFileSync(votesPath, 'utf8'));
      const summary = {};
      for (const [claimId, voters] of Object.entries(data)) {
        let smooth = 0;
        let issue = 0;
        for (const vote of Object.values(voters || {})) {
          if (vote === 'smooth') smooth += 1;
          if (vote === 'issue') issue += 1;
        }
        summary[claimId] = { smooth, issue };
      }
      return summary;
    } catch {
      return {};
    }
  }

  return async function votesMiddleware(req, res, next) {
    if (passThrough(req, next, '/api/votes')) return;
    if (req.method === 'OPTIONS') {
      setCorsHeaders(res, corsOrigin);
      res.statusCode = 204;
      res.end();
      return;
    }
    if (req.method === 'GET') {
      sendJson(res, 200, { votes: summarizeVotes() }, corsOrigin);
      return;
    }
    sendJson(res, 403, {
      error: 'Public vote changes are disabled until authenticated wallet ownership is available.',
    }, corsOrigin);
  };
}

export function createVideosMiddleware(env = process.env) {
  const corsOrigin = env.FAUCET_CORS_ORIGIN?.trim() || '*';
  return async function videosMiddleware(req, res, next) {
    if (passThrough(req, next, '/api/videos')) return;
    if (req.method === 'OPTIONS') {
      setCorsHeaders(res, corsOrigin);
      res.statusCode = 204;
      res.end();
      return;
    }
    sendJson(res, 403, {
      error: 'Video metadata, streams and changes are private until authenticated ownership is available.',
    }, corsOrigin);
  };
}

function serveStaticDist(distDir, req, res) {
  let requestPath;
  try {
    requestPath = decodeURIComponent((req.url || '/').split('?')[0]);
  } catch {
    res.statusCode = 400;
    res.end('Bad request');
    return;
  }
  if (requestPath.includes(String.fromCharCode(0))) {
    res.statusCode = 400;
    res.end('Bad request');
    return;
  }
  const relativePath = normalize(requestPath.replace(/^[/\\]+/, ''));
  if (relativePath.startsWith('..') || isAbsolute(relativePath)) {
    res.statusCode = 403;
    res.end('Forbidden');
    return;
  }
  let filePath = join(distDir, relativePath || 'index.html');
  if (!existsSync(filePath) || statSync(filePath).isDirectory()) filePath = join(distDir, 'index.html');
  if (!existsSync(filePath)) {
    res.statusCode = 404;
    res.end('Build output not found. Run npm run build first.');
    return;
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME_TYPES[extname(filePath).toLowerCase()] || 'application/octet-stream');
  res.end(readFileSync(filePath));
}

export function startFaucetServer({
  port = Number(process.env.FAUCET_PORT || process.env.PORT || 8787),
  host = process.env.FAUCET_HOST || '127.0.0.1',
  serveDist = false,
  cwd = process.cwd(),
} = {}) {
  const env = loadDotEnv(cwd);
  const faucetHandler = createFaucetMiddleware(env);
  const operatorHandler = createOperatorMiddleware(env, cwd);
  const votesHandler = createVotesMiddleware(env, cwd);
  const videosHandler = createVideosMiddleware(env);
  const distDir = resolve(cwd, 'dist');

  const server = createServer((req, res) => {
    const pathname = (req.url || '/').split('?')[0];
    if (pathname === '/api/faucet') return void faucetHandler(req, res);
    if (pathname === '/api/role-action') return void operatorHandler(req, res);
    if (pathname === '/api/votes') return void votesHandler(req, res);
    if (pathname === '/api/videos' || pathname.startsWith('/api/videos/')) return void videosHandler(req, res);
    if (pathname === '/health' || pathname === '/api/health') {
      sendJson(res, 200, { ok: true, service: 'ewastechain-backend', network: 'base-sepolia' }, '*');
      return;
    }
    if (serveDist) {
      serveStaticDist(distDir, req, res);
      return;
    }
    sendJson(res, 404, { error: 'Not found.' }, '*');
  });

  server.listen(port, host, () => {
    const modeLabel = serveDist ? 'App + read-only backend' : 'Read-only backend';
    console.log(`${modeLabel} listening on http://${host}:${port}`);
  });
  return server;
}

const isEntrypoint = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) startFaucetServer({ serveDist: process.argv.includes('--serve-dist') });
