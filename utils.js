const { ethers } = require("ethers");

/**
 * Format BigInt ke string yang mudah dibaca
 */
function formatBigInt(value, decimals = 18) {
  try {
    return ethers.formatUnits(BigInt(value), decimals);
  } catch {
    return value.toString();
  }
}

/**
 * Generate random nonce awal (64-bit)
 */
function randomNonce() {
  return BigInt("0x" + Array.from(crypto.getRandomValues(new Uint8Array(8)))
    .map(b => b.toString(16).padStart(2, '0')).join(''));
}

/**
 * Logging dengan level
 */
function log(level, message, data = null) {
  const levels = { debug: 0, info: 1, warn: 2, error: 3 };
  const currentLevel = levels[process.env.LOG_LEVEL || 'info'] ?? 1;
  
  if (levels[level] >= currentLevel) {
    const timestamp = new Date().toISOString();
    const prefix = `[${timestamp}] [${level.toUpperCase()}]`;
    console.log(`${prefix} ${message}`);
    if (data) console.log(data);
  }
}

module.exports = { formatBigInt, randomNonce, log };