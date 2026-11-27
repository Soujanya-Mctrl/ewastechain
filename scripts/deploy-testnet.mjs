import {existsSync, readFileSync, writeFileSync} from "node:fs";
import {createPublicClient, createWalletClient, getAddress, http} from "viem";
import {privateKeyToAccount} from "viem/accounts";
import {baseSepolia} from "viem/chains";
import {compileContract} from "./compile-contract.mjs";

const walletsUrl = new URL("../.burners/wallets.json", import.meta.url);
const deploymentUrl = new URL("../.burners/deployment.json", import.meta.url);
const burners = JSON.parse(readFileSync(walletsUrl, "utf8"));
const rpcUrl = process.env.BASE_SEPOLIA_RPC_URL || "https://sepolia.base.org";
const account = privateKeyToAccount(burners.deployer.privateKey);
const publicClient = createPublicClient({chain: baseSepolia, transport: http(rpcUrl)});
const walletClient = createWalletClient({account, chain: baseSepolia, transport: http(rpcUrl)});
const {abi, bytecode} = compileContract();

const chainId = await publicClient.getChainId();
if (chainId !== baseSepolia.id) throw new Error(`Refusing to deploy to chain ${chainId}. Expected Base Sepolia ${baseSepolia.id}.`);

if (existsSync(deploymentUrl)) {
  const existing = JSON.parse(readFileSync(deploymentUrl, "utf8"));
  const code = await publicClient.getBytecode({address: getAddress(existing.contractAddress)});
  if (code && code !== "0x") {
    console.log(`Existing Base Sepolia deployment found at ${existing.contractAddress}. No transaction sent.`);
    process.exit(0);
  }
  throw new Error("The saved deployment address has no contract code. Inspect .burners/deployment.json before retrying.");
}

const balance = await publicClient.getBalance({address: account.address});
if (balance === 0n) throw new Error(`Fund the burner deployer ${account.address} with Base Sepolia ETH before deployment.`);

const roleAddress = (role) => getAddress(process.env[`PUBLIC_${role.toUpperCase()}_ADDRESS`] || burners[role].address);
const roles = Object.fromEntries(["collector", "recycler", "reviewer", "resolver"].map((role) => [role, roleAddress(role)]));
const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800"><rect width="800" height="800" rx="64" fill="#092f2a"/><path d="M190 405h140l70-120 70 120h140M260 505h280" fill="none" stroke="#b9f36b" stroke-width="34" stroke-linecap="round"/><text x="400" y="650" text-anchor="middle" fill="white" font-family="sans-serif" font-size="54">E-WasteChain</text></svg>';
const imageUri = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;

const hash = await walletClient.deployContract({
  abi,
  bytecode,
  args: [roles.collector, roles.recycler, roles.reviewer, roles.resolver, 300n, imageUri],
});
const receipt = await publicClient.waitForTransactionReceipt({hash});
if (receipt.status !== "success") throw new Error(`Deployment transaction failed: ${hash}`);

writeFileSync(deploymentUrl, `${JSON.stringify({
  chainId: baseSepolia.id,
  contractAddress: receipt.contractAddress,
  deploymentBlock: receipt.blockNumber.toString(),
  transactionHash: hash,
  roles: {...roles, owner: burners.owner.address},
}, null, 2)}\n`);
console.log(`Deployed EWastePassport on Base Sepolia at ${receipt.contractAddress}. No private keys were printed.`);
