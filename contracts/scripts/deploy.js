// ============================================================
//  PMT Metaverse — Deploy Script
//  Chain: dweb3 | ChainID: 290290 | RPC: node1-ipm.dweb3.wtf
//
//  Usage:
//    npx hardhat run scripts/deploy.js --network pmtchain
// ============================================================
const { ethers } = require("hardhat");
const fs = require("fs");
const path = require("path");

// Prices in native token (adjust to your chain's token value)
const PARCEL_PRICE = ethers.parseEther("30");   // 30 native tokens per land parcel
const AVATAR_PRICE = ethers.parseEther("10");   // 10 native tokens per avatar mint

async function main() {
  const [deployer] = await ethers.getSigners();
  const network    = await ethers.provider.getNetwork();

  console.log("\n╔══════════════════════════════════════════════╗");
  console.log("║    PMT Metaverse — Contract Deployment       ║");
  console.log("╚══════════════════════════════════════════════╝\n");
  console.log(`  Chain    : dweb3 (chainId: ${network.chainId})`);
  console.log(`  RPC      : https://node1-ipm.dweb3.wtf`);
  console.log(`  Deployer : ${deployer.address}`);
  const balance = await ethers.provider.getBalance(deployer.address);
  console.log(`  Balance  : ${ethers.formatEther(balance)} (native)\n`);

  const treasury = deployer.address; // ← Replace with your treasury/multisig address

  const deployed = {};

  // ── 1. PMTLand ──────────────────────────────────────────────────────────
  console.log("1/3  Deploying PMTLand...");
  const PMTLand = await ethers.getContractFactory("PMTLand");
  const pmtLand = await PMTLand.deploy(PARCEL_PRICE, deployer.address);
  await pmtLand.waitForDeployment();
  deployed.PMTLand = await pmtLand.getAddress();
  console.log(`     ✓  PMTLand        → ${deployed.PMTLand}`);
  console.log(`     ✓  Parcel price   : ${ethers.formatEther(PARCEL_PRICE)} native`);
  console.log(`     ✓  Total parcels  : 2,048\n`);

  // ── 2. PMTAvatar ─────────────────────────────────────────────────────────
  console.log("2/3  Deploying PMTAvatar...");
  const PMTAvatar = await ethers.getContractFactory("PMTAvatar");
  const pmtAvatar = await PMTAvatar.deploy(AVATAR_PRICE, deployer.address);
  await pmtAvatar.waitForDeployment();
  deployed.PMTAvatar = await pmtAvatar.getAddress();
  console.log(`     ✓  PMTAvatar      → ${deployed.PMTAvatar}`);
  console.log(`     ✓  Mint price     : ${ethers.formatEther(AVATAR_PRICE)} native`);
  console.log(`     ✓  Max supply     : 10,000\n`);

  // ── 3. PMTMarketplace ────────────────────────────────────────────────────
  console.log("3a   Deploying PMTMarketplace...");
  const PMTMarketplace = await ethers.getContractFactory("PMTMarketplace");
  const pmtMarketplace = await PMTMarketplace.deploy(treasury, deployer.address);
  await pmtMarketplace.waitForDeployment();
  deployed.PMTMarketplace = await pmtMarketplace.getAddress();
  console.log(`     ✓  PMTMarketplace → ${deployed.PMTMarketplace}`);
  console.log(`     ✓  Platform fee   : 2.5%\n`);

  // ── 4. PMTEvents ─────────────────────────────────────────────────────────
  console.log("3b   Deploying PMTEvents...");
  const PMTEvents = await ethers.getContractFactory("PMTEvents");
  const pmtEvents = await PMTEvents.deploy(treasury, deployer.address);
  await pmtEvents.waitForDeployment();
  deployed.PMTEvents = await pmtEvents.getAddress();
  console.log(`     ✓  PMTEvents      → ${deployed.PMTEvents}`);
  console.log(`     ✓  Platform fee   : 5%\n`);

  // ── Save addresses ────────────────────────────────────────────────────────
  const output = {
    network: "dweb3",
    chainId: "290290",
    rpc: "https://node1-ipm.dweb3.wtf",
    deployedAt: new Date().toISOString(),
    deployer: deployer.address,
    treasury: treasury,
    contracts: deployed,
    pricing: {
      landParcel:       `${ethers.formatEther(PARCEL_PRICE)} native`,
      landParcelCentral:`${ethers.formatEther(PARCEL_PRICE * 3n)} native (3× premium)`,
      avatarMint:       `${ethers.formatEther(AVATAR_PRICE)} native`,
      marketplaceFee:   "2.5%",
      eventFee:         "5%",
    },
    worldGrid: {
      totalParcels: 2048,
      dimensions:   "64 × 32",
      xRange:       "[-32, 31]",
      zRange:       "[-16, 15]",
      zones:        ["Central (premium)", "Gallery", "Arena", "Market", "AvatarLab", "Wilderness"]
    }
  };

  const outPath = path.join(__dirname, "../deployed-addresses.json");
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2));

  console.log(`╔══════════════════════════════════════════════╗`);
  console.log(`║           DEPLOYMENT COMPLETE  ✓             ║`);
  console.log(`╚══════════════════════════════════════════════╝`);
  console.log(`\n  PMTLand        : ${deployed.PMTLand}`);
  console.log(`  PMTAvatar      : ${deployed.PMTAvatar}`);
  console.log(`  PMTMarketplace : ${deployed.PMTMarketplace}`);
  console.log(`  PMTEvents      : ${deployed.PMTEvents}`);
  console.log(`\n  → Saved to deployed-addresses.json`);
  console.log(`\n  Next steps:`);
  console.log(`    1. Copy deployed-addresses.json to your frontend`);
  console.log(`    2. Run: npx hardhat verify --network pmtchain <address> <args>`);
  console.log(`    3. Point your 3D world at PMTLand to read parcel data\n`);
}

main().catch((err) => {
  console.error("\n❌  Deploy failed:", err.message);
  process.exit(1);
});
