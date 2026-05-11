/**
 * HASH256 Miner - Auto Epoch Edition
 * ✅ Visual dashboard | ✅ Auto epoch detection | ✅ Auto challenge refresh | ✅ ethers v5
 */

require("dotenv").config();
const { ethers } = require("ethers");
const crypto = require("crypto");

// ============================================================================
// KONFIGURASI
// ============================================================================
const CONTRACT = "0xAC7b5d06fa1e77D08aea40d46cB7C5923A87A0cc";
const ABI = [
  "function getChallenge(address miner) view returns (bytes32)",
  "function miningState() view returns (uint256,uint256,uint256,uint256,uint256,uint256,uint256)",
  "function mine(uint256 nonce) returns (bool)"
];

// Config mining
const CONFIG = {
  rpcUrl: process.env.RPC_URL || "https://eth.llamarpc.com",
  privateKey: process.env.PRIVATE_KEY,
  epochCheckInterval: 10000,        // Cek epoch tiap 10 detik
  progressUpdateEvery: 50000,       // Update UI tiap 50k hashes
  cpuYieldEvery: 1000,              // Yield CPU tiap 1k hashes agar tidak 100%
  gasLimit: 200000
};

// Validate env
if (!CONFIG.privateKey) {
  console.error("❌ PRIVATE_KEY tidak ditemukan di .env!");
  process.exit(1);
}

// ============================================================================
// TERMINAL UI HELPERS
// ============================================================================
const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
const COLORS = {
  reset: '\x1B[0m', bright: '\x1B[1m', green: '\x1B[32m',
  yellow: '\x1B[33m', blue: '\x1B[34m', cyan: '\x1B[36m',
  red: '\x1B[31m', magenta: '\x1B[35m', gray: '\x1B[90m'
};
const c = (text, color) => `${COLORS[color] || ''}${text}${COLORS.reset}`;
const clear = () => process.stdout.write('\x1Bc');
const goto = (r, c) => process.stdout.write(`\x1B[${r};${c}H`);
const hideCursor = () => process.stdout.write('\x1B[?25l');
const showCursor = () => process.stdout.write('\x1B[?25h');

// ============================================================================
// DASHBOARD CLASS
// ============================================================================
class Dashboard {
  constructor(walletAddr) {
    this.wallet = walletAddr;
    this.stats = {
      hashes: ethers.BigNumber.from(0),
      startTime: Date.now(),
      hashrate: '0',
      status: 'init',
      epoch: '-',
      difficulty: '-',
      challenge: '-',
      blocksLeft: '-',
      lastFound: null,
      totalFound: 0,
      epochChanges: 0
    };
    this.spinnerIdx = 0;
  }

  update(updates) {
    Object.assign(this.stats, updates);
    if (updates.hashes !== undefined) {
      const elapsed = (Date.now() - this.stats.startTime) / 1000;
      this.stats.hashrate = elapsed > 0 
        ? this.stats.hashes.div(Math.floor(elapsed * 1000)).toString()
        : '0';
    }
    this.render();
  }

