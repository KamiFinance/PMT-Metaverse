import { Router } from 'express';
import { JsonRpcProvider, Contract, ethers } from 'ethers';
import { LAND_ABI, AVATAR_ABI } from '../abis.js';

const router = Router();

function provider() {
  return new JsonRpcProvider(process.env.PMT_RPC_URL);
}
function land()   { return new Contract(process.env.PMT_LAND_ADDRESS,   LAND_ABI,   provider()); }
function avatar() { return new Contract(process.env.PMT_AVATAR_ADDRESS, AVATAR_ABI, provider()); }

// GET /world/parcels — all minted parcels (UE5 calls this on startup)
router.get('/parcels', async (req, res) => {
  try {
    const lc = land();
    const total = Number(await lc.totalMinted());
    if (total === 0) return res.json({ parcels: [], total: 0 });

    const BATCH = 25;
    const parcels = [];
    for (let i = 0; i < total; i += BATCH) {
      const batch = Array.from({ length: Math.min(BATCH, total - i) }, (_, j) => i + j);
      const results = await Promise.all(batch.map(async (id) => {
        try {
          const [p, owner] = await Promise.all([lc.getParcel(id), lc.ownerOf(id)]);
          return {
            id,
            x:            Number(p.x),
            z:            Number(p.z),
            zone:         Number(p.zone),
            developed:    p.developed,
            buildingName: p.buildingName,
            buildingURI:  p.buildingURI,
            mintedAt:     Number(p.mintedAt),
            owner,
          };
        } catch { return null; }
      }));
      parcels.push(...results.filter(Boolean));
    }
    res.json({ parcels, total });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /world/parcels/:id
router.get('/parcels/:id', async (req, res) => {
  try {
    const lc = land();
    const id  = parseInt(req.params.id);
    const [p, owner] = await Promise.all([lc.getParcel(id), lc.ownerOf(id)]);
    res.json({ id, x: Number(p.x), z: Number(p.z), zone: Number(p.zone),
      developed: p.developed, buildingName: p.buildingName, buildingURI: p.buildingURI,
      mintedAt: Number(p.mintedAt), owner });
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});

// GET /world/avatars/:address — avatar data for a wallet
router.get('/avatars/:address', async (req, res) => {
  try {
    const av = avatar();
    const addr = req.params.address;
    const [owned, activeId] = await Promise.all([
      av.getOwnedAvatars(addr),
      av.activeAvatar(addr),
    ]);
    const ids = owned.map(Number);
    if (ids.length === 0) return res.json({ address: addr, owned: [], hasAvatar: false });

    const active = Number(activeId) > 0 ? Number(activeId) : ids[0];
    const [traits, rar] = await Promise.all([av.getTraits(active), av.rarity(active)]);
    res.json({
      address: addr,
      hasAvatar: true,
      activeId: active,
      owned: ids,
      rarity: Number(rar),
      traits: {
        body: Number(traits.body), skin: Number(traits.skin),
        hair: Number(traits.hair), outfit: Number(traits.outfit),
        accessory: Number(traits.accessory), aura: Number(traits.aura),
        expression: Number(traits.expression), background: Number(traits.background),
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /world/chain — block number + price
router.get('/chain', async (req, res) => {
  try {
    const p = provider();
    const [block, price] = await Promise.all([
      p.getBlockNumber(),
      land().parcelPrice(),
    ]);
    res.json({ block, parcelPrice: ethers.formatEther(price), chainId: process.env.PMT_CHAIN_ID });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
