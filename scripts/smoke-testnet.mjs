import {existsSync, mkdirSync, readFileSync, writeFileSync} from "node:fs";
import {
  createPublicClient,
  createWalletClient,
  getAddress,
  http,
  keccak256,
  parseEther,
  parseEventLogs,
  stringToHex,
} from "viem";
import {privateKeyToAccount} from "viem/accounts";
import {baseSepolia} from "viem/chains";
import {compileContract} from "./compile-contract.mjs";

const optIn = "BASE_SEPOLIA_BURNER_FUNDS";
if (process.env.EWASTECHAIN_LIVE_SMOKE !== optIn) {
  throw new Error(`Live smoke test disabled. Set EWASTECHAIN_LIVE_SMOKE=${optIn} to use isolated Base Sepolia burner funds.`);
}

const burnersUrl = new URL("../.burners/wallets.json", import.meta.url);
const deploymentUrl = new URL("../.burners/deployment.json", import.meta.url);
if (!existsSync(burnersUrl) || !existsSync(deploymentUrl)) {
  throw new Error("Create burner wallets and a Base Sepolia deployment before running the live smoke test.");
}

const burners = JSON.parse(readFileSync(burnersUrl, "utf8"));
const deployment = JSON.parse(readFileSync(deploymentUrl, "utf8"));
const contractAddress = getAddress(deployment.contractAddress);
const rpcUrl = process.env.BASE_SEPOLIA_RPC_URL || "https://sepolia.base.org";
const publicClient = createPublicClient({chain: baseSepolia, transport: http(rpcUrl)});
const {abi} = compileContract();
const roleNames = ["collector", "recycler", "reviewer", "resolver"];
const signerNames = ["owner", ...roleNames];
const accounts = Object.fromEntries(signerNames.map((name) => [name, privateKeyToAccount(burners[name].privateKey)]));
const wallets = Object.fromEntries(signerNames.map((name) => [name, createWalletClient({
  account: accounts[name],
  chain: baseSepolia,
  transport: http(rpcUrl),
})]));

const outputDirectory = new URL("../.burners/", import.meta.url);
mkdirSync(outputDirectory, {recursive: true});
const runId = new Date().toISOString().replaceAll(":", "-");
const outputUrl = new URL(`smoke-${runId}.json`, outputDirectory);
const report = {
  runId,
  startedAt: new Date().toISOString(),
  status: "preflight",
  chainId: null,
  contractAddress,
  roles: Object.fromEntries(signerNames.map((name) => [name, accounts[name].address])),
  currentStep: "preflight",
  transactions: [],
  claims: [],
};

function save() {
  writeFileSync(outputUrl, `${JSON.stringify(report, null, 2)}\n`);
}

function safeError(error) {
  const message = error?.shortMessage || error?.message || String(error);
  return message.split("\n")[0].replace(/0x[0-9a-fA-F]{64,}/g, "[long hex omitted]");
}

async function read(functionName, args = []) {
  return publicClient.readContract({address: contractAddress, abi, functionName, args});
}

async function send(step, signer, functionName, args = []) {
  report.currentStep = step;
  save();
  const hash = await wallets[signer].writeContract({address: contractAddress, abi, functionName, args});
  const receipt = await publicClient.waitForTransactionReceipt({hash});
  const record = {
    step,
    signer,
    functionName,
    hash,
    blockNumber: receipt.blockNumber.toString(),
    gasUsed: receipt.gasUsed.toString(),
    status: receipt.status,
  };
  report.transactions.push(record);
  save();
  if (receipt.status !== "success") throw new Error(`${step} transaction reverted: ${hash}`);
  return receipt;
}

async function register(step) {
  const receipt = await send(step, "owner", "register");
  const event = parseEventLogs({abi, logs: receipt.logs, eventName: "Registered"})[0];
  if (!event) throw new Error(`${step} succeeded without a Registered event.`);
  return event.args.claimId;
}

async function assertState(claimId, expected, step) {
  const claim = await read("claims", [claimId]);
  if (claim[1] !== expected) throw new Error(`${step} expected state ${expected}, received ${claim[1]}.`);
  report.claims.push({step, claimId: claimId.toString(), state: claim[1], version: claim[3], minted: claim[5]});
  save();
  return claim;
}

save();