  render() {
    const s = this.stats;
    const elapsed = ((Date.now() - s.startTime) / 1000).toFixed(1);
    const spin = SPINNER[this.spinnerIdx++ % SPINNER.length];
    
    const statusText = {
      init: c('🔄 Initializing...', 'yellow'),
      mining: c(`${spin} Mining (Epoch #${s.epoch})`, 'cyan'),
      epoch_change: c('🔄 Epoch Changed! Fetching new challenge...', 'yellow'),
      found: c('✅ Solution Found!', 'green'),
      submitting: c('📤 Submitting TX...', 'yellow'),
      success: c('🎉 Mined Successfully!', 'green'),
      error: c('❌ Error', 'red')
    }[s.status] || statusText.mining;

    const lines = [
      '',
      c('═'.repeat(62), 'bright'),
      c(`  ⛏️  HASH256 MINER - Auto Epoch v1.0`, 'bright'),
      c('═'.repeat(62), 'bright'),
      '',
      `  🔑 Wallet:   ${c(this.wallet.slice(0,10)+'...', 'cyan')}`,
      `  📦 Contract: ${c(CONTRACT.slice(0,10)+'...', 'cyan')}`,
      '',
      c('─'.repeat(62), 'bright'),
      `  📊 MINING STATUS`,
      c('─'.repeat(62), 'bright'),
      `  ${statusText}`,
      '',
      `  ⚡ Hashrate:  ${c(s.hashrate + ' H/s', 'yellow')}`,
      `  🔢 Hashes:    ${c(s.hashes.toString(), 'blue')}`,
      `  ⏱️  Elapsed:   ${c(elapsed + 's', 'blue')}`,
      `  🏆 Found:     ${c(s.totalFound + ' solution(s)', 'green')}`,
      `  🔄 Epochs:    ${c(s.epochChanges + ' change(s)', 'magenta')}`,
      '',
      c('─'.repeat(62), 'bright'),
      `  🌐 NETWORK INFO`,
      c('─'.repeat(62), 'bright'),
      `  🔄 Current Epoch: ${c(s.epoch, 'magenta')}`,
      `  🎯 Difficulty:    ${c(s.difficulty.slice(0,18)+'...', 'magenta')}`,
      `  ⏱️  Blocks Left:   ${c(s.blocksLeft + ` (~${Number(s.blocksLeft||0)*12}s)`, 'magenta')}`,
      s.challenge ? `  🔐 Challenge: ${c(s.challenge.slice(0,20)+'...', 'cyan')}` : '',
      s.lastFound ? `  💎 Last Success: ${c(s.lastFound, 'green')}` : '',
      '',
      c('─'.repeat(62), 'bright'),
      `  ${c('Ctrl+C to stop | Auto epoch detection: ON', 'gray')}`,
      ''
    ];
    
    goto(1,1);
    console.log(lines.join('\n'));
  }

  destroy() {
    showCursor();
    goto(100,1);
  }
}

// ============================================================================
// MINING ENGINE
// ============================================================================
class MiningEngine {
  constructor(contract, wallet, dashboard) {
    this.contract = contract;
    this.wallet = wallet;
    this.dashboard = dashboard;
    this.running = true;
    this.currentEpoch = null;
    this.currentChallenge = null;
    this.currentDifficulty = null;
    this.nonce = null;
  }

  async init() {
    console.log(`  📡 Connecting to ${CONFIG.rpcUrl}...`);
    await this.refreshChainData();
    this.nonce = this.randomNonce();
    console.log(`  ✅ Ready! Starting mining loop...\n`);
  }

  randomNonce() {
    const bytes = crypto.getRandomValues(new Uint8Array(8));
    const hex = Array.from(bytes).map(b => b.toString(16).padStart(2,'0')).join('');
    return ethers.BigNumber.from("0x" + hex);
  }

  async refreshChainData() {
    try {
      const state = await this.contract.miningState();
      const [, , difficulty, , , epoch, blocksLeft] = state;
      const challenge = await this.contract.getChallenge(this.wallet.address);
      
      const epochStr = epoch.toString();
      const isEpochChanged = epochStr !== this.currentEpoch;
      
      if (isEpochChanged && this.currentEpoch !== null) {
        this.dashboard.update({ 
          status: 'epoch_change',
          epochChanges: this.dashboard.stats.epochChanges + 1
        });
        console.log(`\n  🔄 Epoch changed: #${this.currentEpoch} → #${epochStr}`);
        console.log(`  🔐 New challenge fetched for ${this.wallet.address.slice(0,10)}...\n`);
      }
      
      this.currentEpoch = epochStr;
      this.currentDifficulty = difficulty;
      this.currentChallenge = challenge;
      
      this.dashboard.update({
        epoch: epochStr,
        difficulty: difficulty.toString(),
        blocksLeft: blocksLeft.toString(),
        challenge: challenge,
        status: 'mining'
      });
      
      return true;
    } catch (err) {
      console.log(`  ⚠️  Failed to refresh: ${err.message || err}`);
      return false;
    }
  }

  async mineLoop() {
    while (this.running) {
      // Pastikan kita punya challenge valid
      if (!this.currentChallenge) {
        await this.refreshChainData();
        await this.sleep(2000);
        continue;
      }

      // Hitung hash
      const hash = ethers.utils.solidityKeccak256(
        ["bytes32", "uint256"],
        [this.currentChallenge, this.nonce]
      );
      const hashNum = ethers.BigNumber.from(hash);
      
      this.dashboard.update({ hashes: this.dashboard.stats.hashes.add(1) });

      // Cek solution
      if (hashNum.lt(this.currentDifficulty)) {
        await this.handleSolutionFound(hash, this.nonce);
        // Setelah submit, refresh challenge untuk antisipasi epoch change
        await this.refreshChainData();
        this.nonce = this.randomNonce();
        continue;
      }

      // Progress update
      if (this.dashboard.stats.hashes.mod(CONFIG.progressUpdateEvery).eq(0)) {
        this.dashboard.render();
      }

      // CPU yield agar tidak 100%
      if (this.dashboard.stats.hashes.mod(CONFIG.cpuYieldEvery).eq(0)) {
        await this.sleep(0); // setImmediate via Promise
      }

      this.nonce = this.nonce.add(1);
    }
  }

