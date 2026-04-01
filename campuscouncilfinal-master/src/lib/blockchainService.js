import { BrowserProvider, Contract, id, sha256, toUtf8Bytes } from 'ethers';

const ELECTION_REGISTRY_ABI = [
  'function owner() view returns (address)',
  'function createElection(string name, uint256 startTime, uint256 endTime) external returns (uint256)',
  'function commitVote(uint256 electionId, bytes32 commitment, bytes32 voterNullifier) external',
  'function nullifierUsed(uint256 electionId, bytes32 voterNullifier) view returns (bool)',
  'function elections(uint256) view returns (uint256 id, string name, uint256 startTime, uint256 endTime, bool finalized, bytes32 tallyHash)',
  'function nextElectionId() view returns (uint256)',
  'event ElectionCreated(uint256 indexed electionId, string name, uint256 startTime, uint256 endTime)'
];

const ENABLE_BLOCKCHAIN =
  String(process.env.REACT_APP_ENABLE_BLOCKCHAIN || 'false').toLowerCase() === 'true';

const RAW_REGISTRY_ADDRESS = process.env.REACT_APP_ELECTION_REGISTRY_ADDRESS || '';
const ELECTION_ID_RAW = process.env.REACT_APP_BLOCKCHAIN_ELECTION_ID || '';
const REQUIRED_CHAIN_ID_RAW = process.env.REACT_APP_BLOCKCHAIN_CHAIN_ID || '';
const EXPLORER_TX_URL_RAW = process.env.REACT_APP_BLOCK_EXPLORER_TX_URL || '';
const ELECTION_ID_STORAGE_KEY = 'trustvote.blockchainElectionId';
const COMMIT_VOTE_SELECTOR = id('commitVote(uint256,bytes32,bytes32)').slice(2, 10).toLowerCase();
const CREATE_ELECTION_SELECTOR = id('createElection(string,uint256,uint256)').slice(2, 10).toLowerCase();

const isAddress = (value) => /^0x[a-fA-F0-9]{40}$/.test(value || '');
const isUintString = (value) => /^[0-9]+$/.test(value || '');

const toBytes32 = (value) => sha256(toUtf8Bytes(value));

const normalizeChainIdHex = (value) => {
  const trimmed = String(value || '').trim();
  if (!trimmed) return '';
  if (/^0x[0-9a-fA-F]+$/.test(trimmed)) {
    return `0x${trimmed.slice(2).toLowerCase()}`;
  }
  if (/^[0-9]+$/.test(trimmed)) {
    return `0x${Number(trimmed).toString(16)}`;
  }
  return '';
};

const normalizeRegistryAddress = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const matches = raw.match(/0x[a-fA-F0-9]{40}/g) || [];
  if (matches.length === 0) return '';
  if (matches.length > 1) {
    console.warn('Multiple contract addresses found in env; using the last one.');
  }
  return matches[matches.length - 1];
};

const REGISTRY_ADDRESS = normalizeRegistryAddress(RAW_REGISTRY_ADDRESS);

