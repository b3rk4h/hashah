/**
 * HASH256 Miner v2.1 - Enhanced Edition
 * ✅ Multi-wallet support | ✅ BigInt-safe | ✅ RPC fallback | ✅ Auto epoch refresh
 */

require("dotenv").config();
const { ethers } = require("ethers");
const yargs = require("yargs/yargs");
const { hideBin } = require("yargs/helpers");
const fs = require("fs");
const crypto = require("crypto");

// ============================================================================
// KONFIGURASI
// ============================================================================
const CONTRACT_ADDRESS = "0xAC7b5d06fa1e77D08aea40d46cB7C5923A87A0cc";
const ABI = [
  "function getChallenge(address miner) view returns (bytes32)",
  "function miningState() view returns (uint256 era,uint256 reward,uint256 difficulty,uint256 minted,uint256 remaining,uint256 epoch,uint256 epochBlocksLeft_)",
  "function mine(uint256 nonce) returns (bool)"
];

const RPC_FALLBACKS = [
  "https://ethereum-rpc.publicnode.com",
  "https://eth.llamarpc.com",
  "https://rpc.ankr.com/eth",
  "https://cloudflare-eth.com",
  "https://eth-mainnet.public.blastapi.io"
];

const argv = yargs(hideBin(process.argv))
  .option('single', { type: 'boolean', description: 'Gunakan single wallet dari .env' })
  .option('wallets', { type: 'string', default: 'wallets.json', description: 'Path ke file daftar wallet JSON' })
  .option('interval', { type: 'number', default: 10000, description: 'Interval cek epoch change (ms)' })
  .option('gas-price', { type: 'string', description: 'Fixed gas price dalam gwei (opsional)' })
  .parseSync();

// ============================================================================
// UTILS & HELPERS
// ============================================================================

function log(level, message, data = null) {
  const levels = { debug: 0, info: 1, warn: 2, error: 3 };
  const currentLevel = levels[process.env.LOG_LEVEL || 'info'] ?? 1;
  
  if (levels[level] >= currentLevel) {
    const timestamp = new Date().toISOString();
    console.log(`[${timestamp}] [${level.toUpperCase()}] ${message}`);
    if (data !== null) {
      console.log(typeof data === 'object' ? JSON.stringify(data, null, 2) : data);
    }
  }
}

function sanitizePrivateKey(key) {
  if (!key) return null;
  let cleaned = key.trim().replace(/^["']|["']$/g, '');
  if (!cleaned.startsWith('0x')) cleaned = '0x' + cleaned;
  cleaned = cleaned.replace(/^0x(0x)*/, '0x');
  return /^0x[a-fA-F0-9]{64}$/.test(cleaned) ? cleaned : null;
}

function randomNonce() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const hex = Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
  return BigInt("0x" + hex);
}

function formatBigInt(value, decimals = 18) {
  try { return ethers.formatUnits(BigInt(value), decimals); }
  catch { return value?.toString?.() || String(value); }
}

// ============================================================================
// PROVIDER & CONNECTION
// ============================================================================

async function createProviderWithFallback(baseUrls) {
  let lastError = null;
  const urls = [...new Set(baseUrls.filter(Boolean))];
  
  for (const url of urls) {
    try {
      const provider = new ethers.JsonRpcProvider(url, undefined, {
        staticNetwork: ethers.Network.from("mainnet"),
        batchMaxCount: 1
      });
      await provider.getBlockNumber();
      log('info', `✅ Connected to RPC: ${url}`);
      return provider;
    } catch (err) {
      lastError = err;
      log('warn', `❌ Failed RPC ${url}: ${err.shortMessage || err.message}`);
      await new Promise(resolve => setTimeout(resolve, 800));
    }
  }
  throw new Error(`❌ Semua RPC endpoint gagal: ${lastError?.shortMessage || lastError?.message}`);
}

// ============================================================================
// WALLET MANAGEMENT
// ============================================================================

function loadWallets(provider) {
  if (argv.single || !fs.existsSync(argv.wallets)) {
    const privateKey = sanitizePrivateKey(process.env.PRIVATE_KEY);
    if (!privateKey) throw new Error("❌ PRIVATE_KEY tidak valid di .env! (harus 0x + 64 hex chars)");
    
    const wallet = new ethers.Wallet(privateKey, provider);
    log('info', `🔑 Single wallet mode: ${wallet.address}`);
    return [wallet];
  }
  
  let walletsData;
  try { 
    walletsData = JSON.parse(fs.readFileSync(argv.wallets, 'utf8')); 
  } catch (err) { 
    throw new Error(`❌ Gagal baca ${argv.wallets}: ${err.message}`); 
  }
  if (!Array.isArray(walletsData)) throw new Error("❌ wallets.json harus berisi array");
  
  const wallets = [];
  for (const [idx, w] of walletsData.entries()) {
    if (w.enabled === false || !w.privateKey) continue;
    
    const privateKey = sanitizePrivateKey(w.privateKey);
    if (!privateKey) {
      const walletName = w.name || `#${idx + 1}`;
      log('warn', `⚠️  Skip wallet "${walletName}": invalid key`);
      continue;
    }
    wallets.push(new ethers.Wallet(privateKey, provider));
  }
  
  if (wallets.length === 0) throw new Error("❌ Tidak ada wallet valid");
  return wallets;
}

// ============================================================================
// MINING LOGIC
// ============================================================================

async function mineForWallet(wallet, contract, challenge, difficulty, abortSignal) {
  let nonce = randomNonce();
  let hashes = 0n;
  const startTime = Date.now();
  const walletShort = wallet.address.slice(2, 8);
  
  log('debug', `🎯 Start mining for ${wallet.address}`);

  while (!abortSignal.aborted) {
    try {
      // 1. Hitung hash
      const hash = ethers.solidityPackedKeccak256(["bytes32", "uint256"], [challenge, nonce]);
      const hashNum = BigInt(hash);
      hashes++;

      // 2. Cek difficulty
      if (hashNum < difficulty) {
        const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);
        log('info', `✅ FOUND SOLUTION! Wallet: ${wallet.address.slice(0,10)}... | Nonce: ${nonce}`);

        const txOptions = { gasLimit: 200000 };
        if (argv['gas-price']) {
          const gwei = BigInt(argv['gas-price']);
          txOptions.maxFeePerGas = gwei * 1_000_000_000n;
          txOptions.maxPriorityFeePerGas = 2_000_000_000n;
        }

        // 3. Submit TX
        try {
          const tx = await contract.connect(wallet).mine(nonce, txOptions);
          log('info', `📤 TX submitted: ${tx.hash}`);
          
          const receipt = await tx.wait();
          log('info', `✅ MINED SUCCESS! Block #${receipt.blockNumber}`);
          return true;
        } catch (txErr) {
          log('warn', `❌ TX failed: ${txErr?.shortMessage || txErr?.message}`);
          return false;
        }
      }
    } catch (hashErr) {
      log('error', `💥 Hashing error: ${hashErr.message}`);
    }

    // Increment & Progress
    nonce++;
    if (hashes % 100000n === 0n) {
      const elapsed = (Date.now() - startTime) / 1000;
      const rate = BigInt(Math.floor(elapsed * 1000)) > 0n 
        ? (hashes / BigInt(Math.floor(elapsed * 1000))) 
        : 0n;
      process.stdout.write(`\r⚡ ${walletShort}: ${hashes} hashes | ~${rate.toString()} H/s`);
    }
  }
  return false;
}