  async handleSolutionFound(hash, nonce) {
    const elapsed = ((Date.now() - this.dashboard.stats.startTime) / 1000).toFixed(2);
    
    this.dashboard.update({ status: 'found' });
    console.log(`\n  ✅ SOLUTION FOUND!`);
    console.log(`     Nonce: ${nonce.toString()}`);
    console.log(`     Hash:  ${hash}`);
    console.log(`     Tried: ${this.dashboard.stats.hashes.toString()} hashes in ${elapsed}s\n`);

    // Submit TX
    this.dashboard.update({ status: 'submitting' });
    try {
      const tx = await this.contract.mine(nonce, { gasLimit: CONFIG.gasLimit });
      console.log(`  📤 TX Submitted: ${tx.hash}\n`);
      
      const receipt = await tx.wait();
      this.dashboard.update({ 
        status: 'success',
        totalFound: this.dashboard.stats.totalFound + 1,
        lastFound: `Block #${receipt.blockNumber}`
      });
      console.log(`  🎉 MINED! Block #${receipt.blockNumber}\n`);
      
      // Reset counter untuk next round
      this.dashboard.stats.hashes = ethers.BigNumber.from(0);
      this.dashboard.stats.startTime = Date.now();
      
    } catch (txErr) {
      this.dashboard.update({ status: 'error' });
      console.log(`  ❌ TX Failed: ${txErr.message || txErr}\n`);
      await this.sleep(2000);
    }
  }

  async epochMonitor() {
    console.log(`  👁️  Epoch monitor started (check every ${CONFIG.epochCheckInterval}ms)\n`);
    
    while (this.running) {
      await this.sleep(CONFIG.epochCheckInterval);
      
      try {
        const state = await this.contract.miningState();
        const [, , , , , epoch] = state;
        const newEpoch = epoch.toString();
        
        if (newEpoch !== this.currentEpoch) {
          console.log(`\n  🔔 Epoch change detected: #${this.currentEpoch} → #${newEpoch}`);
          await this.refreshChainData();
          // Reset nonce untuk challenge baru
          this.nonce = this.randomNonce();
          console.log(`  ✅ Mining resumed with new challenge\n`);
        }
      } catch (err) {
        // Ignore monitor errors, retry next interval
        if (process.env.DEBUG) {
          console.log(`  ⚠️  Monitor error: ${err.message}`);
        }
      }
    }
  }

  sleep(ms) {
    return new Promise(resolve => ms > 0 ? setTimeout(resolve, ms) : setImmediate(resolve));
  }

  stop() {
    this.running = false;
  }
}

// ============================================================================
// MAIN
// ============================================================================
async function main() {
  hideCursor();
  clear();
  
  // Setup provider & contract
  const provider = new ethers.providers.JsonRpcProvider(CONFIG.rpcUrl);
  const wallet = new ethers.Wallet(CONFIG.privateKey, provider);
  const contract = new ethers.Contract(CONTRACT, ABI, wallet);
  
  const dashboard = new Dashboard(wallet.address);
  dashboard.render();
  
  const engine = new MiningEngine(contract, wallet, dashboard);
  
  try {
    // Init
    dashboard.update({ status: 'init' });
    await engine.init();
    
    // Start epoch monitor in background
    const monitorPromise = engine.epochMonitor();
    
    // Start mining loop (main thread)
    await engine.mineLoop();
    
  } catch (err) {
    dashboard.update({ status: 'error' });
    console.error(`\n  💥 Fatal: ${err.message || err}\n`);
  } finally {
    engine.stop();
    dashboard.destroy();
    showCursor();
  }
}

// Graceful shutdown
process.on('SIGINT', () => {
  showCursor();
  console.log('\n\n👋 Shutting down...');
  process.exit(0);
});
process.on('SIGTERM', () => {
  showCursor();
  console.log('\n\n👋 Received SIGTERM...');
  process.exit(0);
});

// Run
main().catch(err => {
  showCursor();
  console.error('💥 Unhandled:', err);
  process.exit(1);
});
