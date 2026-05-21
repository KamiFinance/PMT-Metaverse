import { Router } from 'express';
import { JsonRpcProvider, Contract, Wallet, ethers } from 'ethers';
import { LAND_ABI, AVATAR_ABI, MARKETPLACE_ABI } from '../abis.js';

const router  = Router();
const CHAIN   = Number(process.env.PMT_CHAIN_ID);

/**
 * All write transactions are UNSIGNED — this API never holds private keys.
 * It returns the encoded calldata + value so the user signs with MetaMask.
 * UE5 sends this to the browser overlay via WebSocket, which prompts MetaMask.
 */

function land()        { return new JsonRpcProvider(process.env.PMT_RPC_URL); }
function landContract(p) { return new Contract(process.env.PMT_LAND_ADDRESS, LAND_ABI, p); }
function avContract(p)   { return new Contract(process.env.PMT_AVATAR_ADDRESS, AVATAR_ABI, p); }
function mktContract(p)  { return new Contract(process.env.PMT_MARKETPLACE_ADDRESS, MARKETPLACE_ABI, p); }

// POST /transactions/mint-parcel — returns unsigned tx for MetaMask
router.post('/mint-parcel', async (req, res) => {
  try {
    const { x, z } = req.body;
    if (x == null || z == null) return res.status(400).json({ error: 'x and z required' });

    const p   = new JsonRpcProvider(process.env.PMT_RPC_URL);
    const lc  = landContract(p);
    const taken = await lc.isCoordTaken(x, z);
    if (taken) return res.status(409).json({ error: 'Coordinate already taken' });

    const price = await lc.priceForCoord(x, z);
    const uri   = `ipfs://pmt-land/${x}_${z}`;
    const data  = lc.interface.encodeFunctionData('mintParcel', [x, z, uri]);

    res.json({
      to:    process.env.PMT_LAND_ADDRESS,
      data,
      value: price.toString(),
      valueEth: ethers.formatEther(price),
      chainId: CHAIN,
      description: `Mint parcel at (${x}, ${z}) for ${ethers.formatEther(price)} PMT`,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /transactions/mint-avatar
router.post('/mint-avatar', async (req, res) => {
  try {
    const p   = new JsonRpcProvider(process.env.PMT_RPC_URL);
    const ac  = avContract(p);
    const price = await ac.mintPrice();
    const uri   = `ipfs://pmt-avatar/${Date.now()}`;
    const data  = ac.interface.encodeFunctionData('mintAvatar', [uri]);

    res.json({
      to:    process.env.PMT_AVATAR_ADDRESS,
      data,
      value: price.toString(),
      valueEth: ethers.formatEther(price),
      chainId: CHAIN,
      description: `Mint avatar for ${ethers.formatEther(price)} PMT`,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /transactions/buy-nft
router.post('/buy-nft', async (req, res) => {
  try {
    const { listingId } = req.body;
    const p   = new JsonRpcProvider(process.env.PMT_RPC_URL);
    const mc  = mktContract(p);
    const listing = await mc.listings(listingId);
    if (!listing.active) return res.status(409).json({ error: 'Listing not active' });
    const data = mc.interface.encodeFunctionData('buyNFT', [listingId]);
    res.json({
      to:    process.env.PMT_MARKETPLACE_ADDRESS,
      data,
      value: listing.price.toString(),
      valueEth: ethers.formatEther(listing.price),
      chainId: CHAIN,
      description: `Buy NFT listing #${listingId} for ${ethers.formatEther(listing.price)} PMT`,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