// ============================================================================
// EPOCH & CHALLENGE MANAGEMENT
// ============================================================================

async function refreshChallengeIfNeeded(contract, wallets, currentEpoch) {
  try {
    const state = await contract.miningState();
    const newEpoch = state.epoch.toString();
    const difficulty = state.difficulty;
    const blocksLeft = Number(state.epochBlocksLeft_) * 12;

    if (newEpoch !== currentEpoch) {
      log('info', `🔄 Epoch changed: ${currentEpoch} → ${newEpoch}`);
      log('info', `   Reward: ${formatBigInt(state.reward)} HASH | Difficulty: ${difficulty.toString()}`);
      log('info', `   Blocks left: ${state.epochBlocksLeft_.toString()} (~${blocksLeft}s)`);
      
      const challenges = await Promise.all(wallets.map(w => contract.getChallenge(w.address)));
      return { difficulty, challenges, epoch: newEpoch };
    }
  } catch (err) {
    log('warn', `⚠️  Gagal refresh challenge: ${err.shortMessage || err.message}`);
  }
  return null;
}

// ============================================================================
// MAIN ENTRY POINT
// ============================================================================

async function main() {
  console.log("\n⛏️  HASH256 MINER v2.1 - Starting...\n");

  if (!process.env.RPC_URL) { 
    console.error("❌ RPC_URL missing in .env"); 
    process.exit(1); 
  }

  const provider = await createProviderWithFallback([process.env.RPC_URL, ...RPC_FALLBACKS]);
  const contract = new ethers.Contract(CONTRACT_ADDRESS, ABI, provider);
  const wallets = loadWallets(provider);
  log('info', `🚀 Starting miner with ${wallets.length} wallet(s)`);

  let miningData = await refreshChallengeIfNeeded(contract, wallets, null);
  if (!miningData) { 
    log('error', "❌ Failed to fetch initial challenge"); 
    process.exit(1); 
  }
  
  let currentEpoch = miningData.epoch;
  let abortController = new AbortController();

  const startMining = (data) => {
    abortController.abort();
    abortController = new AbortController();
    return wallets.map((wallet, idx) => 
      mineForWallet(wallet, contract, data.challenges[idx], data.difficulty, abortController.signal)
    );
  };

  let miningPromises = startMining(miningData);
  log('info', "⛏️  Mining active. Waiting for solution...\n");

  if (process.env.REFRESH_EPOCH !== 'false') {
    const interval = setInterval(async () => {
      const newData = await refreshChallengeIfNeeded(contract, wallets, currentEpoch);
      if (newData) {
        log('info', `🔄 Epoch update detected, refreshing...`);
        currentEpoch = newData.epoch;
        miningPromises = startMining(newData);
      }
    }, argv.interval);

    process.on('SIGINT', () => { clearInterval(interval); abortController.abort(); process.exit(0); });
    process.on('SIGTERM', () => { clearInterval(interval); abortController.abort(); process.exit(0); });
  }

  try {
    await Promise.race(miningPromises);
    log('info', "🔁 Solution submitted, continuing mining...\n");
    setTimeout(() => main().catch(console.error), 2000);
  } catch (err) {
    if (err.name !== 'AbortError') log('error', '💥 Mining error', err.message);
  }
}

main().catch(err => { log('error', '💥 Fatal error', err.stack || err.message); process.exit(1); });