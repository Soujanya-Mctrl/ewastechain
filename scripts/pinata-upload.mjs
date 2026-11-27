import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';

const cwd = process.cwd();

function readPinataJwt() {
  if (process.env.PINATA_JWT?.trim()) return process.env.PINATA_JWT.trim();
  const envPath = resolve(cwd, '.env');
  if (!existsSync(envPath)) return '';
  for (const rawLine of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    if (line.slice(0, eq).trim() !== 'PINATA_JWT') continue;
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    return val;
  }
  return '';
}

const jwt = readPinataJwt();

if (!jwt) {
  console.error('PINATA_JWT is missing. Add PINATA_JWT=<your_pinata_jwt> to .env and re-run: npm run pinata:upload');
  process.exit(1);
}

const configPath = resolve(cwd, 'nfts/Final/metadata/mint-config.json');
const config = JSON.parse(readFileSync(configPath, 'utf8'));

async function pinFile(filePath, name) {
  const bytes = readFileSync(resolve(cwd, filePath));
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: 'image/png' }), basename(filePath));
  form.append('pinataMetadata', JSON.stringify({ name }));

  const res = await fetch('https://api.pinata.cloud/pinning/pinFileToIPFS', {
    method: 'POST',
    headers: { Authorization: `Bearer ${jwt}` },
    body: form,
  });
  const data = await res.json();
  if (!res.ok || !data.IpfsHash) {
    throw new Error(`Pinata file upload failed for ${filePath}: ${JSON.stringify(data)}`);
  }
  return `ipfs://${data.IpfsHash}`;
}

async function pinJson(content, name) {
  const res = await fetch('https://api.pinata.cloud/pinning/pinJSONToIPFS', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${jwt}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      pinataMetadata: { name },
      pinataContent: content,
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.IpfsHash) {
    throw new Error(`Pinata JSON upload failed for ${name}: ${JSON.stringify(data)}`);
  }
  return `ipfs://${data.IpfsHash}`;
}

for (const entry of config.nfts) {
  let imageUri = entry.imageUri;
  if (!imageUri || imageUri.includes('PENDING')) {
    console.log(`Uploading artwork ${entry.artwork}...`);
    imageUri = await pinFile(entry.artwork, `${entry.assetId}-artwork`);
    entry.imageUri = imageUri;
  }
  const imageCid = imageUri.replace(/^ipfs:\/\//, '');
  const gatewayImageUri = `https://gateway.pinata.cloud/ipfs/${imageCid}`;
  entry.gatewayImageUri = gatewayImageUri;

  const metaPath = resolve(cwd, entry.metadata);
  const metadata = JSON.parse(readFileSync(metaPath, 'utf8'));
  metadata.image = gatewayImageUri;
  writeFileSync(metaPath, `${JSON.stringify(metadata, null, 2)}\n`);

  console.log(`Uploading metadata ${entry.metadata}...`);
  const metadataUri = await pinJson(metadata, `${entry.assetId}-metadata`);
  const metaCid = metadataUri.replace(/^ipfs:\/\//, '');
  entry.metadataUri = metadataUri;
  entry.gatewayMetadataUri = `https://gateway.pinata.cloud/ipfs/${metaCid}`;
  console.log(`${entry.assetId} -> image=${gatewayImageUri} metadata=${entry.gatewayMetadataUri}`);
}

writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);
console.log('Updated nfts/Final/metadata/mint-config.json with Pinata IPFS URIs.');
