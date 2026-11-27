import { existsSync, readFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, formatEther, http, isAddressEqual, parseEther } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { baseSepolia } from 'viem/chains';

async function fund() {
  const burners = JSON.parse(readFileSync(new URL('../.burners/wallets.json', import.meta.url), 'utf8'));
  const deployer = privateKeyToAccount(burners.deployer.privateKey);
  const transport = http(process.env.BASE_SEPOLIA_RPC_URL || 'https://sepolia.base.org');
  const chain = baseSepolia;
  const reader = createPublicClient({ chain, transport });
  const signer = createWalletClient({ chain, transport, account: deployer });
  if (await reader.getChainId() !== chain.id) throw new Error('Expected Base Sepolia chain ID 84532.');

  const roles = ['owner', 'collector', 'recycler', 'reviewer', 'resolver'];
  const addresses = Object.fromEntries(roles.map((role) => [role, privateKeyToAccount(burners[role].privateKey).address]));
  const send = process.argv.includes('--send');
  const deploymentFile = new URL('../.burners/deployment.json', import.meta.url);
  if (send && existsSync(deploymentFile)) {
    const { roles: deployedRoles } = JSON.parse(readFileSync(deploymentFile, 'utf8'));
    if (roles.some((role) => !deployedRoles?.[role] || !isAddressEqual(deployedRoles[role], addresses[role]))) {
      console.error('This deployment uses other role wallets. Fund its recorded public addresses directly.');
      process.exitCode = 1;
      return;
    }
  }
  const target = parseEther('0.00010');
  const transfers = [];
  for (const role of roles) {
    const address = addresses[role];
    const balance = await reader.getBalance({ address });
    console.log(`${role} ${address}: ${formatEther(balance)} test ETH`);
    if (balance < target) transfers.push({ to: address, value: target - balance });
  }
  const balance = await reader.getBalance({ address: deployer.address });
  console.log(`deployer ${deployer.address}: ${formatEther(balance)} test ETH`);
  if (!send || !transfers.length) return;

  const total = transfers.reduce((sum, transfer) => sum + transfer.value, 0n);
  const reserve = parseEther('0.00010') * BigInt(transfers.length);
  if (balance < total + reserve) {
    console.error('The deployer needs more Base Sepolia test ETH for the top-ups and gas.');
    process.exitCode = 1;
    return;
  }

  for (const transfer of transfers) {
    const hash = await signer.sendTransaction(transfer);
    console.log(`Top-up submitted to ${transfer.to}: ${hash}`);
    const receipt = await reader.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') throw new Error('A top-up reverted.');
  }
}

fund().catch(() => {
  console.error('Burner funding stopped. Check the printed addresses and any submitted transaction hashes before retrying.');
  process.exitCode = 1;
});
