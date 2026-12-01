import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import solc from 'solc';
import { createPublicClient, createWalletClient, formatEther, http, parseEther } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { baseSepolia } from 'viem/chains';

const cwd = process.cwd();
const rpcUrl = process.env.BASE_SEPOLIA_RPC_URL?.trim() || 'https://sepolia.base.org';
const transport = http(rpcUrl);
const publicClient = createPublicClient({ chain: baseSepolia, transport });

function compileContributorNft() {
  const sourcePath = resolve(cwd, 'contracts/ContributorNFT.sol');
  const input = {
    language: 'Solidity',
    sources: { 'ContributorNFT.sol': { content: readFileSync(sourcePath, 'utf8') } },
    settings: {
      evmVersion: 'shanghai',
      optimizer: { enabled: true, runs: 200 },
      outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } },
    },
  };
  const output = JSON.parse(
    solc.compile(JSON.stringify(input), {
      import(path) {
        try {
          return { contents: readFileSync(resolve(cwd, 'node_modules', path), 'utf8') };
        } catch {
          return { error: `Import not found: ${path}` };
        }
      },
    }),
  );
  const errors = output.errors?.filter(({ severity }) => severity === 'error') ?? [];
  if (errors.length) {
    throw new Error(errors.map(({ formattedMessage }) => formattedMessage).join('\n'));
  }
  const artifact = output.contracts['ContributorNFT.sol'].ContributorNFT;
  return { abi: artifact.abi, bytecode: `0x${artifact.evm.bytecode.object}` };
}

const SYMBOLS = {
  'NFT-IND-S24002776': 'EWRES',
  'NFT-IND-S23008091': 'EWBLK',
  'NFT-IND-S24004712': 'EWMET',
  'NFT-IND-S23011150': 'EWSUS',
  'NFT-IND-S23005830': 'EWQAS',
  'NFT-GROUP': 'EWGRP',
};

const { abi, bytecode } = compileContributorNft();
const configPath = resolve(cwd, 'nfts/Final/metadata/mint-config.json');
const burnersPath = resolve(cwd, '.burners/contributors.json');
const inventoryPath = resolve(cwd, 'nfts/inventory.csv');

const config = JSON.parse(readFileSync(configPath, 'utf8'));
const burners = JSON.parse(readFileSync(burnersPath, 'utf8'));
const minBalance = parseEther('0.00002');

const unfunded = [];
for (const entry of config.nfts) {
  if (entry.contractAddress && entry.mintTx) {
    console.log(`Already minted ${entry.assetId}: contract=${entry.contractAddress} tx=${entry.mintTx}`);
    continue;
  }
  const burner = burners[entry.burnerKey];
  if (!burner?.privateKey) {
    throw new Error(`Missing burner key for ${entry.burnerKey} in .burners/contributors.json`);
  }
  const balance = await publicClient.getBalance({ address: burner.address });
  if (balance < minBalance) {
    unfunded.push({
      assetId: entry.assetId,
      role: entry.role,
      address: burner.address,
      balance: formatEther(balance),
    });
  }
}

if (unfunded.length > 0) {
  console.log('\nThese contributor burner wallets need Base Sepolia test ETH (>= 0.00002 ETH each) to deploy & mint:');
  for (const item of unfunded) {
    console.log(`- ${item.assetId} (${item.role}): ${item.address} [balance: ${item.balance} ETH]`);
  }
  process.exitCode = 1;
} else {
  for (const entry of config.nfts) {
    if (entry.contractAddress && entry.mintTx) continue;
    const burner = burners[entry.burnerKey];
    const account = privateKeyToAccount(burner.privateKey);
    const walletClient = createWalletClient({ account, chain: baseSepolia, transport });
    const name = `E-WasteChain: ${entry.role}`;
    const symbol = SYMBOLS[entry.assetId] || 'EWC';

    console.log(`Deploying & minting ${entry.assetId} from ${account.address}...`);
    const metaJson = JSON.parse(readFileSync(resolve(cwd, entry.metadata), 'utf8'));
    const tokenUri = `data:application/json;base64,${Buffer.from(JSON.stringify(metaJson)).toString('base64')}`;
    const hash = await walletClient.deployContract({
      abi,
      bytecode,
      args: [name, symbol, tokenUri],
    });
    const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 90_000 });
    if (receipt.status !== 'success' || !receipt.contractAddress) {
      throw new Error(`Deployment failed for ${entry.assetId}: ${hash}`);
    }
    entry.contractAddress = receipt.contractAddress;
    entry.tokenId = '1';
    entry.mintTx = hash;
    console.log(`Minted ${entry.assetId} -> contract=${receipt.contractAddress} tokenId=1 tx=${hash}`);
  }

  writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);

  const rows = [
    'asset_id,type,creator,contribution,status,artwork_path,metadata_uri,network,contract_address,token_id,owner_wallet,mint_tx,evidence,notes',
  ];
  for (const entry of config.nfts) {
    const type = entry.assetId === 'NFT-GROUP' ? 'group' : 'individual';
    const status = entry.contractAddress && entry.mintTx ? 'minted_verified' : 'ready_to_mint';
    rows.push(
      [
        entry.assetId,
        type,
        `"${entry.contributor} (${entry.studentId})"`,
        `"${entry.workstream}"`,
        status,
        entry.artwork,
        entry.metadataUri,
        'base-sepolia',
        entry.contractAddress || '',
        entry.tokenId || '',
        entry.burnerAddress,
        entry.mintTx || '',
        '',
        `"Minted from dedicated burner wallet on Base Sepolia"`,
      ].join(','),
    );
  }
  writeFileSync(inventoryPath, `${rows.join('\n')}\n`);
  console.log('\nUpdated mint-config.json and nfts/inventory.csv.');
}
