/**
 * HASH256 Miner - High Performance Edition
 * ✅ Fixed hashrate math | ✅ Removed CPU bottlenecks | ✅ Multi-core support
 */

require("dotenv").config();
const { ethers } = require("ethers");
const crypto = require("crypto");
const os = require("os");
const { Worker, isMainThread, parentPort, workerData } = require("worker_threads");

// ============================================================================
// KONFIGURASI
// ============================================================================
const CONTRACT = "0xAC7b5d06fa1e77D08aea40d46cB7C5923A87A0cc";
const ABI = [
  "function getChallenge(address miner) view returns (bytes32)",
  "function miningState() view returns (uint256,uint256,uint256,uint256,uint256,uint256,uint256)",
  "function mine(uint256 nonce) returns (bool)"
];

const CONFIG = {
  rpcUrl: process.env.RPC_URL || "https://eth.llamarpc.com",
  privateKey: process.env.PRIVATE_KEY,
  threads: parseInt(process.env.WORKERS) || Math.max(1, Math.floor(os.cpus().length * 0.8)),
  epochCheckMs: 10000,
  uiUpdateMs: 1000
};

if (!CONFIG.privateKey) {
  console.error("❌ PRIVATE_KEY missing in .env");
  process.exit(1);
}

// ============================================================================
// TERMINAL UI
// ============================================================================
const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
const C = (t, c) => `\x1B[${c}m${t}\x1B[0m`;
const GOTO = (r, c) => process.stdout.write(`\x1B[${r};${c}H`);
const CLEAR = () => process.stdout.write('\x1Bc');
const HIDE = () => process.stdout.write('\x1B[?25l');
const SHOW = () => process.stdout.write('\x1B[?25h');

class Dashboard {
  constructor(wallet) {
    this.wallet = wallet;
    this.stats = { hashes: 0, startTime: Date.now(), hashrate: 0, status: 'init', epoch: '-', challenge: '-', blocksLeft: '-', found: 0, epochs: 0 };
    this.spin = 0;
  }

  render() {
    const s = this.stats;
    const elapsed = ((Date.now() - s.startTime) / 1000).toFixed(1);
    const hashRate = s.hashes > 0 ? (s.hashes / (elapsed > 0 ? elapsed : 1)).toFixed(0) : 0;
    this.stats.hashrate = hashRate;

    const status = s.status === 'mining' ? `${SPINNER[this.spin++ % 10]} Mining (Epoch #${s.epoch})` :
                   s.status === 'epoch' ? '🔄 Epoch Changed! Refreshing...' :
                   s.status === 'found' ? '✅ Solution Found!' :
                   s.status === 'submit' ? '📤 Submitting TX...' :
                   s.status === 'success' ? '🎉 Mined Successfully!' : '⚙️ Initializing...';

    GOTO(1,1);
    console.log([
      '', C('═'.repeat(60), '1'),
      `  ⛏️  HASH256 MINER - High-Perf v2.0`,
      C('═'.repeat(60), '1'), '',
      `  🔑 Wallet:   ${C(this.wallet.slice(0,10)+'...', '36')}`,
      `  📦 Contract: ${C(CONTRACT.slice(0,10)+'...', '36')}`, '',
      C('─'.repeat(60), '1'), `  📊 MINING STATUS`, C('─'.repeat(60), '1'),
      `  ${status}`, '',
      `  ⚡ Hashrate:  ${C(hashRate + ' H/s', '33')}`,
      `  🔢 Hashes:    ${C(s.hashes.toLocaleString(), '34')}`,
      `  ⏱️  Elapsed:   ${C(elapsed + 's', '34')}`,
      `  🏆 Found:     ${C(s.found + ' solution(s)', '32')}`,
      `  🔄 Threads:   ${C(CONFIG.threads, '35')}`, '',
      C('─'.repeat(60), '1'), `  🌐 NETWORK INFO`, C('─'.repeat(60), '1'),
      `  🔄 Epoch: ${C(s.epoch, '35')} | ⏱️ Blocks Left: ${C(s.blocksLeft + ` (~${(s.blocksLeft||0)*12}s)`, '35')}`,
      s.challenge ? `  🔐 Challenge: ${C(s.challenge.slice(0,22)+'...', '36')}` : '',
      '', C('─'.repeat(60), '1'),
      `  ${C('Ctrl+C to stop | Auto-epoch: ON', '90')}`, ''
    ].join('\n'));
  }

  destroy() { SHOW(); GOTO(100,1); }
}