const getStoredElectionId = () => {
  if (typeof window === 'undefined') return '';
  try {
    return String(window.localStorage.getItem(ELECTION_ID_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
};

export const setActiveBlockchainElectionId = (electionId) => {
  if (typeof window === 'undefined') return;
  try {
    const value = String(electionId ?? '').trim();
    if (value && isUintString(value)) {
      window.localStorage.setItem(ELECTION_ID_STORAGE_KEY, value);
    } else {
      window.localStorage.removeItem(ELECTION_ID_STORAGE_KEY);
    }
  } catch {
    // Ignore localStorage failures (e.g., private mode restrictions)
  }
};

const getConfiguredElectionIds = () => {
  const ids = [];
  const localElectionId = getStoredElectionId();
  if (localElectionId && isUintString(localElectionId)) {
    ids.push(localElectionId);
  }
  if (ELECTION_ID_RAW && isUintString(ELECTION_ID_RAW) && !ids.includes(ELECTION_ID_RAW)) {
    ids.push(ELECTION_ID_RAW);
  }
  return ids;
};

const toElectionSnapshot = (id, election) => ({
  id: String(id),
  name: String(election?.name || ''),
  startTime: Number(election?.startTime || 0),
  endTime: Number(election?.endTime || 0),
  finalized: !!election?.finalized
});

const electionExists = (snapshot) =>
  Number(snapshot?.startTime || 0) > 0 || Number(snapshot?.endTime || 0) > 0;

const electionIsActive = (snapshot, nowSeconds) => {
  if (!electionExists(snapshot)) return false;
  if (snapshot?.finalized) return false;
  return nowSeconds >= Number(snapshot.startTime) && nowSeconds <= Number(snapshot.endTime);
};

const readElectionSnapshot = async (contract, electionId) => {
  const election = await contract.elections(electionId);
  return toElectionSnapshot(electionId, election);
};

const resolveElectionForVote = async (contract) => {
  const now = Math.floor(Date.now() / 1000);
  const configuredIds = getConfiguredElectionIds();
  const configuredSnapshots = [];

  for (const electionId of configuredIds) {
    const snapshot = await readElectionSnapshot(contract, electionId);
    if (!electionExists(snapshot)) continue;
    configuredSnapshots.push(snapshot);
    if (electionIsActive(snapshot, now)) {
      return { snapshot, source: 'configured-active' };
    }
  }

  let latestOnChain = null;
  if (typeof contract.nextElectionId === 'function') {
    const nextElectionId = Number(await contract.nextElectionId());
    if (Number.isFinite(nextElectionId) && nextElectionId > 0) {
      const minId = Math.max(0, nextElectionId - 30);
      for (let id = nextElectionId - 1; id >= minId; id -= 1) {
        const snapshot = await readElectionSnapshot(contract, String(id));
        if (!electionExists(snapshot)) continue;
        if (!latestOnChain) latestOnChain = snapshot;
        if (electionIsActive(snapshot, now)) {
          return { snapshot, source: 'chain-scan-active' };
        }
      }
    }
  }

  const fallbackCandidates = [...configuredSnapshots];
  if (latestOnChain) {
    fallbackCandidates.push(latestOnChain);
  }

  if (fallbackCandidates.length > 0) {
    // Prefer the most recent non-finalized election window when no active election exists.
    const bestFallback = fallbackCandidates
      .slice()
      .sort((a, b) => {
        const aStatus = a.finalized ? 0 : 1;
        const bStatus = b.finalized ? 0 : 1;
        if (aStatus !== bStatus) return bStatus - aStatus;
        const aEnd = Number(a.endTime || 0);
        const bEnd = Number(b.endTime || 0);
        if (aEnd !== bEnd) return bEnd - aEnd;
        return Number(b.id || 0) - Number(a.id || 0);
      })[0];

    if (latestOnChain && String(bestFallback.id) === String(latestOnChain.id)) {
      return { snapshot: bestFallback, source: 'chain-scan-latest' };
    }
    return { snapshot: bestFallback, source: 'configured-inactive' };
  }

  throw new Error('No election exists on-chain yet. Start an election from Admin first.');
};

const buildTxUrl = (txHash) => {
  if (!txHash) return '';
  const base = String(EXPLORER_TX_URL_RAW || '').trim().replace(/\/+$/, '');
  if (!base) return '';
  return `${base}/${txHash}`;
};

const assertContractHasMethod = (bytecode, selector, methodSignature) => {
  const normalized = String(bytecode || '').toLowerCase();
  if (!normalized || normalized === '0x') {
    throw new Error('Blockchain contract bytecode is unavailable at the configured address.');
  }
  if (!normalized.includes(selector)) {
    throw new Error(
      `Invalid blockchain setup: contract at ${REGISTRY_ADDRESS} does not expose ${methodSignature}. Update REACT_APP_ELECTION_REGISTRY_ADDRESS to a contract built from blockchain/ElectionRegistry.sol.`
    );
  }
};

export const isBlockchainVoteEnabled = () => {
  return isBlockchainElectionSetupEnabled();
};

export const isBlockchainElectionSetupEnabled = () => {
  if (!ENABLE_BLOCKCHAIN) return false;
  const normalizedChainId = normalizeChainIdHex(REQUIRED_CHAIN_ID_RAW);
  return isAddress(REGISTRY_ADDRESS) && (!REQUIRED_CHAIN_ID_RAW || !!normalizedChainId);
};

const ensureExpectedChain = async () => {
  const expectedChainId = normalizeChainIdHex(REQUIRED_CHAIN_ID_RAW);
  if (!expectedChainId || !window.ethereum) return;

  const currentChainId = await window.ethereum.request({ method: 'eth_chainId' });
  if (String(currentChainId).toLowerCase() === expectedChainId.toLowerCase()) return;

  try {
    await window.ethereum.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: expectedChainId }]
    });
  } catch (switchErr) {
    throw new Error(
      `Wrong MetaMask network. Please switch to chain ${expectedChainId} and try again.`
    );
  }
};

