import assert from "node:assert/strict";
import {test} from "node:test";
import {createPublicClient, createWalletClient, custom, getContract, parseEventLogs} from "viem";
import {privateKeyToAccount} from "viem/accounts";
import ganache from "ganache";
import {compileContract} from "./compile-contract.mjs";

async function setup() {
  const provider = ganache.provider({chain: {hardfork: "shanghai"}, logging: {quiet: true}, wallet: {totalAccounts: 8}});
  const accounts = Object.values(provider.getInitialAccounts());
  const wallets = accounts.map(({secretKey}) => createWalletClient({transport: custom(provider), account: privateKeyToAccount(secretKey)}));
  const publicClient = createPublicClient({transport: custom(provider)});
  const {abi, bytecode} = compileContract();
  const [deployer, owner, collector, recycler, reviewer, resolver, secondOwner] = wallets;
  const hash = await deployer.deployContract({
    abi,
    bytecode,
    args: [collector.account.address, recycler.account.address, reviewer.account.address, resolver.account.address, 60n, "data:image/svg+xml;base64,PHN2Zy8+"],
  });
  const receipt = await publicClient.waitForTransactionReceipt({hash});
  assert.equal(receipt.status, "success");
  const contract = getContract({address: receipt.contractAddress, abi, client: {public: publicClient, wallet: deployer}});
  return {provider, publicClient, abi, contract, owner, collector, recycler, reviewer, resolver, secondOwner};
}

async function write(ctx, wallet, functionName, args = []) {
  const hash = await wallet.writeContract({address: ctx.contract.address, abi: ctx.abi, functionName, args});
  const receipt = await ctx.publicClient.waitForTransactionReceipt({hash});
  assert.equal(receipt.status, "success");
  return receipt;
}

async function expectRevert(action) {
  await assert.rejects(action, /revert|reverted|denied|Unauthorized|Invalid|Not/i);
}

test("moves a complete claim through review and mints its frozen passport to the owner", async () => {
  const ctx = await setup();
  for (const operator of [ctx.collector, ctx.recycler, ctx.reviewer, ctx.resolver]) {
    await expectRevert(write(ctx, operator, "register"));
  }
  const receipt = await write(ctx, ctx.owner, "register");
  const event = parseEventLogs({abi: ctx.abi, logs: receipt.logs, eventName: "Registered"})[0];
  assert.equal(event.args.claimId, 1n);
  assert.equal(event.args.owner.toLowerCase(), ctx.owner.account.address.toLowerCase());

  await expectRevert(write(ctx, ctx.owner, "collect", [1n]));
  await write(ctx, ctx.collector, "collect", [1n]);
  await write(ctx, ctx.recycler, "submit", [1n, 0, `0x${"11".repeat(32)}`]);
  await write(ctx, ctx.reviewer, "review", [1n, 1]);
  await expectRevert(write(ctx, ctx.owner, "mint", [1n, 1]));

  await ctx.provider.request({method: "evm_increaseTime", params: [61]});
  await ctx.provider.request({method: "evm_mine", params: []});
  await write(ctx, ctx.owner, "finalize", [1n, 1]);
  await write(ctx, ctx.collector, "mint", [1n, 1]);

  assert.equal((await ctx.contract.read.ownerOf([1n])).toLowerCase(), ctx.owner.account.address.toLowerCase());
  const tokenUri = await ctx.contract.read.tokenURI([1n]);
  assert.match(tokenUri, /^data:application\/json;base64,/);
  const metadata = JSON.parse(Buffer.from(tokenUri.split(",")[1], "base64").toString("utf8"));
  assert.equal(metadata.name, "E-WasteChain Passport #1");
  assert.match(metadata.image, /^data:image\/svg\+xml;base64,/);
  const claim = await ctx.contract.read.claims([1n]);
  assert.equal(claim[1], 6);
  assert.equal(claim[5], true);
  await write(ctx, ctx.resolver, "invalidate", [1n, 1, `0x${"55".repeat(32)}`]);
  assert.equal((await ctx.contract.read.claims([1n]))[1], 7);
  assert.equal((await ctx.contract.read.ownerOf([1n])).toLowerCase(), ctx.owner.account.address.toLowerCase());
  await expectRevert(write(ctx, ctx.recycler, "submit", [1n, 1, `0x${"66".repeat(32)}`]));
  await expectRevert(write(ctx, ctx.owner, "transferFrom", [ctx.owner.account.address, ctx.collector.account.address, 1n]));
});

