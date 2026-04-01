import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Contract, JsonRpcProvider, id } from 'ethers';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const envPath = path.join(rootDir, '.env');
const envRaw = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
const envMap = {};

for (const line of envRaw.split(/\r?\n/)) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) continue;
  const eqIdx = trimmed.indexOf('=');
  if (eqIdx <= 0) continue;
  const key = trimmed.slice(0, eqIdx).trim();
  const value = trimmed.slice(eqIdx + 1).trim();
  envMap[key] = value;
}

const contractAddress = envMap.REACT_APP_ELECTION_REGISTRY_ADDRESS || '';
const electionIdRaw = envMap.REACT_APP_BLOCKCHAIN_ELECTION_ID || '';
const chainIdRaw = envMap.REACT_APP_BLOCKCHAIN_CHAIN_ID || '';
const rpcUrl =
  envMap.REACT_APP_BLOCKCHAIN_RPC_URL ||
  'https://ethereum-sepolia.publicnode.com';

const requiredSelectors = {
  'createElection(string,uint256,uint256)': id('createElection(string,uint256,uint256)').slice(2, 10).toLowerCase(),
  'commitVote(uint256,bytes32,bytes32)': id('commitVote(uint256,bytes32,bytes32)').slice(2, 10).toLowerCase(),
  'nullifierUsed(uint256,bytes32)': id('nullifierUsed(uint256,bytes32)').slice(2, 10).toLowerCase(),
  'elections(uint256)': id('elections(uint256)').slice(2, 10).toLowerCase(),
  'nextElectionId()': id('nextElectionId()').slice(2, 10).toLowerCase()
};

const abi = [
  'function owner() view returns (address)',
  'function nextElectionId() view returns (uint256)',
  'function elections(uint256) view returns (uint256 id, string name, uint256 startTime, uint256 endTime, bool finalized, bytes32 tallyHash)'
];

const isAddress = /^0x[a-fA-F0-9]{40}$/;
if (!isAddress.test(contractAddress)) {
  console.error(
    `Invalid REACT_APP_ELECTION_REGISTRY_ADDRESS in .env: "${contractAddress}".`
  );
  process.exit(1);
}

const provider = new JsonRpcProvider(rpcUrl);
const nowSeconds = Math.floor(Date.now() / 1000);

const toIso = (seconds) => {
  if (!Number.isFinite(seconds) || seconds <= 0) return '-';
  return new Date(seconds * 1000).toISOString();
};

const statusFor = (start, end, finalized) => {
  if (finalized) return 'finalized';
  if (nowSeconds < start) return 'scheduled';
  if (nowSeconds > end) return 'ended';
  return 'active';
};

const main = async () => {
  const code = await provider.getCode(contractAddress);
  if (!code || code === '0x') {
    console.error(`No contract code found at ${contractAddress}.`);
    process.exit(1);
  }

  console.log('Blockchain setup check');
  console.log(`- RPC: ${rpcUrl}`);
  console.log(`- Contract: ${contractAddress}`);
  console.log(`- Chain ID (env): ${chainIdRaw || '(not set)'}`);
  console.log(`- Election ID (env): ${electionIdRaw || '(not set)'}`);
  console.log(`- Bytecode size: ${(code.length - 2) / 2} bytes`);

  let missing = 0;
  console.log('\nRequired method selectors');
  for (const [signature, selector] of Object.entries(requiredSelectors)) {
    const present = code.toLowerCase().includes(selector);
    console.log(`- ${signature}: ${present ? 'OK' : `MISSING (${selector})`}`);
    if (!present) missing += 1;
  }

  const contract = new Contract(contractAddress, abi, provider);
  const owner = await contract.owner();
  const nextElectionId = Number(await contract.nextElectionId());
  console.log('\nContract state');
  console.log(`- Owner: ${owner}`);
  console.log(`- nextElectionId: ${nextElectionId}`);

  const fromId = Math.max(0, nextElectionId - 10);
  if (nextElectionId === 0) {
    console.log('- No elections found on-chain yet.');
  } else {
    console.log('\nRecent elections');
    for (let i = fromId; i < nextElectionId; i += 1) {
      const e = await contract.elections(i);
      const start = Number(e.startTime);
      const end = Number(e.endTime);
      const finalized = !!e.finalized;
      const status = statusFor(start, end, finalized);
      console.log(
        `- #${i} "${e.name}" | ${status} | ${toIso(start)} -> ${toIso(end)}`
      );
    }
  }

  if (missing > 0) {
    console.error(
      '\nResult: FAILED. Deployed contract ABI is incompatible with frontend vote flow.'
    );
    process.exit(2);
  }

  console.log('\nResult: OK. Contract selectors look compatible.');
};

main().catch((err) => {
  console.error('\nResult: FAILED.');
  console.error(err?.shortMessage || err?.message || err);
  process.exit(1);
});