export const commitVoteOnChain = async ({ voterId, candidateId, positionId }) => {
  if (!isAddress(REGISTRY_ADDRESS)) {
    throw new Error('Blockchain contract address is not configured');
  }

  if (!window.ethereum) {
    throw new Error('No wallet found. Please install MetaMask.');
  }

  await window.ethereum.request({ method: 'eth_requestAccounts' });
  await ensureExpectedChain();

  const provider = new BrowserProvider(window.ethereum);
  const signer = await provider.getSigner();
  const walletAddress = await signer.getAddress();
  const normalizedWallet = (walletAddress || '').toLowerCase();
  const normalizedRegistry = (REGISTRY_ADDRESS || '').toLowerCase();

  if (normalizedWallet === normalizedRegistry) {
    throw new Error('Invalid blockchain setup: contract address matches wallet address.');
  }

  const code = await provider.getCode(REGISTRY_ADDRESS);
  if (!code || code === '0x') {
    const activeChainId = await window.ethereum.request({ method: 'eth_chainId' });
    throw new Error(
      `Invalid blockchain setup: no contract deployed at ${REGISTRY_ADDRESS} on chain ${activeChainId}.`
    );
  }
  assertContractHasMethod(code, COMMIT_VOTE_SELECTOR, 'commitVote(uint256,bytes32,bytes32)');

  const contract = new Contract(REGISTRY_ADDRESS, ELECTION_REGISTRY_ABI, signer);
  const { snapshot: electionSnapshot } = await resolveElectionForVote(contract);
  const electionId = electionSnapshot.id;
  setActiveBlockchainElectionId(electionId);

  // Ensure the election exists and is active
  const startTime = Number(electionSnapshot?.startTime || 0);
  const endTime = Number(electionSnapshot?.endTime || 0);
  if (startTime === 0 && endTime === 0) {
    throw new Error(
      `Election ${electionId} not found on chain. Create it with the contract owner wallet before voting.`
    );
  }

  // Provide early, clear feedback before submitting a tx
  const now = Math.floor(Date.now() / 1000);
  if (now < startTime) {
    throw new Error(
      `Election ${electionId} has not started yet. Starts at ${new Date(startTime * 1000).toUTCString()}.`
    );
  }
  if (now > endTime) {
    throw new Error(
      `Election ${electionId} has already ended at ${new Date(endTime * 1000).toLocaleString()}. Ask admin to start a new on-chain election.`
    );
  }
  if (electionSnapshot?.finalized) {
    throw new Error(`Election ${electionId} is finalized and no longer accepts votes.`);
  }

  const voterNullifier = toBytes32(
    `nullifier:${electionId}:${voterId}:${positionId}`
  );
  const alreadyUsed = await contract.nullifierUsed(electionId, voterNullifier);
  if (alreadyUsed) {
    throw new Error('Blockchain rejected vote: this voter already voted for this position.');
  }

  const commitment = toBytes32(
    `vote:${electionId}:${candidateId}:${positionId}:${Date.now()}`
  );

  try {
    const tx = await contract.commitVote(electionId, commitment, voterNullifier);
    const receipt = await tx.wait();

    return {
      txHash: tx.hash,
      txUrl: buildTxUrl(tx.hash),
      blockNumber: receipt?.blockNumber ? Number(receipt.blockNumber) : null,
      commitment,
      voterNullifier,
      walletAddress,
      contractAddress: REGISTRY_ADDRESS,
      electionId
    };
  } catch (err) {
    const rpcMessage = err?.info?.error?.message || err?.message || '';
    const rpcLower = String(rpcMessage).toLowerCase();
    if (rpcLower.includes('external transactions to internal accounts')) {
      throw new Error('Wallet rejected transaction: configured contract address is not a smart contract.');
    }
    if (rpcLower.includes('election not found')) {
      throw new Error(
        `Election ID ${electionId} not found in contract. Create election first or set REACT_APP_BLOCKCHAIN_ELECTION_ID correctly.`
      );
    }
    if (rpcLower.includes('election not started')) {
      throw new Error('Blockchain election has not started yet.');
    }
    if (rpcLower.includes('election ended')) {
      throw new Error('Blockchain election has already ended.');
    }
    if (rpcLower.includes('already voted')) {
      throw new Error('Blockchain rejected vote: this voter already voted for this position.');
    }
    if (rpcLower.includes('user rejected') || rpcLower.includes('action rejected') || rpcLower.includes('user denied')) {
      throw new Error('MetaMask transaction was canceled. Please approve the transaction to vote.');
    }
    if (rpcLower.includes('execution reverted') || rpcLower.includes('require(false)')) {
      if (rpcLower.includes('no data present')) {
        throw new Error(
          `Blockchain call reverted without a reason at ${REGISTRY_ADDRESS}. This usually indicates an ABI mismatch. Recheck REACT_APP_ELECTION_REGISTRY_ADDRESS and redeploy ElectionRegistry.sol if needed.`
        );
      }
      throw new Error(
        `Blockchain transaction reverted for election ${electionId}. Please refresh and try again.`
      );
    }
    throw err;
  }
};