try {
  const chainId = await publicClient.getChainId();
  report.chainId = chainId;
  if (chainId !== baseSepolia.id || Number(deployment.chainId) !== baseSepolia.id) {
    throw new Error(`Refusing smoke test on chain ${chainId}. Expected Base Sepolia ${baseSepolia.id}.`);
  }

  const code = await publicClient.getBytecode({address: contractAddress});
  if (!code || code === "0x") throw new Error(`No contract bytecode found at ${contractAddress}.`);

  for (const role of roleNames) {
    const saved = getAddress(deployment.roles[role]);
    const generated = accounts[role].address;
    const onchain = getAddress(await read(role));
    if (saved !== generated || onchain !== generated) {
      throw new Error(`${role} address does not match the funded generated burner and deployed contract.`);
    }
  }
  if (deployment.roles.owner && getAddress(deployment.roles.owner) !== accounts.owner.address) {
    throw new Error("Owner address in the deployment record does not match the generated owner burner.");
  }

  const minimumBalance = parseEther(process.env.EWASTECHAIN_MIN_ROLE_ETH || "0.00005");
  for (const signer of signerNames) {
    const balance = await publicClient.getBalance({address: accounts[signer].address});
    if (balance < minimumBalance) {
      throw new Error(`${signer} burner ${accounts[signer].address} needs at least ${minimumBalance} wei before any smoke-test write.`);
    }
  }

  report.status = "running";
  save();

  const acceptedId = await register("accepted.register");
  await send("accepted.collect", "collector", "collect", [acceptedId]);
  await send("accepted.submit", "recycler", "submit", [acceptedId, 0, keccak256(stringToHex(`${runId}:accepted:v1`))]);
  await send("accepted.review", "reviewer", "review", [acceptedId, 1]);
  await send("accepted.challenge", "owner", "challenge", [acceptedId, 1, keccak256(stringToHex(`${runId}:owner-check`))]);
  await send("accepted.resolve", "resolver", "resolve", [acceptedId, 1, true]);
  await send("accepted.mint", "resolver", "mint", [acceptedId, 1]);
  await assertState(acceptedId, 6, "accepted.verify");
  const acceptedOwner = getAddress(await read("ownerOf", [acceptedId]));
  if (acceptedOwner !== accounts.owner.address) throw new Error("Accepted passport was not minted to the registered owner.");

  const correctedId = await register("corrected.register");
  await send("corrected.collect", "collector", "collect", [correctedId]);
  await send("corrected.submit-v1", "recycler", "submit", [correctedId, 0, keccak256(stringToHex(`${runId}:corrected:v1`))]);
  await send("corrected.review-v1", "reviewer", "review", [correctedId, 1]);
  await send("corrected.challenge-v1", "owner", "challenge", [correctedId, 1, keccak256(stringToHex(`${runId}:bad-evidence`))]);
  await send("corrected.invalidate-v1", "resolver", "resolve", [correctedId, 1, false]);
  await assertState(correctedId, 7, "corrected.invalid-verified");
  await send("corrected.submit-v2", "recycler", "submit", [correctedId, 1, keccak256(stringToHex(`${runId}:corrected:v2`))]);
  await send("corrected.review-v2", "reviewer", "review", [correctedId, 2]);
  await send("corrected.challenge-v2", "owner", "challenge", [correctedId, 2, keccak256(stringToHex(`${runId}:final-check`))]);
  await send("corrected.resolve-v2", "resolver", "resolve", [correctedId, 2, true]);
  await send("corrected.mint-v2", "resolver", "mint", [correctedId, 2]);
  const corrected = await assertState(correctedId, 6, "corrected.verify");
  if (corrected[3] !== 2) throw new Error(`Corrected claim expected version 2, received ${corrected[3]}.`);
  const correctedOwner = getAddress(await read("ownerOf", [correctedId]));
  if (correctedOwner !== accounts.owner.address) throw new Error("Corrected passport was not minted to the registered owner.");

  report.status = "passed";
  report.currentStep = "complete";
  report.finishedAt = new Date().toISOString();
  save();
  console.log(`Base Sepolia burner smoke test passed. Receipt record: ${outputUrl.pathname}`);
} catch (error) {
  report.status = report.transactions.length ? "partial-failure" : "preflight-failure";
  report.error = safeError(error);
  report.finishedAt = new Date().toISOString();
  save();
  console.error(`Smoke test stopped at ${report.currentStep}: ${report.error}`);
  console.error(`Partial receipt record: ${outputUrl.pathname}`);
  process.exitCode = 1;
}
