import { Router } from 'express';
import { JsonRpcProvider, Contract, ethers } from 'ethers';

const EVENTS_ABI = [
  "function totalEvents() view returns (uint256)",
  "function events(uint256) view returns (string name,string description,string worldCoords,string bannerURI,address organizer,uint256 ticketPrice,uint256 maxAttendees,uint256 startTime,uint256 endTime,uint256 ticketsSold,bool cancelled)",
];

const router = Router();
const p = () => new JsonRpcProvider(process.env.PMT_RPC_URL);
const ec = () => new Contract(process.env.PMT_EVENTS_ADDRESS, EVENTS_ABI, p());

// GET /events — upcoming events (for UE5 billboard boards in world)
router.get('/', async (req, res) => {
  try {
    const total = Number(await ec().totalEvents());
    const now   = Math.floor(Date.now() / 1000);
    const all   = await Promise.all(
      Array.from({ length: total }, (_, i) => ec().events(i).then(e => ({
        id: i, name: e.name, description: e.description,
        worldCoords: e.worldCoords, bannerURI: e.bannerURI,
        organizer: e.organizer,
        ticketPrice: ethers.formatEther(e.ticketPrice),
        maxAttendees: Number(e.maxAttendees),
        startTime:    Number(e.startTime),
        endTime:      Number(e.endTime),
        ticketsSold:  Number(e.ticketsSold),
        cancelled:    e.cancelled,
        upcoming:     Number(e.startTime) > now,
      })).catch(() => null))
    );
    res.json({ events: all.filter(Boolean), total });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
