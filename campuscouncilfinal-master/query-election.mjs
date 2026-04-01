import { JsonRpcProvider, Contract } from "ethers";
const provider = new JsonRpcProvider("https://ethereum-sepolia.publicnode.com");
const abi = [
  "function createElection(string name, uint256 startTime, uint256 endTime) external returns (uint256)",
  "function commitVote(uint256 electionId, bytes32 commitment, bytes32 voterNullifier) external",
  "function elections(uint256) view returns (uint256 id, string name, uint256 startTime, uint256 endTime, bool finalized, bytes32 tallyHash)",
  "function nextElectionId() view returns (uint256)"
];
const address = "0xf97f0691450C7BB95957AE11938331CCeAC0648C";
const timeout = setTimeout(()=>{ console.error('Timed out'); process.exit(1); }, 15000);
async function main() {
  const contract = new Contract(address, abi, provider);
  const next = await contract.nextElectionId();
  console.log("nextElectionId", next.toString());
  for (let i = 0; i < Number(next); i++) {
    const e = await contract.elections(i);
    console.log(`Election ${i}:`, {
      id: e.id.toString(),
      name: e.name,
      startTime: e.startTime.toString(),
      endTime: e.endTime.toString(),
      finalized: e.finalized,
      tallyHash: e.tallyHash
    });
  }
  clearTimeout(timeout);
}
main().catch((err)=>{ console.error(err); clearTimeout(timeout); process.exit(1); });