test("lets the owner dispute, preserves invalidation, and requires a new reviewed version", async () => {
  const ctx = await setup();
  await write(ctx, ctx.secondOwner, "register");
  await write(ctx, ctx.collector, "collect", [1n]);
  await write(ctx, ctx.recycler, "submit", [1n, 0, `0x${"22".repeat(32)}`]);
  await write(ctx, ctx.reviewer, "review", [1n, 1]);
  await expectRevert(write(ctx, ctx.owner, "challenge", [1n, 1, `0x${"33".repeat(32)}`]));
  await write(ctx, ctx.secondOwner, "challenge", [1n, 1, `0x${"33".repeat(32)}`]);
  await write(ctx, ctx.resolver, "resolve", [1n, 1, false]);

  let claim = await ctx.contract.read.claims([1n]);
  assert.equal(claim[1], 7);
  assert.equal(claim[3], 1);
  await write(ctx, ctx.recycler, "submit", [1n, 1, `0x${"44".repeat(32)}`]);
  claim = await ctx.contract.read.claims([1n]);
  assert.equal(claim[1], 3);
  assert.equal(claim[3], 2);
  await expectRevert(write(ctx, ctx.reviewer, "review", [1n, 1]));
  await write(ctx, ctx.reviewer, "review", [1n, 2]);
  await ctx.provider.request({method: "evm_increaseTime", params: [61]});
  await ctx.provider.request({method: "evm_mine", params: []});
  await write(ctx, ctx.secondOwner, "finalize", [1n, 2]);
  await write(ctx, ctx.owner, "mint", [1n, 2]);
  assert.equal((await ctx.contract.read.ownerOf([1n])).toLowerCase(), ctx.secondOwner.account.address.toLowerCase());
});

test("rejects duplicate operational roles at deployment", async () => {
  const provider = ganache.provider({chain: {hardfork: "shanghai"}, logging: {quiet: true}, wallet: {totalAccounts: 5}});
  const accounts = Object.values(provider.getInitialAccounts());
  const wallets = accounts.map(({secretKey}) => createWalletClient({transport: custom(provider), account: privateKeyToAccount(secretKey)}));
  const publicClient = createPublicClient({transport: custom(provider)});
  const {abi, bytecode} = compileContract();
  const address = wallets[1].account.address;
  await expectRevert(wallets[0].deployContract({abi, bytecode, args: [address, address, wallets[2].account.address, wallets[3].account.address, 60n, "data:image/svg+xml;base64,PHN2Zy8+"]}));
  await publicClient.getChainId();
});

test("lets the independent reviewer reject evidence before the challenge window", async () => {
  const ctx = await setup();
  await write(ctx, ctx.owner, "register");
  await write(ctx, ctx.collector, "collect", [1n]);
  await write(ctx, ctx.recycler, "submit", [1n, 0, `0x${"77".repeat(32)}`]);
  await write(ctx, ctx.reviewer, "rejectEvidence", [1n, 1, `0x${"88".repeat(32)}`]);
  assert.equal((await ctx.contract.read.claims([1n]))[1], 7);
  await write(ctx, ctx.recycler, "submit", [1n, 1, `0x${"99".repeat(32)}`]);
  assert.equal((await ctx.contract.read.claims([1n]))[3], 2);
});
