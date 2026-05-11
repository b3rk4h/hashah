require("dotenv").config();
const { ethers } = require("ethers");
const { formatBigInt, log } = require("./utils");

const RPC_URL = process.env.RPC_URL;
const CONTRACT_ADDRESS = "0xAC7b5d06fa1e77D08aea40d46cB7C5923A87A0cc";

const ABI = [
  "function miningState() view returns (uint256 era,uint256 reward,uint256 difficulty,uint256 minted,uint256 remaining,uint256 epoch,uint256 epochBlocksLeft_)",
  "function genesisState() view returns (uint256,uint256,uint256,bool)"
];

if (!RPC_URL) {
  console.error("❌ Isi RPC_URL di file .env dulu.");
  process.exit(1);
}

async function main() {
  const provider = new ethers.JsonRpcProvider(RPC_URL);
  const contract = new ethers.Contract(CONTRACT_ADDRESS, ABI, provider);

  try {
    const [genesisState, miningState] = await Promise.all([
      contract.genesisState(),
      contract.miningState()
    ]);

    console.log("\n📊 HASH256 Contract State");
    console.log("=".repeat(50));
    console.log(`Contract: ${CONTRACT_ADDRESS}`);
    console.log(`\n🌱 Genesis State:`);
    console.log(`   Total Supply: ${formatBigInt(genesisState[0])} HASH`);
    console.log(`   Genesis End:  ${genesisState[3] ? '✅ Complete' : '⏳ In Progress'}`);
    
    console.log(`\n⛏️  Mining State:`);
    console.log(`   Era:          ${miningState.era.toString()}`);
    console.log(`   Reward:       ${formatBigInt(miningState.reward)} HASH`);
    console.log(`   Difficulty:   ${miningState.difficulty.toString()}`);
    console.log(`   Minted:       ${miningState.minted.toString()} / 100,000 per era`);
    console.log(`   Remaining:    ${miningState.remaining.toString()} HASH`);
    console.log(`   Epoch:        ${miningState.epoch.toString()}`);
    console.log(`   Blocks Left:  ${miningState.epochBlocksLeft_.toString()} (~${miningState.epochBlocksLeft_ * 12}s)`);
    console.log("=".repeat(50) + "\n");
    
  } catch (err) {
    log('error', 'Gagal mengambil state kontrak', err.message);
    process.exit(1);
  }
}

main();