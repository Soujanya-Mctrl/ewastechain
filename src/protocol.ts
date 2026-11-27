import { createPublicClient, http, parseAbi } from 'viem';
import { baseSepolia } from 'viem/chains';

export const chain = baseSepolia;
export const publicClient = createPublicClient({ chain, transport: http() });
export const passportAbi = parseAbi([
  'event Registered(uint256 indexed claimId, address indexed owner)',
  'function claims(uint256) view returns (address owner, uint8 state, bytes32 evidence, uint32 version, uint64 deadline, bool minted)',
  'function collector() view returns (address)',
  'function recycler() view returns (address)',
  'function reviewer() view returns (address)',
  'function resolver() view returns (address)',
  'function register()',
  'function collect(uint256)',
  'function submit(uint256, uint32, bytes32)',
  'function review(uint256, uint32)',
  'function rejectEvidence(uint256, uint32, bytes32)',
  'function challenge(uint256, uint32, bytes32)',
  'function resolve(uint256, uint32, bool)',
  'function finalize(uint256, uint32)',
  'function mint(uint256, uint32)',
  'function invalidate(uint256, uint32, bytes32)',
  'function ownerOf(uint256) view returns (address)',
  'function tokenURI(uint256) view returns (string)',
]);

export const roleNames = ['collector', 'recycler', 'reviewer', 'resolver'] as const;

export function evidencePacket(id: bigint, version: number) {
  return `SYNTHETIC CLASSROOM EVIDENCE\nPassport #${id}, version ${version}\nCollection: one fictional device received.\nReported outcome: recycling.\nNo physical inspection, recycler certificate or real device is represented.`;
}