export const createElectionOnChain = async ({ name, startTime, endTime }) => {
  if (!isAddress(REGISTRY_ADDRESS)) {
    throw new Error('Blockchain contract address is not configured');
  }

  if (!window.ethereum) {
    throw new Error('No wallet found. Please install MetaMask.');
  }

  await window.ethereum.request({ method: 'eth_requestAccounts' });
  await ensureExpectedChain();

  const provider = new BrowserProvider(window.ethereum);
  const signer = await provider.getSigner();
  const walletAddress = await signer.getAddress();
  const normalizedWallet = (walletAddress || '').toLowerCase();
  const normalizedRegistry = (REGISTRY_ADDRESS || '').toLowerCase();

  if (normalizedWallet === normalizedRegistry) {
    throw new Error('Invalid blockchain setup: contract address matches wallet address.');
  }

  const code = await provider.getCode(REGISTRY_ADDRESS);
  if (!code || code === '0x') {
    const activeChainId = await window.ethereum.request({ method: 'eth_chainId' });
    throw new Error(
      `Invalid blockchain setup: no contract deployed at ${REGISTRY_ADDRESS} on chain ${activeChainId}.`
    );
  }
  assertContractHasMethod(code, CREATE_ELECTION_SELECTOR, 'createElection(string,uint256,uint256)');
  // Do not block election creation on commitVote selector check.
  // Voting flow still validates commitVote in commitVoteOnChain().
  const normalizedCode = String(code || '').toLowerCase();
  if (!normalizedCode.includes(COMMIT_VOTE_SELECTOR)) {
    console.warn(
      `Contract at ${REGISTRY_ADDRESS} does not expose commitVote(uint256,bytes32,bytes32). Election can still be created, but on-chain voting may fail until contract address is corrected.`
    );
  }

  try {
    const contract = new Contract(REGISTRY_ADDRESS, ELECTION_REGISTRY_ABI, signer);
    if (typeof contract.owner === 'function') {
      const ownerAddress = String(await contract.owner()).toLowerCase();
      if (ownerAddress && ownerAddress !== normalizedWallet) {
        throw new Error(
          `Connected MetaMask wallet ${walletAddress} is not the contract owner ${ownerAddress}. Switch to owner wallet in MetaMask or redeploy ElectionRegistry with your current wallet.`
        );
      }
    }
    const tx = await contract.createElection(name, startTime, endTime);
    const receipt = await tx.wait();

    // Get the election ID from the event logs
    const electionCreatedEvent = receipt.logs.find(log => {
      try {
        const parsed = contract.interface.parseLog(log);
        return parsed.name === 'ElectionCreated';
      } catch {
        return false;
      }
    });

    let electionId = null;
    if (electionCreatedEvent) {
      const parsed = contract.interface.parseLog(electionCreatedEvent);
      electionId = Number(parsed.args.electionId);
    } else if (typeof contract.nextElectionId === 'function') {
      const nextId = await contract.nextElectionId();
      // nextElectionId points to the next slot; subtract one to get the created id
      electionId = Number(nextId) - 1;
    }

    if (Number.isFinite(electionId) && electionId >= 0) {
      setActiveBlockchainElectionId(String(electionId));
    }

    return {
      txHash: tx.hash,
      txUrl: buildTxUrl(tx.hash),
      blockNumber: receipt?.blockNumber ? Number(receipt.blockNumber) : null,
      electionId,
      walletAddress,
      contractAddress: REGISTRY_ADDRESS
    };
  } catch (err) {
    const rpcMessage = err?.info?.error?.message || err?.message || '';
    const rpcLower = String(rpcMessage).toLowerCase();
    if (rpcLower.includes('external transactions to internal accounts')) {
      throw new Error('Wallet rejected transaction: configured contract address is not a smart contract.');
    }
    if (rpcLower.includes('not owner')) {
      throw new Error('Connected MetaMask wallet is not the contract owner. Switch to the deployer wallet and try again.');
    }
    if (rpcLower.includes('user rejected') || rpcLower.includes('action rejected') || rpcLower.includes('user denied')) {
      throw new Error('MetaMask transaction was canceled. Approve the transaction to start election on-chain.');
    }
    if (rpcLower.includes('insufficient funds')) {
      throw new Error('MetaMask wallet has insufficient funds for gas on this network.');
    }
    throw err;
  }
};