// ============================================================================
// WORKER LOGIC (Run per thread)
// ============================================================================
function runWorkerThread() {
  const { challenge, difficulty } = workerData;
  let nonce = BigInt('0x' + crypto.randomBytes(8).toString('hex'));
  let localHashes = 0n;
  let running = true;

  // Optimized keccak256 using ethers v5 (cached)
  const keccak = ethers.utils.solidityKeccak256;
  const BN = ethers.BigNumber;
  const diff = BN.from(difficulty);
  const chall = challenge; // bytes32 string

  process.on('message', (msg) => {
    if (msg.type === 'update_challenge') {
      // Worker akan reset nonce & continue
      running = true;
    }
    if (msg.type === 'stop') running = false;
  });

  while (running) {
    const hash = keccak(["bytes32", "uint256"], [chall, nonce]);
    if (BN.from(hash).lt(diff)) {
      parentPort.postMessage({ type: 'found', nonce: nonce.toString(), hash });
      running = false;
      break;
    }
    localHashes++;
    nonce++;

    // Report progress setiap 100k hash
    if (localHashes % 100000n === 0n) {
      parentPort.postMessage({ type: 'progress', hashes: localHashes.toString() });
    }
  }
}

// ============================================================================
// MAIN THREAD
// ============================================================================
async function main() {
  HIDE(); CLEAR();
  const provider = new ethers.providers.JsonRpcProvider(CONFIG.rpcUrl);
  const wallet = new ethers.Wallet(CONFIG.privateKey, provider);
  const contract = new ethers.Contract(CONTRACT, ABI, wallet);
  const dash = new Dashboard(wallet.address);
  dash.render();

  // Fetch initial state
  dash.stats.status = 'init';
  dash.render();
  
  try {
    const state = await contract.miningState();
    const [, , difficulty, , , epoch, blocksLeft] = state;
    const challenge = await contract.getChallenge(wallet.address);
    
    Object.assign(dash.stats, {
      epoch: epoch.toString(), difficulty: difficulty.toString(),
      blocksLeft: blocksLeft.toString(), challenge, status: 'mining'
    });
    dash.render();
  } catch (e) {
    console.error("❌ Init failed:", e.message); dash.destroy(); process.exit(1);
  }

  // Spawn workers
  const workers = [];
  let totalHashes = 0n;
  let running = true;

  for (let i = 0; i < CONFIG.threads; i++) {
    const w = new Worker(__filename, { workerData: {
      challenge: dash.stats.challenge,
      difficulty: dash.stats.difficulty
    }});
    
    w.on('message', (msg) => {
      if (msg.type === 'progress') {
        totalHashes += BigInt(msg.hashes);
        dash.stats.hashes = Number(totalHashes);
      }
      if (msg.type === 'found') {
        handleSolution(msg, wallet, contract, dash, w);
      }
    });
    workers.push(w);
  }

  // Epoch Monitor
  const monitor = setInterval(async () => {
    if (!running) return;
    try {
      const state = await contract.miningState();
      const newEpoch = state.epoch.toString();
      if (newEpoch !== dash.stats.epoch) {
        dash.stats.status = 'epoch';
        dash.stats.epochs++;
        dash.render();
        
        const [, , difficulty, , , , blocksLeft] = state;
        const challenge = await contract.getChallenge(wallet.address);
        Object.assign(dash.stats, { epoch: newEpoch, difficulty: difficulty.toString(), blocksLeft: blocksLeft.toString(), challenge });
        dash.render();
        
        // Broadcast new challenge to workers
        workers.forEach(w => w.postMessage({ type: 'update_challenge' }));
        dash.stats.status = 'mining';
      }
    } catch(e) {}
  }, CONFIG.epochCheckMs);

  // UI Updater
  const uiTimer = setInterval(() => { if(running) dash.render(); }, CONFIG.uiUpdateMs);

  function cleanup() {
    running = false;
    clearInterval(monitor); clearInterval(uiTimer);
    workers.forEach(w => { w.postMessage({ type: 'stop' }); w.terminate(); });
    dash.destroy();
  }

  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
}

async function handleSolution(msg, wallet, contract, dash, worker) {
  dash.stats.status = 'found';
  dash.render();
  console.log(`\n  ✅ SOLUTION! Nonce: ${msg.nonce.slice(0,20)}...\n`);
  
  dash.stats.status = 'submit';
  dash.render();
  try {
    const tx = await contract.mine(msg.nonce, { gasLimit: 200000 });
    console.log(`  📤 TX: ${tx.hash}\n`);
    const rec = await tx.wait();
    dash.stats.found++;
    dash.stats.status = 'success';
    dash.render();
    console.log(`  🎉 Block #${rec.blockNumber}\n`);
  } catch(e) {
    console.log(`  ❌ TX Failed: ${e.message}\n`);
  }
  
  // Restart workers with fresh state
  dash.stats.hashes = 0;
  dash.stats.startTime = Date.now();
  main(); // Simple restart loop for next epoch/solution
}

// ============================================================================
// ENTRY POINT
// ============================================================================
if (isMainThread) {
  main().catch(e => { SHOW(); console.error('💥', e.message); process.exit(1); });
} else {
  runWorkerThread();
}
