import { JsonRpcProvider, Contract } from 'ethers';
import { LAND_ABI, AVATAR_ABI } from './abis.js';

export async function startChainWatcher(broadcast) {
  const provider = new JsonRpcProvider(process.env.PMT_RPC_URL);

  try {
    const land   = new Contract(process.env.PMT_LAND_ADDRESS,   LAND_ABI,   provider);
    const avatar = new Contract(process.env.PMT_AVATAR_ADDRESS, AVATAR_ABI, provider);

    // New parcel minted → tell UE5 to spawn a parcel tile
    land.on('ParcelMinted', (owner, tokenId, x, z, zone, price, event) => {
      console.log(`ParcelMinted: #${tokenId} at (${x},${z})`);
      broadcast({ type: 'parcel_minted', tokenId: Number(tokenId), x: Number(x), z: Number(z), zone: Number(zone), owner });
    });

    // New avatar minted → spawn avatar in world
    avatar.on('AvatarMinted', (owner, tokenId, rarityVal, traitsArr, event) => {
      console.log(`AvatarMinted: #${tokenId} rarity=${rarityVal}`);
      broadcast({ type: 'avatar_minted', tokenId: Number(tokenId), owner, rarity: Number(rarityVal) });
    });

    // Block ticker
    provider.on('block', (blockNumber) => {
      broadcast({ type: 'block', number: blockNumber });
    });

    console.log('Chain watcher started');
  } catch (err) {
    console.warn('Chain watcher could not start:', err.message);
  }
}
