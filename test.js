// test-contract.js
require("dotenv").config();
const { ethers } = require("ethers");

const CONTRACT = "0xAC7b5d06fa1e77D08aea40d46cB7C5923A87A0cc";
const ABI = [
  "function miningState() view returns (uint256,uint256,uint256,uint256,uint256,uint256,uint256)",
  "function getChallenge(address) view returns (bytes32)"
];

async function testCall(rpcUrl, walletAddress) {
  console.log(`🔍 Testing: ${rpcUrl}`);
  
  try {
    // Gunakan staticNetwork untuk skip network detection
    const provider = new ethers.JsonRpcProvider(rpcUrl, undefined, {
      staticNetwork: ethers.Network.from("mainnet")
    });
    
    const contract = new ethers.Contract(CONTRACT, ABI, provider);
    
    // Test 1: miningState()
    console.log("  📡 Calling miningState()...");
    const state = await contract.miningState();
    console.log("  ✅ miningState OK:", {
      epoch: state.epoch.toString(),
      difficulty: state.difficulty.toString()
    });
    
    // Test 2: getChallenge(address)
    console.log("  📡 Calling getChallenge()...");
    const challenge = await contract.getChallenge(walletAddress);
    console.log("  ✅ getChallenge OK:", challenge);
    
    return true;
  } catch (err) {
    console.log("  ❌ Error:", err.shortMessage || err.message);
    console.log("  💡 Code:", err.code);
    return false;
  }
}

async function main() {
  // Ganti dengan address wallet kamu
  const WALLET = "0x1Cf396eca986590cC9aCA305483d396749Ea36e8";
  
  const RPCS = [
    "https://ethereum-rpc.publicnode.com",
    "https://eth.llamarpc.com", 
    "https://rpc.ankr.com/eth",
    "https://cloudflare-eth.com",
    "https://eth-mainnet.public.blastapi.io"
  ];
  
  console.log("🧪 Testing Contract Calls\n");
  for (const rpc of RPCS) {
    const ok = await testCall(rpc, WALLET);
    if (ok) {
      console.log(`\n✅ SUCCESS with: ${rpc}`);
      console.log(`💡 Update .env: RPC_URL=${rpc}`);
      return;
    }
    console.log("");
  }
  console.log("❌ Semua RPC gagal. Coba pakai Alchemy/Infura berbayar.");
}

main();